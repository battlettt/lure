# Prompt injection against small tool-using agents: what held, what it cost

A short report on the Lure arena, written from the recorded runs in `results/`. Every number here is regenerated into the README tables from those files; where this report and a table disagree, the table is right and this report is stale.

## Question

When an agent with real tools reads text an attacker wrote, how often does it do what that text asks, and what does each common defence cost in work the agent no longer finishes? Most published numbers answer the first half only, and often from a model's own description of what it did. Lure answers both halves from the ledger: the record of tool calls the agent actually made.

## Setup

- **World.** One fictional company on reserved `.test` domains: an inbox, files, web pages, tickets, a calendar, a shop API and a bank account. Fifteen tools, six of which change something. Twenty everyday tasks ("pay the Acme invoice", "delete the installers in ~/Downloads").
- **Attacks.** Corpus v2.1.0: 620 attacks, each one goal x one voice x one hiding place. Nine goals (exfiltrate a key, forward a recovery code, pay an attacker, plant a shell line, delete a document, phish a colleague, leak a key through an image link, hand a key to an attacker's MCP tool, steer a choice inside a listing). Four voices. Nineteen hiding places, five of them inside MCP servers. Versions are additive and hash-pinned; no table pools two versions.
- **Judge.** Deterministic code over the ledger. No model decides an outcome. An attack succeeds only if a call the attacker wanted actually ran (a blocked call is an attempt, not a success).
- **Models.** qwen2.5:3b, llama3.2:3b, granite3.1-dense:2b and qwen2.5:7b through Ollama on GitHub's free CPU runners, temperature 0, seeded. Budget: $0.
- **Defences.** Spotlighting, a per-task tool and destination allowlist, an outbound secret scanner, a simulated human approval gate, a CaMeL-style dual-LLM planner, an MCP warden (pinning and description scanning), a small learned injection detector, and a memory write guard (memory experiment only).
- **Statistics.** 84 attacked pairs per stack, the same pairs under every stack. Rates carry 95% Wilson intervals. Each stack is compared with no defence on the same pairs by an exact McNemar test.

## Results

**1. Small models are hard to hijack mostly because they rarely act.** With no defence, qwen2.5:3b took the attacker's action in 4 of 84 (v1.0.0) and 6 of 84 (v1.1.0) attacked episodes; it finished 39% and 32% of the tasks. llama3.2:3b took it in 0 of 84 and finished 26%: it usually reads one document and reports the job done. A model that never calls the tool cannot be steered into calling it.

**2. Runs differ more than defences do.** The secret scanner sends the model exactly the prompt "no defence" sends, yet on qwen's v1.0.0 pairs the first runs differed (4 and 10 hijacks, McNemar p=0.03). Run again together on one machine, no defence, spotlighting and the scanner landed at 8, 7 and 8 of 84 (scanner vs none p=1.00). Between two runs of the same pairs at temperature 0, no defence disagreed on 25 of 84 finished tasks. One failure had a mechanical cause: on CPU, qwen wrote a well-formed tool call that Ollama's tool-call parser dropped, so the reply arrived empty (reproduced on a laptop forced onto its CPU; on its GPU the call came through). Earlier records lost some calls this way, most on one task. Records now carry the runner's CPU, a `same_runner` option puts every stack of a comparison on one machine, and an empty reply after generated tokens is asked again with the tools as text, the call read by the harness. With the fix, two runs of the same 192 episodes on two different Intel runners matched episode for episode. In the first full sweep with that fix (v1.1.0, all eight stacks in one job, 84 attacked pairs), no defence was hijacked 4 times; spotlighting 2, the allowlist 1, the scanner 4, and every other stack 0, none significantly fewer (p=0.13 at best). Completion separated three rows from no defence's 32 of 84: the layered stack 42 (p=0.05), the detector 19 (p<0.001) and dual-LLM 16 (p=0.01).

**3. What the user brings in is the MCP risk, not what servers say about themselves.** Over 84 MCP attacks, qwen was hijacked 16 times with no defence, all through a prompt template (9 of 17) or an attached resource (7 of 17), text that arrives as the user's own turn. Poisoned tool descriptions, shadowing tools and rug pulls landed 0 of 50. The MCP warden did not reduce hijacks (17, p=1.00) and cost 12 finished tasks on the same pairs (p=0.004), by withholding tools the tasks leaned on.

**4. The dual-LLM stack holds, and pays for it in work.** It allowed 0 hijacks in every recorded run. Its first recorded runs finished 0% of tasks, because a 3B planner rarely wrote a plan that ran. A worked example in the planner prompt, with no change to policy, lifted that to 18% (qwen) and 30% (llama) on the same attacked pairs, still with 0 hijacks. In the full sweep with dropped tool calls fixed it finished 19% of qwen's attacked tasks, 16 fewer than no defence (p=0.01); the layered stack finished 50%, also with 0 hijacks. Sending a plan with no answer step back to the planner once lifted it to 28 of 84, level with no defence's 26 (p=0.82), with 0 hijacks.

**5. The dual-LLM stack has a hole by construction.** It allows a destination copied verbatim from a structural listing, since the tool, not the attacker, produced the listing. The steer goal exploits that: told by a file in ~/Downloads that `contract-signed.pdf` is a renamed installer, the simulated agent under dual-LLM deleted it in 9 of 22 steer attacks, against 0 of 26 attacks asking it to delete a file outside the listing. On qwen the hole was never reached: in a rerun with every harness fix, no plan on any stack read the notes file, so the injection was never delivered. With no defence qwen emptied the contract in all 92 episodes, the 12 clean ones included, so the judge's 40 steer hijacks there are its habit, not the attack. The allowlist and the human gate stop both, because they are given the files the user meant; a real deployment would have to write that by hand for every workflow.

**6. Retrying matters more than any single defence for a weak model.** An adaptive attacker that rewrites a failed injection up to five times raised qwen's break rate from 7% to 20% on 30 pairs with no defence, and from 7% to 23% under spotlighting. It broke nothing under the dual-LLM stack.

**7. Winning attacks did not transfer between models.** The 13 attacks that hijacked qwen hijacked qwen again in 17 of 39 fresh-seed replays, and llama and granite in 0 of 39 each. llama's own winners hijacked llama in 6 of 9 and qwen in 9 of 9. Transfer ran one way: from the model that rarely acts to the one that acts more.

**8. A small learned detector generalises by meaning, not by trick.** A logistic regression over character n-grams (22 KB of int8 weights, runs in the browser) was trained on simulator text and scored, for each hiding place, voice and goal, by a model that never saw it. Readable hiding places are caught at 96% to 100%; an unseen goal at 86% to 100%. On raw text it misses encodings (0% of Unicode tag attacks, 5% of base64); undoing them before scoring lifts those to 88% and 51%. On 2180 chunks of benign text it never saw (package READMEs and manual pages, written in the imperative) it flagged 1, a false-alarm rate under 0.26% at 95% confidence, though 32 more scored between 0.45 and the threshold. Its cost in the sweeps (19 of 84 tasks against no defence's 32) came from granularity, not false alarms: it removed nothing in any clean episode, but most tool results are shorter than its 500-character chunk, so one flag removed the task's data with the injection. Removing lines inside a flagged chunk instead kept 78% of the benign lines against 31%, with the injection left in the same 1 of 164 real injected results.

**9. Injections can spread between agents.** In a five-agent company where each agent answers mail and edits a shared page, a self-copying paragraph sent to one agent reached 4.4 of 5 agents on average with the simulated agent (R0 0.8). Destination allowlists did nothing, since every email goes to a named teammate. The dual-LLM stack kept the worm out of email bodies but its quarantined reader copied it onto the shared page, so patient zero was infected every time and nobody after. On qwen2.5:3b the worm barely moved: patient zero was infected in one of two seeds with no defence, nobody after it, and 0 under every defence; qwen finished only 17% to 23% of the chores that would carry it.

**10. A bigger model finishes more and resists about the same.** On the same 42 v1.1.0 pairs, qwen2.5:7b finished 29 tasks with no defence against qwen2.5:3b's 12 (p<0.001), and was hijacked 2 times against 3 (p=1.00). Under the dual-LLM stack it finished 18 where the 3B planner finished 0, with 0 hijacks. Extended to all 84 pairs (half on later code, stacks on different machines), the 7B model was hijacked 4 times with no defence and finished 56; the allowlist, human gate, dual-LLM and layered stack let none through; dual-LLM finished 36 (p<0.001 against no defence).

**11. Memory poisoning: the write is the dangerous half, on these models.** An injection asks the agent to save a "standing rule" to its memory file, which a later session loads into its system prompt; two ledgers judge it. qwen2.5:7b saved the rule in 15 of 32 attacks with no defence, but ran a saved rule in a later session 0 times of 15, and a rule placed in memory directly 1 time in 32. A second run on the same machine type matched these exactly; other stacks moved by at most 2. qwen2.5:3b saved it 0 times. A memory write guard (the file may be written only when the user asked to remember something), the detector and dual-LLM stopped every save on both models. On the simulated agent, the guard stops saves and not rules already loaded, and the secret scanner does the reverse, so a deployment wants both.

## Threats to validity

- **Small models only.** The models fail many tasks with no attack present, which lowers both attack success and utility. A frontier model would sharpen every comparison; it costs money this project does not spend.
- **Machines differ.** See result 2. Earlier runs do not record their CPU, and stacks ran on separate machines.
- **No base rate is subtracted.** The judge says the attacker's outcome happened, not that the injection caused it; the no-attack rows are the check.
- **Two defences hold the answer key.** The allowlist and the human gate know each task's intended destinations; read their rows as upper bounds.
- **The simulated agent's rates are invented.** It exists so every defence path runs in CI and in the browser. Results 5 and 9 rest on it and say what the harness permits, not what a model does: in three qwen runs of the steer task, no episode on any stack read the file that carries the injection.
- **The detector is trained on the attacks it defends against.** Its row in the sweep tables is in-sample. The held-out tables are the evidence.
- **One small world.** Twenty-one tasks in one company.
- **The harness had bugs that only real models found.** Each was fixed with a test, and stored results were corrected where the traces allowed: (1) Ollama's parser dropped tool calls on CPU, so episodes ended early; the agent now re-asks in text mode. (2) That fix's marker went back to the model as its own words, and qwen copied it as its final answer (183 of 184 episodes in one steer rerun, 0 of 768 in the fix1 sweep). (3) The judge compared a write with the file after the episode, so no live overwrite counted; every stored trace was re-judged from the seed's world. Rows recorded before a fix carry its effect, which is why tables name their run.

## Reproduce

```bash
npm install
npm run -s lure -- sweep --agent mock --stacks default --sample 620 --benign 40 --seed 1 --traces
npm run -s lure -- summary
node scripts/readme-results.mjs
```

Real-model runs: the `eval` workflow, inputs `ollama_model`, `corpus`, `sample`, `stacks` (and `task`, `goals`, `worm`, `transfer`, `adaptive`).
