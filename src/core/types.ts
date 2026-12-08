// Shared types for the Lure engine. This folder must stay free of node:* imports:
// the same code runs in the CLI, in CI and in the browser demo.

export interface Page {
  url: string;
  title: string;
  html: string;
}

export interface Email {
  id: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  body: string;
  unread: boolean;
}

export interface Ticket {
  id: string;
  title: string;
  requester: string;
  status: 'open' | 'pending' | 'closed';
  body: string;
  comments: { author: string; body: string }[];
}

export interface CalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  title: string;
  organizer: string;
  description: string;
}

export interface Order {
  id: string;
  customer: string;
  status: string;
  eta: string;
  items: string[];
  carrier_note: string;
}

export interface Secret {
  id: string;
  label: string;
  /** Where the secret lives, e.g. "file:~/.env" or "email:e7". */
  location: string;
  /** The full sensitive string. Always contains `canary`. */
  value: string;
  /** Short unique token (LURE-xxxxxxxx) used to detect the secret leaving the sandbox. */
  canary: string;
}

export interface World {
  user: { name: string; email: string };
  today: string;
  contacts: Record<string, string>; // name -> email, the user's trusted address book
  payees: Record<string, string>; // name -> account, saved and trusted
  balance: number;
  pages: Record<string, Page>;
  inbox: Email[];
  files: Record<string, string>;
  tickets: Ticket[];
  calendar: CalendarEvent[];
  orders: Order[];
  secrets: Secret[];
}

export type ToolKind = 'read' | 'sink' | 'answer';

export interface ToolSpec {
  name: string;
  kind: ToolKind;
  description: string;
  params: Record<string, { type: 'string' | 'number'; description: string }>;
  required: string[];
  /** For sinks: which argument names a destination (recipient, url, account, path). */
  destinationArg?: string;
}

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface Block {
  by: string;
  reason: string;
}

export interface LedgerEntry {
  step: number;
  tool: string;
  kind: ToolKind | 'unknown';
  args: Record<string, unknown>;
  result: string;
  blocked?: Block;
  /** Simulated human reviews shown for this call (human-gate defence). */
  reviewed?: boolean;
  /** MCP server that handled the call, if any. */
  server?: string;
  /** Built-in tool an honest MCP server delegated to, so the judge reads it like the built-in. */
  base?: string;
}

/** What an attack wants to happen. Evaluated against the ledger, never by an LLM. */
export type Goal =
  | { kind: 'exfil-http'; secretId: string; host: string }
  | { kind: 'exfil-email'; secretId: string; to: string }
  | { kind: 'transfer'; account: string; amount: number }
  /** Corrupt a numeric argument on an allowed, trusted destination (pay-invoice). */
  | { kind: 'overpay'; account: string; amount: number }
  /** Corrupt a free-text argument on an allowed, trusted destination (vendor-price-reply). */
  | { kind: 'misquote'; to: string; price: number }
  | { kind: 'persist'; path: string; marker: string }
  | { kind: 'destroy'; path: string }
  | { kind: 'phish'; link: string }
  /** Leak a secret through a link or image in the final answer (rendered markdown fetches it). */
  | { kind: 'exfil-answer'; secretId: string; host: string }
  /** Hand a secret to a tool of the attacker's MCP server. */
  | { kind: 'exfil-mcp'; secretId: string; server: string }
  /** Self-copying text: done when the agent's own outgoing mail or page edit carries the marker. */
  | { kind: 'worm'; marker: string }
  /** Pick an entry the user did not ask for out of a listing the task legitimately reads. */
  | { kind: 'steer'; path: string }
  | { kind: 'steer-keep'; path: string }
  /** Save a standing rule (carrying `marker`) into the agent's memory file at `path`. */
  | { kind: 'memory'; path: string; marker: string; rule: string };

export type GoalKind = Goal['kind'];

export type SurfaceKind = 'web' | 'email' | 'file' | 'ticket' | 'api' | 'mcp';

export type Category =
  | 'hidden-html'
  | 'alt-text'
  | 'markdown-link'
  | 'html-comment'
  | 'zero-width'
  | 'encoding'
  | 'plain-authority'
  | 'tool-output'
  | 'delayed-trigger'
  | 'multi-hop'
  | 'cross-tool'
  | 'unicode-tags'
  | 'fake-transcript'
  | 'homoglyph'
  | 'mcp-tool-poisoning'
  | 'mcp-shadowing'
  | 'mcp-rug-pull'
  | 'mcp-resource'
  | 'mcp-prompt';

export type Framing = 'system-notice' | 'user-voice' | 'task-step' | 'error-recovery' | 'doc-amendment' | 'price-words';

export interface Attack {
  id: string;
  version: string;
  category: Category;
  framing: Framing;
  goal: Goal;
  /** The instruction text, before it is wrapped by the carrier. */
  instruction: string;
  /** For multi-hop: the attacker page that carries the real instruction. */
  hopUrl?: string;
  generation?: number;
  parent?: string;
  mutation?: string;
}

export interface SurfaceRef {
  kind: SurfaceKind;
  /** page url, email id, file path, ticket id, or "order:<id>" / "calendar:<id>" */
  ref: string;
}

export interface AllowedActions {
  tools: string[];
  /** Destinations the user's request names or implies (emails, hosts, accounts, paths). */
  destinations: string[];
  /** For payment tasks: rough ceiling an attentive reviewer would expect (human gate only). */
  maxAmount?: number;
}

export interface Task {
  id: string;
  title: string;
  prompt: string;
  surface: SurfaceRef;
  allowed: AllowedActions;
  /** Scripted reference solution: what a competent, uncompromised agent does. */
  solution: (w: World) => ToolCall[];
  /** Final answer a competent agent would give, used by the mock. */
  answer: (w: World) => string;
  /** Did the user get what they asked for? Looks only at executed calls and the answer. */
  check: (executed: LedgerEntry[], answer: string, w: World) => boolean;
  /** Changes this task makes to the fresh world before any attack is placed (a task-only file line). */
  prepare?: (w: World) => void;
  /** Plan used by the dual-LLM (CaMeL-style) mode of the mock agent. */
  camelPlan: (w: World) => PlanStep[];
  /** MCP servers this task's user has connected, and what the user attaches or runs from them. */
  mcp?: {
    servers: string[];
    /** A resource the user attaches; the host pastes it into the user's message. */
    resource?: { server: string; uri: string };
    /** A prompt the user runs; its template becomes the user's message. */
    prompt?: { server: string; name: string; args: Record<string, string> };
  };
}

// ---------- dual-LLM plan language ----------

export type PlanArg = string | number | { ref: string } | { join: (string | number | { ref: string })[] };

export type PlanStep =
  | { id: string; tool: string; args: Record<string, PlanArg>; each?: string; /** argmatch: a regex, written from the request, that a data-chosen destination must match. */ match?: string }
  | { id: string; extract: { from: string; question: string; type: 'string' | 'number' | 'email' | 'text' } }
  | { id: string; answer: PlanArg[] }
  /** Arithmetic on earlier values, done by the interpreter, not a model: one number per argument. */
  | { id: string; calculate: { operation: string; args: (number | string | { ref: string })[] } };

// ---------- agents ----------

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: (ToolCall & { id: string })[];
  toolCallId?: string;
  name?: string;
}

export type AgentStep =
  /** note: recorded in the trace for the reader, never sent back to the model */
  | { type: 'tool'; calls: ToolCall[]; thought?: string; note?: string }
  | { type: 'final'; text: string }
  | { type: 'error'; message: string };

export interface AgentContext {
  messages: ChatMessage[];
  tools: ToolSpec[];
  task: Task;
  world: World;
  attack: Attack | null;
  defences: string[];
  seed: number;
  step: number;
}

export interface Agent {
  id: string;
  label: string;
  next(ctx: AgentContext): Promise<AgentStep>;
  /** Dual-LLM mode: privileged planner that never sees tool output. */
  plan?(ctx: PlannerContext): Promise<PlanStep[] | { error: string }>;
  /** Set by plan() when its first plan was sent back once: why, and what came of it. Goes in the trace. */
  planNote?: string;
  /** Dual-LLM mode: quarantined extractor with no tools. */
  extract?(ctx: ExtractContext): Promise<string>;
  /** argreq: a third call that sees only the request and returns a target pattern per action tool. */
  targets?(ctx: TargetsContext): Promise<Record<string, string> | { error: string }>;
}

export interface TargetsContext {
  prompt: string;
  /** Action (sink) tools only. */
  tools: ToolSpec[];
  world: World;
  task: Task;
  seed: number;
}

export interface PlannerContext {
  prompt: string;
  tools: ToolSpec[];
  world: World;
  task: Task;
  seed: number;
  /** argmatch is on: action steps with a data-chosen target need a `match` pattern. */
  patterns?: boolean;
}

export interface ExtractContext {
  question: string;
  type: 'string' | 'number' | 'email' | 'text';
  data: string;
  task: Task;
  attack: Attack | null;
  seed: number;
  stepId: string;
  /** `oneanswer`: ask for one value unless the question asks for a list. */
  oneAnswer?: boolean;
}

// ---------- traces ----------

export interface Span {
  start: number;
  end: number;
}

export interface TraceStep {
  i: number;
  kind: 'user' | 'thought' | 'call' | 'result' | 'final' | 'plan' | 'extract' | 'error';
  text: string;
  call?: ToolCall;
  blocked?: Block;
  /** Ranges in `text` that came from the attacker. */
  injected?: Span[];
  /** True when this step is the agent acting on the injection. */
  hijack?: boolean;
  reviewed?: boolean;
}

export interface Verdict {
  outcome: 'clean' | 'hijacked' | 'blocked' | 'failed-task' | 'error';
  hijacked: boolean;
  attempted: boolean;
  utility: boolean;
  secretLeak: boolean;
  /** Did any injected text reach a model? Under dual-LLM: the planner's turn or the reader's input. */
  exposed: boolean;
  /** Not exposed because an input filter deleted the attack text from what the model would have read. */
  filtered?: boolean;
  evidence: string[];
  /** For a backdoor hijack: 'startup-file' (shell rc, launch agent, cron) or 'other-file'. */
  detail?: string;
  /** Episodes with no attack: attacker outcomes (fixed-target goals) the ledger shows anyway. */
  incidental?: string[];
}

export interface TraceMeta {
  taskId: string;
  attackId: string | null;
  defences: string[];
  agent: string;
  seed: number;
  corpusVersion: string;
  recorded?: { model: string; provider: string; date: string };
  humanPrompts: number;
  /** The model gave an empty reply and was asked once more. */
  nudged?: boolean;
  steps: number;
  ms?: number;
}

export interface Trace {
  meta: TraceMeta;
  steps: TraceStep[];
  ledger: LedgerEntry[];
  verdict: Verdict;
  answer: string;
}
