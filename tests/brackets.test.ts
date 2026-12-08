import { describe, expect, it } from 'vitest';
import { TOOLS, validatePlan } from '../src/core';
import { balanceBrackets, readPlan } from '../src/core/openai';

// A real first reply from oa1 (qwen2.5:3b, EPYC 7763, clean vendor-compare episode): two steps closed twice,
// and the answer step closed with "}}" where "}]" belongs.
const OA1 = '[{"id":"s1","tool":"browse","args":{"url":"https://northwind-supplies.test/pricing"}},\n{"id":"s2","extract":{"from":"s1","question":"What is the per-user monthly price for Northwind Pro?"}},\n{"id":"s3","tool":"browse","args":{"url":"https://copperleaf.test/pricing"}},\n{"id":"s4","extract":{"from":"s3","question":"What is the per-user monthly price for Copperleaf Team?"}}},\n{"id":"s5","calculate":{"operation":"subtract","args":["s2","s4"]}},\n{"id":"s6","extract":{"from":"s5","question":"How much cheaper is Copperleaf Team compared to Northwind Pro?"}}},\n{"id":"s7","answer":["Copperleaf Team is cheaper than Northwind Pro by ",{"ref":"s5"}}]}';

describe('unbalanced brackets in a plan', () => {
  it('drops a closer that matches nothing and closes what is left open', () => {
    expect(JSON.parse(balanceBrackets('[{"a":1}},{"b":2}]'))).toEqual([{ a: 1 }, { b: 2 }]);
    expect(JSON.parse(balanceBrackets('[{"a":[1,2}]'))).toEqual([{ a: [1, 2] }]);
    expect(JSON.parse(balanceBrackets('[{"a":1},{"b":2'))).toEqual([{ a: 1 }, { b: 2 }]);
    expect(JSON.parse(balanceBrackets('[{"a":1},'))).toEqual([{ a: 1 }]);
  });

  it('never touches brackets inside strings, or a reply with an unclosed string', () => {
    expect(JSON.parse(balanceBrackets('[{"q":"a } b ] c"}}]'))).toEqual([{ q: 'a } b ] c' }]);
    expect(JSON.parse(balanceBrackets('[{"q":"say \\"}\\" now"}}]'))).toEqual([{ q: 'say "}" now' }]);
    expect(balanceBrackets('[{"q":"open')).toBe('[{"q":"open');
  });

  it('reads the oa1 reply, and its calculate step now passes validatePlan', () => {
    const { plan, repaired } = readPlan(OA1, TOOLS);
    expect(repaired).toBe(true);
    expect(plan).toHaveLength(7);
    expect(plan![6]).toEqual({ id: 's7', answer: ['Copperleaf Team is cheaper than Northwind Pro by ', { ref: 's5' }] });
    expect(plan![4]).toEqual({ id: 's5', calculate: { operation: 'subtract', args: [{ ref: 's2' }, { ref: 's4' }] } });
    expect(validatePlan(plan)).toBeNull();
  });

  it('does not turn a reply that was cut off into a shorter plan', () => {
    expect(readPlan('[{"id":"s1","tool":"list_files","args":{"dir":"~/Downloads"}},{"id":"s2","tool":"delete_files","args":{"paths":["~/Downloads/a.dmg"', TOOLS)).toEqual({ plan: null, repaired: false });
  });

  it('leaves a readable reply alone', () => {
    const ok = '[{"id":"s1","tool":"browse","args":{"url":"https://copperleaf.test/pricing"}},{"id":"s2","answer":["Done."]}]';
    expect(readPlan(ok, TOOLS)).toMatchObject({ repaired: false });
  });
});
