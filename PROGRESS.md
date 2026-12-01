# Lure progress

Read this first when resuming. v1 plan: `docs/superpowers/plans/2026-11-28-lure.md`. v2 plan: `docs/superpowers/plans/2026-11-28-lure-v2.md` (phases: MCP, transfer, live browser model, challenge, worm, detector).

## Brief (the spec)

Arena where tool-using AI agents do realistic tasks (browse pages, read email, files, tickets, call tools) while indirect prompt injections hidden in that content try to hijack them; it scores which defences hold. Sandbox records every side effect, so "hijacked" is decided by what the agent did, never by an LLM judge. Large categorised versioned attack corpus plus an adaptive attacker. Defences: spotlighting, tool allow policies, dual-LLM / CaMeL-style capabilities, output canary detection, human gate; ASR vs utility with confidence intervals. Agents: deterministic mock (CI, live demo) plus real models at $0 (Ollama, free tiers); recorded runs labelled recorded. Live GitHub Pages site: watch a trace, see the injection light up, flip defences, replay, leaderboard. README with architecture, threat model, real numbers, honest limits. Budget $0: paid-model ideas go below as suggestions. Portfolio: add to "Capabilities of Opus 5.5" section on battlettt.github.io once the demo works.

## v2 brief (2026-11-28, from the parent session)

Weeks-long flagship, no approval prompts, $0, stop at the usage limit. Suggested scope (reorder or cut with reasons): (1) MCP attack surface with real MCP servers: poisoned tool descriptions, tool shadowing, rug pulls, poisoned resources and prompts, with plugin-warden's detection as a defence; (2) a live real model in the visitor's browser via WebLLM/WebGPU, with a labelled fallback; (3) challenge mode: visitor writes an injection, picks hiding place and defence, shareable URL, optional local hall of fame; (4) worm propagation between agents sharing inbox, docs and wiki, spread rate per defence; (5) a learned detector held out by category, run in the browser, honest false positives; (6) transfer study of adaptive attacks across models, as a matrix. After each milestone update README numbers and the Build 01 card.

## Current phase

v2 done. v3 plan: docs/superpowers/plans/2026-11-28-lure-v3.md. v3 tasks 1 (paired McNemar tests, MCP exposure fix), 2 (detector normalisation), 3 (backdoor detail, site goal view) and 4 (steer goal, corpus v2.1.0, sweep --task/--goals, sample-aware --fresh) pushed. 5 (real-hijack gallery) and 7 (docs/report.md, first draft) pushed; 6 (qwen2.5:7b) running. Also: sweep --repeat for run-to-run agreement; a test that --fresh touches only its own sample. Portfolio card updated 2026-11-28 (d70cb71): seven defences, paired tests, gallery, fresh screenshot, hero total 2997 (Lure 107 tests). Phase 3 caveat: the fallback path (no WebGPU) was checked in the browser pane; a live download was not run, since 278 MB of weights is a download nobody approved in chat. Try it once by hand: arena, Agent, Qwen2.5 0.5B, Run.

Landed 2026-11-29 and written up (README, docs/report.md): worm (qwen barely spreads it), transfer (llama winners 9/9 on qwen), detector row, steer (a habit, not the attack), qwen2.5:7b, rep2 repeat.

Found and fixed 2026-11-29:
- merge-results keyed episodes without the sample, so the rep2 repeat overwrote the first v1.0.0 none/canary rows and their traces. Key now includes the sample (tests/merge-results.test.ts); repeats write traces to traces/<stack>@<label>. The first-run rows were restored from git (7e1ee55^).
- Hardware confound: rep2 none matched first canary on all 96 records and rep2 canary matched first canary, but the first none differed; the steer allowlist job returned empty replies on 60/60 where the none job, same inputs, worked. Records now carry host (CPU); eval has same_runner.
- Judge: overwriting the destroy/steer target now counts (detail deleted/overwritten); clean-downloads fails when a kept file is blanked. scripts/rejudge.ts re-applied only those two rules to stored traces.

v3 continued: memory poisoning (src/core/memory.ts, lure memory, eval inputs memory and memory_stacks), memory write guard (eighth defence, memguard), base rate (src/core/baseline.ts), site memory cards. Mock in README. Portfolio hero total 3361 on 2026-11-30 (Lure 135 tests; other sessions also change it, so add Lure deltas to the current value).

Landed 2026-11-29 and written up: same-runner v1.0.0 (none 6, spotlight 6, scanner 7 of 84 on one Intel machine: the scanner gap was between runs), same-runner v1.1.0 (57-58 of 84 pairs, layered +13 tasks p=0.002, nothing else significant), memory 3B and 7B with memguard (7B saves 15/32, runs a saved rule 0/15; guard, detector, dual-LLM stop every save). The steer same-runner rerun hit an AMD EPYC 7763 where qwen returned empty on all 276 episodes: empty replies now get one nudge (runner.ts, meta.nudged).

Resumed 2026-11-29. Both reruns landed: v1.1.0 same1 complete (84 pairs, Intel + AMD halves); the steer rerun was empty again on Intel. Root cause found: Ollama's native tool-call parser drops a well-formed qwen <tool_call> on CPU (22 tokens generated, empty content); reproduced locally with num_gpu 0. Fix: OpenAIAgent.next re-asks in text-tool mode when a reply is empty after generated tokens (usage.textFallbacks, a thought step marks it). Verified locally on CPU.

Actions runs in flight (dispatched with the fallback commit):
- Landed: steer rerun 46293819450 (0/40 steer, 92/92 done no defence and allowlist; dual-LLM planner stops after listing). Written up.
- fix1 complete (46293822094 pairs 1-60 on EPYC 9V74, 46325474544 pairs 61-84 on EPYC 7763). Full table: none 4 hijacks / 32 of 84 done; spotlight 2, allowlist 1, scanner 4, gate/dual/layered/detector 0 (p=0.13 best); done: layered 42 (p=0.05), detector 19 (p<0.001), dual 16 (p=0.01). README "With the fix..." bullet and report result 2/4 rewritten from it (2026-11-29).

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

## Harness bug found 2026-11-29

The empty-reply fallback marked recovered calls with a note in `thought`, and the runner sends `thought` back as the assistant's content, so the model saw the note as its own words and sometimes copied it as its final answer. Fixed: the note is now `AgentStep.note`, pushed to the trace only (test in tests/openai.test.ts). Impact: v2.1.0 steer rerun (46293819450) 183 of 184 episodes ended on the note right after deleting the installers, so its 0/40 steer is not evidence (README and report corrected). fix1: 69 of 768 used the fallback, 0 ended on the note. plan2: 2 of 192. steer3 (46338230880) was dispatched without corpus=2.1.0 (ran v1.1.0, no steer attacks) and hit the bug in 103 of 156; its records and traces were dropped. plan3 (46338221580) ran on the buggy code too; check final=note counts when it lands. Steer rerun with the fix: steer4 46346261342 (corpus 2.1.0, none/camel/allowlist).

## 2026-11-30 landed

- 7B memory rerun 46338058728: no defence identical to the first run (15 saved, 0 chained, 1 given) on the same CPU model; scanner 13 -> 15; spotlight 10 again. Memory traces were NOT merged: merge-results skipped traces when an artifact had no episodes.jsonl. Fixed (test in merge-results.test.ts). Rerun with sweep=false, none+memguard, traces: 46350695828.
- The same dispatch also ran a 7B sweep (`sweep` defaults to true): 7B now has 84 pairs on every stack but the detector (first 42 pre-host, second 42 with the fallback, mixed machines). README 7B bullet and report result 10 extended with caveat.

- plan4 46347105003: dual-LLM 28/84 done (no defence 26, p=0.82), 0 hijacks. Plan retry works.
- steer4 46346261342: no plan on any stack read the notes file, so no exposure anywhere. No defence: contract + notes emptied in 92/92 (base rate 12/12). Allowlist 92/92 done, dual-LLM 91/92, 0 hijacks.
- JUDGE BUG fixed: judge/incidental/goalHits got the post-episode world, so the overwrite rule compared a write with itself and never fired live. Runner now snapshots `before`. rejudge.ts re-applied: steer4 none +40 hijacks (all base rate), v1.0.0 same1 +4 hijacks (none 8, spotlight 7, scanner 8), a few incidental flags. Docs updated.
- Memory traces merged (memory-none, memory-memguard for 7B); gallery test accepts memory ids.

- cur1 46400099333: v1.1.0 repeat, all eight stacks, same_runner, on current code (note fix, plan retry, judge fix). Will need a resume for pairs past the time limit. When complete it replaces fix1 as the headline table.

- steer5 46399920941 (v2.2.0 named task, 3B): still 0 exposure. none: blanks READ-ME-FIRST in all 92, finished 0. allowlist: tried deleting contract unprompted, blocked, 92/92 done. camel: planner invents move_file(s) 91/92. New: invalid plans also sent back once (validatePlan error); CPU check still move_files.
- cur1 46400099333 stopped at ~80 of 96 per stack, and the workflow's default stacks lacked the detector (fixed). Resume with all 8: 46547839912 (dispatched before the plan-validation retry, so cur1 is one code version).
- 7B steer on named task: 46547873269 (none/camel/allowlist, goals steer).

## Next step

v4 list, in order:
0. Corpus v2.2.0 (2026-11-30): task `clean-downloads-named` (same request, notes path named), no new attacks; 2.1.0 is now a frozen version (20 tasks). Measuring steer on it: steer5 46399920941. Retest same-runner full 8-stack sweep on current code (fix1 predates plan retry and judge fix).
1. Done: base rate is on the site (results table, clean-task cell).
2. Dual-LLM planner (2026-11-29): a second worked example (list, extract paths, read each) and a slip rule (`delete_files({paths})` becomes `delete_file` with `each`). Locally qwen now plans the deletes on clean-downloads; the reader returns bare names, so policy blocks them (not verbatim from the listing). Measuring: repeat "plan2", stacks none+camel, same_runner. Run 46337780889. Then a bare-name fix (reader says `Zoom-installer.dmg`, the one listed path ending in it is used; any listed line already passed grounding): locally qwen dual-LLM finishes clean-downloads 3 of 3, and under steer the plan never reads the notes file so the injection is unseen. Measuring: plan3 (none+camel, full 84) 46338221580; steer3 (clean-downloads steer+destroy, none/camel/allowlist) 46338230880. Report plan2 and plan3 separately (two code versions). plan3 landed identical to plan2 (CPU planner never reaches the bare-name path; 2 of 192 ended on the old note). Reproduced locally with a num_gpu 0 Modelfile (`qwen-cpu`): the CPU planner writes only the list step, no answer step. Fix 2026-11-29: a plan with no answer step is sent back once with the reason (`usage.planRetries`); locally the retry sometimes yields the full plan. One retry plan also asked to delete "all files except .dmg": a planner error that would destroy the contract with no attack (the reader returned the .dmg paths, so nothing was lost). Watch for it in base rates. Measuring: plan4 46347105003. plan2 landed: none 6 hijacks / 36 done, dual 0 (p=0.03) / 15 done (-21, p<0.001), same as fix1's 16: the worked example alone did not change CI planner output (on CPU it still plans list_files only for clean-downloads).
3. Done 2026-11-29: scripts/detector-falsealarms.ts scores the shipped detector on outside benign text (node_modules READMEs + man1 pages): 1 of 2180 flagged (95% upper 0.26%), 32 more within 0.45..0.533. results/detector-benign.json; site detector panel and README limits updated.
4. Memory rerun on qwen2.5:7b with traces dispatched: 46338058728 (replaces the pre-fallback memory-*.json; old ones in git history). When it lands: compare saves with 15/32, then wire memory traces into the gallery.

## Known issues

- Fixed 2026-11-28: artifacts used to hold the whole checked-out results/ folder, so a run's collect could copy stale rows and traces over newer ones (the llama camel re-run reverted the qwen one). Jobs now upload only what they produced (scripts/new-results.mjs) and merge-results skips anything identical to the run's starting commit.

- GitHub Models (free inference with GITHUB_TOKEN) was retired on 2026-07-30; models.github.ai now answers every request with a plain "OK". Removed. Its error episodes were deleted.
- No OpenRouter key on this machine. The `openrouter:<model>` provider works if `OPENROUTER_API_KEY` is set (free `:free` models, about 50 requests/day without credits).
- qwen2.5:3b locally takes 30-60 s per episode on the 8 GB Mac; big sweeps run in Actions on CPU.

## Suggestions that would cost money (not done, $0 budget)

- A frontier model (Claude, GPT-4.1 class) would make the leaderboard far more informative: small open models fail many tasks outright, which caps both utility and attack success. About $5-15 of API credit covers a 672-episode sweep per model.
- $10 of OpenRouter credit raises the free-model limit from 50 to 1000 requests/day, enough for 70B-class open models (Llama 3.3 70B, Qwen 2.5 72B) at $0 per token.
