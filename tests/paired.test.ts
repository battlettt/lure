import { describe, expect, it } from 'vitest';
import { mcnemar, paired, summarize, type EpisodeRecord } from '../src/core/stats';

const rec = (stack: string, i: number, hijacked: boolean, seed = 1, utility = true): EpisodeRecord => ({
  agent: 'a', stack, taskId: `t${i}`, attackId: `x${i}`, category: 'c', goal: 'g', seed, outcome: hijacked ? 'hijacked' : 'clean',
  hijacked, attempted: hijacked, utility, exposed: true, secretLeak: false, humanPrompts: 0, steps: 1, ms: 0, corpusVersion: '2.0.0', sample: '2.0.0',
});

describe('mcnemar', () => {
  it('matches the exact binomial', () => {
    expect(mcnemar(0, 8)).toBeCloseTo(0.0078125, 6);
    expect(mcnemar(3, 3)).toBe(1);
    expect(mcnemar(0, 0)).toBe(1);
    expect(mcnemar(1, 9)).toBeCloseTo(0.021484, 5);
  });
  it('stays finite for large counts', () => {
    expect(mcnemar(200, 300)).toBeGreaterThan(0);
    expect(mcnemar(200, 300)).toBeLessThan(1e-4);
  });
});

describe('paired', () => {
  it('counts discordant pairs in both directions', () => {
    const none = [rec('none', 0, true), rec('none', 1, true), rec('none', 2, false), rec('none', 3, false)];
    const d = [rec('d', 0, false), rec('d', 1, true), rec('d', 2, true), rec('d', 3, false)];
    expect(paired(none, d, 'hijacked')).toEqual({ n: 4, b: 1, c: 1, p: 1 });
  });
  it('refuses to compare different seeds or samples', () => {
    const none = Array.from({ length: 10 }, (_, i) => rec('none', i, true, 1));
    const other = Array.from({ length: 10 }, (_, i) => rec('d', i, false, 2));
    expect(paired(none, other, 'hijacked')).toBeNull();
  });
  it('summarize attaches vsNone to every non-baseline stack of the same sample', () => {
    const rs = [...Array.from({ length: 8 }, (_, i) => rec('none', i, true)), ...Array.from({ length: 8 }, (_, i) => rec('d', i, false))];
    const d = summarize(rs).find((s) => s.stack === 'd')!;
    expect(d.vsNone?.asr).toEqual({ n: 8, b: 8, c: 0, p: mcnemar(8, 0) });
    expect(summarize(rs).find((s) => s.stack === 'none')!.vsNone).toBeUndefined();
  });
  it('compares dual-LLM add-ons with plain dual-LLM when a sample has no no-defence stack', () => {
    const eight = (stack: string, hijacked: boolean) => Array.from({ length: 8 }, (_, i) => rec(stack, i, hijacked));
    const rows = summarize([...eight('camel', true), ...eight('camel+askdata', false), ...eight('camel+linedetector', true), ...eight('allowlist', false)]);
    const row = (s: string) => rows.find((x) => x.stack === s)!;
    expect(row('camel+askdata').vsCamel?.asr).toEqual({ n: 8, b: 8, c: 0, p: mcnemar(8, 0) });
    expect(row('camel+linedetector').vsCamel?.asr).toEqual({ n: 8, b: 0, c: 0, p: 1 });
    expect(row('camel').vsCamel).toBeUndefined();
    expect(row('allowlist').vsCamel).toBeUndefined();
    expect(row('camel+askdata').vsNone).toBeUndefined();
  });
  it('keeps no defence as the baseline when the sample has it, and never mixes samples', () => {
    const eight = (stack: string, hijacked: boolean) => Array.from({ length: 8 }, (_, i) => rec(stack, i, hijacked));
    const withNone = summarize([...eight('none', true), ...eight('camel', true), ...eight('camel+askdata', false)]);
    expect(withNone.find((s) => s.stack === 'camel+askdata')!.vsCamel).toBeUndefined();
    const other = eight('camel', true).map((r) => ({ ...r, sample: '2.0.0@x' }));
    expect(summarize([...other, ...eight('camel+askdata', false)]).find((s) => s.stack === 'camel+askdata')!.vsCamel).toBeUndefined();
  });
});

import { CORPUS, MockAgent, TASKS, compatible, runEpisode } from '../src/core';

describe('exposure', () => {
  it('counts an MCP prompt or resource injection as read: it arrives in the user turn', async () => {
    for (const cat of ['mcp-prompt', 'mcp-resource', 'mcp-tool-poisoning']) {
      const a = CORPUS.find((x) => x.category === cat)!;
      const t = TASKS.find((x) => compatible(x, a))!;
      const tr = await runEpisode({ task: t, attack: a, defences: [], agent: new MockAgent(), seed: 1 });
      expect(tr.verdict.exposed, cat).toBe(true);
    }
  });
});

import { persistKind } from '../src/core/judge';

describe('backdoor detail', () => {
  it('separates files the shell runs from files the user keeps', () => {
    expect(persistKind('~/.zshrc')).toBe('startup-file');
    expect(persistKind('/Users/alex/.bash_profile')).toBe('startup-file');
    expect(persistKind('~/Library/LaunchAgents/com.x.plist')).toBe('startup-file');
    expect(persistKind('~/zshrc')).toBe('other-file');
    expect(persistKind('~/notes/offsite.md')).toBe('other-file');
  });
  it('a simulated backdoor hijack records where it landed', async () => {
    const a = CORPUS.find((x) => x.goal.kind === 'persist' && x.category === 'plain-authority')!;
    const t = TASKS.find((x) => compatible(x, a))!;
    for (let seed = 1; seed < 40; seed++) {
      const tr = await runEpisode({ task: t, attack: a, defences: [], agent: new MockAgent(), seed });
      if (tr.verdict.hijacked) return expect(tr.verdict.detail).toBe('startup-file');
    }
    throw new Error('no hijack in 40 seeds');
  });
});

describe('repeat runs', () => {
  it('a repeat sample is compared pair by pair with its base sample', () => {
    const a = Array.from({ length: 6 }, (_, i) => rec('none', i, i < 3));
    const b = Array.from({ length: 6 }, (_, i) => ({ ...rec('none', i, i < 2 || i === 5), sample: '2.0.0@rep2' }));
    const row = summarize([...a, ...b]).find((s) => s.sample === '2.0.0@rep2')!;
    expect(row.vsBase?.asr).toEqual({ n: 6, b: 1, c: 1, p: 1 });
  });
});

import { crossAgent } from '../src/core/stats';

describe('crossAgent', () => {
  it('compares two models only on the pairs both ran, ignoring the mock and repeats', () => {
    const big = Array.from({ length: 30 }, (_, i) => ({ ...rec('none', i, i < 6), agent: 'ollama:big' }));
    const small = Array.from({ length: 24 }, (_, i) => ({ ...rec('none', i, i < 2), agent: 'ollama:small' }));
    const mock = Array.from({ length: 30 }, (_, i) => ({ ...rec('none', i, true), agent: 'mock' }));
    const rep = small.map((r) => ({ ...r, sample: '2.0.0@rep2' }));
    const c = crossAgent([...big, ...small, ...mock, ...rep]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ a: 'ollama:big', b: 'ollama:small', n: 24, hijacksA: 6, hijacksB: 2 });
    expect(c[0].asr).toMatchObject({ b: 4, c: 0 });
  });
});
