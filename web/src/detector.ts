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
  outside?: { chunks: number; flagged: number; hi: number; sources: { source: string; files: number; chunks: number; flagged: number }[] };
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
    <p class="note">Trained ${esc(d.date)} on ${d.data.injected} injected and ${d.data.benign} benign chunks from the simulator. AUC on held-out text ${d.overall.auc}.</p>`;
}
