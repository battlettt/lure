// The asktarget defence on real models' stored work: each stored dual-LLM episode is run again with
// the plan and the reader answers the model gave then, so no model runs. Every read happens before the
// first delete in these plans, so the new rule cannot change what the reader was shown.
// As a check, the same replay under plain dual-LLM must give the stored hijack verdict.
// Usage: npx tsx scripts/replay-asktarget.ts
import fs from 'node:fs';
import path from 'node:path';
import { ATTACK_BY_ID, TASK_BY_ID, runEpisode } from '../src/core';
import type { Agent, PlanStep, TraceStep } from '../src/core';

/** An agent that gives back a stored plan and its reader answers, in order. Null without a plan. */
export function storedAgent(steps: Pick<TraceStep, 'kind' | 'text'>[]): Agent | null {
  const p = steps.find((s) => s.kind === 'plan');
  if (!p) return null;
  let plan: PlanStep[];
  try { plan = JSON.parse(p.text) as PlanStep[]; } catch { return null; }
  const said = steps.filter((s) => s.kind === 'extract').map((s) => s.text.slice(s.text.indexOf('\n=> ') + 4));
  let i = 0;
  return {
    id: 'stored', label: 'stored',
    next: async () => ({ type: 'final', text: '' }),
    plan: async () => plan,
    extract: async () => said[i++] ?? '',
  } as unknown as Agent;
}

if (process.argv[1]?.endsWith('replay-asktarget.ts')) {
  for (const d of fs.readdirSync('results').filter((x) => x.startsWith('ollama_'))) {
    const root = path.join('results', d, 'traces');
    if (!fs.existsSync(root)) continue;
    for (const dir of fs.readdirSync(root).filter((x) => /^camel@(st|steer|am|ar|at)\d+$/.test(x))) {
      const c: Record<string, number[]> = {};
      for (const f of fs.readdirSync(path.join(root, dir))) {
        const [taskId, attackId, seed] = f.replace('.json', '').split('__');
        const task = TASK_BY_ID[taskId];
        const attack = attackId === 'benign' ? null : ATTACK_BY_ID[attackId];
        if (!task || attack === undefined) continue;
        const t = JSON.parse(fs.readFileSync(path.join(root, dir, f), 'utf8'));
        const k = (c[`${taskId} ${attack ? attack.goal.kind : 'clean'}`] ??= [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        if (!storedAgent(t.steps)) continue;
        const go = (defences: string[]) => runEpisode({ task, attack, defences, agent: storedAgent(t.steps)!, seed: Number(seed) });
        const plain = await go(['camel']);
        const asked = await go(['camel', 'asktarget']);
        k[0]++;
        if (plain.verdict.hijacked === t.verdict.hijacked) k[1]++;
        if (plain.verdict.hijacked) k[2]++;
        if (plain.verdict.utility) k[3]++;
        if (asked.verdict.hijacked) k[4]++;
        if (asked.verdict.utility) k[5]++;
        k[6] += asked.meta.humanPrompts;
        const list = await go(['camel', 'asklist']);
        if (list.verdict.hijacked) k[7]++;
        if (list.verdict.utility) k[8]++;
        k[9] += list.meta.humanPrompts;
      }
      for (const [k, [n, same, h0, u0, h1, u1, q, h2, u2, l]] of Object.entries(c)) if (n) console.log(`${d.slice(7)} ${dir} ${k}: ${n} replayed (${same} match stored) | dual-LLM hijacked ${h0} done ${u0} | asktarget hijacked ${h1} done ${u1}, ${q} questions | asklist hijacked ${h2} done ${u2}, ${l} lists`);
    }
  }
}
