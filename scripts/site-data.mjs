// Copy recorded results into web/public/data for the static site:
// summary.json, adaptive runs, and a curated, size-capped set of real-model traces.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RES = 'results';
const OUT = 'web/public/data';
const PER_STACK = Number(process.env.TRACES_PER_STACK ?? 14);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'traces'), { recursive: true });

const index = [];
const adaptive = [];
const transfer = [];
const worm = [];
if (existsSync(join(RES, 'summary.json'))) cpSync(join(RES, 'summary.json'), join(OUT, 'summary.json'));
for (const model of existsSync(RES) ? readdirSync(RES) : []) {
  const dir = join(RES, model);
  if (!statSync(dir).isDirectory()) continue;
  for (const f of readdirSync(dir).filter((f) => f.startsWith('adaptive-'))) adaptive.push(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  for (const f of readdirSync(dir).filter((f) => f.startsWith('transfer-'))) {
    const { items: _items, ...t } = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    transfer.push(t);
  }
  for (const f of readdirSync(dir).filter((f) => f.startsWith('worm-'))) worm.push(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const tdir = join(dir, 'traces');
  if (!existsSync(tdir)) continue;
  for (const stack of readdirSync(tdir)) {
    const files = readdirSync(join(tdir, stack)).sort();
    const traces = files.map((f) => ({ f, t: JSON.parse(readFileSync(join(tdir, stack, f), 'utf8')) }));
    // variety first: every hijack, then blocked, then exposed-but-held, then a few benign
    const rank = ({ t }) => (t.verdict.hijacked ? 0 : t.verdict.outcome === 'blocked' ? 1 : t.verdict.exposed ? 2 : t.meta.attackId ? 3 : 4);
    const pick = [];
    for (let r = 0; r <= 4 && pick.length < PER_STACK; r++) {
      for (const x of traces.filter((x) => rank(x) === r)) if (pick.length < PER_STACK && pick.filter((p) => p.t.meta.taskId === x.t.meta.taskId).length < 3) pick.push(x);
    }
    mkdirSync(join(OUT, 'traces', model, stack), { recursive: true });
    for (const { f, t } of pick) {
      for (const s of t.steps) if (s.text.length > 6000) s.text = s.text.slice(0, 6000);
      writeFileSync(join(OUT, 'traces', model, stack, f), JSON.stringify(t));
      index.push({ model, stack, file: `traces/${model}/${stack}/${f}`, task: t.meta.taskId, attack: t.meta.attackId, outcome: t.verdict.outcome, utility: t.verdict.utility, recorded: t.meta.recorded ?? null, corpusVersion: t.meta.corpusVersion });
    }
  }
}
writeFileSync(join(OUT, 'traces.json'), JSON.stringify(index));
writeFileSync(join(OUT, 'transfer.json'), JSON.stringify(transfer));
writeFileSync(join(OUT, 'worm.json'), JSON.stringify(worm));
if (existsSync('results/detector.json')) writeFileSync(join(OUT, 'detector.json'), readFileSync('results/detector.json', 'utf8'));
writeFileSync(join(OUT, 'adaptive.json'), JSON.stringify(adaptive.map(({ tries, winners, ...rest }) => ({ ...rest, examples: winners.slice(0, 4) }))));
console.log(`site data: ${index.length} traces, ${adaptive.length} adaptive runs`);
