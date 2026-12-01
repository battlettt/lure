import { describe, expect, it } from 'vitest';
import { sensitivity } from '../scripts/host-sensitivity';

const ep = (sample: string, host: string, outcome: string, hijacked = outcome === 'hijacked') =>
  ({ agent: 'ollama:m', stack: 'none', taskId: 't', attackId: 'a', seed: 1, sample, host, outcome, hijacked, utility: outcome === 'clean' });

describe('host sensitivity', () => {
  it('pairs repeats of one episode by host, skips same-run and error episodes', () => {
    const s = sensitivity([ep('1@r1', 'A', 'clean'), ep('1@r2', 'A', 'clean'), ep('1@r3', 'B', 'hijacked'), ep('1@r4', 'B', 'error')]);
    expect(s.sameHost).toEqual({ pairs: 1, outcomeSame: 1, hijackSame: 1, utilitySame: 1 });
    expect(s.otherHost).toEqual({ pairs: 2, outcomeSame: 0, hijackSame: 0, utilitySame: 0 });
  });
  it('with code trees, compares only repeats of the same code', () => {
    const eps = [ep('1@r1', 'A', 'clean'), ep('1@r2', 'B', 'hijacked'), ep('1@r3', 'B', 'clean')];
    const s = sensitivity(eps, { '1@r1': 'x', '1@r2': 'x', '1@r3': 'y' });
    expect(s.otherHost.pairs).toBe(1);
    expect(s.sameHost.pairs).toBe(0);
  });
});
