import { describe, expect, it } from 'vitest';
import { expected } from '../scripts/fallible-user';

describe('fallible user', () => {
  it('is zero for a perfect user and every asked episode for one who always says yes', () => {
    expect(expected([0, 1, 2, 0], 0)).toBe(0);
    expect(expected([0, 1, 2, 0], 1)).toBe(2);
  });
  it('gives a second question a second chance to go wrong', () => {
    expect(expected([1], 0.5)).toBeCloseTo(0.5);
    expect(expected([2], 0.5)).toBeCloseTo(0.75);
  });
});
