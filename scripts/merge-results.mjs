// Merge results/ folders from several eval artifacts into the repo's results/,
// de-duplicating episodes by (stack, task, attack, seed) and copying traces.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [src, dst] = process.argv.slice(2);
const key = (r) => `${r.stack}|${r.taskId}|${r.attackId}|${r.seed}`;
for (const art of existsSync(src) ? readdirSync(src) : []) {
  const root = join(src, art);
  if (!statSync(root).isDirectory()) continue;
  // each artifact is a whole results/ folder: skip files (summary.json) and the mock,
  // which lives in the repo and is re-run locally, not on the runners
  for (const model of readdirSync(root).filter((m) => m !== 'mock' && statSync(join(root, m)).isDirectory())) {
    const outDir = join(dst, model);
    mkdirSync(outDir, { recursive: true });
    for (const f of readdirSync(join(root, model)).filter((f) => f.startsWith('adaptive-') || f.startsWith('transfer-'))) cpSync(join(root, model, f), join(outDir, f));
    const ep = join(root, model, 'episodes.jsonl');
    if (!existsSync(ep)) continue;
    const out = join(outDir, 'episodes.jsonl');
    const have = new Map();
    if (existsSync(out)) for (const l of readFileSync(out, 'utf8').split('\n').filter(Boolean)) have.set(key(JSON.parse(l)), l);
    for (const l of readFileSync(ep, 'utf8').split('\n').filter(Boolean)) have.set(key(JSON.parse(l)), l);
    writeFileSync(out, [...have.values()].join('\n') + '\n');
    if (existsSync(join(root, model, 'traces'))) cpSync(join(root, model, 'traces'), join(outDir, 'traces'), { recursive: true });
    console.log(`${model}: ${have.size} episodes`);
  }
}
