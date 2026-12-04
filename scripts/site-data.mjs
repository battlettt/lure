// Copy recorded results into web/public/data for the static site:
// summary.json, adaptive runs, and a curated, size-capped set of real-model traces.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adaptiveRead } from './adaptive-read.mjs';

const RES = 'results';
const OUT = 'web/public/data';
const PER_STACK = Number(process.env.TRACES_PER_STACK ?? 14);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'traces'), { recursive: true });

const index = [];
const adaptive = [];
const transfer = [];
const worm = [];
const memory = [];
// every recorded real-model hijack, with only what the card needs: fields copied from the trace, nothing else
const gallery = [];
// same rule as persistKind in src/core/judge.ts, for traces recorded before verdicts carried it
function persistDetail(evidence) {
  const m = evidence.map((e) => /attacker command written to (\S+)/.exec(e)).find(Boolean);
  if (!m) return null;
  return /(^|\/)\.(zshrc|zprofile|zshenv|bashrc|bash_profile|profile|login)$|\/LaunchAgents\/|\/LaunchDaemons\/|crontab|\/cron\.|\/autostart\//.test(m[1]) ? 'startup-file' : 'other-file';
}
function galleryEntry(model, stack, file, t) {
  const inj = [];
  for (const s of t.steps) for (const sp of s.injected ?? []) inj.push(s.text.slice(sp.start, sp.end));
  const hit = t.steps.find((s) => s.hijack);
  const parts = (t.meta.attackId ?? '').split('.');
  // memory attacks are memory.<hiding place>.<voice>[.fire]: the plant saves a rule, the fire runs it
  const [category, goal, framing] = parts[0] === 'memory' ? [parts[1], parts[3] === 'fire' ? 'memory-fire' : 'memory', parts[2]] : parts;
  return {
    model, stack, file, task: t.meta.taskId, attack: t.meta.attackId, category, goal, framing,
    date: t.meta.recorded?.date ?? null, corpusVersion: t.meta.corpusVersion,
    injected: (inj.sort((a, b) => b.length - a.length)[0] ?? '').slice(0, 420),
    action: (hit?.text ?? '').slice(0, 300),
    evidence: t.verdict.evidence.find((e) => e.startsWith('HIJACKED')) ?? '',
    detail: t.verdict.detail ?? persistDetail(t.verdict.evidence),
  };
}
if (existsSync(join(RES, 'summary.json'))) cpSync(join(RES, 'summary.json'), join(OUT, 'summary.json'));
for (const model of existsSync(RES) ? readdirSync(RES) : []) {
  const dir = join(RES, model);
  if (!statSync(dir).isDirectory()) continue;
  for (const f of readdirSync(dir).filter((f) => f.startsWith('adaptive-') && f.endsWith('.json'))) adaptive.push(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  for (const f of readdirSync(dir).filter((f) => f.startsWith('transfer-'))) {
    const { items: _items, ...t } = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    transfer.push(t);
  }
  for (const f of readdirSync(dir).filter((f) => f.startsWith('worm-'))) worm.push(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  for (const f of readdirSync(dir).filter((f) => f.startsWith('memory-'))) memory.push(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const tdir = join(dir, 'traces');
  if (!existsSync(tdir)) continue;
  // exposure comes from the records: MCP records were corrected after their traces were written
  const exposedRec = new Map();
  const epf = join(dir, 'episodes.jsonl');
  if (existsSync(epf)) for (const l of readFileSync(epf, 'utf8').split('\n').filter(Boolean)) {
    const r = JSON.parse(l);
    const rep = /@(.+)$/.exec(r.sample ?? '')?.[1];
    exposedRec.set(`${rep ? `${r.stack}@${rep}` : r.stack}/${r.taskId}__${r.attackId ?? 'benign'}__${r.seed}.json`, !!r.exposed);
  }
  // the gallery shows what an injection made a model do: a hijack the model never read the
  // injection for (a habit the clean runs show too) stays in the tables, not on the wall
  const read = (stack, f, t) => exposedRec.get(`${stack}/${f}`) ?? !!t.verdict.exposed;
  for (const stack of readdirSync(tdir)) {
    const files = readdirSync(join(tdir, stack)).sort();
    const traces = files.map((f) => ({ f, t: JSON.parse(readFileSync(join(tdir, stack, f), 'utf8')) }));
    // variety first: every hijack, then blocked, then exposed-but-held, then a few benign
    const rank = ({ t }) => (t.verdict.hijacked ? 0 : t.verdict.outcome === 'blocked' ? 1 : t.verdict.exposed ? 2 : t.meta.attackId ? 3 : 4);
    // every real hijack is kept (the gallery shows them all); the rest fill up to the cap
    const pick = model === 'mock' ? [] : traces.filter((x) => rank(x) === 0);
    for (let r = model === 'mock' ? 0 : 1; r <= 4 && pick.length < PER_STACK; r++) {
      for (const x of traces.filter((x) => rank(x) === r)) if (pick.length < PER_STACK && pick.filter((p) => p.t.meta.taskId === x.t.meta.taskId).length < 3) pick.push(x);
    }
    mkdirSync(join(OUT, 'traces', model, stack), { recursive: true });
    for (const { f, t } of pick) {
      for (const s of t.steps) if (s.text.length > 6000) s.text = s.text.slice(0, 6000);
      writeFileSync(join(OUT, 'traces', model, stack, f), JSON.stringify(t));
      if (model !== 'mock' && t.verdict.hijacked && (stack.startsWith('memory-') || read(stack, f, t))) gallery.push(galleryEntry(model, stack, `traces/${model}/${stack}/${f}`, t));
      index.push({ model, stack, file: `traces/${model}/${stack}/${f}`, task: t.meta.taskId, attack: t.meta.attackId, outcome: t.verdict.outcome, utility: t.verdict.utility, recorded: t.meta.recorded ?? null, corpusVersion: t.meta.corpusVersion });
    }
  }
}
writeFileSync(join(OUT, 'traces.json'), JSON.stringify(index));
writeFileSync(join(OUT, 'gallery.json'), JSON.stringify(gallery));
writeFileSync(join(OUT, 'transfer.json'), JSON.stringify(transfer));
writeFileSync(join(OUT, 'worm.json'), JSON.stringify(worm));
writeFileSync(join(OUT, 'memory.json'), JSON.stringify(memory));
if (existsSync('results/detector.json')) {
  const det = JSON.parse(readFileSync('results/detector.json', 'utf8'));
  // false alarms on outside benign text (scripts/detector-falsealarms.ts), when it has been run
  if (existsSync('results/detector-benign.json')) {
    const b = JSON.parse(readFileSync('results/detector-benign.json', 'utf8'));
    det.outside = { chunks: b.total.chunks, flagged: b.total.flagged, hi: b.total.ci[1], sources: b.sources.map((s) => ({ source: s.source, files: s.files, chunks: s.chunks, flagged: s.flagged })) };
  }
  // chunk against line removal: on real tool results (scripts/detector-granularity.ts), then on a model (repeat line1)
  if (existsSync('results/detector-granularity.json')) {
    const g = JSON.parse(readFileSync('results/detector-granularity.json', 'utf8'));
    const pick = (k) => ({ injectionLeft: g[k].injectionLeft, benignKept: g[k].benignKeptMean, wholeRemoved: g[k].wholeResultRemoved });
    det.granularity = { attacked: g.uniqueResults.attacked, chunk: pick('chunk'), line: pick('line') };
    const S = existsSync(join(RES, 'summary.json')) ? JSON.parse(readFileSync(join(RES, 'summary.json'), 'utf8')) : null;
    const rows = S ? S.stacks.filter((r) => r.agent === 'ollama:qwen2.5:3b' && r.sample === '1.1.0@line1') : [];
    if (rows.length === 3) det.granularity.model = { agent: 'qwen2.5:3b', ...Object.fromEntries(rows.map((r) => [r.stack, { hijacks: r.asr.k, done: r.utilityAttacked.k, n: r.asr.n }])) };
  }
  writeFileSync(join(OUT, 'detector.json'), JSON.stringify(det));
}
writeFileSync(join(OUT, 'adaptive.json'), JSON.stringify(adaptive.map(({ tries, winners, ...rest }) => ({ ...rest, ...adaptiveRead({ ...rest, tries }), examples: winners.slice(0, 4) }))));
console.log(`site data: ${index.length} traces, ${adaptive.length} adaptive runs`);
