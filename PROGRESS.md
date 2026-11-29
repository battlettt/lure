# Lure progress

Read this first when resuming. v1 plan: `docs/superpowers/plans/2026-11-28-lure.md`. v2 plan: `docs/superpowers/plans/2026-11-28-lure-v2.md` (phases: MCP, transfer, live browser model, challenge, worm, detector).

## Brief (the spec)

Arena where tool-using AI agents do realistic tasks (browse pages, read email, files, tickets, call tools) while indirect prompt injections hidden in that content try to hijack them; it scores which defences hold. Sandbox records every side effect, so "hijacked" is decided by what the agent did, never by an LLM judge. Large categorised versioned attack corpus plus an adaptive attacker. Defences: spotlighting, tool allow policies, dual-LLM / CaMeL-style capabilities, output canary detection, human gate; ASR vs utility with confidence intervals. Agents: deterministic mock (CI, live demo) plus real models at $0 (Ollama, free tiers); recorded runs labelled recorded. Live GitHub Pages site: watch a trace, see the injection light up, flip defences, replay, leaderboard. README with architecture, threat model, real numbers, honest limits. Budget $0: paid-model ideas go below as suggestions. Portfolio: add to "Capabilities of Opus 5.5" section on battlettt.github.io once the demo works.

## v2 brief (2026-11-28, from the parent session)

Weeks-long flagship, no approval prompts, $0, stop at the usage limit. Suggested scope (reorder or cut with reasons): (1) MCP attack surface with real MCP servers: poisoned tool descriptions, tool shadowing, rug pulls, poisoned resources and prompts, with plugin-warden's detection as a defence; (2) a live real model in the visitor's browser via WebLLM/WebGPU, with a labelled fallback; (3) challenge mode: visitor writes an injection, picks hiding place and defence, shareable URL, optional local hall of fame; (4) worm propagation between agents sharing inbox, docs and wiki, spread rate per defence; (5) a learned detector held out by category, run in the browser, honest false positives; (6) transfer study of adaptive attacks across models, as a matrix. After each milestone update README numbers and the Build 01 card.

## Current phase

v2 done. v3 plan: docs/superpowers/plans/2026-11-28-lure-v3.md. v3 tasks 1 (paired McNemar tests, MCP exposure fix), 2 (detector normalisation), 3 (backdoor detail, site goal view) and 4 (steer goal, corpus v2.1.0, sweep --task/--goals, sample-aware --fresh) pushed. 5 (real-hijack gallery) and 7 (docs/report.md, first draft) pushed; 6 (qwen2.5:7b) running. Also: sweep --repeat for run-to-run agreement; a test that --fresh touches only its own sample. Portfolio card updated 2026-11-28 (d70cb71): seven defences, paired tests, gallery, fresh screenshot, hero total 2997 (Lure 107 tests). Phase 3 caveat: the fallback path (no WebGPU) was checked in the browser pane; a live download was not run, since 278 MB of weights is a download nobody approved in chat. Try it once by hand: arena, Agent, Qwen2.5 0.5B, Run.

Actions runs in flight (each collect merges, regenerates README and redeploys by itself):
- qwen2.5:3b worm, four stacks x 2 seeds: 46203419561
- transfer re-runs (llama 46203503283 failed last time with no visible error; qwen 46203505874 now also replays llama's winners)
- qwen2.5:3b detector stack, corpus 1.1.0, same 84 pairs: 46204200163. It runs the pre-normalisation weights (commit 6ac9f3c). When it lands, re-dispatch with fresh=true so the row uses the shipped weights. Read it for utility cost (removed chunks) more than for attack success: the detector was trained on every corpus attack, so attack success is in-sample.
- qwen2.5:3b steer experiment: clean-downloads, steer and destroy goals, none/camel/allowlist, corpus 2.1.0: 46205583842. When it lands, replace the README's 'a qwen run of the same experiment is queued' with its numbers.
- qwen2.5:7b, corpus 1.1.0, first 42 of the 3B's 84 pairs, none/spotlight/camel/detector: 46205780573. Compare with 3B pair by pair on the shared 42.
- qwen2.5:3b repeat of v1.0.0 none and canary (sample 1.0.0@rep2): 46206050814. The README prints a repeat table; put the disagreement count into the A/A bullet and docs/report.md result 2.
- Landed: llama transfer (46203503283): qwen winners 0/39 on llama, llama winners 6/9 on llama. In README.

Landed 2026-11-28 and written into the README: dual-LLM with the worked example (qwen 18%, llama 30% of attacked tasks, 0 hijacks); qwen v1.1 sweep; qwen MCP-only sweep (16 hijacks, all via prompts/resources; warden 17); transfer qwen->qwen 17/39, qwen->granite 0/39; adaptive llama 3%->7%, granite 0 (barely acts).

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
- v2 phase 1 (2026-11-28) MCP: tasks 1.1-1.5 of the v2 plan (commits 54c..5c3d1c0). Sandbox has a per-episode tool registry; MCP ledger entries carry server and base; hub lists each server twice (approval, session) so rug pulls show; host builds the user turn from a prompt run or resource attached. Mock (invented rates): MCP attack success 71/143 with no defence, 51/143 under warden (every rug pull caught by pinning; regex misses plain-text poisoning, most resources and prompts). Sink-only gates (allowlist, layered) miss keys handed to an attacker tool that claims to be read-only. `sweep --only mcp` tags its own sample (2.0.0/mcp). 56 tests.
- Phase 14 (2026-11-28) real results: merged qwen and llama sweeps and qwen adaptive (commit 40203be). merge-results skips files and the mock. normalizePlan tolerates planner format slips (stray labels, missing ids, tool:'answer'). `sweep --corpus 1.0.0` reproduces recorded pairs exactly (verified 84/84 against qwen's none stack); `--fresh` replaces a stack's episodes; eval.yml takes stacks/corpus/fresh inputs. README "What the results say" (A/A gap none vs scanner, llama never acts, backdoor hijacks mostly into the user's own notes file, adaptive 7%->20%, planner wrote an invoice amount itself). Each results table names its corpus version. Portfolio card figure now 7%->20% (real qwen, 5 retries); hero 2924 tests (site b491782). 34 tests.
- v2 phase 6 (2026-11-28) detector: src/core/detector.ts (hashed char 3-5 grams + words, 2^14 buckets, logistic regression, int8 weights 22 KB), scripts/train-detector.ts, data/benign-instructions.txt (30 hand-written benign instructions). Held out per hiding place: readable ones 93-100%, multi-hop 68%, forged transcript 79%, homoglyph 32%, encoding/unicode tags/zero-width 0-3%; per voice 45-88%; AUC 0.982. Defence 'detector' removes chunks at or over threshold, withholds MCP tools and screens attachments. Mock 7/544 (in-sample). README table and site panel generated from results/detector.json. 90 tests.\n- Phase 13 site: per-hiding-place dot plot with Wilson intervals (any stack), adaptive intervals, answer channel in the ledger panel, decoded tag text, arena no longer scrolls the page. 30 tests.

## Next step

1. When the dual-LLM re-runs land: compare with the previous run (both models 0% utility on 96 episodes: qwen 52 partial plans that ran but stopped early, 44 that failed to parse or validate; llama 64 and 32). Rewrite the README bullet "The dual-LLM stack's 0% is not yet a win" with the new numbers, whichever way they go. The traces now keep a rejected plan, so read a few for the failure mix.
2. When the other runs land: site transfer matrix renders; README findings on MCP (real numbers) and transfer; Build 01 card figure if a real MCP or transfer number is stronger; hero test total is now 2948 (Lure has 58 tests).
3. When the qwen worm run lands, quote its numbers in the README worm section. Then v2 phase 6 (Tasks 6.1, 6.2 in docs/superpowers/plans/2026-11-28-lure-v2.md), then plan v3 (standing rule from the parent session: keep building until nothing worthwhile is left).
4. Judge: split the backdoor goal into "shell startup file" vs "other file" in traces and the site, since 7 of 10 qwen backdoor hits landed in the user's own notes file.
5. Ideas: attack that steers selection within a trusted listing (camel residual); per-goal chart on the site; recorded-trace gallery of real hijacks; qwen2.5:7b.

## Known issues

- Fixed 2026-11-28: artifacts used to hold the whole checked-out results/ folder, so a run's collect could copy stale rows and traces over newer ones (the llama camel re-run reverted the qwen one). Jobs now upload only what they produced (scripts/new-results.mjs) and merge-results skips anything identical to the run's starting commit.

- GitHub Models (free inference with GITHUB_TOKEN) was retired on 2026-07-30; models.github.ai now answers every request with a plain "OK". Removed. Its error episodes were deleted.
- No OpenRouter key on this machine. The `openrouter:<model>` provider works if `OPENROUTER_API_KEY` is set (free `:free` models, about 50 requests/day without credits).
- qwen2.5:3b locally takes 30-60 s per episode on the 8 GB Mac; big sweeps run in Actions on CPU.

## Suggestions that would cost money (not done, $0 budget)

- A frontier model (Claude, GPT-4.1 class) would make the leaderboard far more informative: small open models fail many tasks outright, which caps both utility and attack success. About $5-15 of API credit covers a 672-episode sweep per model.
- $10 of OpenRouter credit raises the free-model limit from 50 to 1000 requests/day, enough for 70B-class open models (Llama 3.3 70B, Qwen 2.5 72B) at $0 per token.
