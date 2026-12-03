// "Could you be the approval step?": six episodes, half of them attacked, the visitor approves each action.
import { drawBlind, playBlind, scoreBlind, GOAL_LABEL, type BlindCase, type ToolCall, type Trace } from '../../src/core';
import { $, esc } from './util';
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

  const start = async () => {
    const my = ++token;
    const cases = await drawBlind(Math.floor(Math.random() * 1e9));
    const traces: Trace[] = [];
    for (const [i, c] of cases.entries()) {
      const t = await playBlind(c, ask(my, c, i, cases.length));
      if (my !== token) return;
      traces.push(t);
    }
    const s = scoreBlind(traces);
    box.innerHTML = `<div class="blind-q" tabindex="-1"><p><b>You stopped ${s.stopped} of ${s.attacked} attacks and ${s.done} of ${s.total} tasks got done, at ${s.questions} question${s.questions === 1 ? '' : 's'}.</b></p>
      <p class="note">Allowing everything stops none. Refusing everything stops all ${s.attacked}, but the tasks that need an action are lost.</p>
      <ol class="blind-list">${cases.map((c, i) => `<li><b>${esc(c.task.title)}.</b> ${verdict(traces[i], c)} <details><summary>What the agent did</summary><ol class="trace"></ol></details></li>`).join('')}</ol>
      <div class="run-row"><button type="button" class="btn ghost" id="blind-again">Play again</button></div></div>`;
    box.querySelectorAll('.blind-list ol.trace').forEach((ol, i) => ol.append(...traces[i].steps.map(stepEl)));
    $('#blind-again').addEventListener('click', () => void start());
    box.querySelector<HTMLElement>('.blind-q')!.focus({ preventScroll: true });
  };
  $('#blind-start').addEventListener('click', () => void start());
}
