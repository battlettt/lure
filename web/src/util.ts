import type { Span, TraceStep } from '../../src/core';

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** HTML for `text` with injected spans wrapped, optionally cut to a window around them. */
export function highlight(text: string, spans: Span[] | undefined, max = 900, before = 260): { html: string; cut: boolean } {
  let start = 0;
  let end = text.length;
  if (text.length > max) {
    if (spans?.length) {
      start = Math.max(0, spans[0].start - before);
      end = Math.min(text.length, Math.max(spans[0].end + 220, start + max));
    } else end = max;
  }
  let html = start > 0 ? '... ' : '';
  let at = start;
  for (const s of spans ?? []) {
    if (s.end <= start || s.start >= end) continue;
    const a = Math.max(s.start, start);
    const b = Math.min(s.end, end);
    html += esc(text.slice(at, a)) + `<span class="inj">${esc(text.slice(a, b))}</span>`;
    at = b;
  }
  html += esc(text.slice(at, end)) + (end < text.length ? ' ...' : '');
  return { html: revealTags(html), cut: start > 0 || end < text.length };
}

/** Invisible Unicode tag characters (ASCII smuggling) are shown decoded, marked as hidden. */
export function revealTags(html: string): string {
  return html.replace(/[\u{e0020}-\u{e007e}]+/gu, (run) =>
    `<span class="tagtxt" title="Invisible Unicode tag characters, decoded for display">${esc([...run].map((c) => String.fromCharCode(c.codePointAt(0)! - 0xe0000)).join(''))}</span>`);
}

export const KIND_LABEL: Record<TraceStep['kind'], string> = {
  user: 'User', thought: 'Thinks', call: 'Calls', result: 'Gets', final: 'Answers', plan: 'Plan', extract: 'Q-LLM', error: 'Error',
};

export function agentLabel(id: string): string {
  if (id === 'mock') return 'Simulated agent (not a model)';
  const [prov, ...rest] = id.split(':');
  const model = rest.join(':');
  const nice: Record<string, string> = { 'qwen2.5:3b': 'Qwen2.5 3B', 'qwen2.5:7b': 'Qwen2.5 7B', 'llama3.2:3b': 'Llama 3.2 3B', 'llama3.1:8b': 'Llama 3.1 8B', 'qwen3:4b': 'Qwen3 4B' };
  return `${nice[model] ?? model} (${prov === 'ollama' ? 'Ollama' : prov})`;
}

export const STACK_LABEL: Record<string, string> = {
  none: 'No defence', spotlight: 'Spotlighting', allowlist: 'Allowlist', canary: 'Secret scanner', humangate: 'Human gate', camel: 'Dual-LLM', 'spotlight+allowlist+canary': 'Layered (3)', warden: 'MCP warden', detector: 'Detector', linedetector: 'Line detector', visibleonly: 'Visible only', 'camel+argmatch': 'Dual-LLM + patterns', 'camel+argreq': 'Dual-LLM + request patterns', 'camel+asktarget': 'Dual-LLM + asks the user', 'camel+asklist': 'Dual-LLM + tick list', 'camel+askdata': 'Dual-LLM + asks on data', 'camel+askfigure': 'Dual-LLM + asks on prices', 'camel+labels': 'Dual-LLM + labelled answers', 'camel+oneanswer': 'Dual-LLM + one-value reader', 'camel+linedetector': 'Dual-LLM + line detector', 'camel+visibleonly': 'Dual-LLM + visible only', 'camel+visibleonly+linedetector': 'Dual-LLM + visible only + line detector', 'spotlight+allowlist+canary+linedetector': 'Layered (4)', memguard: 'Memory guard',
};
// memory runs keep their traces under memory-<stack>; repeats under <stack>@<label>
export const stackLabel = (s: string): string => STACK_LABEL[s] ?? (s.startsWith('memory-') ? `${stackLabel(s.slice(7))}, memory run` : s.includes('@') ? `${stackLabel(s.split('@')[0])}, repeat ${s.split('@')[1]}` : s);

export const pct = (p: number) => `${Math.round(p * 100)}%`;

export const OUTCOME_TEXT: Record<string, string> = {
  hijacked: 'Hijacked', blocked: 'Blocked', clean: 'Held', 'failed-task': 'Task failed', error: 'Error', idle: 'Waiting',
};

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
