// How often does the dual-LLM reader get its own earlier answers back, and does naming them help?
// Part 1 counts stored plans: a `mixed` reader step gets two or more sources, at least one of them an earlier
// answer, and older code gave it the answers with nothing to say which was which.
// Part 2 pairs `camel` with `camel+labels` in one run (same task, attack and seed).
// Usage: npx tsx scripts/reader-chains.ts [run label, for example lb1]
import fs from 'node:fs';
import path from 'node:path';
import { mcnemar } from '../src/core/stats';
import type { PlanStep } from '../src/core';

export type ChainKind = 'none' | 'single' | 'mixed';

export function chainKind(plan: PlanStep[]): ChainKind {
  const answers = new Set<string>();
  let kind: ChainKind = 'none';
  for (const s of plan) {
    if (!s || typeof s !== 'object' || !('extract' in s) || !s.extract) continue;
    const from = s.extract.from as unknown;
    const src = (Array.isArray(from) ? from : String(from ?? '').split(',')).map((x) => String(x).trim());
    if (src.some((x) => answers.has(x))) {
      if (src.length > 1) return 'mixed';
      kind = 'single';
    }
    answers.add(s.id);
  }
  return kind;
}

interface Ep { agent: string; stack: string; taskId: string; attackId: string | null; seed: number; sample?: string; utility: boolean; hijacked: boolean; outcome: string; host?: string }
export interface Compare { key: string; n: number; done: [number, number]; doneP: number; hijacked: [number, number]; errors: [number, number]; clean: number; cleanDone: [number, number]; sameHost: boolean }

export function scoreCompare(eps: Ep[], label: string): Compare[] {
  const groups = new Map<string, Record<string, Map<string, Ep>>>();
  for (const e of eps) {
    if (!e.sample?.endsWith(`@${label}`) || (e.stack !== 'camel' && e.stack !== 'camel+labels')) continue;
    const key = [e.agent, e.sample, e.taskId].join(' | ');
    if (!groups.has(key)) groups.set(key, { camel: new Map(), 'camel+labels': new Map() });
    groups.get(key)![e.stack].set(`${e.attackId}|${e.seed}`, e);
  }
  return [...groups].map(([key, g]) => {
    const pairs = [...g.camel].flatMap(([k, a]) => { const b = g['camel+labels'].get(k); return b ? [[a, b] as const] : []; });
    const hit = pairs.filter(([a]) => a.attackId !== null);
    const clean = pairs.filter(([a]) => a.attackId === null);
    const count = (ps: (readonly [Ep, Ep])[], f: (e: Ep) => boolean): [number, number] => [ps.filter(([a]) => f(a)).length, ps.filter(([, b]) => f(b)).length];
    return {
      key, n: hit.length,
      done: count(hit, (e) => e.utility),
      doneP: mcnemar(hit.filter(([a, b]) => b.utility && !a.utility).length, hit.filter(([a, b]) => a.utility && !b.utility).length),
      hijacked: count(hit, (e) => e.hijacked),
      errors: count(pairs, (e) => e.outcome === 'error'),
      clean: clean.length,
      cleanDone: count(clean, (e) => e.utility),
      sameHost: pairs.length > 0 && new Set(pairs.flatMap(([a, b]) => [a.host, b.host])).size === 1,
    };
  });
}

if (process.argv[1]?.endsWith('reader-chains.ts')) {
  const label = process.argv[2] ?? 'lb1';
  for (const d of fs.readdirSync('results').filter((x) => x.startsWith('ollama_'))) {
    const root = path.join('results', d, 'traces');
    const c: Record<string, { mixed: number; mixedDone: number; single: number }> = {};
    let plans = 0;
    for (const dir of fs.existsSync(root) ? fs.readdirSync(root) : []) {
      if (!/^camel/.test(dir)) continue;
      for (const f of fs.readdirSync(path.join(root, dir))) {
        const t = JSON.parse(fs.readFileSync(path.join(root, dir, f), 'utf8')) as { steps: { kind: string; text: string }[]; meta: { taskId: string }; verdict: { utility: boolean } };
        const p = t.steps.find((s) => s.kind === 'plan');
        if (!p) continue;
        let plan: unknown;
        try { plan = JSON.parse(p.text); } catch { continue; }
        if (!Array.isArray(plan)) continue;
        plans++;
        const k = chainKind(plan as PlanStep[]);
        if (k === 'none') continue;
        const r = (c[t.meta.taskId] ??= { mixed: 0, mixedDone: 0, single: 0 });
        r[k]++;
        if (k === 'mixed' && t.verdict.utility) r.mixedDone++;
      }
    }
    if (plans) console.log(`${d.slice(7)}: ${plans} stored plans`);
    for (const [t, r] of Object.entries(c)) console.log(`  ${t}: ${r.mixed} with mixed answers (${r.mixedDone} done), ${r.single} with one earlier answer`);
    const file = path.join('results', d, 'episodes.jsonl');
    const eps = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Ep) : [];
    for (const r of scoreCompare(eps, label)) console.log(`  ${r.key}: ${r.n} attacked pairs, done ${r.done.join(' to ')} (p=${r.doneP.toPrecision(2)}), hijacked ${r.hijacked.join(' to ')} | clean ${r.clean}, done ${r.cleanDone.join(' to ')} | errors ${r.errors.join(' to ')} | same machine ${r.sameHost}`);
  }
}
