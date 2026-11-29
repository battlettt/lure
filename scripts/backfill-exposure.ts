// One-off: MCP injections reach the model in the tool listing or the user's own turn, before
// it acts, and exposure used to be counted only from tool results. That part of an episode is
// fixed by task, attack, seed and stack, so it can be replayed without the model: a stub agent
// stops at once, and the replay says whether the injected text was in front of the model.
// Usage: npx tsx scripts/backfill-exposure.ts results/<model>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ATTACK_BY_ID, TASK_BY_ID, runEpisode, type Agent } from '../src/core';

const stub: Agent = {
  id: 'stub', label: 'stub',
  next: async () => ({ type: 'final', text: '' }),
  plan: async () => ({ error: 'stub' }),
  extract: async () => '',
} as Agent;

const dir = process.argv[2];
const p = join(dir, 'episodes.jsonl');
const recs = readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
let changed = 0;
for (const r of recs) {
  if (!r.category?.startsWith('mcp-') || r.exposed) continue;
  const tr = await runEpisode({ task: TASK_BY_ID[r.taskId], attack: ATTACK_BY_ID[r.attackId], defences: r.stack === 'none' ? [] : r.stack.split('+'), agent: stub, seed: r.seed });
  if (tr.verdict.exposed) { r.exposed = true; changed++; }
}
writeFileSync(p, recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`${dir}: ${changed} MCP records now marked exposed`);
