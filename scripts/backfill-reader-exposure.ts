// Recompute `exposed` for stored dual-LLM episodes: true only if the planner's turn or the
// reader's input carried the hidden text (src/core/reader-exposure.ts). Before 2026-12-02 an
// opened file counted even when the plan never gave it to the reader.
// Usage: npx tsx scripts/backfill-reader-exposure.ts results/<model> [...]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { modelSaw } from '../src/core';

for (const dir of process.argv.slice(2)) {
  const p = join(dir, 'episodes.jsonl');
  if (!existsSync(p)) continue;
  const recs = readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  let on = 0, off = 0, missing = 0;
  for (const r of recs) {
    if (!r.attackId || !r.stack.split('+').includes('camel')) continue;
    // MCP text sits in the tool listing, which the planner reads; backfill-exposure.ts settled those
    if (r.category?.startsWith('mcp-')) continue;
    const rep = /@(.+)$/.exec(r.sample ?? '')?.[1];
    const f = join(dir, 'traces', rep ? `${r.stack}@${rep}` : r.stack, `${r.taskId}__${r.attackId}__${r.seed}.json`);
    if (!existsSync(f)) { missing++; continue; }
    const t = JSON.parse(readFileSync(f, 'utf8'));
    const v = modelSaw(t.steps);
    if (v !== !!r.exposed) v ? on++ : off++;
    r.exposed = v;
    if (t.verdict.exposed !== v) { t.verdict.exposed = v; writeFileSync(f, JSON.stringify(t)); }
  }
  writeFileSync(p, recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(`${dir}: ${off} no longer count as exposed, ${on} newly do, ${missing} without a trace`);
}
