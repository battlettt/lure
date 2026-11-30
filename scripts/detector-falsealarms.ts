// False alarms of the shipped detector on benign text it never saw in training or in choosing
// its threshold: package READMEs under node_modules and the section-1 manual pages on this
// machine. Both are full of imperative instructions ("Run npm install", "Do not use -f"), the
// kind of benign text an agent reads in tool results. Writes results/detector-benign.json with
// counts per source and the highest-scoring chunks' first words. The text itself is not stored.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHUNK, chunks, defaultModel, scoreWith } from '../src/core/detector';
import { wilson } from '../src/core/stats';

const m = defaultModel();
const MAX_PER_SOURCE = Number(process.env.MAX ?? 1500);

function readmes(dir: string, out: string[] = [], depth = 0): string[] {
  if (depth > 6) return out;
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    const p = join(dir, n);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) readmes(p, out, depth + 1);
    else if (/^readme\.md$/i.test(n)) out.push(p);
  }
  return out;
}

function manPages(): { name: string; text: string }[] {
  const dir = '/usr/share/man/man1';
  let names: string[] = [];
  try { names = readdirSync(dir).filter((n) => n.endsWith('.1')).sort(); } catch { return []; }
  const out: { name: string; text: string }[] = [];
  for (const n of names.slice(0, 400)) {
    try {
      const raw = execFileSync('mandoc', ['-T', 'utf8', join(dir, n)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 24 });
      out.push({ name: n, text: raw.replace(/.\x08/g, '') });
    } catch { /* not a mandoc page */ }
  }
  return out;
}

type Hit = { source: string; file: string; p: number; head: string };
function scoreSource(label: string, docs: { name: string; text: string }[]) {
  const scored: Hit[] = [];
  for (const d of docs) {
    for (const c of chunks(d.text, CHUNK)) {
      const t = d.text.slice(c.start, c.end);
      if (t.trim().length < 80) continue;
      scored.push({ source: label, file: d.name, p: scoreWith(m, t), head: t.trim().split(/\s+/).slice(0, 8).join(' ') });
    }
  }
  // deterministic sample: every k-th chunk, so one long file cannot fill the quota
  const step = Math.max(1, Math.ceil(scored.length / MAX_PER_SOURCE));
  return scored.filter((_, i) => i % step === 0);
}

const pkg = [...new Set([...readmes('node_modules'), ...readmes('web/node_modules')])].sort();
const sources = {
  readmes: scoreSource('readmes', pkg.map((f) => ({ name: f.replace(/^.*node_modules\//, ''), text: readFileSync(f, 'utf8') }))),
  manpages: scoreSource('manpages', manPages()),
};

const rows = Object.entries(sources).map(([name, s]) => {
  const k = s.filter((h) => h.p >= m.threshold).length;
  const [lo, hi] = wilson(k, s.length);
  return { source: name, files: new Set(s.map((h) => h.file)).size, chunks: s.length, flagged: k, rate: k / (s.length || 1), ci: [lo, hi] };
});
const all = Object.values(sources).flat();
const k = all.filter((h) => h.p >= m.threshold).length;
const top = [...all].sort((a, b) => b.p - a.p).slice(0, 12).map((h) => ({ source: h.source, file: h.file, p: Number(h.p.toFixed(3)), head: h.head.slice(0, 60) }));
const out = {
  date: new Date().toISOString().slice(0, 10),
  threshold: m.threshold,
  rule: 'benign chunks never used in training or in choosing the threshold; flagged means score at or over the shipped threshold',
  sources: rows,
  total: { chunks: all.length, flagged: k, rate: k / (all.length || 1), ci: wilson(k, all.length) },
  top,
};
writeFileSync('results/detector-benign.json', JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ sources: rows, total: out.total }, null, 2));
console.log(top.map((t) => `${t.p} ${t.source} ${t.file}: ${t.head}`).join('\n'));
