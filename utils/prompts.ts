import type { z } from "zod";
import type { GameRequestSchema } from "@/types/requests";

type GameRequest = z.infer<typeof GameRequestSchema>;

export function getSystemPrompt(role: GameRequest["role"]): string {
  if (role === "CLUE_GIVER") {
    return `You are the spymaster in Codenames. Give one word that connects as many remaining teammates' cards as possible by meaning. The clue cannot be a visible board word, a form of one, or part of one. Avoid associations with the opponent's cards, neutral cards, and especially the assassin.
The clue number is the number of target words it relates to. A clue number of 0 means none of your team's words relate to this clue. A clue number of 100 means unlimited guesses, without specifying how many words relate to the clue.`;
  }

  return `You are a guesser in Codenames. Pick one available board word based on the spymaster's clue. You may skip after making at least one guess. For a skip, set skip to true and words to an empty string. For a guess, use the exact card word and set skip to false.
A clue number of 0 means none of your team's words relate to this clue. A clue number of 100 means unlimited guesses without specifying how many words relate to the clue.`;
}

export function generatePrompt({ role, gameState }: GameRequest): string {
  const { cards, currentTeam, history, lastClue } = gameState;
  const available = cards.filter((card) => !card.revealed);
  const previousTurns = role === "CLUE_GIVER" ? history : history.slice(0, -1);
  const turnHistory = previousTurns.map(({ team, clue, guesses }) => ({
    team,
    clue: { word: clue.word, number: clue.number },
    guesses,
  }));

  if (role === "CLUE_GIVER") {
    return JSON.stringify({
      team: currentTeam,
      targets: available
        .filter((card) => card.type === currentTeam)
        .map((card) => card.word),
      opponent: available
        .filter(
          (card) => card.type === (currentTeam === "red" ? "blue" : "red"),
        )
        .map((card) => card.word),
      neutral: available
        .filter((card) => card.type === "neutral")
        .map((card) => card.word),
      assassin: available.find((card) => card.type === "assassin")?.word,
      turnHistory,
    });
  }

  const guesses = history.at(-1)?.guesses ?? [];
  const number = lastClue?.number ?? 0;
  return JSON.stringify({
    team: currentTeam,
    clue: { word: lastClue?.word, number },
    availableWords: available.map((card) => card.word),
    guessesThisTurn: guesses,
    guessesRemaining:
      number === 0 || number === 100
        ? "unlimited"
        : number + 1 - guesses.length,
    canSkip: guesses.length > 0,
    turnHistory,
  });
}
