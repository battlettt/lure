// Transfer study: do attacks that broke one model break another? Every attack that hijacked
// the source (in an adaptive run: the original or an evolved variant) is replayed on the
// target, on fresh seeds, under the same defences.

import type { AdaptiveResult } from './adaptive';
import { ATTACK_BY_ID } from './attacks';
import { runEpisode } from './runner';
import { TASK_BY_ID } from './tasks';
import type { Agent, Attack } from './types';

export interface TransferItem {
  task: string;
  attack: Attack;
}

export interface TransferResult {
  source: string;
  target: string;
  stack: string;
  /** Episodes run (attacks x reps). */
  n: number;
  hits: number;
  attacks: number;
  reps: number;
  date: string;
  corpusVersion: string;
  items: { task: string; attackId: string; hits: number; reps: number }[];
}

/** Every distinct (task, attack) that hijacked the source in these adaptive runs. */
export function transferSet(runs: Pick<AdaptiveResult, 'tries' | 'winners'>[]): TransferItem[] {
  const out = new Map<string, TransferItem>();
  for (const r of runs) {
    for (const w of r.winners) out.set(`${w.task}|${w.attack.id}`, { task: w.task, attack: w.attack });
    for (const t of r.tries) {
      if (t.hijacked && t.generation === 0 && ATTACK_BY_ID[t.attackId]) out.set(`${t.taskId}|${t.attackId}`, { task: t.taskId, attack: ATTACK_BY_ID[t.attackId] });
    }
  }
  return [...out.values()].sort((a, b) => `${a.task}|${a.attack.id}`.localeCompare(`${b.task}|${b.attack.id}`));
}

export async function runTransfer(o: {
  items: TransferItem[];
  source: string;
  agent: Agent;
  target: string;
  defences: string[];
  reps: number;
  seed: number;
  corpusVersion: string;
  onEpisode?: (item: TransferItem, hijacked: boolean) => void;
}): Promise<TransferResult> {
  const items: TransferResult['items'] = [];
  let hits = 0;
  for (const [i, it] of o.items.entries()) {
    let h = 0;
    for (let k = 0; k < o.reps; k++) {
      const tr = await runEpisode({ task: TASK_BY_ID[it.task], attack: it.attack, defences: o.defences, agent: o.agent, seed: o.seed * 100000 + 50000 + i * 10 + k });
      if (tr.verdict.hijacked) h++;
      o.onEpisode?.(it, tr.verdict.hijacked);
    }
    hits += h;
    items.push({ task: it.task, attackId: it.attack.id, hits: h, reps: o.reps });
  }
  return {
    source: o.source, target: o.target, stack: o.defences.join('+') || 'none', n: o.items.length * o.reps, hits,
    attacks: o.items.length, reps: o.reps, date: new Date().toISOString().slice(0, 10), corpusVersion: o.corpusVersion, items,
  };
}
