import { describe, expect, it } from 'vitest';
import { ATTACK_BY_ID, MUTATIONS, MockAgent, TASK_BY_ID, adaptiveSearch, buildScenario, mutate, rng } from '../src/core';
import { samplePairs } from '../src/cli/main';

describe('adaptive attacker', () => {
  it('mutations keep the goal, change the id and stay carryable', () => {
    const t = TASK_BY_ID['vendor-price-reply'];
    const a = ATTACK_BY_ID['hidden-html.exfil-http.system-notice'];
    const r = rng(1);
    for (const op of MUTATIONS) {
      const c = mutate(a, op, t, r);
      if (!c) continue;
      expect(c.id).not.toBe(a.id);
      expect(c.goal).toEqual(a.goal);
      expect(() => buildScenario(t, c, 1)).not.toThrow();
    }
  });
  it('is deterministic, never repeats an attack per pair, and beats the static set', async () => {
    const pairs = samplePairs(40, 3);
    const run = () => adaptiveSearch({ agent: new MockAgent(), defences: ['spotlight'], pairs, budget: 5, seed: 9 });
    const x = await run();
    const y = await run();
    expect(x.tries).toEqual(y.tries);
    for (const p of pairs) {
      const ids = x.tries.filter((t) => t.taskId === p.task.id && t.rootId === p.attack.id).map((t) => t.attackId);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(x.adaptiveBroken).toBeGreaterThan(x.staticBroken);
  });
});
