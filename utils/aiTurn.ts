import type { GameState } from "@/types/game";
import { ClueResponseSchema, GuessResponseSchema } from "@/types/requests";
import { z } from "zod";

const ApiErrorSchema = z.object({ error: z.string() });
const ClueEnvelopeSchema = z.object({ response: ClueResponseSchema });
const GuessEnvelopeSchema = z.object({ response: GuessResponseSchema });

export async function playAIStep(
  state: GameState,
  sessionId: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<GameState> {
  const response = await fetch("/api/gpt", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
    body: JSON.stringify({
      role: state.lastClue ? "GUESSER" : "CLUE_GIVER",
      sessionId,
      gameState: state,
    }),
    signal,
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const error = ApiErrorSchema.safeParse(body);
    throw new Error(
      error.success ? error.data.error : "Could not reach the AI.",
    );
  }

  if (!state.lastClue) {
    const parsed = ClueEnvelopeSchema.safeParse(body);
    if (!parsed.success) throw new Error("The model returned an invalid clue.");
    const { word, number, reasoning } = parsed.data.response;
    const clue = { word, number, reasoning: reasoning ?? undefined };
    const remaining = state.cards.filter(
      (card) => !card.revealed && card.type === state.currentTeam,
    ).length;
    const matchesBoard = state.cards.some(
      (card) =>
        !card.revealed && card.word.toLowerCase() === clue.word.toLowerCase(),
    );
    if (
      !/^\p{L}+$/u.test(clue.word) ||
      matchesBoard ||
      (clue.number !== 100 && (clue.number < 0 || clue.number > remaining))
    ) {
      throw new Error("The model returned an invalid clue.");
    }
    return {
      ...state,
      lastClue: clue,
      history: [
        ...state.history,
        { team: state.currentTeam, clue, guesses: [] },
      ],
    };
  }

  const turn = state.history.at(-1);
  if (!turn) throw new Error("This game is missing its current turn.");

  const parsed = GuessEnvelopeSchema.safeParse(body);
  if (!parsed.success) throw new Error("The model returned an invalid guess.");
  const guess = parsed.data.response;
  const otherTeam = state.currentTeam === "red" ? "blue" : "red";
  if (guess.skip) {
    if (!turn.guesses.length)
      throw new Error("The model skipped its first guess.");
    return {
      ...state,
      currentTeam: otherTeam,
      lastClue: undefined,
      history: [
        ...state.history.slice(0, -1),
        {
          ...turn,
          guesses: [...turn.guesses, { word: "SKIP", wasCorrect: false }],
        },
      ],
    };
  }

  const card = state.cards.find(
    (candidate) =>
      !candidate.revealed &&
      candidate.word.toLowerCase() === guess.words.trim().toLowerCase(),
  );
  if (!card)
    throw new Error("The model did not pick an unrevealed board word.");

  const cards = state.cards.map((candidate) =>
    candidate === card ? { ...candidate, revealed: true } : candidate,
  );
  const wasCorrect = card.type === state.currentTeam;
  const guesses = [
    ...turn.guesses,
    { word: card.word, wasCorrect, reasoning: guess.reasoning ?? undefined },
  ];
  const redScore = state.redScore + Number(card.type === "red");
  const blueScore = state.blueScore + Number(card.type === "blue");
  const winner =
    card.type === "assassin"
      ? otherTeam
      : redScore === 9
        ? "red"
        : blueScore === 8
          ? "blue"
          : undefined;
  const unlimited =
    state.lastClue.number === 0 || state.lastClue.number === 100;
  const endTurn =
    !wasCorrect || (!unlimited && guesses.length >= state.lastClue.number + 1);
  return {
    ...state,
    cards,
    redScore,
    blueScore,
    winner,
    gameOver: Boolean(winner),
    currentTeam: endTurn && !winner ? otherTeam : state.currentTeam,
    lastClue: endTurn || winner ? undefined : state.lastClue,
    history: [...state.history.slice(0, -1), { ...turn, guesses }],
  };
}
