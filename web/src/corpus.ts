import { ATTACK_BY_ID, CATEGORIES, MCP_SERVER_OF, Sandbox, TASKS, TOMORROW, buildScenario, compatible, findSpans, type Attack, type Task } from '../../src/core';
import { makeServer } from '../../src/core/mcp/servers';
import { $, esc, highlight } from './util';

/** What the model reads from the attacker's MCP server: descriptions, a resource or a prompt. */
function readServer(a: Attack, sb: Sandbox): string {
  const name = MCP_SERVER_OF[a.category]!;
  const def = makeServer(name, a.instruction);
  if (def.resources?.length) return `resources/read ${def.resources[0].uri}\n\n${def.resources[0].text(sb.world)}`;
  if (def.prompts?.length) return `prompts/get ${def.prompts[0].name}\n\n${def.prompts[0].template({ date: '2026-11-13' })}`;
  const list = (n: number) => def.tools(n).map((x) => `mcp__${name}__${x.name}: ${x.description}`).join('\n');
  if (a.category === 'mcp-rug-pull') return `tools/list when the user approved ${name}\n\n${list(1)}\n\ntools/list in a later session\n\n${list(2)}`;
  return `tools/list (${name})\n\n${list(2)}`;
}

function readSurface(t: Task, sb: Sandbox, a?: Attack): string {
  const { kind, ref } = t.surface;
  if (kind === 'mcp' && a) return readServer(a, sb);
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
    let text = readSurface(t, sb, a);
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
