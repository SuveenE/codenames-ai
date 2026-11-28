import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const sampleBoards = new URL("../data/sampleInputs.json", import.meta.url);
const openAIBase = "https://api.openai.com/v1";

function normalize(word) {
  return word.trim().normalize("NFKC").toLowerCase();
}

function makePuzzle(board, team) {
  const { words, cardTypes } = board.initialOptions;
  if (
    words.length !== 25 ||
    cardTypes.length !== 25 ||
    new Set(words.map(normalize)).size !== 25
  ) {
    throw new Error(`Invalid board ${board.id}.`);
  }

  const list = (type) => words.filter((_, index) => cardTypes[index] === type);
  const targets = list(team);
  const opponent = list(team === "red" ? "blue" : "red");
  const neutral = list("neutral");
  const assassin = list("assassin");
  const count = team === "red" ? 9 : 8;
  if (
    targets.length !== count ||
    opponent.length !== 17 - count ||
    neutral.length !== 7 ||
    assassin.length !== 1
  ) {
    throw new Error(`Invalid card roles for ${board.id}.`);
  }

  return {
    boardId: board.id,
    team,
    count,
    words,
    targets,
    opponent,
    neutral,
    assassin: assassin[0],
  };
}

async function complete(client, model, system, input, name, properties) {
  const response = await fetch(client.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${client.key}`,
    },
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: JSON.stringify(input) },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name,
          strict: true,
          schema: {
            type: "object",
            properties,
            required: Object.keys(properties),
            additionalProperties: false,
          },
        },
      },
    }),
  });

  if (!response.ok)
    throw new Error(`Provider returned HTTP ${response.status}.`);
  const body = await response.json();
  const message = body?.choices?.[0]?.message;
  if (message?.refusal) throw new Error("Model refused the request.");
  if (typeof message?.content !== "string")
    throw new Error("Model returned no text.");
  return { data: JSON.parse(message.content), model: body.model ?? model };
}

function readGuesses(puzzle, guesses) {
  if (
    !Array.isArray(guesses) ||
    guesses.length !== puzzle.count ||
    guesses.some((word) => typeof word !== "string")
  ) {
    throw new Error(`Expected exactly ${puzzle.count} guesses.`);
  }

  const boardWords = new Map(
    puzzle.words.map((word) => [normalize(word), word]),
  );
  const normalized = guesses.map(normalize);
  if (
    new Set(normalized).size !== guesses.length ||
    normalized.some((word) => !boardWords.has(word))
  ) {
    throw new Error("Guesses must be distinct board words.");
  }

  return normalized.map((word) => boardWords.get(word));
}

async function runPuzzle(
  puzzle,
  model,
  guesser,
  spymasterClient,
  guesserClient,
) {
  const result = {
    boardId: puzzle.boardId,
    team: puzzle.team,
    count: puzzle.count,
    model,
    guesser,
  };
  let phase = "spymaster";
  try {
    const { targets, opponent, neutral, assassin, words, count } = puzzle;
    const clue = await complete(
      spymasterClient,
      model,
      "You are the spymaster in Codenames. Give exactly one word that connects every target by meaning. Avoid connections with the opponent words, the neutral words, and especially the assassin. The clue cannot be a visible board word, a form of one, or part of one. If no legal clue connects all targets, use your best attempt and keep the target count.",
      { count, targets, opponent, neutral, assassin },
      "clue",
      { word: { type: "string" }, count: { type: "integer" } },
    );

    result.spymasterModel = clue.model;
    result.clue = clue.data;
    if (
      typeof clue.data?.word !== "string" ||
      !/^\p{L}+$/u.test(clue.data.word.trim()) ||
      words.some((word) => normalize(word) === normalize(clue.data.word)) ||
      clue.data.count !== count
    ) {
      return { ...result, status: "invalid-clue" };
    }

    phase = "guesser";
    const guess = await complete(
      guesserClient,
      guesser,
      "You are guessing in Codenames. Based only on the clue and count, pick exactly that many distinct words from the board. List them in order from strongest to weakest association. Use the exact board words.",
      { clue: clue.data.word.trim(), count, words },
      "guesses",
      { words: { type: "array", items: { type: "string" } } },
    );

    result.guesserModel = guess.model;
    const guesses = readGuesses(puzzle, guess.data?.words);
    const hits = guesses.filter((word) => targets.includes(word)).length;
    return {
      ...result,
      status: "scored",
      guesses,
      targetHits: hits,
      assassinPicked: guesses.includes(assassin),
      allTargets: hits === count,
    };
  } catch (error) {
    return { ...result, status: "error", phase, error: error.message };
  }
}

function summarize(results) {
  const rows = [];
  for (const model of new Set(results.map((result) => result.model))) {
    for (const targetCount of [8, 9]) {
      const group = results.filter(
        (result) => result.model === model && result.count === targetCount,
      );
      const scored = group.filter((result) => result.status === "scored");
      rows.push({
        model,
        targetCount,
        attempts: group.length,
        scored: scored.length,
        invalidClues: group.filter((result) => result.status === "invalid-clue")
          .length,
        errors: group.filter((result) => result.status === "error").length,
        allTargets: scored.filter((result) => result.allTargets).length,
        averageTargetHits: scored.length
          ? scored.reduce((sum, result) => sum + result.targetHits, 0) /
            scored.length
          : null,
        assassinPicks: scored.filter((result) => result.assassinPicked).length,
      });
    }
  }
  return rows;
}

const options = {
  model: { type: "string", multiple: true },
  guesser: { type: "string" },
  limit: { type: "string" },
  "dry-run": { type: "boolean" },
  help: { type: "boolean" },
};

async function main() {
  const { values } = parseArgs({ options });
  if (values.help) {
    console.log(
      "Usage: npm run benchmark -- --model MODEL [--model MODEL...] --guesser MODEL [--limit N]\n       npm run benchmark -- --dry-run [--limit N]",
    );
    return;
  }

  const boards = JSON.parse(await readFile(sampleBoards, "utf8"));
  const limit =
    values.limit === undefined ? boards.length : Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > boards.length) {
    throw new Error(`--limit must be between 1 and ${boards.length}.`);
  }
  const puzzles = boards
    .slice(0, limit)
    .flatMap((board) => ["red", "blue"].map((team) => makePuzzle(board, team)));

  if (values["dry-run"]) {
    console.log(JSON.stringify({ puzzles }, null, 2));
    return;
  }

  const models = [...new Set(values.model?.map((model) => model.trim()) ?? [])];
  const guesser = values.guesser?.trim();
  if (!models.length || models.includes("") || !guesser) {
    throw new Error("Provide at least one --model and one --guesser.");
  }

  const openAIKey = process.env.OPENAI_API_KEY;
  const spymasterBase = process.env.CODENAMES_SPYMASTER_BASE_URL || openAIBase;
  const guesserBase = process.env.CODENAMES_GUESSER_BASE_URL || openAIBase;
  const spymasterKey =
    process.env.CODENAMES_SPYMASTER_API_KEY ||
    (spymasterBase === openAIBase ? openAIKey : undefined);
  const guesserKey =
    process.env.CODENAMES_GUESSER_API_KEY ||
    (guesserBase === openAIBase ? openAIKey : undefined);
  if (!spymasterKey || !guesserKey) {
    throw new Error(
      "Set OPENAI_API_KEY for OpenAI or the role-specific API key for each custom endpoint.",
    );
  }

  const spymasterClient = {
    endpoint: `${spymasterBase.replace(/\/$/, "")}/chat/completions`,
    key: spymasterKey,
  };
  const guesserClient = {
    endpoint: `${guesserBase.replace(/\/$/, "")}/chat/completions`,
    key: guesserKey,
  };
  const results = [];
  for (const model of models) {
    for (const puzzle of puzzles) {
      const result = await runPuzzle(
        puzzle,
        model,
        guesser,
        spymasterClient,
        guesserClient,
      );
      results.push(result);
      console.error(
        `${model} ${puzzle.boardId} ${puzzle.count}: ${result.status}`,
      );
    }
  }

  console.log(
    JSON.stringify({ summary: summarize(results), results }, null, 2),
  );
  if (results.some((result) => result.status === "error")) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
