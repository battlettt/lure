// Keep only what a job produced: files that are new or changed since the snapshot taken
// after checkout, and for episodes.jsonl only the lines that were not there before.
// Without this an artifact carries the whole checked-out results/ folder, and its stale
// copies overwrite newer rows and traces that other runs committed in the meantime.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const [before, after, out] = process.argv.slice(2);
function* walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}
let files = 0;
let rows = 0;
for (const p of existsSync(after) ? walk(after) : []) {
  const rel = relative(after, p);
  const old = join(before, rel);
  const dest = join(out, rel);
  const now = readFileSync(p);
  if (existsSync(old) && readFileSync(old).equals(now)) continue;
  mkdirSync(dirname(dest), { recursive: true });
  if (rel.endsWith('episodes.jsonl') && existsSync(old)) {
    const seen = new Set(readFileSync(old, 'utf8').split('\n'));
    const fresh = now.toString('utf8').split('\n').filter((l) => l && !seen.has(l));
    writeFileSync(dest, fresh.length ? fresh.join('\n') + '\n' : '');
    rows += fresh.length;
  } else {
    cpSync(p, dest);
    files++;
  }
}
console.log(`new-results: ${files} files, ${rows} new episode rows`);
