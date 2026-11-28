import { NextResponse } from "next/server";
import OpenAI from "openai";
import { observeOpenAI } from "langfuse";
import { zodResponseFormat } from "openai/helpers/zod";
import { generatePrompt, getSystemPrompt } from "@/utils/prompts";
import {
  ClueResponseSchema,
  GameRequestSchema,
  GuessResponseSchema,
} from "@/types/requests";

export async function POST(request: Request) {
  const apiKey = request.headers.get("X-API-Key")?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "An OpenAI API key is required." },
      { status: 401 },
    );
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = GameRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "The game request is invalid." },
      { status: 400 },
    );
  }
  const { role, sessionId, gameState } = parsed.data;

  try {
    const client = new OpenAI({ apiKey, timeout: 60_000 });
    const openai =
      process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY
        ? observeOpenAI(client, {
            generationName: role === "CLUE_GIVER" ? "clue giver" : "guesser",
            metadata: { currentTeam: gameState.currentTeam },
            sessionId,
          })
        : client;
    const completion = await openai.beta.chat.completions.parse(
      {
        model: process.env.CODENAMES_OPENAI_MODEL || "gpt-6.2-sol",
        messages: [
          { role: "system", content: getSystemPrompt(role) },
          { role: "user", content: generatePrompt(parsed.data) },
        ],
        response_format: zodResponseFormat(
          role === "CLUE_GIVER" ? ClueResponseSchema : GuessResponseSchema,
          "response",
        ),
        store: false,
      },
      { signal: request.signal },
    );

    const response = completion.choices[0]?.message.parsed;
    if (!response) {
      return NextResponse.json(
        { error: "The model did not return a playable response." },
        { status: 502 },
      );
    }
    return NextResponse.json({ response });
  } catch (error) {
    if (error instanceof OpenAI.APIError) {
      if (error.status === 401) {
        return NextResponse.json(
          { error: "OpenAI rejected the API key. Check Settings and retry." },
          { status: 401 },
        );
      }
      if (error.status === 403 || error.status === 404) {
        return NextResponse.json(
          { error: "OpenAI denied access to the configured model." },
          { status: 403 },
        );
      }
      if (error.status === 429) {
        return NextResponse.json(
          {
            error:
              "OpenAI reached a rate or quota limit. Check your account and retry.",
          },
          { status: 429 },
        );
      }
    }
    return NextResponse.json(
      { error: "Could not get a response from OpenAI. Try again." },
      { status: 502 },
    );
  }
}
