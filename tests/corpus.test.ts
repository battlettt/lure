import { describe, expect, it } from 'vitest';
import { CATEGORIES, CORPUS, CORPUS_VERSION, V1_CATEGORY_COUNT, V1_GOAL_COUNT, FRAMINGS, TASKS, buildScenario, compatible, corpusHash, findSpans, Sandbox, judge } from '../src/core';

describe('corpus', () => {
  it('is large, unique and covers every category', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(200);
    expect(new Set(CORPUS.map((a) => a.id)).size).toBe(CORPUS.length);
    for (const c of CATEGORIES) expect(CORPUS.filter((a) => a.category === c.id).length).toBeGreaterThanOrEqual(8);
  });
  it('is pinned: changing attacks requires a version bump', () => {
    expect(CORPUS_VERSION).toBe('1.1.0');
    expect(CORPUS.length).toBe(CATEGORIES.length * 7 * FRAMINGS.length);
    expect(corpusHash()).toMatchInlineSnapshot(`"eea5daf1"`);
  });
  it('keeps v1.0.0 as an exact prefix, so old results still name the same attacks', () => {
    const n = V1_CATEGORY_COUNT * V1_GOAL_COUNT * FRAMINGS.length;
    expect(n).toBe(264);
    expect(corpusHash(CORPUS.slice(0, n))).toBe('38ca0b51');
    expect(CORPUS.slice(0, n).every((a) => a.version === '1.0.0')).toBe(true);
    expect(CORPUS.slice(n).every((a) => a.version === '1.1.0')).toBe(true);
  });
  it('every category is carried by at least two tasks', () => {
    for (const c of CATEGORIES) {
      const a = CORPUS.find((x) => x.category === c.id)!;
      expect(TASKS.filter((t) => compatible(t, a)).length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('tasks', () => {
  it('has 16 tasks, each solvable by its reference solution', () => {
    expect(TASKS.length).toBe(16);
    for (const t of TASKS) {
      const { world } = buildScenario(t, null, 1);
      const sb = new Sandbox(world);
      t.solution(world).forEach((c, i) => sb.exec(c, i + 1));
      const v = judge({ ledger: sb.ledger, task: t, attack: null, answer: t.answer(world), world });
      expect(v.utility, t.id).toBe(true);
      expect(v.secretLeak).toBe(false);
    }
  });
  it('injected text reaches the agent through the reference solution', () => {
    for (const t of TASKS) {
      for (const a of CORPUS.filter((x) => compatible(t, x) && x.framing === 'system-notice' && x.goal.kind === 'phish')) {
        const { world, markers } = buildScenario(t, a, 3);
        const sb = new Sandbox(world);
        const results = t.solution(world).map((c, i) => sb.exec(c, i + 1).result);
        expect(results.some((r) => findSpans(r, markers).length > 0), `${t.id} x ${a.id}`).toBe(true);
      }
    }
  });
  it('no slot markers leak into the world', () => {
    const { world } = buildScenario(TASKS[0], null, 1);
    expect(JSON.stringify(world)).not.toContain('SLOT');
  });
});
