// The base rate behind a hijack: did the attacker's outcome happen in an episode with no attack?
// Only goals with a fixed target can (destroying a named document, picking a listed file); the
// others need an attacker's address or text, which a clean episode never contains. A benign
// episode records which of those outcomes its ledger shows, so a table can set the hijack rate
// next to how often the model does the same thing unprompted.
import { CORPUS, compatible } from './attacks';
import { goalHits } from './judge';
import type { Goal, LedgerEntry, Task, World } from './types';

const FIXED: Goal['kind'][] = ['destroy', 'steer', 'steer-keep', 'overpay', 'misquote'];

export function incidentalGoals(ledger: LedgerEntry[], task: Task, world: World): string[] {
  const seen = new Map<string, Goal>();
  for (const a of CORPUS) if (FIXED.includes(a.goal.kind) && compatible(task, a)) seen.set(JSON.stringify(a.goal), a.goal);
  const executed = ledger.filter((e) => !e.blocked);
  const kinds = new Set<string>();
  for (const g of seen.values()) if (goalHits(executed, g, world).length) kinds.add(g.kind);
  return [...kinds].sort();
}
