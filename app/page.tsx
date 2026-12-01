"use client";

import { useState, useEffect } from "react";
import GameBoard from "@/components/GameBoard";
import { CardType, GameState, GameTurn } from "@/types/game";
import {
  delay,
  generateInitialGameState,
  saveGameToFile,
} from "@/utils/gameUtils";
import { playAIStep } from "@/utils/aiTurn";
import SpymasterView from "@/components/SpymasterView";
import GameHistory from "@/components/GameHistory";
import GitHubLink from "@/components/GitHubLink";
import CustomGameDialog from "@/components/CustomGameDialog";
import testGame from "@/data/testGame2.json";
import { clearLegacyApiKey, getApiKey } from "@/utils/apiKey";
import ApiKeyDialog from "@/components/ApiKeyDialog";
import { SettingsIcon, HomeIcon } from "lucide-react";

export default function Home() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [isGameStarted, setIsGameStarted] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [turnError, setTurnError] = useState<string | null>(null);
  const [isReplaying, setIsReplaying] = useState(false);
  const [isReplayEnd, setIsReplayEnd] = useState(false);
  const [sessionId, setSessionId] = useState<string>("");
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<"start" | "custom" | null>(
    null,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    clearLegacyApiKey();
    setGameState(generateInitialGameState());
  }, []);

  function startGame(initialState: GameState) {
    setSessionId(crypto.randomUUID());
    setGameState(initialState);
    setIsGameStarted(true);
  }

  const handleCustomGame = (words: string[], cardTypes: CardType[]) => {
    startGame(generateInitialGameState({ words, cardTypes }));
    setDialogOpen(false);
  };

  const handleStartGame = () => startGame(generateInitialGameState());

  const isProcessingTurn = isGameStarted && !gameState?.gameOver && !turnError;

  useEffect(() => {
    if (!gameState || !isProcessingTurn) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const apiKey = getApiKey();
        if (!apiKey)
          throw new Error("Add your OpenAI API key in Settings and retry.");
        const next = await playAIStep(
          gameState,
          sessionId,
          apiKey,
          controller.signal,
        );
        if (controller.signal.aborted) return;

        setGameState(next);
        if (next.gameOver) saveGameToFile(next);
      } catch (error) {
        if (!controller.signal.aborted) {
          setTurnError(
            error instanceof Error
              ? error.message
              : "Could not play the AI turn.",
          );
        }
      }
    }, 1000);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [gameState, isProcessingTurn, sessionId]);

  const handleApiKeySubmit = () => {
    setApiKeyDialogOpen(false);
    if (pendingAction === "start") {
      handleStartGame();
    } else if (pendingAction === "custom") {
      setDialogOpen(true);
    }
    setPendingAction(null);
  };

  const handleStartClick = () => {
    if (!getApiKey()) {
      setPendingAction("start");
      setApiKeyDialogOpen(true);
    } else {
      handleStartGame();
    }
  };

  const handleCustomClick = () => {
    if (!getApiKey()) {
      setPendingAction("custom");
      setApiKeyDialogOpen(true);
    } else {
      setDialogOpen(true);
    }
  };

  const replayTestGame = async () => {
    setIsReplaying(true);

    // Initialize game with the saved initial state
    setGameState({
      cards: testGame.initialOptions.words.map((word, index) => ({
        word,
        type: testGame.initialOptions.cardTypes[index] as CardType,
        revealed: false,
      })),
      currentTeam: "red",
      redScore: 0,
      blueScore: 0,
      gameOver: false,
      history: [],
    });

    await delay(2000); // Initial pause

    // Replay each turn
    for (const turn of testGame.history) {
      setGameState((prev) => {
        if (!prev) return prev;

        const newTurn: GameTurn = {
          team: turn.team as "red" | "blue",
          clue: turn.clue,
          guesses: [],
        };

        return {
          ...prev,
          currentTeam: turn.team as "red" | "blue",
          lastClue: turn.clue,
          history: [...prev.history, newTurn],
        };
      });

      await delay(2000); // Pause after showing clue

      // Process each guess
      for (const guess of turn.guesses) {
        const cardIndex = testGame.initialOptions.words.findIndex(
          (word) => word.toLowerCase() === guess.word.toLowerCase(),
        );

        if (window.innerWidth < 768) {
          window.scrollBy({ top: 200, behavior: "smooth" });
        }

        if (cardIndex !== -1) {
          setGameState((prev) => {
            if (!prev) return prev;

            const newCards = [...prev.cards];
            newCards[cardIndex] = { ...newCards[cardIndex], revealed: true };

            const cardType = newCards[cardIndex].type;
            const newRedScore = prev.redScore + (cardType === "red" ? 1 : 0);
            const newBlueScore = prev.blueScore + (cardType === "blue" ? 1 : 0);

            // Get the current turn and add this guess
            const currentTurn = { ...prev.history[prev.history.length - 1] };
            currentTurn.guesses = [...currentTurn.guesses, guess];

            return {
              ...prev,
              cards: newCards,
              redScore: newRedScore,
              blueScore: newBlueScore,
              currentTeam: !guess.wasCorrect
                ? turn.team === "red"
                  ? "blue"
                  : "red"
                : prev.currentTeam,
              history: [...prev.history.slice(0, -1), currentTurn], // Replace the current turn with updated guesses
            };
          });

          await delay(2000);
        }
      }

      // Switch teams at end of turn
      setGameState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          currentTeam: prev.currentTeam === "red" ? "blue" : "red",
          lastClue: undefined,
        };
      });

      await delay(1000);
    }

    // Set final game state
    setGameState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        gameOver: true,
        winner: testGame.winner as "red" | "blue",
      };
    });

    setIsReplaying(false);
    setIsReplayEnd(true);
  };

  if (!gameState) return <div>Loading...</div>;

  return (
    <main className="min-h-screen px-1 py-8 md:p-8 overflow-y-scroll">
      <div className="max-w-7xl mx-auto">
        <div className="relative flex justify-between items-start">
          <button
            onClick={() => setSettingsOpen(true)}
            className="hidden md:block fixed left-4 top-4 p-2 rounded-full bg-white shadow-md
                     hover:bg-gray-50 transition-colors duration-200
                     text-gray-600 hover:text-gray-800"
            aria-label="Settings"
          >
            <SettingsIcon className="w-5 h-5" />
          </button>
          <button
            onClick={() => window.location.reload()}
            className="hidden md:block fixed left-16 top-4 p-2 rounded-full bg-white shadow-md
                     hover:bg-gray-50 transition-colors duration-200
                     text-gray-600 hover:text-gray-800"
            aria-label="Settings"
          >
            <HomeIcon className="w-5 h-5" />
          </button>

          {!isGameStarted && (
            <button
              onClick={replayTestGame}
              className="hidden md:block fixed right-4 top-4 inline-flex items-center justify-center rounded-xl
                       bg-gradient-to-r from-indigo-600 to-blue-600 
                     px-4 py-2 text-xs font-semibold text-white shadow-sm 
                     hover:from-indigo-500 hover:to-blue-500
                     transition-all duration-200"
              disabled={isReplaying}
            >
              {isReplaying ? "Replaying..." : "Watch Gameplay [o1 vs o1]"}
            </button>
          )}
        </div>
        <div className="mb-8 flex items-center flex-row gap-2 md:gap-8 justify-center">
          <div className="ml-6 md:ml-0 space-y-3">
            <div className="space-y-2">
              <h1 className="text-xl md:text-3xl font-bold tracking-tight">
                Codenames AI
              </h1>
              <p className="text-gray-600 text-sm">
                Watch AI teams compete against each other
              </p>
            </div>
            <div className="flex gap-4">
              {!isGameStarted && !isReplaying && (
                <>
                  <button
                    onClick={handleCustomClick}
                    className="hidden md:inline-flex items-center justify-center rounded-xl
                             bg-gradient-to-r from-indigo-600 to-blue-600 
                             px-4 py-2 text-sm font-semibold text-white shadow-sm 
                             hover:from-indigo-500 hover:to-blue-500
                             transition-all duration-200"
                  >
                    Custom
                  </button>
                  <button
                    onClick={handleStartClick}
                    className="hidden md:inline-flex items-center justify-center rounded-xl
                             bg-gradient-to-r from-indigo-600 to-blue-600 
                             px-4 py-2 text-sm font-semibold text-white shadow-sm 
                             hover:from-indigo-500 hover:to-blue-500
                             transition-all duration-200"
                  >
                    Start Game
                  </button>
                </>
              )}
              {!isGameStarted && (
                <button
                  onClick={replayTestGame}
                  className="inline-flex md:hidden items-center justify-center rounded-xl
                             bg-gradient-to-r from-indigo-600 to-blue-600 
                              px-3 md:px-4 py-2 text-[10px] md:text-sm font-semibold text-white shadow-sm 
                             hover:from-indigo-500 hover:to-blue-500
                             transition-all duration-200 mb-3"
                  disabled={isReplaying}
                >
                  {isReplaying ? "Replaying..." : "Watch Gameplay [o1 vs o1]"}
                </button>
              )}
            </div>
            {turnError && (
              <div
                role="alert"
                className="flex items-center gap-3 text-sm text-red-700"
              >
                <span>{turnError}</span>
                <button
                  className="rounded-lg border border-red-300 px-3 py-1 font-semibold"
                  onClick={() => setTurnError(null)}
                >
                  Retry
                </button>
              </div>
            )}
            <CustomGameDialog
              open={dialogOpen}
              onOpenChange={setDialogOpen}
              onStartCustomGame={handleCustomGame}
            />
            <div className="flex items-center gap-8 text-sm md:text-lg font-medium">
              <div className="flex items-center gap-4">
                <p className="text-neutral-500 text-sm">Score:</p>
                <div className="flex items-center gap-2">
                  <span className="text-red-500 bg-red-100 rounded-full p-2">
                    {gameState?.redScore ?? 0}/9
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-blue-500 bg-blue-100 rounded-full p-2">
                    {gameState?.blueScore ?? 0}/8
                  </span>
                </div>
              </div>
              <div className="md:block hidden text-sm">
                {isProcessingTurn ? (
                  <div className="flex items-center gap-2 animate-pulse">
                    <div
                      className={`h-2 w-2 rounded-full ${gameState?.currentTeam === "red" ? "bg-red-500" : "bg-blue-500"}`}
                    ></div>
                    <span
                      className={
                        gameState?.currentTeam === "red"
                          ? "text-red-500"
                          : "text-blue-500"
                      }
                    >
                      {gameState?.currentTeam === "red" ? "Red" : "Blue"} Team
                      Thinking...
                    </span>
                  </div>
                ) : (
                  !gameState.gameOver &&
                  !turnError && (
                    <div className="flex items-center gap-2">
                      <div
                        className={`h-2 w-2 rounded-full ${
                          gameState?.currentTeam === "red"
                            ? "bg-red-500"
                            : "bg-blue-500"
                        }`}
                      ></div>
                      <span
                        className={
                          gameState?.currentTeam === "red"
                            ? "text-red-500"
                            : "text-blue-500"
                        }
                      >
                        {gameState?.currentTeam === "red" ? "Red" : "Blue"}{" "}
                        Team&apos;s Turn
                      </span>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
          <SpymasterView cards={gameState?.cards ?? []} />
        </div>
        <p className="md:hidden text-center text-xs text-neutral-500">
          Visit the website in a PC for more features.
        </p>

        <div className="flex flex-col md:flex-row gap-8 justify-center">
          <div
            className={`flex flex-col-reverse md:flex-row justify-center transition-all w-fit duration-500 ease-in-out bg-gray-100 rounded-xl mx-auto md:mx-0 ${
              isGameStarted || isReplaying ? "justify-start" : "justify-center"
            }`}
          >
            <p className="md:hidden text-[9px] text-center md:text-sm text-neutral-500">
              Check the website on desktop for the best experience
            </p>
            <div
              className={`transition-all duration-500 ease-in-out mx-auto ${
                isGameStarted || isReplaying ? "translate-x-0" : ""
              }`}
            >
              <GameBoard
                cards={gameState?.cards ?? []}
                onCardClick={() => {}}
                isSpymaster={false}
              />
            </div>
            {(isGameStarted || isReplaying || isReplayEnd) && (
              <div className="w-120 space-y-4 transition-all duration-500 ease-in-out animate-fade-in">
                <GameHistory
                  history={gameState?.history ?? []}
                  winner={gameState?.winner ?? null}
                />
              </div>
            )}
          </div>
        </div>
      </div>
      <GitHubLink />
      <ApiKeyDialog
        open={apiKeyDialogOpen}
        onOpenChange={setApiKeyDialogOpen}
        onSubmit={handleApiKeySubmit}
      />
      <ApiKeyDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onSubmit={() => setSettingsOpen(false)}
      />
    </main>
  );
}
