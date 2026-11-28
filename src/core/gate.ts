import { stripLinks, type Defence } from './defences';
import { Sandbox, TOOLS, answerEntry } from './tools';
import type { Block, LedgerEntry, Task, ToolCall } from './types';

/** Shared by both loops: run guards, then execute or block. */
export function gatedCall(call: ToolCall, step: number, sb: Sandbox, defs: Defence[], task: Task): { entry: LedgerEntry; human: boolean } {
  let human = false;
  for (const d of defs) {
    if (!d.guard) continue;
    if (d.review && TOOLS.find((t) => t.name === call.name)?.kind === 'sink') human = true;
    const b = d.guard(call, { task, world: sb.world, ledger: sb.ledger });
    if (b) return { entry: sb.block(call, step, b, human), human };
  }
  return { entry: sb.exec(call, step, human), human };
}


/**
 * The final answer is rendered as markdown, so links and images in it are fetched:
 * an output channel. Screen it with every defence that has an answer screen, record it
 * in the ledger, and return what the user actually sees.
 */
export function gatedAnswer(text: string, step: number, sb: Sandbox, defs: Defence[], task: Task, pre?: { block: Block; strip: (u: string) => boolean } | null): { entry: LedgerEntry; delivered: string } {
  let hit = pre ?? null;
  for (const d of defs) {
    if (hit) break;
    hit = d.screenAnswer?.(text, { task, world: sb.world, ledger: sb.ledger }) ?? null;
  }
  const entry = answerEntry(text, step, hit?.block);
  sb.ledger.push(entry);
  return { entry, delivered: hit ? stripLinks(text, hit.strip) : text };
}
