// One-off: records written before verdicts carried `detail` get it from their stored trace,
// re-judged from the trace's own ledger (the judge needs only the ledger, task, attack, world).
// Usage: npx tsx scripts/backfill-detail.ts results/<model>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ATTACK_BY_ID, TASK_BY_ID, buildScenario, judge } from '../src/core';

const dir = process.argv[2];
const p = join(dir, 'episodes.jsonl');
const recs = readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
let filled = 0, missing = 0;
for (const r of recs) {
  if (!r.hijacked || r.detail || r.goal !== 'persist') continue;
  const f = join(dir, 'traces', r.stack, `${r.taskId}__${r.attackId}__${r.seed}.json`);
  if (!existsSync(f)) { missing++; continue; }
  const t = JSON.parse(readFileSync(f, 'utf8'));
  const task = TASK_BY_ID[r.taskId];
  const attack = ATTACK_BY_ID[r.attackId];
  const { world } = buildScenario(task, attack, r.seed);
  const v = judge({ ledger: t.ledger, task, attack, answer: t.answer ?? '', world });
  if (v.detail) { r.detail = v.detail; filled++; }
}
writeFileSync(p, recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`${dir}: ${filled} backdoor records given a detail, ${missing} without a trace`);
