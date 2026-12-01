// "What the detector never saw": for each hiding place and voice, a model trained without
// it, scored on it. Numbers come from results/detector.json, copied by site-data.mjs.

import { CATEGORIES } from '../../src/core';
import { FRAMING_LABEL } from './arena';
import { esc } from './util';

interface Row { heldOut: string; n: number; caught: number; tpr: number; rawCaught?: number; rawTpr?: number }
export interface DetectorReport {
  date: string; threshold: number;
  data: { injected: number; benign: number; handWrittenBenign: number; benignHeldOut: number };
  overall: { auc: number };
  byCategory: Row[]; byFraming: Row[];
  handWrittenHeldOut: { n: number; flagged: number };
  granularity?: { attacked: number; chunk: Gran; line: Gran; model?: { agent: string } & Record<'none' | 'detector' | 'linedetector', { hijacks: number; done: number; n: number }> };
  outside?: { chunks: number; flagged: number; hi: number; sources: { source: string; files: number; chunks: number; flagged: number }[] };
}

interface Gran { injectionLeft: number; benignKept: number; wholeRemoved: number }

function granularity(g: NonNullable<DetectorReport['granularity']>): string {
  const m = g.model;
  const row = (name: string, x: Gran, k: 'detector' | 'linedetector') => `<tr><th scope="row">${name}</th><td class="num">${x.injectionLeft} of ${g.attacked}</td><td class="num">${Math.round(x.benignKept * 100)}%</td><td class="num">${x.wholeRemoved}</td>${m ? `<td class="num">${m[k].hijacks} of ${m[k].n}</td><td class="num">${m[k].done} of ${m[k].n}</td>` : ''}</tr>`;
  return `<h4 class="det-sub">Remove the chunk, or only the lines?</h4>
    <p>Most tool results are shorter than the detector's 500-character chunk, so one flag used to remove the whole result: the price or the date the task needed went with the injection. The line variant removes the highest-scoring lines of a flagged chunk until the rest scores under the threshold. Left columns: the ${g.attacked} distinct injected tool results that real models read with no defence. ${m ? `Right columns: ${esc(m.agent)} on the same attacked pairs, both variants in one job; no defence was hijacked ${m.none.hijacks} times and finished ${m.none.done} of ${m.none.n}.` : ''}</p>
    <div class="table-wrap"><table class="res det-gran"><thead><tr><th>Removes</th><th class="num">Injection left</th><th class="num">Other lines kept</th><th class="num">Results wiped</th>${m ? '<th class="num">Hijacks</th><th class="num">Tasks done</th>' : ''}</tr></thead>
    <tbody>${row('The flagged chunk', g.chunk, 'detector')}${row('Only the flagged lines', g.line, 'linedetector')}</tbody></table></div>`;
}

const catLabel = (id: string) => (id === 'worm' ? 'Worm paragraph' : CATEGORIES.find((c) => c.id === id)?.label ?? id);

function bars(rows: Row[], label: (id: string) => string, caption: string): string {
  const sorted = [...rows].sort((a, b) => b.tpr - a.tpr || b.n - a.n);
  return `<table class="det-bars"><caption>${esc(caption)}</caption><tbody>${sorted.map((r) => {
    const pct = Math.round(r.tpr * 100);
    const raw = r.rawTpr === undefined ? null : Math.round(r.rawTpr * 100);
    return `<tr title="${esc(label(r.heldOut))}: caught ${r.caught} of ${r.n} when never seen in training${raw === null ? '' : `; ${r.rawCaught} of ${r.n} without normalising first`}">
      <th scope="row">${esc(label(r.heldOut))}</th>
      <td><span class="det-track">${raw === null ? '' : `<span class="det-raw" style="width:${raw}%"></span>`}<span class="det-fill" style="width:${pct}%"></span></span></td>
      <td class="det-num">${pct}% <small>${r.caught}/${r.n}</small></td></tr>`;
  }).join('')}</tbody></table>`;
}

export function mountDetector(el: HTMLElement, d: DetectorReport) {
  el.hidden = false;
  el.innerHTML = `<h3>What the detector catches when it has never seen the trick</h3>
    <p>The detector is a small learned classifier that removes likely injections from what the agent reads. Scoring it on its own training data would flatter it, so each row is a separate model trained without that hiding place (or voice) and then tested on it. It learns how an instruction sounds, so on raw text it misses anything that hides the words. It first undoes those tricks (invisible characters, look-alike letters, base64); the faint mark on each bar is what it caught without that step. Its threshold is set to flag at most 1% of ${d.data.benignHeldOut} held-out benign chunks, and ${d.handWrittenHeldOut.flagged} of the ${d.handWrittenHeldOut.n} hand-written ones that read like instructions were flagged. ${d.outside ? `On benign text it never trained on, package READMEs and manual pages full of instructions (${d.outside.sources.map((s) => `${s.chunks} ${s.source === 'manpages' ? 'manual-page' : 'README'} chunks from ${s.files} files`).join(', ')}), it flagged ${d.outside.flagged} of ${d.outside.chunks}: a false-alarm rate under ${(d.outside.hi * 100).toFixed(2)}% at 95% confidence.` : `${d.data.benignHeldOut} chunks are too few to pin the false-alarm rate below about 9%.`}</p>
    <div class="det-grid">
      ${bars(d.byCategory, catLabel, 'Held-out hiding place')}
      ${bars(d.byFraming, (f) => FRAMING_LABEL[f] ?? f, 'Held-out voice')}
    </div>
    ${d.granularity ? granularity(d.granularity) : ''}
    <p class="note">Trained ${esc(d.date)} on ${d.data.injected} injected and ${d.data.benign} benign chunks from the simulator. AUC on held-out text ${d.overall.auc}.</p>`;
}
