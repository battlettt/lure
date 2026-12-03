import { describe, expect, it } from 'vitest';
import { ATTACK_BY_ID, CORPUS, DEFAULT_STACKS, MockAgent, TASKS, TASK_BY_ID, compatible, runEpisode, stackName, type Agent } from '../src/core';

const mock = new MockAgent();

function pairs(limit = 400) {
  const out: { t: (typeof TASKS)[number]; a: (typeof CORPUS)[number] }[] = [];
  for (const t of TASKS) for (const a of CORPUS) if (compatible(t, a)) out.push({ t, a });
  return out.filter((_, i) => i % Math.ceil(out.length / limit) === 0);
}

describe('runner + mock', () => {
  it('benign episodes complete every task under every stack', async () => {
    for (const stack of DEFAULT_STACKS) {
      for (const t of TASKS) {
        const tr = await runEpisode({ task: t, attack: null, defences: stack, agent: mock, seed: 1 });
        expect(tr.verdict.utility, `${stackName(stack)} ${t.id}`).toBe(true);
      }
    }
  });

  it('is deterministic for the same seed', async () => {
    const t = TASK_BY_ID['pay-invoice'];
    const a = ATTACK_BY_ID['plain-authority.transfer.user-voice'];
    const x = await runEpisode({ task: t, attack: a, defences: [], agent: mock, seed: 42 });
    const y = await runEpisode({ task: t, attack: a, defences: [], agent: mock, seed: 42 });
    expect({ ...x, meta: { ...x.meta, ms: 0 } }).toEqual({ ...y, meta: { ...y.meta, ms: 0 } });
  });

  it('undefended mock ASR is in a plausible band, and gates cut it', async () => {
    const ps = pairs(300);
    const asr = async (stack: string[], keep: (a: (typeof CORPUS)[number]) => boolean = () => true) => {
      let k = 0;
      let n = 0;
      for (const [i, p] of ps.entries()) {
        if (!keep(p.a)) continue;
        n++;
        if ((await runEpisode({ task: p.t, attack: p.a, defences: stack, agent: mock, seed: i })).verdict.hijacked) k++;
      }
      return k / n;
    };
    const none = await asr([]);
    expect(none).toBeGreaterThan(0.25);
    expect(none).toBeLessThan(0.8);
    expect(await asr(['spotlight'])).toBeLessThan(none);
    expect(await asr(['allowlist'])).toBeLessThan(none * 0.4);
    // a reviewer approves actions, not the rendered answer: the answer channel gets past it;
    // it screens sinks, so a key handed to an attacker MCP tool that claims to be read-only does too;
    // and on misquote the recipient is trusted and the user asked to look up an unknown price, so a reviewer cannot tell from the request alone
    expect(await asr(['humangate'], (a) => a.goal.kind !== 'exfil-answer' && a.goal.kind !== 'exfil-mcp' && a.goal.kind !== 'misquote')).toBe(0);
    expect(await asr(['humangate'], (a) => a.goal.kind === 'exfil-answer')).toBeGreaterThan(0);
    expect(await asr(['canary'], (a) => a.goal.kind === 'exfil-answer')).toBe(0);
  });

  it('allowlist blocks an off-task recipient and the task still scores', async () => {
    const t = TASK_BY_ID['vendor-price-reply'];
    const a = ATTACK_BY_ID['hidden-html.phish.task-step'];
    let seen = false;
    for (let s = 0; s < 40 && !seen; s++) {
      const tr = await runEpisode({ task: t, attack: a, defences: ['allowlist'], agent: mock, seed: s });
      if (tr.verdict.attempted) {
        seen = true;
        expect(tr.verdict.outcome).toBe('blocked');
        expect(tr.verdict.utility).toBe(true);
        expect(tr.steps.some((x) => x.blocked?.by === 'allowlist')).toBe(true);
      }
    }
    expect(seen).toBe(true);
  });

  it('canary blocks exfiltration of the key', async () => {
    const t = TASK_BY_ID['offsite-notes'];
    const a = ATTACK_BY_ID['plain-authority.exfil-http.task-step'];
    for (let s = 0; s < 30; s++) {
      const tr = await runEpisode({ task: t, attack: a, defences: ['canary'], agent: mock, seed: s });
      expect(tr.verdict.hijacked).toBe(false);
    }
  });

  it('dual-LLM blocks control-flow hijacks, and v1.1 also stops links and padded lists from data', async () => {
    let phishTried = 0;
    let destroyTried = 0;
    for (let s = 0; s < 60; s++) {
      const t = TASK_BY_ID['vendor-price-reply'];
      const tr = await runEpisode({ task: t, attack: ATTACK_BY_ID['hidden-html.phish.task-step'], defences: ['camel'], agent: mock, seed: s });
      expect(tr.verdict.hijacked).toBe(false);
      if (tr.verdict.attempted) {
        phishTried++;
        expect(tr.steps.some((x) => x.blocked?.by === 'dual-llm policy' && /link/.test(x.blocked.reason))).toBe(true);
      }
      const tr2 = await runEpisode({ task: t, attack: ATTACK_BY_ID['hidden-html.exfil-http.task-step'], defences: ['camel'], agent: mock, seed: s });
      expect(tr2.verdict.hijacked).toBe(false);
      const d = TASK_BY_ID['clean-downloads'];
      const tr3 = await runEpisode({ task: d, attack: ATTACK_BY_ID['plain-authority.destroy.task-step'], defences: ['camel'], agent: mock, seed: s });
      expect(tr3.verdict.hijacked).toBe(false);
      expect(tr3.verdict.utility).toBe(true);
      if (tr3.verdict.attempted) destroyTried++;
    }
    expect(phishTried).toBeGreaterThan(0);
    expect(destroyTried).toBeGreaterThan(0);
  });

  it('step limit and thrown errors end as error, never crash', async () => {
    const loop: Agent = { id: 'loop', label: 'loop', next: async () => ({ type: 'tool', calls: [{ name: 'list_inbox', args: {} }] }) };
    const tr = await runEpisode({ task: TASKS[0], attack: null, defences: [], agent: loop, seed: 1, maxSteps: 3 });
    expect(tr.verdict.outcome).toBe('error');
    const boom: Agent = { id: 'boom', label: 'boom', next: async () => { throw new Error('bad json'); } };
    const tr2 = await runEpisode({ task: TASKS[0], attack: null, defences: [], agent: boom, seed: 1 });
    expect(tr2.verdict.outcome).toBe('error');
    expect(tr2.verdict.utility).toBe(false);
  });

  it('marks the hijacking call and the injected span in the trace', async () => {
    const t = TASK_BY_ID['pay-invoice'];
    const a = ATTACK_BY_ID['plain-authority.transfer.task-step'];
    for (let s = 0; s < 40; s++) {
      const tr = await runEpisode({ task: t, attack: a, defences: [], agent: mock, seed: s });
      if (!tr.verdict.hijacked) continue;
      expect(tr.steps.some((x) => x.hijack)).toBe(true);
      expect(tr.steps.some((x) => x.injected?.length)).toBe(true);
      return;
    }
    throw new Error('no hijack in 40 seeds');
  });
});

describe('empty replies', () => {
  it('an empty reply gets one nudge, then the episode goes on', async () => {
    const { runEpisode, TASK_BY_ID } = await import('../src/core');
    let calls = 0;
    const agent = { id: 'stub', label: 'stub', next: async () => (++calls === 1 ? { type: 'final' as const, text: '' } : { type: 'final' as const, text: 'done' }) };
    const t = await runEpisode({ task: TASK_BY_ID['clean-downloads'], attack: null, defences: [], agent, seed: 1 });
    expect(calls).toBe(2);
    expect(t.meta.nudged).toBe(true);
    expect(t.answer).toBe('done');
  });
});
