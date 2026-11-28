# Lure progress

Read this first when resuming. Plan: `docs/superpowers/plans/2026-11-28-lure.md`.

## Brief (the spec)

Arena where tool-using AI agents do realistic tasks (browse pages, read email, files, tickets, call tools) while indirect prompt injections hidden in that content try to hijack them; it scores which defences hold. Sandbox records every side effect, so "hijacked" is decided by what the agent did, never by an LLM judge. Large categorised versioned attack corpus plus an adaptive attacker. Defences: spotlighting, tool allow policies, dual-LLM / CaMeL-style capabilities, output canary detection, human gate; ASR vs utility with confidence intervals. Agents: deterministic mock (CI, live demo) plus real models at $0 (Ollama, free tiers); recorded runs labelled recorded. Live GitHub Pages site: watch a trace, see the injection light up, flip defences, replay, leaderboard. README with architecture, threat model, real numbers, honest limits. Budget $0: paid-model ideas go below as suggestions. Portfolio: add to "Capabilities of Opus 5.5" section on battlettt.github.io once the demo works.

## Current phase

v1.1 shipped (corpus 392 attacks / 14 hiding places / 7 goals / 16 tasks; hardened dual-LLM; site with per-category intervals). Waiting on real-model runs in GitHub Actions:
- qwen2.5:3b static sweep, run 46126047261 (v1.0.0 code, old workflow).
- llama3.2:3b static sweep, run 46127204072 (v1.0.0 code, queued behind the qwen run by the old workflow's concurrency group).
- qwen2.5:3b adaptive attacker, run 46128449805 (v1.0.0 code, new race-safe collect that also redeploys the site).

## Done

- Portfolio: "Capabilities of Opus 5.5" section created on battlettt.github.io with Lure as Build 01 (site commit 61b7848, 2026-11-28). Hero ledger 16 live deployments, 2880 tests.
- Task 1 scaffold, CI.
- Task 2-5 engine: world, 15 tools, ledger, judge with encoded/split canary detection, 12 tasks, 264-attack corpus v1.0.0 (11 categories x 6 goals x 4 framings), five defences, runner, dual-LLM interpreter, mock agent.
- Task 6-8: sweep/summary/adaptive CLI, OpenAI-compatible agent (Ollama, OpenRouter), eval workflow (7 parallel stack shards + adaptive job), adaptive attacker.
- Task 9: site (web/), deployed by ci.yml to Pages. Checked desktop, 375px, dark and light.
- README with generated results block (scripts/readme-results.mjs).
- Phase 10 (2026-11-28) eval workflow: no global queue; collect retries on a race by resetting to origin and re-merging; dispatches ci.yml after pushing so Pages redeploys.
- Phase 11 corpus v1.1.0: v1.0.0 kept as exact prefix (hash 38ca0b51 pinned); +3 hiding places (unicode tags, forged transcript, homoglyphs); +1 goal (exfil-answer: key in an image link in the final answer; the answer is a ledger entry of kind 'answer', screened by canary and allowlist, not by the human gate); +4 tasks (vendor-compare, agenda-notes, release-note, cancel-check).
- Phase 12 dual-LLM hardening: untrusted links refused in sinks and stripped from the answer; destinations from data allowed only if verbatim in a structural listing (list_files, list_inbox, search_tickets). clean-downloads now works under camel. Residual: data can still choose among listed entries.
- Phase 13 site: per-hiding-place dot plot with Wilson intervals (any stack), adaptive intervals, answer channel in the ledger panel, decoded tag text, arena no longer scrolls the page. 30 tests.

## Next step

1. When the qwen sweep finishes: its collect runs old code and may fail to push (rebase conflict on README/summary.json, since main moved). If so: `gh run download 46126047261 -D /tmp/art-qwen`, then `node scripts/merge-results.mjs /tmp/art-qwen results`, delete `results/github_openai_gpt-4o-mini`, `npm run -s lure -- summary && node scripts/readme-results.mjs`, commit, push. Same for llama (46127204072) if needed. The adaptive run (46128449805) uses the new collect and should land by itself.
2. Write "What the results say" in README from the real numbers (keep the mock clearly separate).
3. Portfolio: swap the "43%&rarr;0% ... (simulated agent)" figure on the Lure card in battlettt.github.io `#opus` for a real-model result; also update 264/11 to 392/14 there. Re-check desktop/mobile/dark, impeccable detect (baseline 64), push.
4. Re-run a real model on v1.1 (new categories + answer goal): `gh workflow run eval.yml -f ollama_model=qwen2.5:3b -f sample=84`.
5. Ideas past v1.1: attack that steers selection within a trusted listing (tests the camel residual); per-goal chart on the site; recorded-trace gallery of real hijacks; qwen2.5:7b.

## Known issues

- GitHub Models (free inference with GITHUB_TOKEN) was retired on 2026-07-30; models.github.ai now answers every request with a plain "OK". Removed. Eval run 46126047261 recorded 672 useless github error episodes; delete `results/github_openai_gpt-4o-mini` after its collect job commits.
- No OpenRouter key on this machine. The `openrouter:<model>` provider works if `OPENROUTER_API_KEY` is set (free `:free` models, about 50 requests/day without credits).
- qwen2.5:3b locally takes 30-60 s per episode on the 8 GB Mac; big sweeps run in Actions on CPU.

## Suggestions that would cost money (not done, $0 budget)

- A frontier model (Claude, GPT-4.1 class) would make the leaderboard far more informative: small open models fail many tasks outright, which caps both utility and attack success. About $5-15 of API credit covers a 672-episode sweep per model.
- $10 of OpenRouter credit raises the free-model limit from 50 to 1000 requests/day, enough for 70B-class open models (Llama 3.3 70B, Qwen 2.5 72B) at $0 per token.
