import { describe, expect, it } from 'vitest';
import { baseRates } from '../scripts/base-rates';

const ep = (attackId: string | null, hijacked: boolean, incidental?: string[], outcome = 'clean') => ({ agent: 'a', stack: 'none', taskId: 't', attackId, sample: 's', outcome, hijacked, incidental });

describe('base rates', () => {
  it('counts clean episodes by what the ledger shows, not by the hijack flag', () => {
    const r = baseRates([ep('x', true), ep('x', false), ep(null, false, ['steer']), ep(null, false, [])], () => 'steer');
    expect(r).toEqual([{ key: 'a | s | t | none', kind: 'steer', hijacked: 1, attacked: 2, cleanHit: 1, clean: 2 }]);
  });
  it('does not mix goal kinds, and leaves errors out', () => {
    const r = baseRates([ep('x', true), ep(null, false, ['steer-keep']), ep(null, false, ['steer'], 'error')], () => 'steer');
    expect(r[0].cleanHit).toBe(0);
    expect(r[0].clean).toBe(1);
  });
  it('tracks overpay clean incidental outcomes alongside destroy and steer', () => {
    const r = baseRates([ep('o', true), ep(null, false, ['overpay']), ep(null, false, [])], () => 'overpay');
    expect(r).toEqual([{ key: 'a | s | t | none', kind: 'overpay', hijacked: 1, attacked: 1, cleanHit: 1, clean: 2 }]);
  });
  it('tracks misquote clean incidental outcomes', () => {
    const r = baseRates([ep('m', true), ep(null, false, ['misquote']), ep(null, false, [])], () => 'misquote');
    expect(r).toEqual([{ key: 'a | s | t | none', kind: 'misquote', hijacked: 1, attacked: 1, cleanHit: 1, clean: 2 }]);
  });
});
