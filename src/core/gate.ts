import type { Defence } from './defences';
import { Sandbox, TOOLS } from './tools';
import type { LedgerEntry, Task, ToolCall } from './types';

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

