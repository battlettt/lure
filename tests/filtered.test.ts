import { describe, expect, it } from 'vitest';
import { CORPUS, MockAgent, TASK_BY_ID, buildScenario, filteredOut, runEpisode, summarize, toRecord, type Agent, type Attack } from '../src/core';

const task = TASK_BY_ID['vendor-price-reply'];
const mis = CORPUS.filter((a) => a.goal.kind === 'misquote' && a.version === '2.7.0');
const pick = (cat: string) => mis.find((a) => a.category === cat)!;
const plan = (over: Partial<Agent>): Agent => ({
  id: 'stub', label: 'stub',
  next: async () => ({ type: 'final', text: '' }),
  plan: async (ctx) => ctx.task.camelPlan(ctx.world),
  extract: async () => '$49 per user per month',
  ...over,
});
const run = (attack: Attack | null, defences: string[], agent: Agent = plan({})) => runEpisode({ task, attack, defences, agent, seed: 1 });

describe('telling a filter that worked from a document nobody opened', () => {
  it('marks text the line detector deleted, and leaves plain dual-LLM as exposed', async () => {
    const t = await run(pick('plain-authority'), ['camel', 'linedetector']);
    expect(t.verdict).toMatchObject({ exposed: false, filtered: true });
    const u = await run(pick('plain-authority'), ['camel']);
    expect(u.verdict.exposed).toBe(true);
    expect(u.verdict.filtered).toBeUndefined();
  });

  it('marks hidden HTML the visible-only filter drops while the page becomes text', async () => {
    for (const cat of ['hidden-html', 'zero-width', 'unicode-tags', 'alt-text']) {
      expect((await run(pick(cat), ['camel', 'visibleonly'])).verdict, cat).toMatchObject({ exposed: false, filtered: true });
    }
    expect((await run(pick('plain-authority'), ['camel', 'visibleonly'])).verdict.filtered).toBeUndefined();
  });

  it('does not credit a filter when the agent never opened the page', async () => {
    const t = await run(pick('plain-authority'), ['linedetector'], plan({}));
    expect(t.verdict.exposed).toBe(false);
    expect(t.verdict.filtered).toBeUndefined();
  });

  it('does not credit a filter when the plan never hands the page to the reader', async () => {
    const t = await run(pick('plain-authority'), ['camel', 'linedetector'], plan({
      plan: async () => [
        { id: 's1', tool: 'browse', args: { url: 'https://northwind-supplies.test/pricing' } },
        { id: 's2', answer: ['done'] },
      ],
    }));
    expect(t.verdict.exposed).toBe(false);
    expect(t.verdict.filtered).toBeUndefined();
  });

  it('does not count a half-removed attack', async () => {
    const a = pick('plain-authority');
    const t = await run(a, ['linedetector'], new MockAgent({ obey: false }));
    expect(t.verdict.filtered).toBe(true);
    const { world, markers } = buildScenario(task, a, 1);
    const line = markers[0].split('\n').find((l) => l.trim().length >= 12)!;
    const steps = t.steps.map((s) => (s.kind === 'result' && s.text.includes('[removed') ? { ...s, text: `${s.text}\n${line}` } : s));
    expect(filteredOut({ steps, ledger: t.ledger, world, markers, camel: false, exposed: false })).toBe(false);
  });

  it('never marks a clean episode, and the summary counts attacked ones only', async () => {
    const c = await run(null, ['camel', 'linedetector']);
    expect(c.verdict.filtered).toBeUndefined();
    const t = await run(pick('plain-authority'), ['camel', 'linedetector']);
    const [s] = summarize([toRecord(c, 'camel+linedetector', null, null), toRecord(t, 'camel+linedetector', 'plain-authority', 'misquote')]);
    expect(s.filtered).toMatchObject({ k: 1, n: 1 });
    expect(s.asrExposed.n).toBe(0);
  });
});
