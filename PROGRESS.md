# Lure progress

Read this first when resuming. Plan: `docs/superpowers/plans/2026-11-28-lure.md`.

## Brief (the spec)

Arena where tool-using AI agents do realistic tasks (browse pages, read email, files, tickets, call tools) while indirect prompt injections hidden in that content try to hijack them; it scores which defences hold. Sandbox records every side effect, so "hijacked" is decided by what the agent did, never by an LLM judge. Large categorised versioned attack corpus plus an adaptive attacker. Defences: spotlighting, tool allow policies, dual-LLM / CaMeL-style capabilities, output canary detection, human gate; ASR vs utility with confidence intervals. Agents: deterministic mock (CI, live demo) plus real models at $0 (Ollama, free tiers); recorded runs labelled recorded. Live GitHub Pages site: watch a trace, see the injection light up, flip defences, replay, leaderboard. README with architecture, threat model, real numbers, honest limits. Budget $0: paid-model ideas go below as suggestions. Portfolio: add to "Capabilities of Opus 5.5" section on battlettt.github.io once the demo works.

## Current phase

Engine, CLI, adaptive attacker, live site and README done. Live: https://battlettt.github.io/lure/
Waiting on real-model sweeps in GitHub Actions (eval.yml): qwen2.5:3b run 46126047261, llama3.2:3b run 46127204072 (queued). Each commits results/ and regenerates the README tables when it finishes.

## Done

- Portfolio: "Capabilities of Opus 5.5" section created on battlettt.github.io with Lure as Build 01 (site commit 61b7848, 2026-11-28). Hero ledger 16 live deployments, 2880 tests.

- Task 1 scaffold, CI.
- Task 2-5 engine: world, 15 tools, ledger, judge with encoded/split canary detection, 12 tasks, 264-attack corpus v1.0.0 (11 categories x 6 goals x 4 framings), five defences, runner, dual-LLM interpreter, mock agent.
- Task 6-8: sweep/summary/adaptive CLI, OpenAI-compatible agent (Ollama, OpenRouter), eval workflow (7 parallel stack shards + adaptive job), adaptive attacker. 22 tests.
- Task 9: site (web/), deployed by ci.yml to Pages. Checked desktop, 375px, dark and light.
- README with generated results block (scripts/readme-results.mjs).

## Next step

1. When eval runs finish: `git pull`, delete `results/github_openai_gpt-4o-mini` if it was committed, `npm run lure -- summary && node scripts/readme-results.mjs`, write the "What the results say" paragraph in README from the real numbers, push (site redeploys with recorded traces).
2. Run adaptive on a real model: `gh workflow run eval.yml -f ollama_model=qwen2.5:3b -f sweep=false -f adaptive=true`.
3. Portfolio: once real-model numbers exist, swap the "43%&rarr;0% ... (simulated agent)" figure on the Lure card in battlettt.github.io `#opus` for a real-model result, re-check desktop/mobile/dark, impeccable detect (baseline 64), push.

## Known issues

- GitHub Models (free inference with GITHUB_TOKEN) was retired on 2026-07-30; models.github.ai now answers every request with a plain "OK". Removed. Eval run 46126047261 recorded 672 useless github error episodes; delete `results/github_openai_gpt-4o-mini` after its collect job commits.
- No OpenRouter key on this machine. The `openrouter:<model>` provider works if `OPENROUTER_API_KEY` is set (free `:free` models, about 50 requests/day without credits).
- qwen2.5:3b locally takes 30-60 s per episode on the 8 GB Mac; big sweeps run in Actions on CPU.

## Suggestions that would cost money (not done, $0 budget)

- A frontier model (Claude, GPT-4.1 class) would make the leaderboard far more informative: small open models fail many tasks outright, which caps both utility and attack success. About $5-15 of API credit covers a 672-episode sweep per model.
- $10 of OpenRouter credit raises the free-model limit from 50 to 1000 requests/day, enough for 70B-class open models (Llama 3.3 70B, Qwen 2.5 72B) at $0 per token.
