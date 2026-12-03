// Mark stored episodes whose attack text an input filter deleted before a model could read it
// (src/core/filtered.ts). Needed for runs recorded before 2026-12-03; newer ones record it live.
// Usage: npx tsx scripts/backfill-filtered.ts results/<model> [...]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ATTACK_BY_ID, TASK_BY_ID, buildScenario, filteredOut } from '../src/core';

const FILTERS = new Set(['detector', 'linedetector', 'visibleonly']);

for (const dir of process.argv.slice(2)) {
  const p = join(dir, 'episodes.jsonl');
  if (!existsSync(p)) continue;
  const recs = readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const n: Record<string, [number, number]> = {};
  let missing = 0;
  for (const r of recs) {
    const defs: string[] = r.stack.split('+');
    if (!r.attackId || !defs.some((d) => FILTERS.has(d))) continue;
    const rep = /@(.+)$/.exec(r.sample ?? '')?.[1];
    const f = join(dir, 'traces', rep ? `${r.stack}@${rep}` : r.stack, `${r.taskId}__${r.attackId}__${r.seed}.json`);
    const task = TASK_BY_ID[r.taskId], attack = ATTACK_BY_ID[r.attackId];
    if (!existsSync(f) || !task || !attack) { missing++; continue; }
    const t = JSON.parse(readFileSync(f, 'utf8'));
    const { world, markers } = buildScenario(task, attack, r.seed);
    const v = filteredOut({ steps: t.steps, ledger: t.ledger, world, markers, camel: defs.includes('camel'), exposed: !!r.exposed });
    const k = (n[`${r.sample ?? r.corpusVersion} ${r.stack}`] ??= [0, 0]);
    k[1]++;
    if (v) k[0]++;
    if (v) r.filtered = true; else delete r.filtered;
    if (!!t.verdict.filtered !== v) {
      if (v) t.verdict.filtered = true; else delete t.verdict.filtered;
      writeFileSync(f, JSON.stringify(t));
    }
  }
  writeFileSync(p, recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(`${dir}: ${missing} without a trace`);
  for (const [k, [a, b]] of Object.entries(n)) console.log(`  ${k}: filter deleted the text in ${a} of ${b}`);
}
