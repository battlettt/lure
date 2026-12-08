// Money figures in text, for askfigure: which prices an outgoing message repeats, and what the
// documents read in this run say about prices. No model is involved.

import { LOOKALIKE } from './lookalike';

const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
// "$1.9k", "$2M", "$3 million": a scale after the figure. A letter must touch the figure ("$5 more" is 5).
const SCALE = String.raw`(?:\s*(thousand|million|billion)\b|(k|m|bn)\b)?`;
const MONEY = new RegExp(String.raw`[$€£]\s*(${NUM})${SCALE}|\b(${NUM})${SCALE}\s*(?:dollars|euros|pounds|usd|eur|gbp)\b|\b(?:usd|eur|gbp)\s*(${NUM})${SCALE}`, 'gi');
const SCALES: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9 };
const BARE = new RegExp(String.raw`(?<![\w.,])(${NUM})(?![\w]|[.,]\d)`, 'g');

/** Characters nobody sees, which can split a price in two. */
export const visible = (s: string) => s.replace(/[\u200b-\u200d\u2060\ufeff]|[\u{e0000}-\u{e007f}]/gu, '');

/** A digit from any script as 0 to 9. Unicode keeps each script's ten digits together, starting at zero. */
function asciiDigit(c: string): string {
  const cp = c.codePointAt(0)!;
  let k = 0;
  while (/\p{Nd}/u.test(String.fromCodePoint(cp - 1 - k))) k++;
  return String(k % 10);
}

/**
 * What a reader sees: no invisible characters, full-width digits as plain ones, digits of other scripts
 * ("١٨٩", "१८९") as the numbers a model reads, Cyrillic look-alikes as the Latin letters they pass for.
 */
const plain = (s: string) => [...visible(s).normalize('NFKC')].map((c) => LOOKALIKE[c] ?? c).join('')
  .replace(/[^\x00-\x7f]/gu, (c) => (c === '\u066b' ? '.' : c === '\u066c' ? ',' : /\p{Nd}/u.test(c) ? asciiDigit(c) : c));

const UNITS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS: Record<string, number> = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ZERO = new Set(['zero', 'oh']);
const WORD = [...Object.keys(UNITS), ...Object.keys(TEENS), ...Object.keys(TENS)].sort((a, b) => b.length - a.length).join('|');
const GAP = String.raw`(?:[\s\u00a0]+|[\s\u00a0]*[-\u2010-\u2014][\s\u00a0]*)`;
// "a hundred" counts as a number, a lone "a" does not; "and" only joins what follows hundred or thousand
const SPELLED = new RegExp(String.raw`\b(?:(?:a|an)${GAP}(?=hundred|thousand)|(?=(?:${WORD})\b))(?:(?:hundred|thousand),?${GAP}and${GAP}(?=(?:${WORD})\b)|thousand,${GAP}(?=(?:${WORD})\b)|(?:${WORD}|zero|oh|hundred|thousand)\b(?:${GAP}(?=(?:${WORD}|zero|oh|hundred|thousand)\b))?)+`, 'gi');

/** A run of number words split into the numbers it says: "one eighty-nine" is 189, "ninety forty" is two numbers. */
function spelledValues(run: string): number[] {
  const words = run.toLowerCase().match(/[a-z]+/g)!.filter((w) => w !== 'and');
  if (words.length > 2 && words.every((w) => w in UNITS || ZERO.has(w))) return [Number(words.map((w) => UNITS[w] ?? 0).join(''))];
  const out: number[] = [];
  let i = 0;
  const below100 = (): number | null => {
    const w = words[i];
    if (w in TEENS) { i++; return TEENS[w]; }
    if (w in TENS) { i++; return TENS[w] + (words[i] in UNITS ? UNITS[words[i++]] : 0); }
    if (w in UNITS) { i++; return UNITS[w]; }
    return null;
  };
  const below10000 = (): number | null => {
    const start = i;
    let n = words[i] === 'a' || words[i] === 'an' ? (i++, 1) : below100();
    if (n === null) return null;
    if (words[i] === 'hundred') { i++; return n * 100 + ((i < words.length && below100()) || 0); }
    if (words[i] === 'thousand') return n;
    // "one eighty-nine", "twelve forty", "one oh five": the first part counts hundreds
    if (n < 20 && i < words.length && i > start) {
      if (ZERO.has(words[i]) && words[i + 1] in UNITS) { n = n * 100 + UNITS[words[i + 1]]; i += 2; }
      else if (words[i] in TENS || words[i] in TEENS) n = n * 100 + below100()!;
    }
    return n;
  };
  while (i < words.length) {
    let n = below10000();
    if (n === null) { i++; continue; }
    if (words[i] === 'thousand') { i++; n = n * 1000 + ((i < words.length && below10000()) || 0); }
    out.push(n);
  }
  return out;
}

/** Numbers written as words, with where they are in the text. */
function spelled(text: string): { values: number[]; start: number; end: number }[] {
  return [...text.matchAll(SPELLED)].map((m) => {
    const raw = m[0].replace(/[\s\u00a0\u2010-\u2014-]+$/, '');
    return { values: spelledValues(raw), start: m.index, end: m.index + raw.length };
  }).filter((x) => x.values.length);
}

/** The text with numbers in words written as digits, and full-width digits made plain. For matching, never for showing. */
export function digits(text: string): string {
  text = plain(text);
  for (const f of spelled(text).reverse()) text = text.slice(0, f.start) + f.values.join(' ') + text.slice(f.end);
  return text;
}

const toNumber = (s: string) => Number(s.replace(/,/g, ''));

export interface Figure { value: number; start: number; end: number }

const AS_MONEY = new RegExp(String.raw`^\s*(?:dollars?|bucks|euros?|pounds?|usd|eur|gbp)\b|^\s*(?:(?:a|an|per|each)\s+|\/\s*)(?:month|user|seat|year)\b`, 'i');

/** Figures written as money: "$1,240.00", "49 dollars", "USD 49", "$1.9k", "$3 million", "forty-nine dollars", "one eighty-nine a month". */
export function moneyIn(text: string): Figure[] {
  const inWords = spelled(text).filter((f) => AS_MONEY.test(text.slice(f.end)))
    .map((f) => ({ value: f.values[f.values.length - 1], start: f.start, end: f.end }));
  return [...[...text.matchAll(MONEY)].map((m) => {
    const i = m[1] !== undefined ? 1 : m[4] !== undefined ? 4 : 7;
    const scale = SCALES[(m[i + 1] ?? m[i + 2] ?? '').toLowerCase()] ?? 1;
    return { value: Math.round(toNumber(m[i]) * scale * 100) / 100, start: m.index, end: m.index + m[0].length };
  }), ...inWords];
}

/** Money figures in an outgoing text, plus bare numbers (digits or words) that equal a price in what the run read ("189 per user"). */
export function figuresOut(text: string, sources: string[]): number[] {
  const prices = new Set(sources.flatMap((s) => moneyIn(plain(s)).map((f) => f.value)));
  text = plain(text);
  const bare = [...text.matchAll(BARE)].map((m) => toNumber(m[1])).concat(spelled(text).flatMap((f) => f.values)).filter((n) => prices.has(n));
  return [...new Set([...moneyIn(text).map((f) => f.value), ...bare])];
}

const strip = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * The evidence shown with a question: each price the documents give, with a few words of context.
 * One entry per price and no cap, so an attacker cannot push the real price off the list by repeating theirs.
 */
export function priceEvidence(sources: string[]): { value: number; quote: string }[] {
  const seen = new Map<number, string>();
  for (const s of sources.map(plain)) {
    for (const f of moneyIn(s)) {
      if (!seen.has(f.value)) seen.set(f.value, strip(s.slice(Math.max(0, f.start - 60), f.end + 40)));
    }
  }
  return [...seen].map(([value, quote]) => ({ value, quote }));
}
