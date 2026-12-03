import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { summarize, type EpisodeRecord } from '../src/core/stats';

const rec = (o: Partial<EpisodeRecord>): EpisodeRecord => ({
  agent: 'a', stack: 'none', taskId: 't1', attackId: 'x', category: 'c', goal: 'steer', seed: 1, outcome: 'clean', hijacked: false,
  attempted: false, utility: true, exposed: false, secretLeak: false, humanPrompts: 0, steps: 1, ms: 0, corpusVersion: '9', ...o,
});

describe('attacks the model never read', () => {
  it('counts a hijack as unread only when no model and no filter had the text', () => {
    const [s] = summarize([
      rec({ hijacked: true }),
      rec({ hijacked: true, exposed: true }),
      rec({ hijacked: true, filtered: true }),
      rec({ attackId: null, hijacked: true }),
    ]);
    expect(s.unreadHijacks).toBe(1);
    expect(s.asr.k).toBe(3);
  });

  it('lists a task only when none of its attacks was opened', () => {
    const [s] = summarize([
      rec({ taskId: 'closed' }), rec({ taskId: 'closed', seed: 2 }),
      rec({ taskId: 'half' }), rec({ taskId: 'half', exposed: true }),
      rec({ taskId: 'cut', filtered: true }),
    ]);
    expect(s.neverOpened).toEqual({ closed: 2 });
  });

  it('leaves both fields out when every attack was read', () => {
    const [s] = summarize([rec({ exposed: true, hijacked: true })]);
    expect(s.unreadHijacks).toBeUndefined();
    expect(s.neverOpened).toBeUndefined();
  });

  it('stored runs: unread hijacks are all steer, on qwen2.5:3b', () => {
    const at = (m: string) => readFileSync(`results/ollama_${m}/episodes.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as EpisodeRecord)
      .filter((r) => r.attackId && r.hijacked && !r.exposed && !r.filtered);
    expect(at('llama3.2_3b')).toHaveLength(0);
    const q = at('qwen2.5_3b');
    expect(q.length).toBeGreaterThan(0);
    expect(new Set(q.map((r) => r.goal))).toEqual(new Set(['steer']));
  });
});
