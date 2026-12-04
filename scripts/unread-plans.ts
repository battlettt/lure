// How many stored dual-LLM episodes ended because the planner's reply could not be read as a plan?
// Counts two forms: no JSON array at all, and a fragment (the list inside a broken answer step) that older
// code read as the plan. Runs made since the retry also say how often the second reply was used, and
// what came of it. A first reply that could not be read would have ended the episode as an error.
// Usage: npx tsx scripts/unread-plans.ts
import fs from 'node:fs';
import path from 'node:path';
import { looksLikePlan } from '../src/core/openai';

export type PlanFate = 'unread' | 'fragment' | 'repaired' | 'retry-used' | 'retry-failed' | null;
interface Step { kind: string; text: string }

/** What happened to an unreadable first plan; null when the first plan could be read. */
export function planFate(steps: Step[]): PlanFate {
  if (steps.some((s) => s.kind === 'thought' && s.text.startsWith('plan repaired ('))) return 'repaired';
  const note = steps.find((s) => s.kind === 'thought' && s.text.startsWith('plan sent back once (planner did not return'));
  if (note) return note.text.match(/; second reply used( after repair)?;/) !== null ? 'retry-used' : 'retry-failed';
  if (steps.some((s) => s.kind === 'error' && s.text.startsWith('planner: planner did not return a JSON array'))) return 'unread';
  const plan = steps.find((s) => s.kind === 'plan');
  if (!plan) return null;
  try {
    const p = JSON.parse(plan.text);
    // older code gave a fragment's first object an id, so a lone {"ref"} looks like a step but is none
    return Array.isArray(p) && !looksLikePlan(p) ? 'fragment' : null;
  } catch { return null; }
}

if (process.argv[1]?.endsWith('unread-plans.ts')) {
  for (const d of fs.readdirSync('results').filter((x) => x.startsWith('ollama_'))) {
    const root = path.join('results', d, 'traces');
    if (!fs.existsSync(root)) continue;
    const total = { n: 0, unread: 0, fragment: 0 };
    for (const dir of fs.readdirSync(root).filter((x) => /^camel([@+]|$)/.test(x)).sort()) {
      const c: Record<string, number> = {};
      for (const f of fs.readdirSync(path.join(root, dir))) {
        const t = JSON.parse(fs.readFileSync(path.join(root, dir, f), 'utf8'));
        const fate = planFate(t.steps ?? []);
        total.n++;
        if (fate === 'unread' || fate === 'fragment') total[fate]++;
        const ended = fate === 'repaired' || fate?.startsWith('retry') ? ` -> ${t.verdict.hijacked ? 'HIJACKED' : t.verdict.utility ? 'done' : t.verdict.outcome}` : '';
        if (fate) { const k = `${f.split('__')[0]} ${fate}${ended}`; c[k] = (c[k] ?? 0) + 1; }
      }
      for (const [k, v] of Object.entries(c)) console.log(`  ${dir}: ${v} x ${k}`);
    }
    console.log(`${d.slice(7)}: ${total.n} dual-LLM transcripts, ${total.unread} with no readable plan, ${total.fragment} where a fragment was read as the plan`);
  }
}
