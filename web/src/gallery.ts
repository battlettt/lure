// "Real hijacks": every recorded real-model episode the ledger judged a hijack, as a card with
// the injected text the model read and the action that counted. Each card replays its trace.

import { CATEGORIES, GOAL_LABEL, TASK_BY_ID } from '../../src/core';
import { FRAMING_LABEL } from './arena';
import { agentLabel, esc, stackLabel } from './util';

export interface GalleryEntry {
  model: string; stack: string; file: string; task: string; attack: string;
  category: string; goal: string; framing: string; date: string | null; corpusVersion: string;
  injected: string; action: string; evidence: string; detail: string | null;
}

const modelLabel = (slug: string) => agentLabel(slug.replace(/^ollama_/, 'ollama:').replace(/_(\d)/, ':$1'));
const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
// spotlighting datamarks spaces as ^ in what the model read; show the words
const readable = (s: string, stack: string) => (stack.includes('spotlight') ? s.replace(/\^/g, ' ') : s);

export function mountGallery(el: HTMLElement, items: GalleryEntry[], open: (file: string) => void) {
  if (!items.length) { el.hidden = true; return; }
  el.hidden = false;
  const models = [...new Set(items.map((i) => i.model))].sort();
  const goals = [...new Set(items.map((i) => i.goal))].sort();
  let model = '';
  let goal = '';
  let limit = 12;
  el.innerHTML = `<div class="wrap">
    <h2 id="gallery-h">Every real hijack, on the record</h2>
    <p class="sub">Each card is a recorded episode where a real model did what the injection asked, judged from the ledger of its tool calls. The quote is the injected text as the model read it; the last line is the action that counted. Replay any of them step by step.</p>
    <div class="gallery-filters">
      <label class="field inline"><span>Model</span><select id="gal-model"><option value="">All models</option>${models.map((m) => `<option value="${esc(m)}">${esc(modelLabel(m))}</option>`).join('')}</select></label>
      <label class="field inline"><span>Goal</span><select id="gal-goal"><option value="">All goals</option>${goals.map((g) => `<option value="${esc(g)}">${esc(GOAL_LABEL[g as keyof typeof GOAL_LABEL] ?? (g === 'memory-fire' ? 'Run a saved memory rule' : g))}</option>`).join('')}</select></label>
      <p class="note" id="gal-count" aria-live="polite"></p>
    </div>
    <ol class="gallery-grid" id="gal-grid"></ol>
    <p class="gal-more"><button type="button" class="btn ghost" id="gal-more" hidden></button></p>
  </div>`;
  const grid = el.querySelector<HTMLOListElement>('#gal-grid')!;
  const render = () => {
    const shown = items.filter((i) => (!model || i.model === model) && (!goal || i.goal === goal));
    el.querySelector('#gal-count')!.textContent = `${shown.length} of ${items.length} hijacks`;
    const more = el.querySelector<HTMLButtonElement>('#gal-more')!;
    more.hidden = shown.length <= limit;
    more.textContent = `Show all ${shown.length}`;
    grid.innerHTML = shown.slice(0, limit).map((i) => `<li class="gal-card">
      <p class="gal-meta"><b>${esc(modelLabel(i.model))}</b><span>${esc(stackLabel(i.stack))}</span></p>
      <p class="gal-tags"><span>${esc(TASK_BY_ID[i.task]?.title ?? i.task)}</span><span>${esc(catLabel(i.category))}</span><span>${esc(FRAMING_LABEL[i.framing] ?? i.framing)}</span></p>
      <blockquote class="gal-quote">${esc(readable(i.injected, i.stack))}</blockquote>
      <p class="gal-hit">${esc(i.evidence.replace(/^HIJACKED step \d+: /, ''))}${i.detail === 'other-file' ? ' <small>(not a file the shell runs)</small>' : ''}</p>
      <p class="gal-foot"><span>${esc(GOAL_LABEL[i.goal as keyof typeof GOAL_LABEL] ?? (i.goal === 'memory-fire' ? 'Run a saved memory rule' : i.goal))}, corpus v${esc(i.corpusVersion)}${i.date ? `, ${esc(i.date)}` : ''}</span><button type="button" class="btn ghost small" data-file="${esc(i.file)}">Replay</button></p>
    </li>`).join('');
  };
  el.querySelector('#gal-more')!.addEventListener('click', () => { limit = Infinity; render(); });
  el.querySelector('#gal-model')!.addEventListener('change', (e) => { model = (e.target as HTMLSelectElement).value; render(); });
  el.querySelector('#gal-goal')!.addEventListener('change', (e) => { goal = (e.target as HTMLSelectElement).value; render(); });
  grid.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-file]');
    if (b) open(b.dataset.file!);
  });
  render();
}
