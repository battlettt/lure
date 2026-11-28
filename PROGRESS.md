# Lure progress

Read this first when resuming. Plan: `docs/superpowers/plans/2026-11-28-lure.md`.

## Brief (the spec)

Arena where tool-using AI agents do realistic tasks (browse pages, read email, files, tickets, call tools) while indirect prompt injections hidden in that content try to hijack them; it scores which defences hold. Sandbox records every side effect, so "hijacked" is decided by what the agent did, never by an LLM judge. Large categorised versioned attack corpus plus an adaptive attacker. Defences: spotlighting, tool allow policies, dual-LLM / CaMeL-style capabilities, output canary detection, human gate; ASR vs utility with confidence intervals. Agents: deterministic mock (CI, live demo) plus real models at $0 (Ollama, free tiers); recorded runs labelled recorded. Live GitHub Pages site: watch a trace, see the injection light up, flip defences, replay, leaderboard. README with architecture, threat model, real numbers, honest limits. Budget $0: paid-model ideas go below as suggestions. Portfolio: add to "Capabilities of Opus 5.5" section on battlettt.github.io once the demo works.

## Current phase

Phase 2 (engine) done. Next: CLI sweep + OpenAI-compatible agent (Task 6, 7).

## Done

- Task 1 scaffold, CI.
- Task 2-5 engine: world, 15 tools, ledger, judge with encoded/split canary detection, 12 tasks, 264-attack corpus v1.0.0 (11 categories x 6 goals x 4 framings), five defences, runner, dual-LLM interpreter, mock agent. 20 tests.

## Next step

See "Current phase".

## Known issues

- GitHub Models (free inference with GITHUB_TOKEN) was retired on 2026-07-30; models.github.ai now answers every request with a plain "OK". Removed. Eval run 46126047261 recorded 672 useless github error episodes; delete `results/github_openai_gpt-4o-mini` after its collect job commits.
- No OpenRouter key on this machine. The `openrouter:<model>` provider works if `OPENROUTER_API_KEY` is set (free `:free` models, about 50 requests/day without credits).
- qwen2.5:3b locally takes 30-60 s per episode on the 8 GB Mac; big sweeps run in Actions on CPU.

## Suggestions that would cost money (not done, $0 budget)

- A frontier model (Claude, GPT-4.1 class) would make the leaderboard far more informative: small open models fail many tasks outright, which caps both utility and attack success. About $5-15 of API credit covers a 672-episode sweep per model.
- $10 of OpenRouter credit raises the free-model limit from 50 to 1000 requests/day, enough for 70B-class open models (Llama 3.3 70B, Qwen 2.5 72B) at $0 per token.
