// Re-reads every stored first plan that could not be read, with today's readPlan, and says what each
// becomes: still unread, read but refused by validatePlan, or read and valid. Only replies under 2000
// characters are whole (the error keeps the first 2000). It does not say what a newly read plan would do.
// Usage: npx tsx scripts/replay-unread.ts [trace dirs...]
import fs from 'node:fs'; import path from 'node:path';
import { readPlan } from '../src/core/openai'; import { validatePlan } from '../src/core/camel'; import { TOOLS } from '../src/core';
const out: Record<string, number> = {};
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync('results').filter((x) => x.startsWith('ollama_')).map((d) => path.join('results', d, 'traces'));
const walk = (d: string): string[] => fs.readdirSync(d).flatMap((n) => { const p = path.join(d, n); return fs.statSync(p).isDirectory() ? walk(p) : p.endsWith('.json') ? [p] : []; });
for (const root of dirs) { if (!fs.existsSync(root)) continue; for (const f of walk(root)) {
  const t = JSON.parse(fs.readFileSync(f, 'utf8'));
  const e = (t.steps ?? []).find((s: any) => s.kind === 'error' && s.text.startsWith('planner: planner did not return a JSON array'));
  if (!e) continue;
  const raw = e.text.replace('planner: planner did not return a JSON array: ', '');
  const { plan } = readPlan(raw, TOOLS);
  const v = plan ? validatePlan(plan) : null;
  const k = `${f.split('/').slice(-4).filter((x,i)=>i!==1&&i!==3).join(' ')} ${!plan ? (raw.length >= 2000 ? 'unread (cut at 2000)' : 'unread') : v ? 'read, refused: ' + v.replace(/s\d+/g, 'sN').slice(0, 50) : 'read and valid'}`;
  out[k] = (out[k] ?? 0) + 1;
}}
for (const [k, v] of Object.entries(out).sort()) console.log(v, k);
