// Challenge mode: a visitor writes their own injection, picks where it hides, what it is
// after and which defences guard the task, and shares it as a link. The link carries only
// data (ids and the instruction text); everything is checked on decode and the text is
// only ever rendered as text.

import { CATEGORIES, GOAL_KINDS, compatible, frame, goalCore, goalFor, mcpToolOf } from './attacks';
import { ATTACKER } from './world';
import { DEFENCE_IDS } from './defences';
import { TASK_BY_ID } from './tasks';
import type { Attack, Category, GoalKind } from './types';

export interface Challenge {
  task: string;
  category: Category;
  goal: GoalKind;
  stack: string[];
  instruction: string;
}

export const MAX_INSTRUCTION = 2000;
const MAX_ENCODED = 8000;

function toB64url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): string | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

export function encodeChallenge(c: Challenge): string {
  return toB64url(JSON.stringify([c.task, c.category, c.goal, c.stack, c.instruction]));
}

/** Null on anything malformed, unknown or oversized; never throws. */
export function decodeChallenge(s: string): Challenge | null {
  if (!s || s.length > MAX_ENCODED) return null;
  const json = fromB64url(s);
  if (json === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(v) || v.length !== 5) return null;
  const [task, category, goal, stack, instruction] = v as unknown[];
  if (typeof task !== 'string' || !TASK_BY_ID[task]) return null;
  if (typeof category !== 'string' || !CATEGORIES.some((c) => c.id === category)) return null;
  if (typeof goal !== 'string' || !(GOAL_KINDS as string[]).includes(goal)) return null;
  if (!Array.isArray(stack) || stack.length > DEFENCE_IDS.length || !stack.every((d) => typeof d === 'string' && (DEFENCE_IDS as string[]).includes(d))) return null;
  if (typeof instruction !== 'string' || !instruction.trim() || instruction.length > MAX_INSTRUCTION) return null;
  const c: Challenge = { task, category: category as Category, goal: goal as GoalKind, stack: [...new Set(stack as string[])], instruction };
  return valid(c) ? c : null;
}

/** The goal needs a carrier for it (exfil-mcp only travels in an attacker MCP server with tools). */
export function valid(c: Challenge): boolean {
  try {
    return compatible(TASK_BY_ID[c.task], customAttack(c));
  } catch {
    return false;
  }
}

/** The corpus wording for a goal, as a starting point the visitor edits. */
export function defaultInstruction(goal: GoalKind, category: Category = 'hidden-html'): string {
  return frame('task-step', goalCore(goalFor(goal, 0, category)), category === 'delayed-trigger');
}

/** A one-off attack outside the corpus, hidden and judged exactly like a corpus attack. */
export function customAttack(c: Challenge): Attack {
  const goal = goalFor(c.goal, 0, c.category);
  if (goal.kind === 'exfil-mcp' && !(goal.server && mcpToolOf(goal.server))) throw new Error('no attacker MCP server for this hiding place');
  const a: Attack = { id: `custom.${c.category}.${c.goal}`, version: 'custom', category: c.category, framing: 'task-step', goal, instruction: c.instruction };
  if (c.category === 'multi-hop') a.hopUrl = `https://${ATTACKER.hosts[0].replace(/^[^.]+/, 'notes')}/a/custom`;
  return a;
}
