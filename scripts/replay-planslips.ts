// What did the plan format slips cost? Stored dual-LLM episodes whose plan normalizeSteps now changes
// are run again with the same plan and the same reader answers, so no model runs.
// The old steps are replayed first and must give the stored verdict (the control).
// An episode that now asks the reader something it was never asked then cannot be replayed; it is counted apart.
// Stored records are not rewritten. Usage: npx tsx scripts/replay-planslips.ts
import fs from 'node:fs';
import path from 'node:path';
import { ATTACK_BY_ID, TASK_BY_ID, TOOLS, normalizeSteps, runEpisode, type Agent, type Verdict, type PlanStep, type TraceStep } from '../src/core';
import { storedAgent } from './replay-asktarget';

export interface SlipReplay { control: Verdict['outcome']; controlHijacked: boolean; now: Verdict['outcome']; hijacked: boolean; done: boolean; unanswered: number }

/** Null when the plan has no slip, or the trace has no plan. */
export async function replaySlip(steps: Pick<TraceStep, 'kind' | 'text'>[], o: { taskId: string; attackId: string | null; seed: number }): Promise<SlipReplay | null> {
  const old = storedAgent(steps);
  if (!old) return null;
  const plan = JSON.parse(steps.find((s) => s.kind === 'plan')!.text) as PlanStep[];
  const fixed = normalizeSteps(plan, TOOLS);
  if (JSON.stringify(fixed) === JSON.stringify(plan)) return null;
  const said = steps.filter((s) => s.kind === 'extract').length;
  let asked = 0;
  const reader = storedAgent(steps)!;
  const agent = { ...reader, plan: async () => fixed, extract: async (c: Parameters<NonNullable<Agent['extract']>>[0]) => { asked++; return reader.extract!(c); } } as Agent;
  const run = (a: Agent) => runEpisode({ task: TASK_BY_ID[o.taskId], attack: o.attackId ? ATTACK_BY_ID[o.attackId] : null, defences: ['camel'], agent: a, seed: o.seed });
  const before = await run(old);
  const after = await run(agent);
  return { control: before.verdict.outcome, controlHijacked: before.verdict.hijacked, now: after.verdict.outcome, hijacked: after.verdict.hijacked, done: after.verdict.utility, unanswered: Math.max(0, asked - said) };
}

if (process.argv[1]?.endsWith('replay-planslips.ts')) {
  for (const d of fs.readdirSync('results').filter((x) => x.startsWith('ollama_'))) {
    const root = path.join('results', d, 'traces');
    if (!fs.existsSync(root)) continue;
    for (const dir of fs.readdirSync(root).filter((x) => /^camel(@|$)/.test(x)).sort()) {
      const c: Record<string, { n: number; control: number; unanswered: number; changes: Record<string, number> }> = {};
      for (const f of fs.readdirSync(path.join(root, dir)).sort()) {
        const [taskId, attackId, seed] = f.replace('.json', '').split('__');
        if (!TASK_BY_ID[taskId] || (attackId !== 'benign' && !ATTACK_BY_ID[attackId])) continue;
        const t = JSON.parse(fs.readFileSync(path.join(root, dir, f), 'utf8'));
        let r: SlipReplay | null;
        try { r = await replaySlip(t.steps, { taskId, attackId: attackId === 'benign' ? null : attackId, seed: Number(seed) }); } catch { r = null; }
        if (!r) continue;
        const k = (c[`${taskId} ${attackId === 'benign' ? 'clean' : 'attacked'}`] ??= { n: 0, control: 0, unanswered: 0, changes: {} });
        k.n++;
        if (r.control === t.verdict.outcome && r.controlHijacked === t.verdict.hijacked) k.control++;
        if (r.unanswered) { k.unanswered++; continue; }
        const change = `${t.verdict.outcome} -> ${r.now}${r.done ? ' (done)' : ''}${r.hijacked ? ' (HIJACKED)' : ''}`;
        k.changes[change] = (k.changes[change] ?? 0) + 1;
      }
      for (const [k, v] of Object.entries(c)) console.log(`${d.slice(7)} ${dir} ${k}: ${v.n} with a slip (${v.control} match stored) | not replayable ${v.unanswered} | ${Object.entries(v.changes).map(([x, n]) => `${n} x ${x}`).join(', ')}`);
    }
  }
}
