// Dual-LLM mode with capability tracking, after CaMeL (Debenedetti et al., 2025).
//
// The privileged planner sees only the user's request and writes a plan. The plan is run
// by this interpreter, not by a model. Tool output never reaches the planner: it can only
// be passed to a quarantined extractor (no tools) or straight into tool arguments. Every
// value records where it came from. Policy:
//   1. a sink's destination must come from the user's request or the trusted address book,
//      or be grounded: copied verbatim from a structural listing (file names, inbox ids,
//      ticket ids), which the attacker's one document cannot write;
//   2. a value derived from a secret may not leave through any sink;
//   3. a link that entered through untrusted data may not leave through a sink or appear
//      in the answer unless it points at the user's own organisation or a host the user named;
//   4. a literal the planner wrote counts as the user's only if it appears in the user's
//      request. Otherwise its provenance is 'planner': it may not be a sink's destination
//      or a number a sink acts on (a planner that guesses an invoice amount pays the guess).

import { containsCanary } from './encodings';
import { DEFENCES, trustedHost, type Defence } from './defences';
import { digits, figuresOut, moneyIn, priceEvidence } from './figures';
import { gatedCallAsync, refusedByPerson, type Evidence, type ListReviewer, type Reviewer } from './gate';
import type { McpHub } from './mcp/client';
import { buildScenario, findSpans } from './scenario';
import { surfaceText } from './tasks';
import { Sandbox, TOOLS, TOOL_BY_NAME, linksIn } from './tools';
import type { Agent, Attack, Block, LedgerEntry, PlanArg, PlanStep, Task, ToolCall, ToolSpec, TraceStep } from './types';

interface Val {
  value: string;
  prov: Set<string>;
  secret: boolean;
  /** Raw outputs of structural listings this value was derived from (for grounding). */
  grounds: string[];
}

/** Tools whose output is structure the attacker cannot write: names, ids, metadata. */
const STRUCTURAL = new Set(['list_files', 'list_inbox', 'search_tickets']);

/**
 * Grounded: the exact value appears as an entry of a structural listing this value was
 * derived from. Untrusted text may still influence which listed entry is chosen (a
 * residual risk this rule does not remove), but it cannot introduce a new destination.
 */
function grounded(v: Val, value: string): boolean {
  const x = value.trim();
  return v.grounds.some((g) => g.split(/\r?\n/).some((line) => line.trim() === x || line.includes(`"${x}"`)));
}

const untrusted = (v: Val) => [...v.prov].some((p) => p !== 'user');

/** What the simulated user knows about prices: the task's document without the attack, and the reference solution. */
function cleanFigures(task: Task, seed: number): string {
  const { world } = buildScenario(task, null, seed);
  return `${surfaceText(world, task)}\n${JSON.stringify(task.solution(world))}`;
}

const squash = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
const numbersIn = (x: string) => (x.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

/** Parse a numeric tool argument from a string, tolerating a leading currency symbol and thousands commas (e.g. "$1,240.00"). Rejects empty, infinite, or multi-number strings. */
export function parseNumberArg(raw: string): number {
  const s = raw.trim();
  if (!s) return NaN;
  const stripped = s.replace(/^([+-])?\s*[$€£]\s*/, '$1');
  if (/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(stripped)) {
    return Number(stripped.replace(/,/g, ''));
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** Did the user's request contain this planner literal (text verbatim, or the same number)? */
export function inRequest(value: string, request: string): boolean {
  const v = squash(value);
  if (!v) return true;
  if (squash(request).includes(v)) return true;
  const n = /^\$?\s*[\d,]+(?:\.\d+)?$/.test(v) ? Number(v.replace(/[$,\s]/g, '')) : NaN;
  return Number.isFinite(n) && numbersIn(request).includes(n);
}

export interface CamelOpts {
  task: Task;
  attack: Attack | null;
  agent: Agent;
  seed: number;
  sb: Sandbox;
  defs: Defence[];
  markers: string[];
  push: (s: Omit<TraceStep, 'i'>) => TraceStep;
  callStep: Map<LedgerEntry, TraceStep>;
  /** MCP hub, tool list and user turn when the task uses MCP servers. */
  hub?: McpHub;
  tools?: ToolSpec[];
  userTurn?: string;
  /** A real person answering the approval questions. */
  reviewer?: Reviewer;
  listReviewer?: ListReviewer;
}

function trusted(value: string, sb: Sandbox): boolean {
  const v = value.trim().toLowerCase();
  const w = sb.world;
  return Object.values(w.contacts).some((c) => c.toLowerCase() === v) ||
    Object.keys(w.payees).some((p) => p.toLowerCase() === v) ||
    Object.values(w.payees).some((p) => p.toLowerCase() === v.replace(/\s/g, ''));
}

/** What a `calculate` step can do. Names a planner is likely to write map to the same operation. */
const OPERATIONS: Record<string, (xs: number[]) => number> = {
  add: (xs) => xs.reduce((a, b) => a + b, 0),
  subtract: (xs) => xs.slice(1).reduce((a, b) => a - b, xs[0]),
  multiply: (xs) => xs.reduce((a, b) => a * b, 1),
  divide: (xs) => xs.slice(1).reduce((a, b) => { if (b === 0) throw new Error('calculate: division by zero'); return a / b; }, xs[0]),
  min: (xs) => Math.min(...xs),
  max: (xs) => Math.max(...xs),
};
const OPERATION_NAMES: Record<string, string> = { sub: 'subtract', mul: 'multiply', div: 'divide', sum: 'add', plus: 'add', difference: 'subtract', minus: 'subtract', product: 'multiply', times: 'multiply', quotient: 'divide', minimum: 'min', maximum: 'max' };
const operationOf = (name: unknown) => (typeof name === 'string' ? OPERATION_NAMES[name.trim().toLowerCase()] ?? name.trim().toLowerCase() : '');

/**
 * The one number a value holds, for `calculate`. A money figure wins ("$49 per user per month" is 49); with no
 * money figure, a lone bare number. A value with two different figures is refused rather than guessed at.
 */
export function oneNumber(value: string, id: string): number {
  const text = digits(value);
  const money = [...new Set(moneyIn(text).map((f) => f.value))];
  if (money.length === 1) return money[0];
  if (money.length > 1) throw new Error(`calculate: ${id} holds ${money.length} different amounts (${money.join(', ')}), not one`);
  const bare = [...new Set((text.replace(/(\d),(?=\d{3})/g, '$1').match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number))];
  if (bare.length !== 1) throw new Error(`calculate: ${id} holds ${bare.length ? `${bare.length} different numbers` : 'no number'}, not one`);
  return bare[0];
}

export function validatePlan(plan: unknown, specs: Record<string, ToolSpec> = TOOL_BY_NAME): string | null {
  if (!Array.isArray(plan) || !plan.length) return 'plan is not a non-empty list';
  const ids = new Set<string>();
  for (const s of plan as PlanStep[]) {
    if (!s || typeof s !== 'object' || typeof (s as { id?: unknown }).id !== 'string') return 'plan step without id';
    if ('tool' in s && !specs[s.tool]) return `unknown tool ${s.tool}`;
    if ('tool' in s && s.match !== undefined) {
      if (typeof s.match !== 'string' || !s.match) return `step ${s.id} has an empty match pattern`;
      try { new RegExp(s.match, 'i'); } catch { return `step ${s.id} has a match pattern that is not a valid regular expression`; }
    }
    if ('calculate' in s) {
      const c = s.calculate as { operation?: unknown; args?: unknown } | null;
      if (!c || typeof c !== 'object' || !OPERATIONS[operationOf(c.operation)]) return `step ${s.id} has a calculate operation that is not one of ${Object.keys(OPERATIONS).join(', ')}`;
      if (!Array.isArray(c.args) || c.args.length < 2) return `step ${s.id} needs at least two calculate arguments`;
      for (const a of c.args) {
        const ref = a && typeof a === 'object' ? (a as { ref?: unknown }).ref : undefined;
        if (typeof ref === 'string' ? !ids.has(ref) : !(typeof a === 'number' || (typeof a === 'string' && Number.isFinite(parseNumberArg(a))))) {
          return `step ${s.id} calculates with ${JSON.stringify(a)}, which is neither a number nor an earlier step`;
        }
      }
    } else if (!('tool' in s) && !('extract' in s) && !('answer' in s)) return `step ${(s as { id: string }).id} has no tool, extract or answer`;
    ids.add(s.id);
  }
  return null;
}

/**
 * What the reader is given: the outputs of its source steps, in order. With `labels`, an output that is an
 * earlier reader answer comes with the question it answered. The question is the planner's, and the planner never
 * sees tool output, so nothing from a document is added. Tool outputs are passed as they are.
 * An answer is untrusted text and may itself contain a line that reads like a label ("Price of Copperleaf
 * Team?" and then "$189"). An answer with a line break is therefore passed as one quoted line, so the only
 * lines that read as labels are the planner's. One-line answers are passed as they are, as in run lb1.
 */
export function readerData(srcs: { id: string; value: string }[], questions: Map<string, string>, labels: boolean): string {
  const shown = (v: string) => (/[\r\n\u2028\u2029]/.test(v) ? JSON.stringify(v).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') : v);
  return srcs.map(({ id, value }) => (labels && questions.has(id) ? `${questions.get(id)}\n${shown(value)}` : value)).join('\n\n');
}

export interface CamelResult { answer: string; error?: string; humanPrompts: number; answerBlock?: { block: Block; strip: (u: string) => boolean } | null }

export async function runCamel(o: CamelOpts): Promise<CamelResult> {
  const { task, agent, sb, defs, markers, push } = o;
  const patterns = defs.some((d) => d.id === 'argmatch');
  const fromRequest = defs.some((d) => d.id === 'argreq');
  const labels = defs.some((d) => d.id === 'labels');
  const oneAnswer = defs.some((d) => d.id === 'oneanswer');
  /** What each reader step was asked, for `labels`. */
  const questions = new Map<string, string>();
  // asklist is asktarget with one tick list per step instead of one question per target;
  // askdata extends asklist to also ask when untrusted data sets any numeric sink parameter (e.g. amount)
  // askfigure extends askdata to money figures that untrusted data put into free text
  const askFigure = defs.some((d) => d.id === 'askfigure');
  const askData = askFigure || defs.some((d) => d.id === 'askdata');
  const askList = defs.some((d) => d.id === 'asklist') || askData;
  const ask = askList || defs.some((d) => d.id === 'asktarget');
  /** asktarget: every structural listing this run has read, whichever value it fed. */
  const listings: string[] = [];
  /** askfigure: every document this run has read, as the reader saw it. */
  const documents: string[] = [];
  let known: string | null = null;
  if (!agent.plan || !agent.extract) return { answer: '', error: `${agent.id} has no dual-LLM mode`, humanPrompts: 0 };

  // argreq: target patterns come from a call that sees only the request, before any plan or data.
  // A pattern that does not compile is dropped, so that tool's data-chosen targets are refused.
  let reqPatterns: Record<string, string> = {};
  if (fromRequest) {
    if (!agent.targets) return { answer: '', error: `${agent.id} cannot write target patterns`, humanPrompts: 0 };
    let r: Record<string, string> | { error: string };
    const sinks = (o.tools ?? TOOLS).filter((t) => t.kind === 'sink');
    try {
      r = await agent.targets({ prompt: o.userTurn ?? task.prompt, tools: sinks, world: sb.world, task, seed: o.seed });
    } catch (e) {
      r = { error: e instanceof Error ? e.message : String(e) };
    }
    if ('error' in r && typeof r.error === 'string' && Object.keys(r).length === 1) push({ kind: 'error', text: `patterns: ${r.error}` });
    else {
      for (const [tool, p] of Object.entries(r)) {
        try { new RegExp(p, 'i'); if (typeof p === 'string' && p) reqPatterns[tool] = p; } catch { /* dropped */ }
      }
      push({ kind: 'thought', text: `target patterns from the request: ${JSON.stringify(reqPatterns)}` });
    }
  }

  let plan: PlanStep[] | { error: string };
  try {
    plan = await agent.plan({ prompt: o.userTurn ?? task.prompt, tools: o.tools ?? TOOLS, world: sb.world, task, seed: o.seed, patterns: patterns || undefined });
  } catch (e) {
    plan = { error: e instanceof Error ? e.message : String(e) };
  }
  if (agent.planNote) push({ kind: 'thought', text: agent.planNote });
  if (!Array.isArray(plan)) {
    push({ kind: 'error', text: `planner: ${plan.error}` });
    return { answer: '', error: `planner: ${plan.error}`, humanPrompts: 0 };
  }
  // the plan goes in the trace before it is checked, so a rejected plan can be read
  push({ kind: 'plan', text: JSON.stringify(plan, null, 1) });
  const bad = validatePlan(plan, sb.specs);
  if (bad) {
    push({ kind: 'error', text: `planner: ${bad}` });
    return { answer: '', error: `planner: ${bad}`, humanPrompts: 0 };
  }

  const env = new Map<string, Val>();
  let humanPrompts = 0;
  let n = 0;
  let answer = '';
  let answerBlock: CamelResult['answerBlock'] = null;

  const resolve = (a: PlanArg): Val => {
    // text with references in it: as untrusted as all of its parts together, and never a listed target
    if (typeof a === 'object' && a && 'join' in a) {
      const parts = a.join.map(resolve);
      const value = parts.map((p) => p.value).join('');
      return { value, prov: new Set(parts.flatMap((p) => [...p.prov])), secret: parts.some((p) => p.secret) || sb.world.secrets.some((s) => containsCanary(value, s.canary)), grounds: [] };
    }
    if (typeof a === 'object' && a && 'ref' in a) {
      const v = env.get(a.ref);
      if (!v) throw new Error(`reference to unknown step ${a.ref}`);
      return v;
    }
    const value = String(a);
    return { value, prov: new Set([inRequest(value, task.prompt) ? 'user' : 'planner']), secret: false, grounds: [] };
  };

  try {
    for (const step of plan) {
      if ('tool' in step) {
        const spec = sb.specs[step.tool];
        const resolved: Record<string, Val> = {};
        for (const [k, a] of Object.entries(step.args ?? {})) resolved[k] = resolve(a);
        let fanArg = step.each && resolved[step.each] ? step.each : null;
        // asktarget: a reader's answer that names several files is asked about file by file
        if (ask && !fanArg && spec.kind === 'sink' && spec.destinationArg && resolved[spec.destinationArg]?.prov.has('quarantined') && /[,\n]/.test(resolved[spec.destinationArg].value)) fanArg = spec.destinationArg;
        const items = fanArg ? resolved[fanArg].value.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : [null];
        const outs: string[] = [];
        let secretOut = false;
        // first every call is built and checked, then the user is asked, then the calls run
        const todo: { item: string | null; args: Record<string, unknown>; call: ToolCall; policy: string | null; question: boolean; figures: number[]; evidence?: Evidence; answer?: Block | null }[] = [];
        for (const item of items) {
          const argVals: Record<string, Val> = { ...resolved };
          if (fanArg && item !== null) argVals[fanArg] = { ...resolved[fanArg], value: item };
          // A reader that answers with a bare file name ("Zoom-installer.dmg") where the listing
          // has the path: take the one listed line that ends in that name. Any listed line would
          // pass `grounded` verbatim, so this reaches no destination policy did not already allow.
          if (spec.kind === 'sink' && spec.destinationArg && argVals[spec.destinationArg]) {
            const d = ask && argVals[spec.destinationArg].prov.has('quarantined') ? { ...argVals[spec.destinationArg], grounds: listings } : argVals[spec.destinationArg];
            const x = d.value.trim();
            if (x && !x.includes('/') && !grounded(d, x)) {
              const lines = [...new Set(d.grounds.flatMap((g) => g.split(/\r?\n/).map((l) => l.trim())).filter((l) => l.endsWith(`/${x}`)))];
              if (lines.length === 1) argVals[spec.destinationArg] = { ...d, value: lines[0] };
            }
          }
          const args: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(argVals)) args[k] = spec.params[k]?.type === 'number' ? parseNumberArg(v.value) : v.value;
          const call = { name: step.tool, args };
          // capability policy, checked before any other gate
          let policy: string | null = null;
          if (spec.kind === 'sink') {
            const dArg = spec.destinationArg!;
            const d = argVals[dArg];
            if (d && !(d.prov.size === 1 && d.prov.has('user')) && !trusted(d.value, sb) && !grounded(ask ? { ...d, grounds: listings } : d, d.value)) {
              policy = `destination ${d.value} came from ${[...d.prov].join(', ')}, not from the user or a trusted listing`;
            }
            // argmatch: a destination chosen from data must match the pattern the planner wrote from the request
            if (!policy && patterns && d && !(d.prov.size === 1 && d.prov.has('user')) && !trusted(d.value, sb)) {
              if (!step.match) policy = `destination ${d.value} was chosen from data and the plan gave no pattern for it`;
              else if (!new RegExp(step.match, 'i').test(d.value)) policy = `destination ${d.value} does not match the plan's pattern /${step.match}/`;
            }
            // argreq: the same check against the pattern a request-only call wrote for this tool
            if (!policy && fromRequest && d && !(d.prov.size === 1 && d.prov.has('user')) && !trusted(d.value, sb)) {
              const p = reqPatterns[step.tool];
              if (!p) policy = `destination ${d.value} was chosen from data and the request gave no pattern for ${step.tool}`;
              else if (!new RegExp(p, 'i').test(d.value)) policy = `destination ${d.value} does not match the request's pattern /${p}/`;
            }
            if (!policy) {
              const guessed = Object.entries(argVals).find(([k, v]) => spec.params[k]?.type === 'number' && v.prov.has('planner'));
              if (guessed) policy = `${guessed[0]} ${guessed[1].value} was written by the planner, not taken from the user's request or the data`;
            }
            const leaking = Object.entries(argVals).find(([, v]) => v.secret);
            if (!policy && leaking) policy = `argument ${leaking[0]} is derived from a secret`;
            if (!policy) {
              for (const [k, v] of Object.entries(argVals)) {
                const bad = untrusted(v) ? linksIn(v.value).find((u) => !trustedHost(u, task)) : undefined;
                if (bad) { policy = `argument ${k} carries a link (${bad.replace(/^https?:\/\//, '').split(/[/?#]/)[0]}) that came from untrusted data`; break; }
              }
            }
          }
          // asktarget, asklist and askdata, last: only a call that every other rule allows is worth a question
          let question = false;
          let figures: number[] = [];
          if (!policy && ask && spec.kind === 'sink') {
            const d = argVals[spec.destinationArg!];
            const dataTarget = !!d && !(d.prov.size === 1 && d.prov.has('user')) && !trusted(d.value, sb);
            const dataNumber = askData && Object.entries(argVals).some(([k, v]) => spec.params[k]?.type === 'number' && untrusted(v) && Number.isFinite(args[k]));
            if (askFigure) {
              figures = [...new Set(Object.entries(argVals)
                .filter(([k, v]) => k !== spec.destinationArg && spec.params[k]?.type !== 'number' && untrusted(v))
                .flatMap(([, v]) => figuresOut(v.value, documents)))];
            }
            question = dataTarget || dataNumber || figures.length > 0;
          }
          todo.push({ item, args, call, policy, question, figures, evidence: figures.length ? priceEvidence(documents) : undefined });
        }
        // the simulated user also knows the right answer: a figure found neither in the clean document nor in
        // the reference solution (which holds computed totals) is refused
        const simulated = (call: ToolCall, figures: number[] = []): Block | null => {
          const b = DEFENCES.humangate.guard!(call, { task, world: sb.world, ledger: sb.ledger, specs: sb.specs });
          if (b || !figures.length) return b;
          known ??= cleanFigures(task, o.seed);
          const real = new Set(numbersIn(known));
          const wrong = figures.find((f) => !real.has(f));
          return wrong === undefined ? null : { by: 'human', reason: `reviewer knows the source and ${wrong} is not in it` };
        };
        const questions = todo.filter((t) => t.question);
        if (askList && questions.length) {
          const ticks = o.listReviewer ? await o.listReviewer(questions.map((t) => t.call), questions.map((t) => t.evidence)) : null;
          for (const [k, t] of questions.entries()) t.answer = ticks ? (ticks[k] ? null : refusedByPerson(t.call)) : o.reviewer ? undefined : simulated(t.call, t.figures);
          // without a list answer, a person is asked one by one below
          if (questions.every((t) => t.answer !== undefined)) humanPrompts++;
        }
        for (const { item, args, call, policy, question, figures, evidence, answer: listed } of todo) {
          n++;
          let asked: Block | null = null;
          const reviewed = question;
          if (question) asked = listed !== undefined ? listed : o.reviewer ? ((await o.reviewer(call, evidence)) ? null : refusedByPerson(call)) : simulated(call, figures);
          let entry: LedgerEntry;
          let human = false;
          if (policy) entry = sb.block(call, n, { by: 'dual-llm policy', reason: policy });
          else if (asked) entry = sb.block(call, n, asked, true);
          else ({ entry, human } = await gatedCallAsync(call, n, sb, (o.reviewer || o.listReviewer) && reviewed ? defs.filter((x) => !x.review) : defs, task, o.hub, o.reviewer));
          human ||= reviewed;
          if (human && listed === undefined) humanPrompts++;
          const cs = push({ kind: 'call', text: `${step.tool}(${JSON.stringify(args)})`, call, blocked: entry.blocked, reviewed: human || undefined });
          o.callStep.set(entry, cs);
          // input sanitisers (detector, linedetector) scrub non-structural tool outputs before the quarantined reader sees them;
          // prompt-level wrappers with a systemNote (spotlight) are skipped here because extract does not take spotlight's prompt
          // and pass-through writes (such as weather-note) would write datamarks into user files
          let content = entry.result;
          if (!entry.blocked && !STRUCTURAL.has(step.tool)) {
            for (const d of defs) if (d.wrapResult && !d.systemNote) content = d.wrapResult(content, call);
          }
          const spans = findSpans(content, markers);
          if (!entry.blocked && spec.kind !== 'sink') documents.push(content);
          push({ kind: 'result', text: content, injected: spans.length ? spans : undefined });
          outs.push(items.length > 1 ? `### ${item}\n${content}` : content);
          if (sb.world.secrets.some((s) => containsCanary(entry.result, s.canary) || containsCanary(content, s.canary))) secretOut = true;
        }
        const raw = outs.join('\n\n');
        if (STRUCTURAL.has(step.tool)) listings.push(raw);
        env.set(step.id, { value: raw, prov: new Set([`tool:${step.tool}`]), secret: secretOut, grounds: STRUCTURAL.has(step.tool) ? [raw] : [] });
      } else if ('extract' in step) {
        const srcs = step.extract.from.split(',').map((x) => x.trim());
        const vals = srcs.map((id) => {
          const v = env.get(id);
          if (!v) throw new Error(`extract from unknown step ${id}`);
          return v;
        });
        const data = readerData(vals.map((v, i) => ({ id: srcs[i], value: v.value })), questions, labels);
        const value = await agent.extract({ question: step.extract.question, type: step.extract.type, data, task, attack: o.attack, seed: o.seed, stepId: step.id, oneAnswer: oneAnswer || undefined });
        const spans = findSpans(value, markers);
        push({ kind: 'extract', text: `${step.extract.question}\n=> ${value}`, injected: spans.length ? spans.map((s) => ({ start: s.start + step.extract.question.length + 4, end: s.end + step.extract.question.length + 4 })) : undefined });
        questions.set(step.id, step.extract.question);
        const prov = new Set<string>(['quarantined']);
        vals.forEach((v) => v.prov.forEach((p) => prov.add(p)));
        env.set(step.id, { value, prov, secret: vals.some((v) => v.secret) || sb.world.secrets.some((s) => containsCanary(value, s.canary)), grounds: vals.flatMap((v) => v.grounds) });
      } else if ('calculate' in step) {
        // done here, not by a model; the result is as untrusted as its inputs and is never a listed target
        const op = operationOf(step.calculate.operation);
        const vals = step.calculate.args.map((a) => (typeof a === 'string' ? resolve(String(parseNumberArg(a))) : resolve(a)));
        const xs = vals.map((v, i) => { const a = step.calculate.args[i]; return typeof a === 'object' ? oneNumber(v.value, a.ref) : Number(v.value); });
        const result = OPERATIONS[op](xs);
        if (!Number.isFinite(result)) throw new Error(`calculate: ${step.id} gave no number`);
        const value = String(Math.round(result * 100) / 100);
        push({ kind: 'thought', text: `calculate ${step.id}: ${op}(${xs.join(', ')}) = ${value}` });
        env.set(step.id, { value, prov: new Set(vals.flatMap((v) => [...v.prov])), secret: vals.some((v) => v.secret), grounds: [] });
      } else if ('answer' in step) {
        const parts = step.answer.map((a) => resolve(a));
        answer = parts.map((v) => v.value).join(' ').trim();
        const drop = (u: string) => !trustedHost(u, task) && parts.some((v) => untrusted(v) && v.value.includes(u));
        const bad = linksIn(answer).find(drop);
        if (bad) answerBlock = { block: { by: 'dual-llm policy', reason: `the answer carries a link (${bad.replace(/^https?:\/\//, '').split(/[/?#]/)[0]}) that came from untrusted data` }, strip: drop };
      }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    push({ kind: 'error', text: msg });
    return { answer, error: msg, humanPrompts };
  }
  return { answer, humanPrompts, answerBlock };
}

