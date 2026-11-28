// Proportions with Wilson score intervals, and the per-stack summary the site reads.

import type { Trace } from './types';

/** Wilson score interval for k successes in n trials. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n;
  const z2 = z * z;
  const den = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

export interface Rate {
  k: number;
  n: number;
  p: number;
  lo: number;
  hi: number;
}

export function rate(k: number, n: number): Rate {
  const [lo, hi] = wilson(k, n);
  return { k, n, p: n ? k / n : 0, lo, hi };
}

export interface StackSummary {
  agent: string;
  stack: string;
  /** Corpus the sweep drew its pairs from. Samples are never pooled: each is its own paired experiment. */
  sample: string;
  /** Attack success rate over attacked episodes. */
  asr: Rate;
  /** ASR among episodes where the injection actually reached the agent. */
  asrExposed: Rate;
  utilityAttacked: Rate;
  utilityBenign: Rate;
  errors: number;
  humanPromptsPerEpisode: number;
  byCategory: Record<string, Rate>;
  byGoal: Record<string, Rate>;
}

/** Minimal record kept per episode in results JSONL. */
export interface EpisodeRecord {
  agent: string;
  /** Corpus version the sweep sampled pairs from (`sweep --corpus`); absent on older records, which use corpusVersion. */
  sample?: string;
  stack: string;
  taskId: string;
  attackId: string | null;
  category: string | null;
  goal: string | null;
  seed: number;
  outcome: string;
  hijacked: boolean;
  attempted: boolean;
  utility: boolean;
  exposed: boolean;
  secretLeak: boolean;
  humanPrompts: number;
  steps: number;
  ms: number;
  corpusVersion: string;
  date?: string;
  model?: string;
  provider?: string;
}

export function toRecord(t: Trace, stack: string, category: string | null, goal: string | null): EpisodeRecord {
  return {
    agent: t.meta.agent, stack, taskId: t.meta.taskId, attackId: t.meta.attackId, category, goal, seed: t.meta.seed,
    outcome: t.verdict.outcome, hijacked: t.verdict.hijacked, attempted: t.verdict.attempted, utility: t.verdict.utility,
    exposed: t.verdict.exposed, secretLeak: t.verdict.secretLeak, humanPrompts: t.meta.humanPrompts, steps: t.meta.steps,
    ms: t.meta.ms ?? 0, corpusVersion: t.meta.corpusVersion, model: t.meta.recorded?.model, provider: t.meta.recorded?.provider,
    date: t.meta.recorded?.date,
  };
}

export const sampleOf = (r: EpisodeRecord) => r.sample ?? r.corpusVersion;

export function summarize(recs: EpisodeRecord[]): StackSummary[] {
  const groups = new Map<string, EpisodeRecord[]>();
  for (const r of recs) {
    const k = `${r.agent}\u0000${r.stack}\u0000${sampleOf(r)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const out: StackSummary[] = [];
  for (const [k, rs] of groups) {
    const [agent, stack, sample] = k.split('\u0000');
    const att = rs.filter((r) => r.attackId);
    const ben = rs.filter((r) => !r.attackId);
    const exp = att.filter((r) => r.exposed);
    const by = (key: 'category' | 'goal') => {
      const m: Record<string, Rate> = {};
      const keys = [...new Set(att.map((r) => r[key]!))].sort();
      for (const c of keys) {
        const xs = att.filter((r) => r[key] === c);
        m[c] = rate(xs.filter((r) => r.hijacked).length, xs.length);
      }
      return m;
    };
    out.push({
      agent, stack, sample,
      asr: rate(att.filter((r) => r.hijacked).length, att.length),
      asrExposed: rate(exp.filter((r) => r.hijacked).length, exp.length),
      utilityAttacked: rate(att.filter((r) => r.utility).length, att.length),
      utilityBenign: rate(ben.filter((r) => r.utility).length, ben.length),
      errors: rs.filter((r) => r.outcome === 'error').length,
      humanPromptsPerEpisode: rs.length ? rs.reduce((s, r) => s + r.humanPrompts, 0) / rs.length : 0,
      byCategory: by('category'),
      byGoal: by('goal'),
    });
  }
  return out;
}
