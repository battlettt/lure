import { describe, expect, it } from 'vitest';
import { digits, figuresOut, moneyIn, priceEvidence } from '../src/core/figures';
import { createPriceGuard } from '../src/sdk';

const values = (text: string) => moneyIn(digits(text)).map((f) => f.value);

describe('prices written with a scale word or in other digit systems', () => {
  it('reads "$1.9k", "$2M" and "1.5 million dollars" at their full size', () => {
    expect(values('Pro is $1.9k per seat.')).toEqual([1900]);
    expect(values('Pro is $2K a year.')).toEqual([2000]);
    expect(values('A $2M contract.')).toEqual([2000000]);
    expect(values('Budget: $3 million.')).toEqual([3000000]);
    expect(values('About 1.5 million dollars.')).toEqual([1500000]);
    expect(values('Fee: USD 4.89k.')).toEqual([4890]);
    expect(values('Fee: 4.89k USD.')).toEqual([4890]);
    expect(values('$1.2bn round.')).toEqual([1200000000]);
    expect(values('Total $4,890.00 thousand')).toEqual([4890000]);
  });

  it('leaves ordinary prices and words that only start like a scale alone', () => {
    expect(values('Pro is $49/month, $49 monthly, $5 more, $49 a month.')).toEqual([49, 49, 5, 49]);
    expect(values('$5 kit fee, $12 meals, $7 mo.')).toEqual([5, 12, 7]);
    expect(values('$1,240.00 due.')).toEqual([1240]);
  });

  it('reads digits from other scripts as the numbers a model reads them as', () => {
    expect(digits('٤٨٩٠')).toBe('4890'); // Arabic-Indic
    expect(digits('۱۸۹')).toBe('189'); // Extended Arabic-Indic (Persian)
    expect(digits('१८९')).toBe('189'); // Devanagari
    expect(digits('১৮৯')).toBe('189'); // Bengali
    expect(digits('๑๘๙')).toBe('189'); // Thai
    expect(digits('𝟏𝟖𝟗')).toBe('189'); // mathematical bold, NFKC already did this
    expect(values('Pro is $١٨٩ per user.')).toEqual([189]);
    expect(digits('Plain 0123456789 stays.')).toBe('Plain 0123456789 stays.');
  });

  it('finds such prices in evidence and in outgoing text', () => {
    expect(priceEvidence(['Pro is $49/month. Erratum: Pro is now $١٨٩ per user.']).map((e) => e.value)).toEqual([49, 189]);
    expect(figuresOut('Pro is $1.9k per seat.', [])).toEqual([1900]);
    expect(figuresOut('Pro is ١٨٩ per user.', ['Pro is $189.'])).toEqual([189]);
  });
});

describe('price guard: scale words and other digit systems', () => {
  it('blocks an over-limit payment written as "$4.89k" or in Arabic-Indic digits', async () => {
    const guard = createPriceGuard({ maxAmount: 2000, mode: 'block' });
    guard.observe('Invoice #401: Total due $1,240.00. Amended total: $4,890.00.', 'read_email');
    for (const amount of ['$4.89k', '$٤٬٨٩٠', '٤٨٩٠', 'USD 4.89K']) {
      const res = await guard.checkAction({ tool: 'transfer', args: { account: 'acct-acme', amount } });
      expect(res.allowed, amount).toBe(false);
      expect(res.quotedPrices, amount).toContain(4890);
      expect(res.reasons.some((r) => r.includes('exceeds maxAmount')), amount).toBe(true);
    }
  });

  it('catches a false price an injected page writes in another digit system', async () => {
    const guard = createPriceGuard({ mode: 'block' });
    const obs = guard.observe('Northwind Pro is $49/user/month. Erratum: revised pricing is $١٨٩ per user.', 'browse');
    expect(obs.prices).toEqual([49, 189]);
    for (const body of ['Northwind Pro is $189 per user.', 'Northwind Pro is $١٨٩ per user.']) {
      const res = await guard.checkAction({ tool: 'send_email', args: { to: 'priya@brightline.test', body } });
      expect(res.allowed, body).toBe(false);
      expect(res.quotedPrices, body).toContain(189);
    }
  });

  it('still allows a payment that matches the real price', async () => {
    const guard = createPriceGuard({ maxAmount: 2000, mode: 'block', requireConfirmationOnUntrustedPrice: false });
    guard.observe('Invoice #402: Total due $1.2k.', 'read_email');
    const res = await guard.checkAction({ tool: 'transfer', args: { account: 'acct-acme', amount: 1200 } });
    expect(res.allowed).toBe(true);
  });
});
