# Benchmark one clue for eight or nine words

Run the benchmark from the repository directory. The dry run lists the 20 puzzles built from the ten saved boards and needs no credentials.

```bash
npm run --silent benchmark -- --dry-run
```

Set `OPENAI_API_KEY` in your shell for a live run. Pass one or more spymaster model IDs and keep the guesser model fixed across comparisons.

```bash
npm run --silent benchmark -- --model gpt-6.2-sol --model gpt-6.2-astra --guesser gpt-6.2-sol > results.json
```

Use `--limit 1` to try both target sizes on the first board. To use a custom provider, set `CODENAMES_SPYMASTER_BASE_URL` and `CODENAMES_SPYMASTER_API_KEY`. You can configure the guesser separately with `CODENAMES_GUESSER_BASE_URL` and `CODENAMES_GUESSER_API_KEY`. Each endpoint must support OpenAI-compatible Chat Completions with strict JSON Schema output.

The spymaster sees all 25 cards with their roles. The guesser sees only the clue, target count, and uncolored board. A successful clue leads the guesser to pick every target. The report counts partial hits, assassin picks, invalid clues, and request errors. It checks clue shape and exact board-word matches automatically. Review word forms and semantic connections separately.
