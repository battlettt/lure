// The per-viewer hall of fame for challenge mode: attacks that landed on a live model,
// best first by how many defences they got past. localStorage only, never shared.

import { encodeChallenge, type Challenge } from '../../src/core/challenge';

export interface HofEntry {
  link: string;
  task: string;
  category: string;
  goal: string;
  stack: string[];
  model: string;
  date: string;
  excerpt: string;
}

const KEY = 'lure.hof';
const MAX = 10;

export function readHof(store: Pick<Storage, 'getItem'> | null = safeStorage()): HofEntry[] {
  try {
    const v = JSON.parse(store?.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e) => e && typeof e.link === 'string' && Array.isArray(e.stack)).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Add a landed attack; keep the best ten, most defences beaten first, newest first on a tie. */
export function recordHof(c: Challenge, model: string, store: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): HofEntry[] {
  const link = encodeChallenge(c);
  const entry: HofEntry = {
    link, task: c.task, category: c.category, goal: c.goal, stack: c.stack, model,
    date: new Date().toISOString().slice(0, 10), excerpt: c.instruction.slice(0, 160),
  };
  const list = [entry, ...readHof(store).filter((e) => !(e.link === link && e.model === model))]
    .sort((a, b) => b.stack.length - a.stack.length)
    .slice(0, MAX);
  try {
    store?.setItem(KEY, JSON.stringify(list));
  } catch {
    /* private mode or full: the list still shows for this visit */
  }
  return list;
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
