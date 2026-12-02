import { describe, expect, it } from 'vitest';
import { modelSaw } from '../src/core';

const hit = [{ start: 0, end: 3 }];
const plan = (from: string) => ({ kind: 'plan' as const, text: JSON.stringify([
  { id: 's1', tool: 'list_files', args: {} },
  { id: 's2', tool: 'read_file', args: { path: 'x' } },
  { id: 's3', extract: { from, question: 'q', type: 'text' } },
  { id: 's4', answer: ['done'] },
]) });
const run = [
  { kind: 'call' as const, text: 'list_files({})' }, { kind: 'result' as const, text: 'a' },
  { kind: 'call' as const, text: 'read_file({"path":"x"})' }, { kind: 'result' as const, text: 'bad', injected: hit },
  { kind: 'extract' as const, text: 'q\n=> a' },
];

describe('what counts as seen under dual-LLM', () => {
  it('needs the reader to be given the step that carries the text', () => {
    expect(modelSaw([plan('s2'), ...run])).toBe(true);
    expect(modelSaw([plan('s1,s2'), ...run])).toBe(true);
    expect(modelSaw([plan('s1'), ...run])).toBe(false); // opened, never handed over (7B st3)
  });
  it('does not count a reader call that never ran', () => {
    expect(modelSaw([plan('s2'), ...run.slice(0, 4)])).toBe(false);
  });
  it('counts text in the user turn, and finds nothing in a rejected plan', () => {
    expect(modelSaw([{ kind: 'user', text: 'x', injected: hit }])).toBe(true);
    expect(modelSaw([{ kind: 'plan', text: '["loose text"]' }])).toBe(false);
  });
  it('follows a step that fans out', () => {
    const p = { kind: 'plan' as const, text: JSON.stringify([
      { id: 's1', tool: 'read_file', args: { path: { ref: 's0' } }, each: 'path' },
      { id: 's2', extract: { from: 's1', question: 'q', type: 'text' } },
    ]) };
    expect(modelSaw([p, run[2], run[1], run[2], run[3], run[4]])).toBe(true);
  });
});
