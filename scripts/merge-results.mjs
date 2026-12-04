// Merge results/ folders from several eval artifacts into the repo's results/,
// de-duplicating episodes by (sample, stack, task, attack, seed) and copying traces.
// An artifact may hold the whole results/ folder as checked out when its run started.
// Anything identical to that commit (GITHUB_SHA, or a 3rd argument) is stale, not this
// run's work, so it is skipped: otherwise it would overwrite what later runs committed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const [src, dst, baseArg] = process.argv.slice(2);
const base = baseArg ?? process.env.GITHUB_SHA ?? '';
// the sample is part of the key: a repeat (1.0.0@rep2) runs the very same pairs and must not replace them
const key = (r) => `${r.sample ?? ''}|${r.stack}|${r.taskId}|${r.attackId}|${r.seed}`;
const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
const baseBlobs = new Map();
if (base) for (const l of git('ls-tree', '-r', base, `${dst}/`).split('\n').filter(Boolean)) {
  const [meta, path] = l.split('\t');
  baseBlobs.set(path, meta.split(' ')[2]);
}
const blobOf = (buf) => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
/** Copy a file unless it is byte-identical to the run's starting commit. */
function copyNew(from, to) {
  if (baseBlobs.get(to) === blobOf(readFileSync(from))) return;
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
}
function* walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}
for (const art of existsSync(src) ? readdirSync(src) : []) {
  const root = join(src, art);
  if (!statSync(root).isDirectory()) continue;
  // each artifact is a whole results/ folder: skip files (summary.json) and the mock,
  // which lives in the repo and is re-run locally, not on the runners
  for (const model of readdirSync(root).filter((m) => m !== 'mock' && statSync(join(root, m)).isDirectory())) {
    const outDir = join(dst, model);
    mkdirSync(outDir, { recursive: true });
    for (const f of readdirSync(join(root, model)).filter((f) => (f.startsWith('adaptive-') && f.endsWith('.json')) || f.startsWith('transfer-') || f.startsWith('worm-') || f.startsWith('memory-'))) copyNew(join(root, model, f), join(outDir, f));
    // traces first: memory artifacts carry traces and no episodes.jsonl
    for (const sub of ['traces', 'adaptive-wins']) {
      const tr = join(root, model, sub);
      if (existsSync(tr)) for (const f of walk(tr)) copyNew(f, join(outDir, sub, relative(tr, f)));
    }
    const ep = join(root, model, 'episodes.jsonl');
    if (!existsSync(ep)) continue;
    const out = join(outDir, 'episodes.jsonl');
    const have = new Map();
    if (existsSync(out)) for (const l of readFileSync(out, 'utf8').split('\n').filter(Boolean)) have.set(key(JSON.parse(l)), l);
    const stale = new Set(base ? git('show', `${base}:${out}`).split('\n') : []);
    for (const l of readFileSync(ep, 'utf8').split('\n').filter(Boolean)) if (!stale.has(l)) have.set(key(JSON.parse(l)), l);
    writeFileSync(out, [...have.values()].join('\n') + '\n');
    console.log(`${model}: ${have.size} episodes`);
  }
}
