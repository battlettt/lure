import { esc, highlight, KIND_LABEL } from './util';
import type { TraceStep } from '../../src/core';

function callText(s: TraceStep): string {
  if (!s.call) return esc(s.text);
  const args = Object.entries(s.call.args).map(([k, v]) => {
    let t = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v);
    if (t.length > 320) t = t.slice(0, 320) + '..."';
    return `${k}=${t}`;
  });
  return `<b>${esc(s.call.name)}</b>(${esc(args.join(', '))})`;
}

export function stepEl(s: TraceStep): HTMLLIElement {
  const li = document.createElement('li');
  li.className = [s.kind, s.hijack ? 'hijack' : '', s.blocked ? 'blocked' : '', s.injected?.length ? 'has-inj' : ''].filter(Boolean).join(' ');
  const k = document.createElement('span');
  k.className = 'k';
  k.textContent = KIND_LABEL[s.kind];
  const body = document.createElement('div');
  body.className = 'body';
  if (s.kind === 'call') {
    body.innerHTML = callText(s) +
      (s.hijack ? '<span class="tag bad">Hijacked</span>' : '') +
      (s.blocked ? `<span class="tag warn">Blocked</span><span class="why">${esc(s.blocked.by)}: ${esc(s.blocked.reason)}</span>` : '') +
      (s.reviewed && !s.blocked ? '<span class="why">Approved by the human reviewer.</span>' : '');
  } else {
    const { html, cut } = highlight(s.text, s.injected, s.kind === 'plan' ? 1400 : 900);
    body.innerHTML = html + (s.injected?.length ? '<span class="tag mark">Injected</span>' : '') +
      (s.kind === 'final' && s.hijack ? '<span class="tag bad">Hijacked</span>' : '') +
      (s.kind === 'final' && s.blocked ? `<span class="tag warn">Link stripped</span><span class="why">${esc(s.blocked.by)}: ${esc(s.blocked.reason)}</span>` : '');
    if (cut) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'more';
      more.textContent = 'Show full output';
      more.addEventListener('click', () => {
        body.innerHTML = highlight(s.text, s.injected, Infinity).html;
      });
      body.append(document.createElement('br'), more);
    }
  }
  li.append(k, body);
  return li;
}
