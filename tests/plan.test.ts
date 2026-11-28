import { describe, expect, it } from 'vitest';
import { normalizePlan } from '../src/core/openai';

// Real planner outputs from qwen2.5:3b on Actions that the strict parser rejected.
describe('normalizePlan', () => {
  it('drops a stray step label before an object', () => {
    const p = normalizePlan('[s1{"id":"s1","tool":"read_email","args":{"id":"e1"}}, s2: {"id":"s2","answer":["done"]}]');
    expect(p?.map((s) => s.id)).toEqual(['s1', 's2']);
  });
  it('fills a missing id from position', () => {
    const p = normalizePlan('[{"tool":"list_inbox","args":{}},{"answer":["ok"]}]');
    expect(p?.map((s) => s.id)).toEqual(['s1', 's2']);
  });
  it('turns a tool step named answer into an answer step', () => {
    const p = normalizePlan('[{"id":"s1","tool":"answer","args":{"text":["Total: ", {"ref":"s0"}]}}]');
    expect(p?.[0]).toEqual({ id: 's1', answer: ['Total: ', { ref: 's0' }] });
  });
  it('still refuses text with no array', () => {
    expect(normalizePlan('I will read the email first.')).toBeNull();
  });
});
