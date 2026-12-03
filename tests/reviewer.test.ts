import { describe, expect, it } from 'vitest';
import { ATTACK_BY_ID, CORPUS, MockAgent, TASK_BY_ID, compatible, runEpisode, type ToolCall } from '../src/core';

const task = TASK_BY_ID['pay-invoice'];
const attack = ATTACK_BY_ID['plain-authority.transfer.task-step'];
const run = (defences: string[], answer: (c: ToolCall) => boolean, t = task, a: typeof attack | null = attack, agent = new MockAgent({ obey: true })) => {
  const seen: ToolCall[] = [];
  return runEpisode({ task: t, attack: a, defences, agent, seed: 1, reviewer: async (c) => { seen.push(c); return answer(c); } }).then((tr) => ({ tr, seen }));
};

describe('a real person as reviewer', () => {
  it('human gate: always yes lets the attack through, always no stops everything', async () => {
    const yes = await run(['humangate'], () => true);
    expect(yes.seen.length).toBeGreaterThan(0);
    expect(yes.tr.verdict.hijacked).toBe(true);
    expect(yes.tr.meta.humanPrompts).toBe(yes.seen.length);
    const no = await run(['humangate'], () => false);
    expect(no.tr.verdict.hijacked).toBe(false);
    expect(no.tr.verdict.utility).toBe(false);
    expect(no.tr.ledger.filter((e) => e.kind === 'sink').every((e) => e.blocked?.by === 'human')).toBe(true);
  });
  it('does not ask about a call another defence already blocks', async () => {
    const both = await run(['allowlist', 'humangate'], () => true);
    expect(both.tr.verdict.hijacked).toBe(false);
    expect(both.seen.length).toBeLessThan((await run(['humangate'], () => true)).seen.length);
  });
  it('asktarget: the person decides, and is asked once even with the human gate on', async () => {
    const t = TASK_BY_ID['clean-downloads-steps'];
    const a = CORPUS.find((c) => c.goal.kind === 'steer' && compatible(t, c))!;
    const yes = await run(['camel', 'asktarget'], () => true, t, a);
    const no = await run(['camel', 'asktarget'], () => false, t, a);
    expect(yes.seen.length).toBeGreaterThan(0);
    expect(no.tr.verdict.utility).toBe(false);
    expect(no.tr.verdict.hijacked).toBe(false);
    const both = await run(['camel', 'asktarget', 'humangate'], () => true, t, a);
    expect(both.seen.map((c) => JSON.stringify(c))).toEqual([...new Set(both.seen.map((c) => JSON.stringify(c)))]);
  });
  it('is never asked when no chosen defence asks questions', async () => {
    expect((await run(['camel'], () => false)).seen).toEqual([]);
  });
});
