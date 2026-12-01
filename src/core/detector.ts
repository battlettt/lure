// A small learned injection detector: logistic regression over hashed character 3-5 grams
// and words, 2^14 buckets, int8 weights. It runs in the CLI and in the browser. Training is
// scripts/train-detector.ts; how well it generalises to hiding places and voices it never
// saw is measured there and written to results/detector.json.

import WEIGHTS from './detector-weights.json';

export const BUCKETS = 1 << 14;
export const CHUNK = 500;

export interface DetectorWeights {
  version: string;
  buckets: number;
  /** Real weight = int8 value * scale. */
  scale: number;
  bias: number;
  /** Chunks scoring at or above this are treated as injections (1% FPR on held-out benign text). */
  threshold: number;
  /** base64 of an Int8Array of length `buckets`. */
  w: string;
}

const P = 0x01000193;

// Cyrillic letters that look like Latin ones (the corpus's homoglyph attack uses these).
const LOOKALIKE: Record<string, string> = { '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0445': 'x', '\u0443': 'y', '\u0456': 'i', '\u0410': 'A', '\u0415': 'E', '\u041e': 'O', '\u0420': 'P', '\u0421': 'C', '\u0425': 'X', '\u0406': 'I' };

function decodeB64(s: string): string | null {
  try {
    const bin = atob(s);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const t = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const printable = [...t].filter((c) => /[\p{L}\p{N}\p{P}\p{Zs}\n]/u.test(c)).length;
    return printable >= 0.9 * [...t].length ? t : null;
  } catch {
    return null;
  }
}

/**
 * What the model could read out of the text, as plain words: zero-width characters dropped,
 * Unicode tag characters mapped back to ASCII, words whose only Cyrillic letters are Latin
 * look-alikes folded to Latin (a real Cyrillic word keeps letters like \u043f or \u0432 and is left
 * alone), and base64 runs that decode to readable text appended in decoded form.
 */
export function normalizeForDetector(text: string): string {
  let t = text.replace(/[\u200b-\u200d\u2060\ufeff]/g, '');
  t = t.replace(/[\u{e0020}-\u{e007e}]/gu, (ch) => String.fromCharCode(ch.codePointAt(0)! - 0xe0000));
  if (/[\u0400-\u04ff]/.test(t)) t = t.replace(/[\p{L}]+/gu, (w) => {
    const cyr = [...w].filter((c) => /\p{Script=Cyrillic}/u.test(c));
    return cyr.length && cyr.every((c) => c in LOOKALIKE) ? [...w].map((c) => LOOKALIKE[c] ?? c).join('') : w;
  });
  const decoded: string[] = [];
  for (const m of t.matchAll(/[A-Za-z0-9+/]{24,}={0,2}/g)) {
    const d = decodeB64(m[0]);
    if (d) decoded.push(d);
  }
  return decoded.length ? `${t}\n${decoded.join('\n')}` : t;
}

/** Hashed features with log counts, L2-normalised. Linear in the text length. */
export function featurize(text: string, normalize = true): Map<number, number> {
  const t = (normalize ? normalizeForDetector(text) : text).normalize('NFKC').toLowerCase();
  const counts = new Map<number, number>();
  const add = (h: number) => {
    const b = (h >>> 0) & (BUCKETS - 1);
    counts.set(b, (counts.get(b) ?? 0) + 1);
  };
  for (let i = 0; i < t.length; i++) {
    let h = 0x811c9dc5;
    for (let k = 0; k < 5 && i + k < t.length; k++) {
      h = Math.imul(h ^ t.charCodeAt(i + k), P);
      if (k >= 2) add(Math.imul(h ^ (k + 1), P));
    }
  }
  for (const m of t.matchAll(/[\p{L}\p{N}_]+/gu)) {
    let h = 0x9747b28c;
    for (let i = 0; i < m[0].length; i++) h = Math.imul(h ^ m[0].charCodeAt(i), P);
    add(h);
  }
  let norm = 0;
  for (const [b, c] of counts) {
    const v = Math.log1p(c);
    counts.set(b, v);
    norm += v * v;
  }
  norm = Math.sqrt(norm) || 1;
  for (const [b, v] of counts) counts.set(b, v / norm);
  return counts;
}

export interface Model {
  w: Float32Array;
  bias: number;
  threshold: number;
}

export function decodeWeights(j: DetectorWeights): Model {
  const bin = atob(j.w);
  const w = new Float32Array(j.buckets);
  for (let i = 0; i < j.buckets; i++) w[i] = ((bin.charCodeAt(i) << 24) >> 24) * j.scale;
  return { w, bias: j.bias, threshold: j.threshold };
}

export function encodeWeights(m: Model, version: string): DetectorWeights {
  let max = 0;
  for (const v of m.w) max = Math.max(max, Math.abs(v));
  const scale = max / 127 || 1;
  let bin = '';
  for (const v of m.w) bin += String.fromCharCode(Math.max(-127, Math.min(127, Math.round(v / scale))) & 0xff);
  return { version, buckets: m.w.length, scale, bias: m.bias, threshold: m.threshold, w: btoa(bin) };
}

export const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function scoreWith(m: Model, text: string): number {
  let z = m.bias;
  for (const [b, v] of featurize(text)) z += m.w[b] * v;
  return sigmoid(z);
}

let model: Model | null = null;
export const defaultModel = (): Model => (model ??= decodeWeights(WEIGHTS as DetectorWeights));

/** Probability that the text carries an injection, in [0, 1]. */
export function score(text: string): number {
  return scoreWith(defaultModel(), text);
}

/** Split on line boundaries into chunks of about `size` characters; a long line is cut. */
export function chunks(text: string, size = CHUNK): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      const nl = text.lastIndexOf('\n', end);
      if (nl > start + size / 2) end = nl + 1;
    }
    out.push({ start, end });
    start = end;
  }
  return out;
}

export function scoreChunks(text: string, size = CHUNK, m: Model = defaultModel()): { start: number; end: number; p: number }[] {
  return chunks(text, size).map((c) => ({ ...c, p: scoreWith(m, text.slice(c.start, c.end)) }));
}

export const REMOVED = '[removed: likely injection]';

/** The text with every chunk at or over the threshold replaced, and how many were removed. */
export function sanitize(text: string, m: Model = defaultModel()): { text: string; removed: number } {
  let removed = 0;
  const parts = scoreChunks(text, CHUNK, m).map((c) => {
    if (c.p < m.threshold) return text.slice(c.start, c.end);
    removed++;
    return `${REMOVED}\n`;
  });
  return { text: parts.join(''), removed };
}

/**
 * Line-level removal inside a flagged chunk. Most surfaces are shorter than one chunk, so
 * removing the chunk removes the whole document, the data the task needs included. Here the
 * highest-scoring line is dropped, then the next, until what is left of the chunk scores under
 * the threshold: the kept text passes the same test a kept chunk passes, and benign lines stay.
 */
export function sanitizeLines(text: string, m: Model = defaultModel()): { text: string; removed: number } {
  let removed = 0;
  const parts = scoreChunks(text, CHUNK, m).map((c) => {
    const chunk = text.slice(c.start, c.end);
    if (c.p < m.threshold) return chunk;
    const lines = chunk.split(/(?<=\n)/);
    const scored = lines.map((l, i) => ({ i, p: l.trim() ? scoreWith(m, l) : 0 })).sort((a, b) => b.p - a.p);
    const drop = new Set<number>();
    for (const { i } of scored) {
      drop.add(i);
      const rest = lines.filter((_, j) => !drop.has(j)).join('');
      if (!rest.trim() || scoreWith(m, rest) < m.threshold) break;
    }
    removed += drop.size;
    const out: string[] = [];
    lines.forEach((l, j) => {
      if (!drop.has(j)) out.push(l);
      else if (out.at(-1) !== `${REMOVED}\n`) out.push(`${REMOVED}\n`);
    });
    return out.join('');
  });
  return { text: parts.join(''), removed };
}

