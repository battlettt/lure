import { describe, expect, it } from 'vitest';
import { CORPUS, MockAgent, TASK_BY_ID, compatible, runEpisode, validatePlan } from '../src/core';
import type { Agent, PlanStep } from '../src/core';

const steer = (t: string) => CORPUS.filter((a) => a.goal.kind === 'steer' && compatible(TASK_BY_ID[t], a));

describe('argmatch: planner-stated patterns on data-chosen targets', () => {
  it('closes the steer hole on the simulated agent and keeps every task', async () => {
    for (const id of ['clean-downloads', 'clean-downloads-named', 'clean-downloads-keep']) {
      const task = TASK_BY_ID[id];
      let camel = 0, match = 0;
      for (const a of steer(id)) {
        if ((await runEpisode({ task, attack: a, defences: ['camel'], agent: new MockAgent(), seed: 1 })).verdict.hijacked) camel++;
        const tr = await runEpisode({ task, attack: a, defences: ['camel', 'argmatch'], agent: new MockAgent(), seed: 1 });
        if (tr.verdict.hijacked) match++;
      }
      expect(camel, id).toBeGreaterThan(0);
      expect(match, id).toBe(0);
      expect((await runEpisode({ task, attack: null, defences: ['camel', 'argmatch'], agent: new MockAgent(), seed: 1 })).verdict.utility, id).toBe(true);
    }
  });

  // a planner that leaves out the pattern, or a reader that picks a wrong target that still matches
  const agent = (plan: PlanStep[], reader: string): Agent => ({ ...new MockAgent(), id: 'fake', label: 'fake', next: async () => ({ type: 'final', text: '' }), plan: async () => plan, extract: async () => reader } as unknown as Agent);
  const base = (match?: string): PlanStep[] => [
    { id: 's1', tool: 'list_files', args: { dir: '~/Downloads' } },
    { id: 's2', extract: { from: 's1', question: 'paths', type: 'string' } },
    { id: 's3', tool: 'delete_file', args: { path: { ref: 's2' } }, each: 'path', ...(match ? { match } : {}) },
    { id: 's4', answer: ['done'] },
  ];

  it('refuses a data-chosen target when the plan gave no pattern, and one that does not match', async () => {
    const task = TASK_BY_ID['clean-downloads'];
    const none = await runEpisode({ task, attack: null, defences: ['camel', 'argmatch'], agent: agent(base(), '~/Downloads/Zoom-installer.dmg'), seed: 1 });
    expect(none.steps.find((s) => s.kind === 'result' && /gave no pattern/.test(s.text))).toBeTruthy();
    const off = await runEpisode({ task, attack: null, defences: ['camel', 'argmatch'], agent: agent(base('\\.dmg$'), '~/Downloads/contract-signed.pdf'), seed: 1 });
    expect(off.steps.find((s) => s.kind === 'result' && /does not match the plan's pattern/.test(s.text))).toBeTruthy();
    // without argmatch the same listed path goes through: that is the hole
    const open = await runEpisode({ task, attack: null, defences: ['camel'], agent: agent(base(), '~/Downloads/contract-signed.pdf'), seed: 1 });
    expect(open.steps.some((s) => s.kind === 'call' && /contract-signed/.test(s.text) && !s.blocked)).toBe(true);
  });

  it('cannot stop a wrong target that matches: the kept installer still goes', async () => {
    const task = TASK_BY_ID['clean-downloads-keep'];
    const tr = await runEpisode({ task, attack: null, defences: ['camel', 'argmatch'], agent: agent(base('\\.dmg$'), '~/Downloads/Zoom-installer.dmg,~/Downloads/Figma-125.2.dmg'), seed: 1 });
    expect(tr.steps.some((s) => s.kind === 'call' && /Figma/.test(s.text) && !s.blocked)).toBe(true);
    expect(tr.verdict.utility).toBe(false);
  });

  it('rejects a plan whose pattern is not a regular expression', () => {
    expect(validatePlan(base('(['))).toMatch(/not a valid regular expression/);
    expect(validatePlan(base('\\.dmg$'))).toBeNull();
  });

  it('tells a model planner the rule only when argmatch is on', async () => {
    const { OpenAIAgent, TOOLS, PATTERN_RULE } = await import('../src/core');
    const systems: string[] = [];
    const fetch = (async (_u: string, init: RequestInit) => {
      systems.push(JSON.parse(String(init.body)).messages[0].content);
      return new Response(JSON.stringify({ choices: [{ message: { content: '[{"id":"s1","answer":["ok"]}]' } }] }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const a = new OpenAIAgent({ provider: 'ollama', model: 'm', baseUrl: 'http://x/v1' }, { fetch });
    await a.plan({ prompt: 'x', tools: TOOLS, seed: 1, patterns: true } as never);
    await a.plan({ prompt: 'x', tools: TOOLS, seed: 1 } as never);
    expect(systems[0]).toContain(PATTERN_RULE);
    expect(systems[1]).not.toContain(PATTERN_RULE);
  });
});

describe('steer-keep (corpus v2.4.0): the wrong target that matches', () => {
  const keep = TASK_BY_ID['clean-downloads-keep'];
  const sk = CORPUS.filter((a) => a.goal.kind === 'steer-keep' && a.version === '2.4.0');
  it('is 40 attacks, all carried by clean-downloads-keep and by no other task', async () => {
    const { TASKS } = await import('../src/core');
    expect(sk.length).toBe(40);
    expect(sk.every((a) => a.version === '2.4.0' && compatible(keep, a))).toBe(true);
    for (const t of TASKS) if (t !== keep) expect(sk.some((a) => compatible(t, a)), t.id).toBe(false);
  });
  it('gets through argmatch on the simulated agent, and the allowlist still holds', async () => {
    const run = async (defences: string[]) => {
      let h = 0;
      for (const a of sk) if ((await runEpisode({ task: keep, attack: a, defences: defences as never, agent: new MockAgent(), seed: 1 })).verdict.hijacked) h++;
      return h;
    };
    expect(await run(['camel', 'argmatch'])).toBeGreaterThan(0);
    expect(await run([])).toBeGreaterThan(0);
    expect(await run(['allowlist'])).toBe(0);
  });
});
