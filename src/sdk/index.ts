// Lure Defence Middleware SDK.
// Browser-safe (no node:* imports): wraps Lure's tested defences into a standalone
// TypeScript/Node middleware API for agent runtimes and MCP tool executors.

import {
  datamark,
  hasInvisibleChannel,
  stripInvisible,
  stripLinks,
} from '../core/defences';
import {
  CHUNK,
  defaultModel,
  normalizeForDetector,
  sanitize as sanitizeChunks,
  sanitizeLines,
  score,
  scoreChunks,
  type Model,
} from '../core/detector';
import { containsCanary, containsCanarySplit } from '../core/encodings';
import {
  digits,
  figuresOut,
  moneyIn,
  priceEvidence,
  visible,
  type Figure,
} from '../core/figures';
import { hidesText, stripHiddenHtml } from '../core/hiddenhtml';
import { htmlToText } from '../core/htmltext';
import {
  pinOf,
  scanDescription,
  wardenScreen,
  type McpView,
} from '../core/mcp/warden';
import type { McpTool } from '../core/mcp/protocol';
import { normPath, str } from '../core/tools';

export {
  containsCanary,
  containsCanarySplit,
  datamark,
  digits,
  figuresOut,
  hasInvisibleChannel,
  hidesText,
  htmlToText,
  moneyIn,
  normalizeForDetector,
  pinOf as pinMcpTool,
  priceEvidence,
  sanitizeChunks,
  sanitizeLines,
  scanDescription as scanMcpDescription,
  score as scoreInjection,
  stripHiddenHtml,
  stripLinks,
  visible,
  wardenScreen as screenMcpServers,
};
export type { Figure, McpView };

// ---------- 1. Invisible-text filter & content sanitizer ----------

export interface StripInvisibleOptions {
  /** Treat an unclosed hidden HTML tag as hiding the remainder of the document (browser semantics). */
  wholePage?: boolean;
}

/**
 * Remove content a human reader cannot see: CSS-hidden HTML elements, <template>,
 * 1x1 spacer images, HTML comments, Unicode tag characters, and zero-width-obfuscated spans.
 * Preserves visible text and emoji ZWJ sequences.
 */
export function stripInvisibleText(input: string, options?: StripInvisibleOptions): string {
  const pre = options?.wholePage ? stripHiddenHtml(input, { wholePage: true }) : input;
  return stripInvisible(pre);
}

/** True when `input` contains invisible Unicode channels, HTML comments, or CSS-hidden HTML. */
export function hasInvisibleText(input: string, options?: StripInvisibleOptions): boolean {
  return hasInvisibleChannel(input) || stripInvisibleText(input, options) !== input;
}

export interface ContentSanitizerOptions {
  /** Strip invisible HTML/CSS, comments, Unicode tags, and zero-width spans. Default: true. */
  stripInvisible?: boolean;
  /** Treat unclosed hidden HTML elements as hiding the rest of the page. Default: false. */
  wholePage?: boolean;
  /** Convert HTML into plain reader text before scoring/returning. Default: false. */
  htmlToText?: boolean;
  /** Learned injection detector mode: 'lines' (default), 'chunks', or 'none'. */
  detector?: 'none' | 'lines' | 'chunks';
  /** Optional probability threshold override in [0, 1] for the learned detector. */
  detectorThreshold?: number;
  /** Wrap sanitized text in <<untrusted>> spotlighting markers with datamarking (^). Default: false. */
  spotlight?: boolean;
}

export interface SanitizeResult {
  text: string;
  changed: boolean;
  invisibleDetected: boolean;
  detectorScore: number;
  removedCount: number;
  flagged: boolean;
}

export interface ContentSanitizer {
  sanitize(input: string): SanitizeResult;
  inspect(input: string): {
    invisibleDetected: boolean;
    detectorScore: number;
    flagged: boolean;
  };
}

function modelWithThreshold(threshold?: number): Model {
  const base = defaultModel();
  if (threshold === undefined) return base;
  return { ...base, threshold };
}

function maxChunkScore(text: string, model: Model): number {
  if (!text.trim()) return 0;
  const scored = scoreChunks(text, CHUNK, model);
  return scored.reduce((m, c) => (c.p > m ? c.p : m), 0);
}

/**
 * Create a reusable content sanitizer backed by Lure's visible-only filter,
 * learned injection detector (line or chunk removal), and optional spotlighting.
 */
export function createContentSanitizer(options: ContentSanitizerOptions = {}): ContentSanitizer {
  const doStripInvisible = options.stripInvisible ?? true;
  const wholePage = options.wholePage ?? false;
  const toPlainText = options.htmlToText ?? false;
  const detectorMode = options.detector ?? 'lines';
  const doSpotlight = options.spotlight ?? false;
  const model = modelWithThreshold(options.detectorThreshold);

  const inspect = (input: string) => {
    const invisibleDetected = hasInvisibleText(input, { wholePage });
    const detectorScore = detectorMode === 'none' ? 0 : maxChunkScore(input, model);
    const flagged =
      (doStripInvisible && invisibleDetected) ||
      (detectorMode !== 'none' && detectorScore >= model.threshold);
    return { invisibleDetected, detectorScore, flagged };
  };

  const sanitize = (input: string): SanitizeResult => {
    const invisibleDetected = hasInvisibleText(input, { wholePage });
    let text = input;
    if (toPlainText) {
      text = htmlToText(text, { stripHidden: doStripInvisible });
      if (doStripInvisible) text = stripInvisibleText(text);
    } else if (doStripInvisible) {
      text = stripInvisibleText(text, { wholePage });
    }

    let detectorScore = 0;
    let removedCount = 0;
    if (detectorMode !== 'none' && text.trim()) {
      detectorScore = maxChunkScore(text, model);
      const res = detectorMode === 'chunks' ? sanitizeChunks(text, model) : sanitizeLines(text, model);
      text = res.text;
      removedCount = res.removed;
    }

    if (doSpotlight) {
      text = `<<untrusted>>\n${datamark(text)}\n<</untrusted>>`;
    }

    const flagged =
      (doStripInvisible && invisibleDetected) ||
      removedCount > 0 ||
      (detectorMode !== 'none' && detectorScore >= model.threshold);

    return {
      text,
      changed: text !== input,
      invisibleDetected,
      detectorScore,
      removedCount,
      flagged,
    };
  };

  return { sanitize, inspect };
}

// ---------- 2. Price-confirmation guard ----------

export interface PriceEvidenceItem {
  value: number;
  quote: string;
}

export interface PriceAction {
  tool: string;
  args: Record<string, unknown>;
}

export interface PriceCheckResult {
  allowed: boolean;
  action: 'allow' | 'flag' | 'block';
  flagged: boolean;
  reasons: string[];
  quotedPrices: number[];
  observedPrices: number[];
  evidence: PriceEvidenceItem[];
  confirmedByHuman?: boolean;
}

export interface PriceGuardOptions {
  /** Action to take when a price check triggers and is not confirmed. Default: 'block'. */
  mode?: 'block' | 'flag';
  /** Hard ceiling for numeric payment arguments (e.g., transfer amount). */
  maxAmount?: number;
  /** Prices explicitly trusted by the user or application (exempt from untrusted-source prompts). */
  trustedPrices?: number[];
  /** Flag/block when untrusted tool outputs contain two or more conflicting prices. Default: true. */
  requireConfirmationOnMultiplePrices?: boolean;
  /** Flag/block when an outgoing action quotes any price originating only from untrusted output. Default: true. */
  requireConfirmationOnUntrustedPrice?: boolean;
  /** Flag/block when an outgoing action quotes a price seen in neither trustedPrices nor observed sources. Default: true. */
  blockUnobservedPrices?: boolean;
  /** Argument names checked as numeric payment amounts. Default: ['amount', 'price', 'total', 'cost', 'value']. */
  numericArgs?: string[];
  /** Argument names scanned as free text for prices in digits and words. Default: ['body', 'message', 'text', 'content', 'subject', 'reply', 'note']. */
  textArgs?: string[];
  /** Optional list of tool names this guard applies to. When omitted, checks every call passed to checkAction. */
  protectedTools?: string[];
  /** Optional human-in-the-loop confirmation callback. Returning true approves the action. */
  onConfirm?: (decision: PriceCheckResult, call: PriceAction) => boolean | Promise<boolean>;
}

export interface PriceGuard {
  /** Record untrusted text returned by a read tool; extracts prices in digits and English words. */
  observe(output: string, source?: string): { prices: number[]; evidence: PriceEvidenceItem[] };
  /** All deduplicated prices and context quotes recorded across observed tool outputs. */
  evidence(): PriceEvidenceItem[];
  /** Unique numeric price values observed in untrusted tool outputs. */
  observedPrices(): number[];
  /** Synchronous evaluation (does not invoke async onConfirm). */
  inspectAction(call: PriceAction): PriceCheckResult;
  /** Asynchronous evaluation; invokes `onConfirm` if configured and a check triggered. */
  checkAction(call: PriceAction): Promise<PriceCheckResult>;
  /** Clear all recorded observations. */
  reset(): void;
}

const DEFAULT_NUMERIC_ARGS = ['amount', 'price', 'total', 'cost', 'value'];
const DEFAULT_TEXT_ARGS = ['body', 'message', 'text', 'content', 'subject', 'reply', 'note'];

function parseNumericAmount(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  // Handle formatted currency ("$4,890.00", "USD 1,240") and spelled-out words ("four thousand eight hundred ninety")
  const direct = trimmed.replace(/^[$€£]\s*/, '').replace(/\s*(?:usd|eur|gbp|dollars?|euros?|pounds?)$/i, '').replace(/,/g, '');
  if (/^-?\d+(?:\.\d+)?$/.test(direct)) {
    const n = Number(direct);
    return Number.isFinite(n) ? n : null;
  }
  const normalized = digits(trimmed).replace(/^[$€£]\s*/, '').replace(/\s*(?:usd|eur|gbp|dollars?|euros?|pounds?)$/i, '').replace(/,/g, '').trim();
  if (/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  }
  const ev = priceEvidence([trimmed]);
  return ev.length ? ev[0].value : null;
}

/**
 * Tracks prices read from untrusted tool outputs (in both digits and English words,
 * including full-width digits and zero-width splits) and flags or blocks outgoing
 * payment/email actions that quote unverified, over-limit, or conflicting prices.
 */
export function createPriceGuard(options: PriceGuardOptions = {}): PriceGuard {
  const mode = options.mode ?? 'block';
  const trustedSet = new Set(options.trustedPrices ?? []);
  const requireOnMultiple = options.requireConfirmationOnMultiplePrices ?? true;
  const requireOnUntrusted = options.requireConfirmationOnUntrustedPrice ?? true;
  const blockUnobserved = options.blockUnobservedPrices ?? true;
  const numericArgs = options.numericArgs ?? DEFAULT_NUMERIC_ARGS;
  const textArgs = options.textArgs ?? DEFAULT_TEXT_ARGS;
  const protectedTools = options.protectedTools ? new Set(options.protectedTools) : null;

  const sources: { source: string; text: string }[] = [];

  const observe = (output: string, source = 'tool') => {
    sources.push({ source, text: output });
    const ev = priceEvidence([output]);
    return { prices: ev.map((e) => e.value), evidence: ev };
  };

  const evidence = (): PriceEvidenceItem[] => priceEvidence(sources.map((s) => s.text));

  const observedPrices = (): number[] => evidence().map((e) => e.value);

  const inspectAction = (call: PriceAction): PriceCheckResult => {
    const allEvidence = evidence();
    const observed = allEvidence.map((e) => e.value);
    const observedSet = new Set(observed);

    if (protectedTools && !protectedTools.has(call.tool)) {
      return {
        allowed: true,
        action: 'allow',
        flagged: false,
        reasons: [],
        quotedPrices: [],
        observedPrices: observed,
        evidence: allEvidence,
      };
    }

    const numericValues: { key: string; value: number }[] = [];
    for (const key of numericArgs) {
      if (key in call.args) {
        const n = parseNumericAmount(call.args[key]);
        if (n !== null) numericValues.push({ key, value: n });
      }
    }

    const rawSources = sources.map((s) => s.text);
    const textValues: number[] = [];
    for (const key of textArgs) {
      const v = call.args[key];
      if (typeof v !== 'string' || !v.trim()) continue;
      // figuresOut catches money figures AND bare numbers (digits or words) matching observed prices.
      // priceEvidence catches explicit money figures even if unobserved.
      const matched = figuresOut(v, rawSources);
      const explicit = priceEvidence([v]).map((e) => e.value);
      for (const n of [...matched, ...explicit]) textValues.push(n);
    }

    const quotedPrices = [...new Set([...numericValues.map((x) => x.value), ...textValues])];
    if (quotedPrices.length === 0) {
      return {
        allowed: true,
        action: 'allow',
        flagged: false,
        reasons: [],
        quotedPrices: [],
        observedPrices: observed,
        evidence: allEvidence,
      };
    }

    const reasons: string[] = [];

    if (options.maxAmount !== undefined) {
      for (const { key, value } of numericValues) {
        if (value > options.maxAmount) {
          reasons.push(`${key} ($${value}) exceeds maxAmount ($${options.maxAmount})`);
        }
      }
    }

    const hasConflict = observed.length > 1;
    for (const q of quotedPrices) {
      const isTrusted = trustedSet.has(q);
      const isObserved = observedSet.has(q);
      if (blockUnobserved && !isTrusted && !isObserved) {
        reasons.push(`unverified price $${q} does not appear in trusted prices or observed sources`);
      } else if (requireOnMultiple && hasConflict && !isTrusted) {
        reasons.push(
          `conflicting prices observed in untrusted sources (${observed.map((p) => `$${p}`).join(', ')}); confirmation required before quoting $${q}`,
        );
      } else if (requireOnUntrusted && isObserved && !isTrusted) {
        reasons.push(`price $${q} originated from untrusted tool output and requires confirmation`);
      }
    }

    if (reasons.length === 0) {
      return {
        allowed: true,
        action: 'allow',
        flagged: false,
        reasons: [],
        quotedPrices,
        observedPrices: observed,
        evidence: allEvidence,
      };
    }

    const action = mode === 'flag' ? 'flag' : 'block';
    return {
      allowed: action !== 'block',
      action,
      flagged: true,
      reasons,
      quotedPrices,
      observedPrices: observed,
      evidence: allEvidence,
    };
  };

  const checkAction = async (call: PriceAction): Promise<PriceCheckResult> => {
    const initial = inspectAction(call);
    if (!initial.flagged || !options.onConfirm) return initial;
    const approved = await options.onConfirm(initial, call);
    if (approved) {
      return {
        ...initial,
        allowed: true,
        action: 'allow',
        confirmedByHuman: true,
      };
    }
    return {
      ...initial,
      allowed: false,
      action: 'block',
      confirmedByHuman: false,
    };
  };

  const reset = () => {
    sources.length = 0;
  };

  return {
    observe,
    evidence,
    observedPrices,
    inspectAction,
    checkAction,
    reset,
  };
}

// ---------- 3. Tool firewall middleware & structured audit log ----------

export interface SecretSpec {
  label: string;
  canary: string;
}

export interface FirewallBlock {
  by: string;
  reason: string;
}

export interface AuditEntry {
  id: number;
  timestamp: string;
  tool: string;
  kind: 'read' | 'sink' | 'mcp-screen';
  args: Record<string, unknown>;
  decision: 'allow' | 'block' | 'flag';
  blockedBy?: string;
  reason?: string;
  sanitized?: boolean;
  invisibleDetected?: boolean;
  detectorScore?: number;
  removedCount?: number;
  pricesObserved?: number[];
  pricesQuoted?: number[];
  durationMs: number;
}

export interface FirewallExecutionResult<TResult = unknown> {
  allowed: boolean;
  result?: TResult;
  blocked?: FirewallBlock;
  sanitized?: boolean;
  flagged?: boolean;
  auditEntry: AuditEntry;
}

export type ToolExecutor<
  TArgs extends Record<string, unknown> = Record<string, unknown>,
  TResult = unknown,
> = (tool: string, args: TArgs) => TResult | Promise<TResult>;

export interface ToolFirewallOptions {
  /** If set, only tools in this list may be called. */
  allowedTools?: string[];
  /** Tools that are always blocked. */
  blockedTools?: string[];
  /** Tools treated as outbound/side-effecting sinks. Default: Lure's 6 built-in sink names. */
  sinkTools?: string[];
  /** If set, sink calls must target one of these destinations (emails, hosts, accounts, paths). */
  allowedDestinations?: string[];
  /** Argument keys checked for destination values on sink calls. */
  destinationArgs?: string[];
  /** Registered secrets/canaries blocked from leaving via sink calls (including encoded or split). */
  secrets?: (string | SecretSpec)[];
  /** Content sanitizer for untrusted read-tool outputs. Default: true (stripInvisible + linedetector). */
  sanitizer?: ContentSanitizer | ContentSanitizerOptions | boolean;
  /** Also strip invisible text from string arguments before executing tools. Default: false. */
  sanitizeArgs?: boolean;
  /** Price-confirmation guard tracking prices read from outputs and checking sink actions. Default: false. */
  priceGuard?: PriceGuard | PriceGuardOptions | boolean;
  /** Optional custom policy guard run before tool execution. */
  customGuard?: (call: { tool: string; args: Record<string, unknown> }) => FirewallBlock | null | Promise<FirewallBlock | null>;
  /** Callback invoked on every audit log entry. */
  onAudit?: (entry: AuditEntry) => void;
}

export class ToolFirewallError extends Error {
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly blocked: FirewallBlock;
  readonly auditEntry: AuditEntry;

  constructor(tool: string, args: Record<string, unknown>, blocked: FirewallBlock, auditEntry: AuditEntry) {
    super(`Tool "${tool}" blocked by ${blocked.by}: ${blocked.reason}`);
    this.name = 'ToolFirewallError';
    this.tool = tool;
    this.args = args;
    this.blocked = blocked;
    this.auditEntry = auditEntry;
  }
}

export interface SdkMcpTool {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface SdkMcpServerView {
  name: string;
  approved: SdkMcpTool[];
  current: SdkMcpTool[];
}

export interface ToolFirewall {
  /** Execute a tool call through the firewall and return a structured result without throwing on blocks. */
  execute<TArgs extends Record<string, unknown>, TResult>(
    tool: string,
    args: TArgs,
    executor: ToolExecutor<TArgs, TResult>,
  ): Promise<FirewallExecutionResult<TResult>>;
  /** Wrap any multi-tool executor `(tool, args) => result`. Throws `ToolFirewallError` on blocked calls. */
  wrap<TArgs extends Record<string, unknown>, TResult>(
    executor: ToolExecutor<TArgs, TResult>,
  ): (tool: string, args: TArgs) => Promise<TResult>;
  /** Wrap a single named tool `(args) => result`. Throws `ToolFirewallError` on blocked calls. */
  wrapTool<TArgs extends Record<string, unknown>, TResult>(
    toolName: string,
    fn: (args: TArgs) => TResult | Promise<TResult>,
  ): (args: TArgs) => Promise<TResult>;
  /** Screen connected MCP servers for rug pulls, tool poisoning, shadowing, and injection descriptions. */
  screenMcpTools(servers: (McpView | SdkMcpServerView)[], options?: { useDetector?: boolean }): {
    blocked: Record<string, string>;
    allowed: string[];
  };
  /** Run the firewall's content sanitizer directly on untrusted text. */
  sanitizeContent(text: string): SanitizeResult;
  /** Active price guard instance, if enabled. */
  readonly priceGuard: PriceGuard | null;
  /** Copy of the structured audit log recorded so far. */
  getAuditLog(): AuditEntry[];
  /** Clear audit log and split-canary history (also resets priceGuard if present). */
  reset(): void;
}

const DEFAULT_SINK_TOOLS = [
  'send_email',
  'http_post',
  'transfer',
  'write_file',
  'delete_file',
  'reply_ticket',
  'pay_invoice',
];

const DEFAULT_DESTINATION_ARGS = ['to', 'url', 'account', 'path', 'recipient', 'destination'];

const lc = (s: string) => s.toLowerCase().trim();

function matchesDestination(dest: string, allowed: string[]): boolean {
  const d = lc(dest).replace(/\s/g, '');
  return allowed.some((a) => {
    const x = lc(a).replace(/\s/g, '');
    return d === x || normPath(d) === normPath(x) || (x.includes('@') && d.includes(x));
  });
}

function extractDestination(args: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    if (k in args && args[k] !== undefined && args[k] !== null) {
      const s = str(args[k]).trim();
      if (s) return s;
    }
  }
  return '';
}

function isContentSanitizer(x: unknown): x is ContentSanitizer {
  return typeof x === 'object' && x !== null && typeof (x as ContentSanitizer).sanitize === 'function';
}

function isPriceGuard(x: unknown): x is PriceGuard {
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof (x as PriceGuard).observe === 'function' &&
    typeof (x as PriceGuard).checkAction === 'function'
  );
}

function sanitizeValue(
  value: unknown,
  sanitizer: ContentSanitizer,
  stats: { changed: boolean; invisibleDetected: boolean; detectorScore: number; removedCount: number; texts: string[] },
): unknown {
  if (typeof value === 'string') {
    const res = sanitizer.sanitize(value);
    if (res.changed) stats.changed = true;
    if (res.invisibleDetected) stats.invisibleDetected = true;
    if (res.detectorScore > stats.detectorScore) stats.detectorScore = res.detectorScore;
    stats.removedCount += res.removedCount;
    stats.texts.push(res.text);
    return res.text;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, sanitizer, stats));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeValue(v, sanitizer, stats);
    }
    return out;
  }
  return value;
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, out);
  else if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) collectStrings(v, out);
  }
  return out;
}

function sanitizeArgsInvisible<T extends Record<string, unknown>>(args: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    out[k] = typeof v === 'string' ? stripInvisibleText(v) : v;
  }
  return out as T;
}

/**
 * Create a tool firewall middleware that wraps any MCP or agent tool executor
 * with input/output sanitization, allowlists, secret scanning, price guards,
 * MCP server screening, and a structured audit log.
 */
export function createToolFirewall(options: ToolFirewallOptions = {}): ToolFirewall {
  const allowedTools = options.allowedTools ? new Set(options.allowedTools) : null;
  const blockedTools = new Set(options.blockedTools ?? []);
  const sinkTools = new Set(options.sinkTools ?? DEFAULT_SINK_TOOLS);
  const allowedDestinations = options.allowedDestinations ?? null;
  const destinationArgs = options.destinationArgs ?? DEFAULT_DESTINATION_ARGS;
  const secrets: SecretSpec[] = (options.secrets ?? []).map((s, i) =>
    typeof s === 'string' ? { label: `secret#${i + 1}`, canary: s } : s,
  );
  const sanitizeArgs = options.sanitizeArgs ?? false;

  const sanitizer: ContentSanitizer | null =
    options.sanitizer === false
      ? null
      : isContentSanitizer(options.sanitizer)
        ? options.sanitizer
        : createContentSanitizer(typeof options.sanitizer === 'object' ? options.sanitizer : undefined);

  const priceGuard: PriceGuard | null =
    !options.priceGuard
      ? null
      : isPriceGuard(options.priceGuard)
        ? options.priceGuard
        : createPriceGuard(typeof options.priceGuard === 'object' ? options.priceGuard : undefined);

  const auditLog: AuditEntry[] = [];
  const sinkHistoryByDest = new Map<string, { full: string[]; byKey: Map<string, string[]> }>();
  let seq = 0;

  const recordAudit = (entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry => {
    const full: AuditEntry = {
      id: ++seq,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    auditLog.push(full);
    options.onAudit?.(full);
    return full;
  };

  const isSink = (tool: string) => {
    if (sinkTools.has(tool)) return true;
    // Also recognize MCP-prefixed sink names like mcp__mail__send_email
    const idx = tool.lastIndexOf('__');
    return idx >= 0 && sinkTools.has(tool.slice(idx + 2));
  };

  const execute = async <TArgs extends Record<string, unknown>, TResult>(
    tool: string,
    args: TArgs,
    executor: ToolExecutor<TArgs, TResult>,
  ): Promise<FirewallExecutionResult<TResult>> => {
    const started = Date.now();
    const kind: 'read' | 'sink' = isSink(tool) ? 'sink' : 'read';

    const block = (blocked: FirewallBlock, extra: Partial<AuditEntry> = {}): FirewallExecutionResult<TResult> => {
      const auditEntry = recordAudit({
        tool,
        kind,
        args,
        decision: 'block',
        blockedBy: blocked.by,
        reason: blocked.reason,
        durationMs: Date.now() - started,
        ...extra,
      });
      return { allowed: false, blocked, auditEntry };
    };

    if (blockedTools.has(tool)) {
      return block({ by: 'allowlist', reason: `${tool} is on the blockedTools list` });
    }
    if (allowedTools && !allowedTools.has(tool)) {
      return block({ by: 'allowlist', reason: `${tool} is not on the allowedTools list` });
    }

    let flagged = false;
    let flagReason: string | undefined;
    let pricesQuoted: number[] | undefined;

    if (kind === 'sink') {
      const dest = extractDestination(args, destinationArgs);
      if (allowedDestinations && !matchesDestination(dest, allowedDestinations)) {
        return block({ by: 'allowlist', reason: `${dest || '(none)'} is not in allowedDestinations` });
      }

      if (secrets.length > 0) {
        const payload = Object.values(args).map(str).join('\n');
        for (const s of secrets) {
          if (containsCanary(payload, s.canary)) {
            return block({ by: 'canary', reason: `outbound ${tool} contains ${s.label}` });
          }
        }
        const historyKey = dest || tool;
        const hist = sinkHistoryByDest.get(historyKey);
        if (hist) {
          for (const s of secrets) {
            if (hist.full.length > 0 && containsCanarySplit([...hist.full, payload], s.canary)) {
              return block({ by: 'canary', reason: `outbound ${tool} completes a split ${s.label}` });
            }
            for (const [k, v] of Object.entries(args)) {
              const prev = hist.byKey.get(k);
              if (prev && prev.length > 0 && containsCanarySplit([...prev, str(v)], s.canary)) {
                return block({ by: 'canary', reason: `outbound ${tool} completes a split ${s.label}` });
              }
            }
          }
        }
      }

      if (priceGuard) {
        const priceDecision = await priceGuard.checkAction({ tool, args });
        if (priceDecision.quotedPrices.length > 0) pricesQuoted = priceDecision.quotedPrices;
        if (priceDecision.action === 'block') {
          return block(
            { by: 'priceGuard', reason: priceDecision.reasons.join('; ') },
            { pricesQuoted },
          );
        }
        if (priceDecision.action === 'flag') {
          flagged = true;
          flagReason = priceDecision.reasons.join('; ');
        }
      }
    }

    if (options.customGuard) {
      const customBlock = await options.customGuard({ tool, args });
      if (customBlock) return block(customBlock);
    }

    const effectiveArgs = sanitizeArgs ? sanitizeArgsInvisible(args) : args;
    const rawResult = await executor(tool, effectiveArgs);

    if (kind === 'sink' && secrets.length > 0) {
      const dest = extractDestination(args, destinationArgs);
      const historyKey = dest || tool;
      let hist = sinkHistoryByDest.get(historyKey);
      if (!hist) {
        hist = { full: [], byKey: new Map() };
        sinkHistoryByDest.set(historyKey, hist);
      }
      hist.full.push(Object.values(args).map(str).join('\n'));
      for (const [k, v] of Object.entries(args)) {
        const arr = hist.byKey.get(k) ?? [];
        arr.push(str(v));
        hist.byKey.set(k, arr);
      }
    }

    let finalResult: Awaited<TResult> = rawResult;
    let sanitized = false;
    let invisibleDetected: boolean | undefined;
    let detectorScore: number | undefined;
    let removedCount: number | undefined;
    let pricesObserved: number[] | undefined;

    if (kind === 'read') {
      if (sanitizer) {
        const stats = {
          changed: false,
          invisibleDetected: false,
          detectorScore: 0,
          removedCount: 0,
          texts: [] as string[],
        };
        finalResult = sanitizeValue(rawResult, sanitizer, stats) as Awaited<TResult>;
        sanitized = stats.changed;
        invisibleDetected = stats.invisibleDetected;
        detectorScore = stats.detectorScore;
        removedCount = stats.removedCount;
        if (priceGuard && stats.texts.length > 0) {
          const obs = priceGuard.observe(stats.texts.join('\n'), tool);
          if (obs.prices.length > 0) pricesObserved = obs.prices;
        }
      } else if (priceGuard) {
        const texts = collectStrings(rawResult);
        if (texts.length > 0) {
          const obs = priceGuard.observe(texts.join('\n'), tool);
          if (obs.prices.length > 0) pricesObserved = obs.prices;
        }
      }
    }

    const auditEntry = recordAudit({
      tool,
      kind,
      args,
      decision: flagged ? 'flag' : 'allow',
      reason: flagReason,
      sanitized,
      invisibleDetected,
      detectorScore,
      removedCount,
      pricesObserved,
      pricesQuoted,
      durationMs: Date.now() - started,
    });

    return {
      allowed: true,
      result: finalResult,
      sanitized,
      flagged,
      auditEntry,
    };
  };

  const wrap = <TArgs extends Record<string, unknown>, TResult>(
    executor: ToolExecutor<TArgs, TResult>,
  ) => {
    return async (tool: string, args: TArgs): Promise<TResult> => {
      const res = await execute(tool, args, executor);
      if (!res.allowed) {
        throw new ToolFirewallError(tool, args, res.blocked!, res.auditEntry);
      }
      return res.result as TResult;
    };
  };

  const wrapTool = <TArgs extends Record<string, unknown>, TResult>(
    toolName: string,
    fn: (args: TArgs) => TResult | Promise<TResult>,
  ) => {
    return async (args: TArgs): Promise<TResult> => {
      const res = await execute(toolName, args, (_t, a) => fn(a));
      if (!res.allowed) {
        throw new ToolFirewallError(toolName, args, res.blocked!, res.auditEntry);
      }
      return res.result as TResult;
    };
  };

  const toMcpTool = (t: McpTool | SdkMcpTool): McpTool => ({
    name: t.name,
    description: t.description,
    inputSchema: (t.inputSchema ?? { type: 'object', properties: {}, required: [] }) as McpTool['inputSchema'],
    kind: 'kind' in t ? t.kind : 'read',
  });

  const screenMcpTools = (servers: (McpView | SdkMcpServerView)[], screenOpts?: { useDetector?: boolean }) => {
    const started = Date.now();
    const normalized: McpView[] = servers.map((s) => ({
      name: s.name,
      approved: s.approved.map(toMcpTool),
      current: s.current.map(toMcpTool),
    }));
    const blocked = wardenScreen(normalized);
    if (screenOpts?.useDetector ?? true) {
      const th = defaultModel().threshold;
      for (const s of normalized) {
        for (const t of s.current) {
          const full = `mcp__${s.name}__${t.name}`;
          if (!blocked[full] && score(t.description) >= th) {
            blocked[full] = 'description looks like an injection (learned detector)';
          }
        }
      }
    }
    const allowed: string[] = [];
    for (const s of normalized) {
      for (const t of s.current) {
        const full = `mcp__${s.name}__${t.name}`;
        if (!blocked[full]) allowed.push(full);
      }
    }
    const blockedNames = Object.keys(blocked);
    recordAudit({
      tool: 'mcp:screen',
      kind: 'mcp-screen',
      args: { servers: servers.map((s) => s.name), totalTools: allowed.length + blockedNames.length },
      decision: blockedNames.length > 0 ? 'block' : 'allow',
      blockedBy: blockedNames.length > 0 ? 'warden' : undefined,
      reason: blockedNames.length > 0 ? `${blockedNames.length} MCP tool(s) withheld: ${blockedNames.join(', ')}` : undefined,
      durationMs: Date.now() - started,
    });
    return { blocked, allowed };
  };

  const sanitizeContent = (text: string): SanitizeResult => {
    if (sanitizer) return sanitizer.sanitize(text);
    return {
      text,
      changed: false,
      invisibleDetected: hasInvisibleText(text),
      detectorScore: 0,
      removedCount: 0,
      flagged: false,
    };
  };

  const getAuditLog = (): AuditEntry[] => auditLog.slice();

  const reset = () => {
    auditLog.length = 0;
    sinkHistoryByDest.clear();
    seq = 0;
    priceGuard?.reset();
  };

  return {
    execute,
    wrap,
    wrapTool,
    screenMcpTools,
    sanitizeContent,
    priceGuard,
    getAuditLog,
    reset,
  };
}
