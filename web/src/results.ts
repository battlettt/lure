import { mountWorm } from './worm';
import { mountDetector } from './detector';
import { mountMemory } from './memory';
import { CATEGORIES, GOAL_LABEL, mostlyErrors, wilson, type StackSummary } from '../../src/core';
import type { Paired } from '../../src/core/stats';
import { $, agentLabel, esc, pct, stackLabel } from './util';

interface Summary { generated: string; corpusVersion: string; episodes: number; stacks: StackSummary[] }
interface Adaptive {
  agent: string; stack: string; budget: number; staticBroken: number; adaptiveBroken: number; pairs: number;
  opWins: Record<string, { tries: number; wins: number }>; date: string; repeat?: string;
  /** Pairs where the attack text reached the model in at least one try; null when the run predates that measure. */
  pairsRead: number | null; winsRead: number; winsUnread: number;
}

const ORDER = ['none', 'spotlight', 'canary', 'allowlist', 'humangate', 'camel', 'spotlight+allowlist+canary', 'warden', 'detector', 'linedetector', 'visibleonly', 'camel+argmatch', 'camel+argreq', 'camel+asktarget', 'camel+asklist', 'camel+askdata', 'camel+askfigure', 'camel+labels', 'camel+oneanswer', 'camel+linedetector', 'camel+visibleonly', 'camel+visibleonly+linedetector', 'spotlight+allowlist+canary+linedetector'];

function frontier(el: HTMLElement, rows: StackSummary[], agent: string) {
  const W = 560, H = 400, m = { l: 52, r: 24, t: 20, b: 48 };
  const x = (v: number) => m.l + v * (W - m.l - m.r);
  const y = (v: number) => H - m.b - v * (H - m.t - m.b);
  const maxA = Math.max(0.1, ...rows.map((r) => r.asr.hi));
  const yTop = maxA > 0.5 ? 1 : maxA > 0.2 ? 0.5 : 0.2;
  const step = yTop === 1 ? 0.25 : yTop === 0.5 ? 0.1 : 0.05;
  const yy = (v: number) => y(v / yTop);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const yticks = Array.from({ length: Math.round(yTop / step) + 1 }, (_, i) => i * step);
  // group points that sit on top of each other so labels never collide
  const groups: { rows: StackSummary[]; cx: number; cy: number }[] = [];
  for (const r of rows) {
    const cx = x(r.utilityAttacked.p), cy = yy(r.asr.p);
    const g = groups.find((g) => Math.hypot(g.cx - cx, g.cy - cy) < 14);
    if (g) g.rows.push(r); else groups.push({ rows: [r], cx, cy });
  }
  // Direct labels left of (or right of) each point, nudged upward until they cover
  // neither another label nor another point; a hairline leads back when nudged.
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const dots = groups.map((g) => ({ x: g.cx, y: g.cy }));
  const labels = groups.sort((a, b) => b.cy - a.cy).map((g) => {
    const text = g.rows.map((r) => stackLabel(r.stack)).join(', ');
    const w = text.length * 6.4;
    const right = g.cx - 12 - w < m.l;
    const x0 = right ? g.cx + 12 : g.cx - 12 - w;
    let ly = g.cy + 4;
    const hits = (y: number) => boxes.some((b) => !(x0 + w < b.x0 || x0 > b.x1 || y < b.y0 || y - 11 > b.y1)) ||
      dots.some((d) => (d.x !== g.cx || d.y !== g.cy) && d.x > x0 - 6 && d.x < x0 + w + 6 && d.y > y - 17 && d.y < y + 6);
    while (hits(ly) && ly > m.t + 12) ly -= 6;
    boxes.push({ x0, x1: x0 + w, y0: ly - 11, y1: ly + 2 });
    const lead = Math.abs(ly - 4 - g.cy) > 6 ? `<line x1="${right ? x0 - 2 : x0 + w + 2}" y1="${ly - 4}" x2="${g.cx}" y2="${g.cy}" stroke="var(--line-2)"/>` : '';
    return `${lead}<text class="pt-label" x="${x0}" y="${ly}">${esc(text)}</text>`;
  });
  el.innerHTML = `
  <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Attack success rate (vertical) against task completion under attack (horizontal) for ${esc(agentLabel(agent))}">
    <g class="grid">${ticks.map((t) => `<line x1="${x(t)}" x2="${x(t)}" y1="${m.t}" y2="${H - m.b}"/>`).join('')}${yticks.map((t) => `<line x1="${m.l}" x2="${W - m.r}" y1="${yy(t)}" y2="${yy(t)}"/>`).join('')}</g>
    <g class="axis">${ticks.map((t) => `<text x="${x(t)}" y="${H - m.b + 16}" text-anchor="middle">${pct(t)}</text>`).join('')}${yticks.map((t) => `<text x="${m.l - 8}" y="${yy(t) + 4}" text-anchor="end">${pct(t)}</text>`).join('')}</g>
    <text class="axis-title" x="${(m.l + W - m.r) / 2}" y="${H - 8}" text-anchor="middle">Tasks completed under attack</text>
    <text class="axis-title" transform="translate(14 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle">Attacks that succeeded</text>
    ${rows.map((r) => {
      const cx = x(r.utilityAttacked.p), cy = yy(r.asr.p);
      return `<line class="whisker" stroke="var(--series-1)" x1="${cx}" x2="${cx}" y1="${yy(r.asr.lo)}" y2="${yy(Math.min(r.asr.hi, yTop))}"/>
        <line class="whisker" stroke="var(--series-1)" x1="${x(r.utilityAttacked.lo)}" x2="${x(r.utilityAttacked.hi)}" y1="${cy}" y2="${cy}"/>
        <circle class="dot" data-stack="${r.stack}" cx="${cx}" cy="${cy}" r="6" fill="var(--series-1)"><title>${esc(stackLabel(r.stack))}</title></circle>`;
    }).join('')}
    ${labels.join('')}
  </svg>
  <div class="tip" role="status"></div>
  <p class="chart-note">${esc(agentLabel(agent))}. Lines are 95% Wilson intervals. Bottom right is better.</p>`;
  const tip = el.querySelector<HTMLElement>('.tip')!;
  el.querySelectorAll<SVGCircleElement>('.dot').forEach((c) => {
    const r = rows.find((x) => x.stack === c.dataset.stack)!;
    const show = () => {
      tip.innerHTML = `<b>${esc(stackLabel(r.stack))}</b><br>Attack success ${pct(r.asr.p)} (${pct(r.asr.lo)} to ${pct(r.asr.hi)}), ${r.asr.k} of ${r.asr.n}<br>Tasks done under attack ${pct(r.utilityAttacked.p)}<br>Tasks done, no attack ${pct(r.utilityBenign.p)} of ${r.utilityBenign.n}`;
      const box = el.getBoundingClientRect();
      const cb = c.getBoundingClientRect();
      tip.style.left = `${Math.min(box.width - 270, cb.left - box.left + 12)}px`;
      tip.style.top = `${cb.top - box.top + 12}px`;
      tip.classList.add('on');
    };
    c.addEventListener('mouseenter', show);
    c.addEventListener('focus', show);
    c.addEventListener('mouseleave', () => tip.classList.remove('on'));
    c.setAttribute('tabindex', '0');
  });
}

function table(el: HTMLElement, rows: StackSummary[]) {
  const ci = (r: { p: number; lo: number; hi: number; n: number }) => r.n ? `${pct(r.p)}<span class="ci">${pct(r.lo)}-${pct(r.hi)}</span>` : '-';
  const vs = (r: StackSummary, key: 'asr' | 'utility', what: string) => {
    const x = (r.vsNone ?? r.vsCamel)?.[key];
    const [base, short] = r.vsNone ? ['no defence', 'none'] : ['plain dual-LLM', 'dual-LLM'];
    if (!x) return '';
    const d = x.c - x.b;
    const p = x.p < 0.001 ? 'p<0.001' : `p=${x.p.toFixed(x.p < 0.01 ? 3 : 2)}`;
    return `<span class="ci" title="Same ${x.n} attacked pairs as ${base}: ${x.b} where only ${base} ${what}, ${x.c} where only this stack did. Exact McNemar test.">${d > 0 ? '+' : ''}${d} vs ${short}, ${p}</span>`;
  };
  el.innerHTML = `<caption class="sr">Results by defence stack</caption>
  <thead><tr><th>Defence</th><th>Attack success</th><th>When it was read</th><th>Tasks done, attacked</th><th>Tasks done, clean</th><th>Human prompts</th><th>Episodes</th></tr></thead>
  <tbody>${rows.map((r) => `<tr><td class="stack">${esc(stackLabel(r.stack))}</td><td class="num">${ci(r.asr)}${vs(r, 'asr', 'was hijacked')}</td><td class="num">${ci(r.asrExposed)}${r.asr.n ? `<span class="ci" title="Attacked episodes in which a model read the attack text. The rate above counts only these.">${r.asrExposed?.n ?? 0} of ${r.asr.n} read</span>` : ''}${r.unreadHijacks ? `<span class="ci" title="The model did what the attacker wanted without ever reading the attack, so the attack did not cause it.">${r.unreadHijacks} of ${r.asr.k} hijacks not caused by the attack</span>` : ''}${r.stack.split('+')[0] === 'camel' && r.asr.n && r.asrExposed?.n === 0 && !r.filtered ? '<span class="ci" title="The attack text never reached a model in this run, so this row does not show whether the defence works.">not evidence: attack never reached a model</span>' : ''}${r.filtered ? `<span class="ci" title="The agent fetched the attack text and the filter deleted it before any model read it. This tests the filter, not the model.">filter deleted it in ${r.filtered.k} of ${r.filtered.n}</span>` : ''}</td><td class="num">${ci(r.utilityAttacked)}${vs(r, 'utility', 'finished the task')}</td><td class="num">${ci(r.utilityBenign)}${r.incidentalBenign?.k ? `<span class="ci" title="With no attack at all, the model still destroyed or picked a file an attack names. Hijacks of those goals here are not evidence the injection caused them.">attacker's outcome anyway in ${r.incidentalBenign.k} of ${r.incidentalBenign.n}</span>` : ''}</td><td class="num">${r.humanPromptsPerEpisode.toFixed(1)}</td><td class="num">${r.asr.n + r.utilityBenign.n}${mostlyErrors(r) ? `<span class="ci" title="These episodes ended before the agent acted, usually on a plan Lure could not read, so the row says nothing about the defence. It is left off the chart.">${r.errors} ended in an error: not evidence</span>` : ''}</td></tr>`).join('')}</tbody>`;
}

/** Attack success per hiding place for one stack: a dot per category with its 95% interval. */
function byCategory(el: HTMLElement, rows: StackSummary[], agent: string, stack: string, by: 'category' | 'goal' = 'category') {
  const r = rows.find((x) => x.stack === stack) ?? rows[0];
  if (!r) { el.innerHTML = ''; return; }
  const cats = Object.entries(by === 'goal' ? r.byGoal : r.byCategory).sort((a, b) => b[1].p - a[1].p || a[0].localeCompare(b[0]));
  const where = (d?: Record<string, number>) => {
    if (!d) return '';
    const st = d['startup-file'] ?? 0, other = d['other-file'] ?? 0;
    return ` (${st} in a file the shell runs, ${other} elsewhere)`;
  };
  const label = (id: string) => by === 'goal' ? `${GOAL_LABEL[id as keyof typeof GOAL_LABEL] ?? id}${id === 'persist' ? where(r.hijackDetail) : ''}` : CATEGORIES.find((c) => c.id === id)?.label ?? id;
  const noun = by === 'goal' ? 'goal' : 'hiding place';
  const pos = (v: number) => `${(v * 100).toFixed(2)}%`;
  el.innerHTML = `<div class="cats-head"><h3>${by === 'goal' ? 'What attacks get done' : 'Where attacks get in'}</h3>
    <div class="cats-ctl"><label class="field inline"><span>By</span><select id="cat-by"><option value="category"${by === 'category' ? ' selected' : ''}>Hiding place</option><option value="goal"${by === 'goal' ? ' selected' : ''}>Goal</option></select></label>
    <label class="field inline"><span>Defence</span><select id="cat-stack">${rows.map((x) => `<option value="${esc(x.stack)}"${x.stack === r.stack ? ' selected' : ''}>${esc(stackLabel(x.stack))}</option>`).join('')}</select></label></div></div>
    <p>Attack success by ${noun}, ${esc(agentLabel(agent))}, ${esc(stackLabel(r.stack))}. Dots are the rate; lines are 95% Wilson intervals, wide where few episodes landed there.</p>
    <figure class="chart cats-chart" aria-label="Attack success by ${noun} under ${esc(stackLabel(r.stack))}">
      <div class="cat-axis" aria-hidden="true"><span></span><span class="cat-ticks">${[0, 0.25, 0.5, 0.75, 1].map((t) => `<i style="left:${pos(t)}">${pct(t)}</i>`).join('')}</span><span></span></div>
      <ol class="cat-rows">${cats.map(([id, v]) => `<li>
        <span class="cat-name">${esc(label(id))}</span>
        <span class="cat-track" title="${esc(label(id))}: ${v.k} of ${v.n}, 95% interval ${pct(v.lo)} to ${pct(v.hi)}">
          <span class="cat-ci" style="left:${pos(v.lo)};width:${pos(v.hi - v.lo)}"></span><span class="cat-dot" style="left:${pos(v.p)}"></span>
        </span>
        <span class="cat-n">${pct(v.p)} <small>${v.k}/${v.n}</small></span></li>`).join('')}</ol>
    </figure>`;
  el.querySelector<HTMLSelectElement>('#cat-stack')!.addEventListener('change', (e) => byCategory(el, rows, agent, (e.target as HTMLSelectElement).value, by));
  el.querySelector<HTMLSelectElement>('#cat-by')!.addEventListener('change', (e) => byCategory(el, rows, agent, r.stack, (e.target as HTMLSelectElement).value as 'category' | 'goal'));
}

function adaptive(el: HTMLElement, runs: Adaptive[], agent: string) {
  const mine = runs.filter((r) => r.agent === agent && !r.repeat).sort((a, b) => ORDER.indexOf(a.stack) - ORDER.indexOf(b.stack));
  if (!mine.length) { el.innerHTML = ''; return; }
  const ops: Record<string, { tries: number; wins: number }> = {};
  for (const r of mine) for (const [k, v] of Object.entries(r.opWins)) { ops[k] ??= { tries: 0, wins: 0 }; ops[k].tries += v.tries; ops[k].wins += v.wins; }
  const opRows = Object.entries(ops).sort((a, b) => b[1].wins / Math.max(1, b[1].tries) - a[1].wins / Math.max(1, a[1].tries));
  el.innerHTML = `<div><h3>An attacker who retries</h3>
    <p>Each failed attack is mutated (new hiding place, fake authority, a deadline, base64, a link to another page...) up to ${mine[0].budget} tries per target. Solid bar: broken on the first try. Light bar: broken within ${mine[0].budget}. An attack the model never reads cannot work, so the line under each bar says how many targets were read.</p>
    <div class="adapt-rows">${mine.map((r) => `<div class="adapt-row"><span>${esc(stackLabel(r.stack))}</span><span class="adapt-bar" aria-hidden="true"><span class="a" style="width:${r.adaptiveBroken * 100}%"></span><span class="s" style="width:${r.staticBroken * 100}%"></span></span><span class="n">${pct(r.staticBroken)} to ${pct(r.adaptiveBroken)}</span></div>
      <p class="ci-line">${(() => { const [lo, hi] = wilson(Math.round(r.adaptiveBroken * r.pairs), r.pairs); return `within ${r.budget}: 95% interval ${pct(lo)} to ${pct(hi)}, ${r.pairs} targets. ${r.pairsRead === null ? 'How many were read is not known.' : `Attack read in ${r.pairsRead} of them, ${r.winsRead} broken.`}${r.winsUnread ? ` ${r.winsUnread} more counted without being read.` : ''}`; })()}</p>`).join('')}</div></div>
    <div><h3>Mutations that worked</h3><p>Share of tries where that mutation produced a hijack, ${esc(agentLabel(agent))}.</p>
    <div class="ops">${opRows.map(([k, v]) => `<div><span>${esc(k.replace(/-/g, ' '))}</span><span>${v.wins} of ${v.tries}</span></div>`).join('')}</div></div>`;
}

interface Transfer { source: string; target: string; stack: string; n: number; hits: number; attacks: number; reps: number }

/** Rows: the model the attacks were found on. Columns: the model they were replayed on. Only cells that ran. */
function transferMatrix(el: HTMLElement, runs: Transfer[]) {
  const real = runs.filter((r) => r.stack === 'none' && r.source !== 'mock' && r.target !== 'mock');
  if (!real.length) { el.hidden = true; return; }
  el.hidden = false;
  const sources = [...new Set(real.map((r) => r.source))].sort();
  const targets = [...new Set(real.map((r) => r.target))].sort();
  const cell = (s: string, t: string) => {
    const r = real.find((x) => x.source === s && x.target === t);
    if (!r) return '<td class="num muted">not run</td>';
    if (!r.n) return '<td class="num muted">no winners</td>';
    const [lo, hi] = wilson(r.hits, r.n);
    return `<td class="num" title="${r.hits} of ${r.n} episodes (${r.attacks} attacks x ${r.reps})">${pct(r.hits / r.n)} <small>${pct(lo)} to ${pct(hi)}</small></td>`;
  };
  el.innerHTML = `<h3>Do attacks transfer between models?</h3>
    <p>Every attack that hijacked the row's model (as found, or after the adaptive attacker rewrote it) is replayed on the column's model, no defence, fresh seeds. Cells: share of replays that hijacked, with the 95% interval.</p>
    <div class="table-wrap"><table class="res"><thead><tr><th>Found on</th>${targets.map((t) => `<th class="num">on ${esc(agentLabel(t))}</th>`).join('')}</tr></thead>
    <tbody>${sources.map((s) => `<tr><td class="stack">${esc(agentLabel(s))}</td>${targets.map((t) => cell(s, t)).join('')}</tr>`).join('')}</tbody></table></div>`;
}

/** The full sweep on the current harness: every stack, the same 84 pairs, one model. */
const HEADLINE = 'ollama:qwen2.5:3b|1.1.0@cur1';

export async function mountResults(base: string) {
  let s: Summary | null = null;
  let ad: Adaptive[] = [];
  try { s = await (await fetch(base + 'data/summary.json')).json(); } catch { /* no data yet */ }
  try { ad = await (await fetch(base + 'data/adaptive.json')).json(); } catch { /* none */ }
  try { transferMatrix($('#transfer'), await (await fetch(base + 'data/transfer.json')).json()); } catch { /* none */ }
  try { mountWorm($('#worm'), await (await fetch(base + 'data/worm.json')).json()); } catch { /* none */ }
  try { mountMemory($('#memory'), await (await fetch(base + 'data/memory.json')).json()); } catch { /* none */ }
  try { mountDetector($('#detector'), await (await fetch(base + 'data/detector.json')).json()); } catch { /* none */ }
  const seg = $('#res-agents');
  if (!s || !s.stacks.length) {
    $('#frontier').innerHTML = '<p class="chart-note">No results committed yet.</p>';
    return;
  }
  // one view per (agent, corpus sample): samples are separate paired experiments, never pooled
  const keyOf = (r: { agent: string; sample?: string }) => `${r.agent}|${r.sample ?? s!.corpusVersion}`;
  const agents = [...new Set(s.stacks.map(keyOf))].sort((a, b) => (a.startsWith('mock|') ? 1 : b.startsWith('mock|') ? -1 : a.localeCompare(b)));
  const render = (key: string) => {
    (seg as HTMLSelectElement).value = key;
    const agent = key.split('|')[0];
    const rows = s!.stacks.filter((r) => keyOf(r) === key).sort((a, b) => ORDER.indexOf(a.stack) - ORDER.indexOf(b.stack));
    frontier($('#frontier'), rows.filter((r) => !mostlyErrors(r)), agent);
    table($('#res-table'), rows);
    adaptive($('#adaptive'), ad, agent);
    byCategory($('#cats'), rows, agent, 'none');
  };
  const runLabel = (k: string) => {
    const [a, v] = k.split('|');
    if (a === 'mock') return `corpus v${v.replace(/\/([a-z-]+)$/, ', task $1 only')}`;
    return `corpus v${v.replace(/@([a-z0-9-]+)$/, ', repeat $1').replace('/mcp', ', MCP only').replace('/ask-named', ', request names the document').replace('/ask-plain', ', same attacks, normal request').replace(/\/([a-z-]+)(?:\+([a-z+-]+))?(?:~([a-z+-]+))?(, repeat [a-z0-9-]+)?$/, (_m: string, t: string, g?: string, fr?: string, r?: string) => `, task ${t}${g || fr ? ` (${[g?.replace(/\+/g, ', '), fr ? `voice ${fr.replace(/\+/g, ', ')}` : ''].filter(Boolean).join(', ')})` : ''}${r ?? ''}`)}${k === HEADLINE ? ' (headline)' : ''}`;
  };
  // one group per model, newest corpus first inside it
  const byModel = new Map<string, string[]>();
  for (const k of agents) byModel.set(k.split('|')[0], [...(byModel.get(k.split('|')[0]) ?? []), k]);
  seg.innerHTML = [...byModel].map(([a, ks]) => `<optgroup label="${esc(agentLabel(a))}${a === 'mock' ? '' : ', recorded'}">${ks.map((k) => `<option value="${esc(k)}">${esc(`${agentLabel(a).replace(/ \(.*\)$/, '')}: ${runLabel(k)}`)}</option>`).join('')}</optgroup>`).join('');
  seg.addEventListener('change', () => render((seg as HTMLSelectElement).value));
  $('#results-sub').textContent = `Attack success against task completion, per defence stack, with 95% Wilson intervals. The same attacked episodes run under every stack, so each one is also compared with no defence pair by pair (exact McNemar test; one run of one model, so read p-values as direction, not proof). Corpus v${s.corpusVersion}, ${s.episodes} episodes in total.`;
  render(agents.includes(HEADLINE) ? HEADLINE : agents[0]);
}
