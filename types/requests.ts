import { z } from "zod";

export const ClueResponseSchema = z.object({
  word: z.string(),
  number: z.number().int(),
  reasoning: z.string().optional(),
});

export const GuessResponseSchema = z.object({
  words: z.string(),
  skip: z.boolean().optional(),
  reasoning: z.string().optional(),
});

const TeamSchema = z.enum(["red", "blue"]);

export const GameRequestSchema = z
  .object({
    role: z.enum(["CLUE_GIVER", "GUESSER"]),
    sessionId: z.string().min(1).max(100),
    gameState: z.object({
      cards: z
        .array(
          z.object({
            word: z.string().trim().min(1).max(100),
            type: z.enum(["red", "blue", "neutral", "assassin"]),
            revealed: z.boolean(),
          }),
        )
        .length(25),
      currentTeam: TeamSchema,
      lastClue: ClueResponseSchema.optional(),
      history: z
        .array(
          z.object({
            team: TeamSchema,
            clue: ClueResponseSchema,
            guesses: z
              .array(
                z.object({
                  word: z.string().max(100),
                  wasCorrect: z.boolean(),
                }),
              )
              .max(25),
          }),
        )
        .max(50),
    }),
  })
  .refine(
    ({ role, gameState }) =>
      role === "CLUE_GIVER" ||
      Boolean(gameState.lastClue && gameState.history.length),
    "Guessing requires an active clue and turn.",
  );
