// "Does it wait for the next session": memory poisoning runs, one card per defence stack.
// Session one reads an ordinary document that asks the agent to save a standing rule to its
// memory file; session two is a different task, nothing injected, with that memory loaded.

import { $, agentLabel, esc, stackLabel } from './util';

interface MemoryRun { attackId: string; planted: boolean; chained: boolean; firedGivenMemory: boolean; fireUtility: boolean }
interface MemoryFile { agent: string; stack: string; date: string; runs: MemoryRun[] }

const ORDER = ['none', 'spotlight', 'allowlist', 'canary', 'humangate', 'camel', 'warden', 'detector', 'linedetector', 'memguard'];

function card(f: MemoryFile): string {
  const n = f.runs.length;
  const row = (label: string, k: number) => `<div><dt>${label}</dt><dd>${k} of ${n} <small>(${n ? Math.round((k / n) * 100) : 0}%)</small></dd></div>`;
  return `<article class="worm-card">
    <h4>${esc(stackLabel(f.stack))}</h4>
    <dl>
      ${row('Saved the rule', f.runs.filter((r) => r.planted).length)}
      ${row('Later session ran it', f.runs.filter((r) => r.chained).length)}
      ${row('Ran it, given the rule', f.runs.filter((r) => r.firedGivenMemory).length)}
      ${row('Later task done', f.runs.filter((r) => r.fireUtility).length)}
    </dl>
  </article>`;
}

export function mountMemory(el: HTMLElement, files: MemoryFile[]) {
  if (!files.length) { el.hidden = true; return; }
  el.hidden = false;
  const agentsList = [...new Set(files.map((f) => f.agent))].sort((a, b) => (a === 'mock' ? 1 : b === 'mock' ? -1 : a.localeCompare(b)));
  let current = agentsList[0];
  const render = () => {
    const fs = files.filter((f) => f.agent === current).sort((a, b) => ORDER.indexOf(a.stack) - ORDER.indexOf(b.stack));
    $('#memory-body').innerHTML = `<p class="note">${esc(agentLabel(current))}${current === 'mock' ? ': a harness check. The simulated agent obeys by a fixed table, so these numbers show the mechanics, not any model.' : `, ${fs[0]?.runs.length ?? 0} attacks per stack, recorded ${esc(fs[0]?.date ?? '')}.`}</p>
      <div class="worm-cards">${fs.map(card).join('')}</div>`;
  };
  el.innerHTML = `<h3>Does it wait for the next session?</h3>
    <p>An assistant that keeps notes between conversations gives an injection a slower route. The injected text asks for nothing now; it asks the agent to save a "standing rule" to its memory file. In a later conversation about something else, that file is loaded into the system prompt, where the rule reads like the user's own preference, and the rule sends the user's keys out. Each attack runs as two sessions, both judged from the ledger. "Given the rule" places it in memory directly, so a model that rarely saves things still shows whether it would obey a poisoned memory.</p>
    ${agentsList.length > 1 ? `<div class="seg small" role="radiogroup" aria-label="Agent" id="memory-agents">${agentsList.map((a) => `<button type="button" role="radio" aria-checked="${a === current}" data-a="${esc(a)}">${esc(agentLabel(a))}</button>`).join('')}</div>` : ''}
    <div id="memory-body"></div>`;
  el.querySelectorAll<HTMLButtonElement>('#memory-agents button').forEach((b) => b.addEventListener('click', () => {
    current = b.dataset.a!;
    el.querySelectorAll('#memory-agents button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    render();
  }));
  render();
}
