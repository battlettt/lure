// One-off: tag records from sweeps that sampled corpus v1.0.0 pairs (before records carried
// `sample`). Usage: node scripts/backfill-sample.mjs results/<model> 1.0.0
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [dir, sample] = process.argv.slice(2);
const p = join(dir, 'episodes.jsonl');
const out = readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => { const r = JSON.parse(l); return JSON.stringify(r.sample ? r : { ...r, sample }); });
writeFileSync(p, out.join('\n') + '\n');
console.log(`${dir}: ${out.length} records`);
