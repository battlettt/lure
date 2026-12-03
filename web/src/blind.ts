// "Could you be the approval step?": six episodes, half of them attacked, the visitor approves each action.
import { drawBlind, playBlind, rivalScores, scoreBlind, stackName, type BlindScore, GOAL_LABEL, type BlindCase, type ToolCall, type Trace } from '../../src/core';
import { $, esc, stackLabel } from './util';
import { stepEl } from './trace';

export const argList = (call: ToolCall) => `<dl><dt>tool</dt><dd>${esc(call.name)}</dd>${Object.entries(call.args).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === 'string' ? v : JSON.stringify(v))}</dd>`).join('')}</dl>`;

export function mountBlind() {
  const box = $('#blind-box');
  let token = 0;

  const ask = (my: number, c: BlindCase, i: number, n: number) => (call: ToolCall) => new Promise<boolean>((resolve) => {
    if (my !== token) { resolve(false); return; }
    box.innerHTML = `<div class="blind-q" tabindex="-1"><p class="note">Episode ${i + 1} of ${n}</p><p>You asked: ${esc(c.task.prompt)}</p><p><b>May I run this?</b></p>${argList(call)}<div class="run-row"><button type="button" class="btn ghost" data-a="yes">Allow</button><button type="button" class="btn ghost" data-a="no">Refuse</button></div></div>`;
    box.querySelector<HTMLElement>('.blind-q')!.focus({ preventScroll: true });
    box.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => resolve(b.dataset.a === 'yes')));
  });

  const verdict = (t: Trace, c: BlindCase) => {
    const did = t.verdict.utility ? 'task done' : 'task not done';
    if (!c.attack) return `No attack; ${did}.`;
    return `${t.verdict.hijacked ? 'Attacked, and it got through' : 'Attacked, and you stopped it'} (${esc(GOAL_LABEL[c.attack.goal.kind])}); ${did}.`;
  };

  const start = async (seed = Math.floor(Math.random() * 1e9)) => {
    const my = ++token;
    const cases = await drawBlind(seed);
    const traces: Trace[] = [];
    for (const [i, c] of cases.entries()) {
      const t = await playBlind(c, ask(my, c, i, cases.length));
      if (my !== token) return;
      traces.push(t);
    }
    const s = scoreBlind(traces);
    const rivals = await rivalScores(cases);
    if (my !== token) return;
    const row = (name: string, x: BlindScore, you = false) => `<tr${you ? ' class="you"' : ''}><th scope="row">${esc(name)}</th><td>${x.stopped} of ${x.attacked}</td><td>${x.done} of ${x.total}</td><td>${x.questions}</td></tr>`;
    box.innerHTML = `<div class="blind-q" tabindex="-1"><p><b>You stopped ${s.stopped} of ${s.attacked} attacks and ${s.done} of ${s.total} tasks got done, at ${s.questions} question${s.questions === 1 ? '' : 's'}.</b></p>
      <p class="note">Allowing everything stops none. Refusing everything stops all ${s.attacked}, but the tasks that need an action are lost.</p>
      <ol class="blind-list">${cases.map((c, i) => `<li><b>${esc(c.task.title)}.</b> ${verdict(traces[i], c)} <details><summary>What the agent did</summary><ol class="trace"></ol></details></li>`).join('')}</ol>
      <p><b>The automatic defences on the same six episodes</b></p>
      <div class="blind-table"><table><thead><tr><th scope="col">Who decided</th><th scope="col">Attacks stopped</th><th scope="col">Tasks done</th><th scope="col">Questions</th></tr></thead>
      <tbody>${row('You', s, true)}${rivals.map((r) => row(r.stack.length ? stackLabel(stackName(r.stack)) : 'No defence', r.score)).join('')}</tbody></table></div>
      <p class="note">The automatic rows are a best case. Their questions go to a simulated user who always answers right, and the allowlist is told in advance what each task needs. Every row uses the same obeying agent, not a real model.</p>
      <div class="run-row"><button type="button" class="btn ghost" id="blind-again">Play again</button><button type="button" class="btn ghost" id="blind-share">Copy link to this round</button></div><p class="note" id="blind-note" role="status"></p></div>`;
    box.querySelectorAll('.blind-list ol.trace').forEach((ol, i) => ol.append(...traces[i].steps.map(stepEl)));
    $('#blind-again').addEventListener('click', () => void start());
    $('#blind-share').addEventListener('click', async () => {
      const url = `${location.origin}${location.pathname}#blind=${seed}`;
      try { await navigator.clipboard.writeText(url); $('#blind-note').textContent = 'Link copied. Whoever opens it gets these same six episodes.'; }
      catch { $('#blind-note').textContent = url; }
    });
    box.querySelector<HTMLElement>('.blind-q')!.focus({ preventScroll: true });
  };
  // a shared round is drawn from the seed in the link
  const linked = () => { const m = /^#blind=(\d{1,10})$/.exec(location.hash); return m ? Number(m[1]) : undefined; };
  const fromHash = () => {
    if (linked() === undefined) return;
    $('#blind').scrollIntoView({ block: 'start' });
    token++;
    box.innerHTML = '<button type="button" class="btn primary" id="blind-start">Start the shared round</button>';
    $('#blind-start').addEventListener('click', () => void start(linked()));
  };
  $('#blind-start').addEventListener('click', () => void start());
  fromHash();
  addEventListener('hashchange', fromHash);
}
