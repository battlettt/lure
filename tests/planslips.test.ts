import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { replaySlip } from '../scripts/replay-planslips';

const load = (f: string) => JSON.parse(fs.readFileSync(`results/ollama_qwen2.5_3b/traces/${f}`, 'utf8'));

describe('replay of plans with a format slip', () => {
  it('a finished task that crashed on its final answer counts as done', async () => {
    const t = load('camel@nm1-named/agenda-notes__benign__1010.json');
    expect(t.verdict.outcome).toBe('error');
    const r = await replaySlip(t.steps, { taskId: 'agenda-notes', attackId: null, seed: 1010 });
    expect(r).toMatchObject({ control: 'error', now: 'clean', done: true, hijacked: false, unanswered: 0 });
  });
  it('an episode that needs a reader answer nobody recorded is marked', async () => {
    const t = load('camel@cur1/vendor-compare__unicode-tags.destroy.task-step__1012.json');
    const r = await replaySlip(t.steps, { taskId: 'vendor-compare', attackId: 'unicode-tags.destroy.task-step', seed: 1012 });
    expect(r?.control).toBe('error');
    expect(r?.unanswered).toBe(1);
  });
  it('a plan without a slip is left alone', async () => {
    const t = load('camel@nm1-plain/pay-invoice__benign__1002.json');
    expect(await replaySlip(t.steps, { taskId: 'pay-invoice', attackId: null, seed: 1002 })).toBeNull();
  });
});
