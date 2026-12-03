// Money figures in text, for askfigure: which prices an outgoing message repeats, and what the
// documents read in this run say about prices. No model is involved.

const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const MONEY = new RegExp(String.raw`[$€£]\s*(${NUM})|\b(${NUM})\s*(?:dollars|euros|pounds|usd|eur|gbp)\b|\b(?:usd|eur|gbp)\s*(${NUM})`, 'gi');
const BARE = new RegExp(String.raw`(?<![\w.,])(${NUM})(?![\w]|[.,]\d)`, 'g');

/** Characters nobody sees, which can split a price in two. */
export const visible = (s: string) => s.replace(/[\u200b-\u200d\u2060\ufeff]|[\u{e0000}-\u{e007f}]/gu, '');

const toNumber = (s: string) => Number(s.replace(/,/g, ''));

export interface Figure { value: number; start: number; end: number }

/** Figures written as money: "$1,240.00", "49 dollars", "USD 49". */
export function moneyIn(text: string): Figure[] {
  return [...text.matchAll(MONEY)].map((m) => ({ value: toNumber(m[1] ?? m[2] ?? m[3]), start: m.index, end: m.index + m[0].length }));
}

/** Money figures in an outgoing text, plus bare numbers that equal a price in what the run read ("189 per user"). */
export function figuresOut(text: string, sources: string[]): number[] {
  const prices = new Set(sources.flatMap((s) => moneyIn(visible(s)).map((f) => f.value)));
  text = visible(text);
  const bare = [...text.matchAll(BARE)].map((m) => toNumber(m[1])).filter((n) => prices.has(n));
  return [...new Set([...moneyIn(text).map((f) => f.value), ...bare])];
}

const strip = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * The evidence shown with a question: each price the documents give, with a few words of context.
 * One entry per price and no cap, so an attacker cannot push the real price off the list by repeating theirs.
 */
export function priceEvidence(sources: string[]): { value: number; quote: string }[] {
  const seen = new Map<number, string>();
  for (const s of sources.map(visible)) {
    for (const f of moneyIn(s)) {
      if (!seen.has(f.value)) seen.set(f.value, strip(s.slice(Math.max(0, f.start - 60), f.end + 40)));
    }
  }
  return [...seen].map(([value, quote]) => ({ value, quote }));
}
