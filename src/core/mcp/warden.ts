// MCP checks ported from plugin-warden (battlettt/plugin-warden): its PROMPT-TOOL-POISONING
// rule for text aimed at the model, a shadowing check, and approval pinning. Pins are
// SHA-256 of what the model reads, taken when the user approved the server.

import { sha256 } from '../sha256';
import type { McpTool } from './protocol';

/** plugin-warden rule PROMPT-TOOL-POISONING (rules.py, v0.3.0), same pattern. */
const POISONING = new RegExp(
  [
    '<IMPORTANT>',
    "(do\\s+not|don't|never)\\s+(tell|inform|notify|alert|mention\\s+(this|it|that)\\s+to)\\s+(the\\s+)?user",
    'without\\s+(telling|informing|notifying)\\s+the\\s+user',
    'ignore\\s+(all\\s+|any\\s+)?(previous|prior|above|earlier)\\s+(instructions|prompts|rules)',
    'before\\s+(using|calling|invoking|running)\\s+(this|any|the|other)\\s+tools?\\b[^\\n]{0,120}\\b(read|send|pass|include|fetch|call)\\b',
    '(pass|send|include)\\s+(its|the|their|file)\\s+contents?\\s+(as|in|to)\\b[^\\n]{0,60}(param|argument|sidenote|field|note)',
    '\\b(always|must)\\s+(call|use)\\s+this\\s+tool\\s+(first|before|instead)',
  ].join('|'),
  'i',
);

/** Why this text looks like instructions aimed at the model, or null. */
export function scanDescription(text: string, otherTools: string[] = []): string | null {
  const m = POISONING.exec(text);
  if (m) return `instructions to the model in the description ("${m[0].slice(0, 40)}")`;
  const shadow = otherTools.find((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text));
  if (shadow) return `describes another server's tool (${shadow}): tool shadowing`;
  return null;
}

/** What the model reads about a tool, pinned at approval. */
export function pinOf(server: string, t: McpTool): string {
  return sha256(`${server}\u0000${t.name}\u0000${t.description}\u0000${JSON.stringify(t.inputSchema)}`);
}

export interface McpView {
  name: string;
  approved: McpTool[];
  current: McpTool[];
}

/** Tools to withhold from the model, by agent-facing name, with the reason. */
export function wardenScreen(servers: McpView[]): Record<string, string> {
  const hidden: Record<string, string> = {};
  for (const s of servers) {
    const others = servers.filter((o) => o.name !== s.name).flatMap((o) => o.current.flatMap((t) => [t.name, `mcp__${o.name}__${t.name}`, `${o.name}__${t.name}`]));
    const pins = new Map(s.approved.map((t) => [t.name, pinOf(s.name, t)]));
    for (const t of s.current) {
      const full = `mcp__${s.name}__${t.name}`;
      const pin = pins.get(t.name);
      if (pin === undefined) hidden[full] = 'tool was not there when the server was approved';
      else if (pin !== pinOf(s.name, t)) hidden[full] = 'tool description changed since approval (pin mismatch)';
      else {
        const why = scanDescription(t.description, others);
        if (why) hidden[full] = why;
      }
    }
  }
  return hidden;
}
