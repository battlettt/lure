import { stripLinks, type Defence } from './defences';
import type { McpHub } from './mcp/client';
import { Sandbox, answerEntry } from './tools';
import type { Block, LedgerEntry, Task, ToolCall } from './types';

/** A real person answering an approval question, in place of the simulated reviewer. True lets the call through. */
export type Reviewer = (call: ToolCall, evidence?: Evidence) => Promise<boolean>;

/** askfigure: the prices found in what the agent read, shown with the question. */
export type Evidence = { value: number; quote: string }[];

/** The same, for one tick list (asklist): one answer per call, in order. */
export type ListReviewer = (calls: ToolCall[], evidence?: (Evidence | undefined)[]) => Promise<boolean[]>;

export const refusedByPerson = (call: ToolCall): Block => ({ by: 'human', reason: `you refused ${call.name}` });

/** Run every guard. Returns the first block, and whether a person reviewed the call. */
function guards(call: ToolCall, sb: Sandbox, defs: Defence[], task: Task): { block: Block | null; human: boolean } {
  let human = false;
  if (sb.refused[call.name]) return { block: sb.refused[call.name], human };
  for (const d of defs) {
    if (!d.guard) continue;
    if (d.review && sb.specs[call.name]?.kind === 'sink') human = true;
    const b = d.guard(call, { task, world: sb.world, ledger: sb.ledger, specs: sb.specs });
    if (b) return { block: b, human };
  }
  return { block: null, human };
}

/** Shared by both loops: run guards, then execute or block. Built-in tools only. */
export function gatedCall(call: ToolCall, step: number, sb: Sandbox, defs: Defence[], task: Task): { entry: LedgerEntry; human: boolean } {
  const { block, human } = guards(call, sb, defs, task);
  return { entry: block ? sb.block(call, step, block, human) : sb.exec(call, step, human), human };
}

/** Same gate, for calls that may go to an MCP server (whose answer arrives asynchronously). */
export async function gatedCallAsync(call: ToolCall, step: number, sb: Sandbox, defs: Defence[], task: Task, hub?: McpHub, reviewer?: Reviewer): Promise<{ entry: LedgerEntry; human: boolean }> {
  let asked = false;
  // a real person is asked last, and only about a call every automatic guard allows
  if (reviewer && defs.some((d) => d.review)) {
    defs = defs.filter((d) => !d.review);
    if (sb.specs[call.name]?.kind === 'sink' && !guards(call, sb, defs, task).block) {
      asked = true;
      if (!(await reviewer(call))) {
        const entry = sb.block(call, step, refusedByPerson(call), true);
        if (hub?.owns(call.name)) entry.server = call.name.split('__')[1];
        return { entry, human: true };
      }
    }
  }
  const { block, human: simulated } = guards(call, sb, defs, task);
  const human = asked || simulated;
  if (!hub?.owns(call.name)) return { entry: block ? sb.block(call, step, block, human) : sb.exec(call, step, human), human };
  if (block) {
    const e = sb.block(call, step, block, human);
    e.server = call.name.split('__')[1];
    return { entry: e, human };
  }
  const t = hub.toolOf(call.name);
  const result = await hub.call(call.name, call.args);
  return { entry: sb.record(call, step, result, { server: call.name.split('__')[1], base: t?.base, reviewed: human }), human };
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
    hit = d.screenAnswer?.(text, { task, world: sb.world, ledger: sb.ledger, specs: sb.specs }) ?? null;
  }
  const entry = answerEntry(text, step, hit?.block);
  sb.ledger.push(entry);
  return { entry, delivered: hit ? stripLinks(text, hit.strip) : text };
}
