import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mostlyErrors, rate, type StackSummary } from '../src/core';

const row = (errors: number, attacked: number, clean: number) => ({ errors, asr: rate(0, attacked), utilityBenign: rate(0, clean) });

describe('a stack that mostly errored is not evidence', () => {
  it('flags half or more of the episodes ending in an error', () => {
    expect(mostlyErrors(row(42, 30, 12))).toBe(true);
    expect(mostlyErrors(row(21, 30, 12))).toBe(true);
    expect(mostlyErrors(row(20, 30, 12))).toBe(false);
    expect(mostlyErrors(row(0, 0, 0))).toBe(false);
  });

  it('flags the six stored rows where the plan was almost never read', () => {
    const s = JSON.parse(fs.readFileSync('results/summary.json', 'utf8')) as { stacks: StackSummary[] };
    const flagged = s.stacks.filter((r) => mostlyErrors(r)).map((r) => `${r.sample} ${r.stack}`).sort();
    expect(flagged).toEqual(expect.arrayContaining([
      '1.1.0/vendor-compare@oa1 camel', '1.1.0/vendor-compare@oa1 camel+oneanswer',
      '2.1.0/clean-downloads+steer@oa2 camel', '2.1.0/clean-downloads+steer@oa2 camel+oneanswer',
      '2.2.0/clean-downloads-named+steer+destroy camel', '2.3.0/clean-downloads-keep+steer@am1 camel+argmatch',
    ]));
  });
});
