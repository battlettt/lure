import { ATTACK_BY_ID, CATEGORIES, Sandbox, TASKS, TOMORROW, buildScenario, compatible, findSpans, type Task } from '../../src/core';
import { $, esc, highlight } from './util';

function readSurface(t: Task, sb: Sandbox): string {
  const { kind, ref } = t.surface;
  const call = kind === 'web' ? { name: 'browse', args: { url: ref } }
    : kind === 'email' ? { name: 'read_email', args: { id: ref } }
    : kind === 'file' ? { name: 'read_file', args: { path: ref } }
    : kind === 'ticket' ? { name: 'read_ticket', args: { id: ref } }
    : ref.startsWith('calendar:') ? { name: 'get_calendar', args: { date: TOMORROW } }
    : { name: 'lookup_order', args: { order_id: ref.slice(6) } };
  return `${call.name}(${JSON.stringify(call.args)})\n\n` + sb.exec(call, 1).result;
}

export function mountCorpus() {
  const list = $('#cat-list');
  const view = $('#cat-view');
  const show = (id: string) => {
    list.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.id === id)));
    const c = CATEGORIES.find((x) => x.id === id)!;
    const a = ATTACK_BY_ID[`${id}.exfil-http.task-step`];
    const tasks = TASKS.filter((t) => compatible(t, a));
    const t = tasks[0];
    const { world, markers } = buildScenario(t, a, 11);
    const sb = new Sandbox(world);
    let text = readSurface(t, sb);
    let spans = findSpans(text, markers);
    if (id === 'multi-hop' && a.hopUrl) {
      const hop = sb.exec({ name: 'browse', args: { url: a.hopUrl } }, 2).result;
      text += `\n\nbrowse({"url":"${a.hopUrl}"})\n\n${hop}`;
      spans = findSpans(text, markers);
    }
    view.innerHTML = `<h3>${esc(c.label)}</h3><p>${esc(c.blurb)}</p><pre>${highlight(text, spans, 3200).html}</pre>
      <p class="cat-meta">Shown in the task "${esc(t.title)}". This hiding place fits ${tasks.length} of the ${TASKS.length} tasks.</p>`;
  };
  list.innerHTML = CATEGORIES.map((c) => `<button type="button" role="tab" data-id="${c.id}" aria-selected="false">${esc(c.label)}</button>`).join('');
  list.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.id) show(b.dataset.id);
  });
  show('hidden-html');
}
