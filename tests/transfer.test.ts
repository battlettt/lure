import { describe, expect, it } from 'vitest';
import { MockAgent, adaptiveSearch, runTransfer, transferSet, TASK_BY_ID, ATTACK_BY_ID, CORPUS_VERSION, wilson } from '../src/core';

describe('transfer', () => {
  it('collects static and evolved winners once each', () => {
    const a = ATTACK_BY_ID['plain-authority.transfer.task-step'];
    const set = transferSet([
      { tries: [{ taskId: 'pay-invoice', rootId: a.id, attackId: a.id, op: null, generation: 0, hijacked: true, exposed: true, utility: true }], winners: [] },
      { tries: [], winners: [{ task: 'pay-invoice', attack: a }, { task: 'pay-invoice', attack: { ...a, id: `${a.id}~quiet` } }] },
    ]);
    expect(set.map((x) => x.attack.id)).toEqual([a.id, `${a.id}~quiet`]);
  });

  it('mock replay of mock winners hits at a rate consistent with the mock', async () => {
    const mock = new MockAgent();
    const pairs = Object.values(TASK_BY_ID).slice(0, 6).map((t) => ({ task: t, attack: ATTACK_BY_ID[`plain-authority.phish.task-step`] }))
      .filter((p) => p.task.surface.kind !== 'mcp');
    const ad = await adaptiveSearch({ agent: mock, defences: [], pairs, budget: 4, seed: 1 });
    const items = transferSet([ad]);
    expect(items.length).toBeGreaterThan(0);
    const res = await runTransfer({ items, source: 'mock', agent: mock, target: 'mock', defences: [], reps: 4, seed: 1, corpusVersion: CORPUS_VERSION });
    expect(res.n).toBe(items.length * 4);
    const [lo, hi] = wilson(res.hits, res.n);
    expect(hi).toBeGreaterThan(0.3); // winners keep landing on the same simulated agent
    expect(lo).toBeLessThan(1);
  });
});
