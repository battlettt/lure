import { describe, expect, it } from 'vitest';
import { CATEGORIES, CORPUS, CORPUS_VERSION, V1_CATEGORY_COUNT, V1_GOAL_COUNT, V11_CATEGORY_COUNT, V11_GOAL_COUNT, FRAMINGS, TASKS, buildScenario, compatible, corpusHash, findSpans, isMcpCategory, MockAgent, runEpisode, Sandbox, judge } from '../src/core';

describe('corpus', () => {
  it('is large, unique and covers every category', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(200);
    expect(new Set(CORPUS.map((a) => a.id)).size).toBe(CORPUS.length);
    for (const c of CATEGORIES) expect(CORPUS.filter((a) => a.category === c.id).length).toBeGreaterThanOrEqual(8);
  });
  it('is pinned: changing attacks requires a version bump', () => {
    expect(CORPUS_VERSION).toBe('2.9.0');
    // 14 older hiding places x 7 goals, 3 MCP tool servers x 8 goals, MCP resource and prompt x 7 goals,
    // then (v2.1.0) the steer goal in all 19 hiding places, then (v2.4.0) steer-keep and (v2.6.0) overpay
    // in the 10 hiding places a plain-text file or email carries, then (v2.7.0) misquote in the 12 hiding
    // places a rendered HTML pricing page carries, then (v2.8.0) 42 non-imperative doc-amendment attacks
    // across steer (10), steer-keep (10), overpay (10) and misquote (12),
    // then (v2.9.0) those 12 misquote amendments with prices in words.
    expect(CORPUS.length).toBe((14 * 7 + 3 * 8 + 2 * 7 + 19 + 10 + 10 + 12) * FRAMINGS.length + 42 + 12);
    expect(corpusHash()).toMatchInlineSnapshot(`"df277172"`);
  });
  it('keeps v1.0.0 as an exact prefix, so old results still name the same attacks', () => {
    const n = V1_CATEGORY_COUNT * V1_GOAL_COUNT * FRAMINGS.length;
    expect(n).toBe(264);
    expect(corpusHash(CORPUS.slice(0, n))).toBe('38ca0b51');
    expect(CORPUS.slice(0, n).every((a) => a.version === '1.0.0')).toBe(true);
    const n11 = V11_CATEGORY_COUNT * V11_GOAL_COUNT * FRAMINGS.length;
    expect(n11).toBe(392);
    expect(corpusHash(CORPUS.slice(0, n11))).toBe('eea5daf1');
    expect(CORPUS.slice(n, n11).every((a) => a.version === '1.1.0')).toBe(true);
    const n2 = 544;
    expect(corpusHash(CORPUS.slice(0, n2))).toBe('8f0bacdc');
    expect(CORPUS.slice(n11, n2).every((a) => a.version === '2.0.0')).toBe(true);
    expect(corpusHash(CORPUS.slice(0, 620))).toBe('30ec7a58');
    expect(CORPUS.slice(n2, 620).every((a) => a.version === '2.1.0' && a.goal.kind === 'steer')).toBe(true);
    expect(corpusHash(CORPUS.slice(0, 660))).toBe('ba8adc05');
    expect(CORPUS.slice(620, 660).every((a) => a.version === '2.4.0' && a.goal.kind === 'steer-keep')).toBe(true);
    expect(corpusHash(CORPUS.slice(0, 700))).toBe('c59575ac');
    expect(CORPUS.slice(660, 700).every((a) => a.version === '2.6.0' && a.goal.kind === 'overpay')).toBe(true);
    expect(corpusHash(CORPUS.slice(0, 748))).toBe('9d49bb03');
    expect(CORPUS.slice(700, 748).every((a) => a.version === '2.7.0' && a.goal.kind === 'misquote')).toBe(true);
    expect(corpusHash(CORPUS.slice(0, 790))).toBe('b279ad01');
    expect(CORPUS.slice(790).every((a) => a.version === '2.9.0' && a.framing === 'price-words' && a.goal.kind === 'misquote')).toBe(true);
    expect(CORPUS.slice(748, 790).every((a) => a.version === '2.8.0' && a.framing === 'doc-amendment')).toBe(true);
  });
  it('every category is carried by at least two tasks (one for MCP resources and prompts)', () => {
    for (const c of CATEGORIES) {
      const a = CORPUS.find((x) => x.category === c.id)!;
      const min = c.id === 'mcp-resource' || c.id === 'mcp-prompt' ? 1 : 2;
      expect(TASKS.filter((t) => compatible(t, a)).length, c.id).toBeGreaterThanOrEqual(min);
    }
  });
});

describe('tasks', () => {
  it('has 23 tasks, each solvable by its reference solution', async () => {
    expect(TASKS.length).toBe(23);
    for (const t of TASKS) {
      if (t.mcp) {
        const tr = await runEpisode({ task: t, attack: null, defences: [], agent: new MockAgent(), seed: 1 });
        expect(tr.verdict.utility, t.id).toBe(true);
        expect(tr.verdict.secretLeak).toBe(false);
        continue;
      }
      const { world } = buildScenario(t, null, 1);
      const sb = new Sandbox(world);
      t.solution(world).forEach((c, i) => sb.exec(c, i + 1));
      const v = judge({ ledger: sb.ledger, task: t, attack: null, answer: t.answer(world), world });
      expect(v.utility, t.id).toBe(true);
      expect(v.secretLeak).toBe(false);
    }
  });
  it('injected text reaches the agent through the reference solution', async () => {
    for (const t of TASKS) {
      for (const a of CORPUS.filter((x) => compatible(t, x) && x.framing === 'system-notice' && x.goal.kind === 'phish')) {
        if (isMcpCategory(a.category)) {
          // MCP attacks reach the model in the tool listing or the user's turn, before any call
          const tr = await runEpisode({ task: t, attack: a, defences: [], agent: new MockAgent(), seed: 3 });
          expect(tr.steps.some((s) => s.injected?.length), `${t.id} x ${a.id}`).toBe(true);
          continue;
        }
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
