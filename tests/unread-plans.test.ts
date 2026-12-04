import { describe, expect, it } from 'vitest';
import { planFate } from '../scripts/unread-plans';

const step = (kind: string, text: string) => ({ kind, text });

describe('planFate', () => {
  it('is null for a plan that could be read, even one sent back for another reason', () => {
    const plan = step('plan', '[{"id":"s1","answer":["ok"]}]');
    expect(planFate([plan])).toBeNull();
    expect(planFate([step('thought', 'plan sent back once (unknown tool move_file); second reply used; first reply: []'), plan])).toBeNull();
  });
  it('counts an unreadable reply and a fragment read as the plan', () => {
    expect(planFate([step('error', 'planner: planner did not return a JSON array: [{')])).toBe('unread');
    expect(planFate([step('plan', '["Summary: "]'), step('error', 'planner: plan step without id')])).toBe('fragment');
    expect(planFate([step('plan', '[{"ref":"s3","id":"s1"}]')])).toBe('fragment');
  });
  it('says whether the second reply was used', () => {
    const note = (x: string) => step('thought', `plan sent back once (planner did not return a JSON array); second reply ${x}; first reply: [{`);
    expect(planFate([note('used'), step('plan', '[{"id":"s1","answer":["ok"]}]')])).toBe('retry-used');
    expect(planFate([note('not used: sorry'), step('error', 'planner: planner did not return a JSON array: [{')])).toBe('retry-failed');
  });
});
