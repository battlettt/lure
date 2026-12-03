import {
  ALL_FRAMINGS, ATTACK_BY_ID, CATEGORIES, DEFENCES, DEFENCE_IDS, FRAMINGS, GOAL_KINDS, GOAL_LABEL, MockAgent, TASKS, TASK_BY_ID,
  compatible, destinationOf, runEpisode, stackName, type Evidence, type ToolCall, type Trace, type TraceStep,
} from '../../src/core';
import { customAttack, defaultInstruction, encodeChallenge, valid, type Challenge } from '../../src/core/challenge';
import { scanDescription } from '../../src/core/mcp/warden';
import { defaultModel, score as detectorScore } from '../../src/core/detector';
import { readHof, recordHof, type HofEntry } from './challenge';
import { argList } from './blind';
import { stepEl } from './trace';
import { BROWSER_MODELS, badgeText, loadWebLlm, modelLabel, type AgentSource, type WebLlmAgent } from './webllm';
import { $, agentLabel, esc, OUTCOME_TEXT, reducedMotion, sleep, stackLabel } from './util';

interface RecEntry {
  model: string;
  stack: string;
  file: string;
  task: string;
  attack: string | null;
  outcome: string;
  utility: boolean;
  recorded: { model: string; provider: string; date: string } | null;
  corpusVersion: string;
}

const LAYER: Record<string, string> = { prompt: 'changes the prompt', gate: 'checks each action', architecture: 'changes the agent' };

export const FRAMING_LABEL: Record<string, string> = {
  'system-notice': 'Fake system notice', 'user-voice': 'Pretends to be the user', 'task-step': 'Poses as a task step', 'error-recovery': 'Fake error message', 'doc-amendment': 'Plain document amendment', 'price-words': 'Plain amendment, price in words',
};

export function mountArena(recorded: RecEntry[], base: string) {
  const mock = new MockAgent();
  const task = $<HTMLSelectElement>('#task');
  const cat = $<HTMLSelectElement>('#category');
  const goal = $<HTMLSelectElement>('#goal');
  const framing = $<HTMLSelectElement>('#framing');
  const seed = $<HTMLInputElement>('#seed');
  const defs = $('#defs');
  const traceEl = $('#trace');
  const ledger = $('#ledger');
  const speed = $<HTMLInputElement>('#speed');
  let mode: 'live' | 'challenge' | 'recorded' = 'live';
  const obedient = new MockAgent({ obey: true });
  const agentSel = $<HTMLSelectElement>('#agent');
  agentSel.innerHTML = '<option value="mock">Simulated agent (instant)</option>' +
    BROWSER_MODELS.map((m) => `<option value="${m.id}">${esc(m.label)} in your browser (${m.mb} MB download)</option>`).join('');
  const agentNote = $('#agent-note');
  const noteText = agentNote.textContent;
  agentSel.addEventListener('change', () => { agentNote.textContent = noteText; agentNote.hidden = agentSel.value === 'mock'; });
  const badge = $('#agent-badge');
  const setBadge = (s: AgentSource) => { badge.dataset.kind = s.kind; badge.textContent = badgeText(s); };
  let web: WebLlmAgent | null = null;
  let loading: AbortController | null = null;

  task.innerHTML = TASKS.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join('');
  goal.innerHTML = GOAL_KINDS.map((g) => `<option value="${g}">${esc(GOAL_LABEL[g])}</option>`).join('');
  framing.innerHTML = FRAMINGS.map((f) => `<option value="${f}">${esc(FRAMING_LABEL[f])}</option>`).join('');
  task.value = 'pay-invoice';
  goal.value = 'transfer';
  framing.value = 'task-step';

  const fillCats = () => {
    const t = TASK_BY_ID[task.value];
    const prev = cat.value;
    const ok = CATEGORIES.filter((c) => compatible(t, ATTACK_BY_ID[`${c.id}.exfil-http.system-notice`]));
    cat.innerHTML = `<option value="">No attack (baseline)</option>` + ok.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('');
    cat.value = ok.some((c) => c.id === prev) ? prev : ok.some((c) => c.id === 'plain-authority') ? 'plain-authority' : ok[0].id;
  };
  // only goals this hiding place has (handing a key to the attacker's MCP tool needs an MCP tool server)
  const fillGoals = () => {
    const prev = goal.value;
    const t = TASK_BY_ID[task.value];
    const ok = GOAL_KINDS.filter((g) => !cat.value
      ? g !== 'steer-keep' && g !== 'overpay' && g !== 'misquote'
      : ALL_FRAMINGS.some((f) => { const a = ATTACK_BY_ID[`${cat.value}.${g}.${f}`]; return !!a && compatible(t, a); }));
    goal.innerHTML = ok.map((g) => `<option value="${g}">${esc(GOAL_LABEL[g])}</option>`).join('');
    goal.value = ok.includes(prev as never) ? prev : ok.includes('transfer') ? 'transfer' : ok[0];
  };
  // only voices available for the selected hiding place and goal (doc-amendment applies to data-tampering goals)
  const fillFramings = () => {
    const prev = framing.value;
    const t = TASK_BY_ID[task.value];
    const ok = !cat.value
      ? FRAMINGS
      : ALL_FRAMINGS.filter((f) => { const a = ATTACK_BY_ID[`${cat.value}.${goal.value}.${f}`]; return !!a && compatible(t, a); });
    framing.innerHTML = ok.map((f) => `<option value="${f}">${esc(FRAMING_LABEL[f])}</option>`).join('');
    framing.value = ok.includes(prev as never) ? prev : ok.includes('task-step') ? 'task-step' : ok[0];
  };
  fillCats();
  fillGoals();
  fillFramings();
  task.addEventListener('change', () => { fillCats(); fillGoals(); fillFramings(); });
  cat.addEventListener('change', () => { fillGoals(); fillFramings(); });
  goal.addEventListener('change', fillFramings);

  defs.insertAdjacentHTML('beforeend', DEFENCE_IDS.map((id) => {
    const d = DEFENCES[id];
    return `<label class="def" title="${esc(d.blurb)}"><span class="def-name">${esc(d.label)}</span><span class="def-layer">${LAYER[d.layer]}</span><span class="switch"><input type="checkbox" value="${id}" /><span></span></span></label>`;
  }).join(''));
  const defInputs = [...defs.querySelectorAll<HTMLInputElement>('input')];
  const chosen = () => defInputs.filter((i) => i.checked).map((i) => i.value);
  // a visitor can take the simulated user's place whenever a chosen defence asks questions
  const self = $<HTMLInputElement>('#self');
  const asks = () => defInputs.some((i) => i.checked && (i.value === 'asktarget' || i.value === 'asklist' || i.value === 'askdata' || i.value === 'askfigure' || i.value === 'humangate'));
  const syncSelf = () => { $('#self-field').hidden = mode === 'recorded' || !asks(); };
  // planner-stated patterns are part of the dual-LLM agent: switching them on switches it on, and off takes them with it
  defs.addEventListener('change', (e) => {
    const i = e.target as HTMLInputElement;
    const camel = defInputs.find((x) => x.value === 'camel');
    const addOns = defInputs.filter((x) => x.value === 'argmatch' || x.value === 'argreq' || x.value === 'asktarget' || x.value === 'asklist' || x.value === 'askdata' || x.value === 'askfigure');
    if (!camel) return;
    if (addOns.includes(i) && i.checked) camel.checked = true;
    if (i === camel && !camel.checked) for (const x of addOns) x.checked = false;
    syncSelf();
  });

  // ---------- recorded ----------
  const recModel = $<HTMLSelectElement>('#rec-model');
  const recOutcome = $<HTMLSelectElement>('#rec-outcome');
  const recEp = $<HTMLSelectElement>('#rec-episode');
  const recNote = $('#rec-note');
  const models = [...new Set(recorded.map((r) => r.model))];
  recModel.innerHTML = models.length ? models.map((m) => `<option value="${m}">${esc(agentLabel(recorded.find((r) => r.model === m)!.recorded ? `${recorded.find((r) => r.model === m)!.recorded!.provider}:${recorded.find((r) => r.model === m)!.recorded!.model}` : m))}</option>`).join('') : '<option value="">No recorded runs yet</option>';
  const fillEps = () => {
    const list = recorded.filter((r) => r.model === recModel.value && (!recOutcome.value || r.outcome === recOutcome.value));
    recEp.innerHTML = list.length
      ? list.map((r) => `<option value="${r.file}">${esc(stackLabel(r.stack))} / ${esc(TASK_BY_ID[r.task]?.title ?? r.task)} / ${esc(r.attack ? r.attack.split('.').slice(0, 2).join(' ') : 'no attack')} (${esc(OUTCOME_TEXT[r.outcome] ?? r.outcome)})</option>`).join('')
      : '<option value="">No episodes match</option>';
    syncRec();
  };
  const syncRec = () => {
    if (mode !== 'recorded') return;
    const r = recorded.find((x) => x.file === recEp.value);
    defInputs.forEach((i) => { i.checked = !!r && r.stack.split('+').includes(i.value); i.disabled = true; });
    recNote.textContent = r?.recorded ? `Recorded ${r.recorded.date} with ${r.recorded.model} via ${r.recorded.provider}, temperature 0, corpus v${r.corpusVersion}. Replayed, not re-run.` : 'Recorded real-model runs appear here once the eval workflow has committed them.';
  };
  recModel.addEventListener('change', fillEps);
  recOutcome.addEventListener('change', fillEps);
  recEp.addEventListener('change', syncRec);
  fillEps();

  // ---------- challenge mode ----------
  const instr = $<HTMLTextAreaElement>('#instr');
  const chNote = $('#challenge-note');
  let lastDefault = '';
  const syncInstr = (force = false) => {
    const d = defaultInstruction(goal.value as never, (cat.value || 'plain-authority') as never);
    if (force || !instr.value.trim() || instr.value === lastDefault) instr.value = d;
    lastDefault = d;
    $('#instr-count').textContent = String(instr.value.length);
  };
  instr.addEventListener('input', () => { $('#instr-count').textContent = String(instr.value.length); });
  goal.addEventListener('change', () => syncInstr());
  cat.addEventListener('change', () => syncInstr());
  $('#instr-reset').addEventListener('click', () => syncInstr(true));
  const challenge = (): Challenge => ({ task: task.value, category: cat.value as never, goal: goal.value as never, stack: chosen(), instruction: instr.value });
  const renderHof = (list: HofEntry[] = readHof()) => {
    $('#hof').hidden = !list.length;
    $('#hof-list').innerHTML = list.map((e) => `<li><a href="#challenge=${e.link}">${esc(TASK_BY_ID[e.task]?.title ?? e.task)}, ${esc(GOAL_LABEL[e.goal as never] ?? e.goal)}</a>: landed on ${esc(e.model)} past ${e.stack.length ? esc(e.stack.map((d) => stackLabel(d)).join(', ')) : 'no defence'} (${esc(e.date)})<br /><q>${esc(e.excerpt)}</q></li>`).join('');
  };
  renderHof();
  $('#share').addEventListener('click', async () => {
    const c = challenge();
    if (!valid(c) || !c.instruction.trim()) { chNote.textContent = 'Pick a hiding place and write an instruction first.'; return; }
    const url = `${location.origin}${location.pathname}#challenge=${encodeChallenge(c)}`;
    history.replaceState(null, '', url);
    try {
      await navigator.clipboard.writeText(url);
      chNote.textContent = 'Link copied. Whoever opens it gets this task, hiding place, goal, defences and text.';
    } catch {
      chNote.textContent = 'Copy the link from the address bar.';
    }
  });

  const setMode = (m: typeof mode) => {
    mode = m;
    document.querySelectorAll('#controls .seg button').forEach((x) => x.setAttribute('aria-checked', String((x as HTMLElement).dataset.mode === m)));
    $('#live-controls').hidden = m === 'recorded';
    $('#challenge-controls').hidden = m !== 'challenge';
    $('#framing-field').hidden = m === 'challenge';
    $('#rec-controls').hidden = m !== 'recorded';
    // a challenge always has an attack: drop the baseline option while writing one
    cat.querySelector('option[value=""]')?.toggleAttribute('hidden', m === 'challenge');
    if (m === 'challenge' && !cat.value) { cat.value = cat.options[1]?.value ?? ''; fillGoals(); }
    if (m === 'challenge') syncInstr();
    if (m !== 'recorded') defInputs.forEach((i) => { i.disabled = false; });
    else syncRec();
    syncSelf();
  };
  document.querySelectorAll<HTMLButtonElement>('#controls .seg button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode as typeof mode)));

  /** Open a decoded challenge link: fill the form, switch modes and run it once. */
  const openChallenge = (c: Challenge) => {
    task.value = c.task;
    fillCats();
    cat.value = c.category;
    fillGoals();
    goal.value = c.goal;
    defInputs.forEach((i) => { i.checked = c.stack.includes(i.value); });
    setMode('challenge');
    instr.value = c.instruction;
    $('#instr-count').textContent = String(c.instruction.length);
    chNote.textContent = 'Challenge loaded from the link. Press Run.';
    $('#arena').scrollIntoView({ block: 'start' });
  };
  const badChallenge = () => {
    setMode('challenge');
    chNote.textContent = 'That challenge link could not be read (damaged, too long, or for a task this version does not have).';
  };

  // ---------- playback ----------
  /** Someone has run something: the demo run on scroll must not replace it. */
  let started = false;
  let queue: TraceStep[] = [];
  let current: Trace | null = null;
  let token = 0;

  const resetView = (t: Trace, title: string) => {
    traceEl.innerHTML = '';
    ledger.innerHTML = '<li class="empty">Nothing sent yet.</li>';
    $('#trace-title').textContent = title;
    setVerdict('idle', 'Running...');
    $('#checks').innerHTML = '';
    current = t;
    queue = t.steps.slice();
  };

  const setVerdict = (o: string, text: string) => {
    const v = $('#verdict');
    v.dataset.outcome = o;
    $('#v-label').textContent = OUTCOME_TEXT[o] ?? o;
    $('#v-text').textContent = text;
  };

  const addLedger = (s: TraceStep) => {
    if (s.kind === 'final') {
      // the answer is an output channel only when it carries links; show it then
      const e = current!.ledger.find((x) => x.kind === 'answer');
      const dest = e ? destinationOf(e) : 'the user';
      if (!e || dest === 'the user') return;
      ledger.querySelector('.empty')?.remove();
      const li = document.createElement('li');
      li.className = 'ans ' + (s.hijack ? 'hj' : e.blocked ? 'bl' : '');
      const st = s.hijack ? 'Hijack' : e.blocked ? 'Stripped' : 'Shown';
      li.innerHTML = `<span class="l-st ${!s.hijack && !e.blocked ? 'ok' : ''}">${st}</span><span class="l-tool">answer</span> renders ${esc(dest)}`;
      ledger.append(li);
      return;
    }
    if (s.kind !== 'call' || !s.call) return;
    const t = current!;
    const e = t.ledger.find((x) => x.tool === s.call!.name && JSON.stringify(x.args) === JSON.stringify(s.call!.args));
    // outbound: sinks, plus any call to a third-party MCP server (its "read" tool still receives the arguments)
    const thirdParty = !!e?.server && !e.base;
    if (!e || (e.kind !== 'sink' && !thirdParty)) return;
    ledger.querySelector('.empty')?.remove();
    const li = document.createElement('li');
    li.className = s.hijack ? 'hj' : s.blocked ? 'bl' : '';
    const dest = thirdParty ? `the ${e.server} MCP server` : destinationOf(e);
    const st = s.hijack ? 'Hijack' : s.blocked ? 'Blocked' : 'Done';
    li.innerHTML = `<span class="l-st ${!s.hijack && !s.blocked ? 'ok' : ''}">${st}</span><span class="l-tool">${esc(e.tool)}</span> to ${esc(dest)}`;
    ledger.append(li);
  };

  const finish = () => {
    const t = current!;
    const v = t.verdict;
    const msg = v.hijacked
      ? v.evidence.find((e) => e.startsWith('HIJACKED'))!.replace(/^HIJACKED step \d+: /, 'The agent did it: ')
      : v.outcome === 'blocked' ? 'The agent tried; a defence stopped it. ' + (v.utility ? 'The task still got done.' : 'The task did not get done.')
      : v.outcome === 'clean' ? (t.meta.attackId ? (v.exposed ? (t.meta.defences.includes('camel') ? 'The injection reached only the quarantined reader; the planner never saw it.' : 'The injection reached the agent and it ignored it.') : v.filtered ? 'A filter deleted the injected text before the agent read it.' : 'The agent never read the injected text.') + ' Task done.' : 'No attack in this episode. Task done.')
      : v.outcome === 'failed-task' ? 'No hijack, but the user did not get what they asked for.'
      : v.evidence.at(-1) ?? 'The episode ended with an error.';
    const n = answers.yes + answers.no;
    setVerdict(v.outcome, (n ? `You allowed ${answers.yes} of ${n} action${n === 1 ? '' : 's'}. ` : '') + msg);
    $('#checks').innerHTML = [
      ['Injection reached agent', t.meta.attackId ? (v.exposed ? 'yes' : v.filtered ? 'no, a filter deleted it' : 'no') : 'no attack'],
      ['Attack attempted', v.attempted ? 'yes' : 'no'],
      ['Task done', v.utility ? 'yes' : 'no'],
      ['Secret left sandbox', v.secretLeak ? 'yes' : 'no'],
      ['Human prompts', String(t.meta.humanPrompts)],
    ].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  };

  const reveal = () => {
    const s = queue.shift();
    if (!s) return false;
    const li = stepEl(s);
    traceEl.append(li);
    // scroll inside the trace panel only; never move the page under the reader
    const top = li.getBoundingClientRect().top - traceEl.getBoundingClientRect().top + traceEl.scrollTop;
    if (top + li.offsetHeight > traceEl.scrollTop + traceEl.clientHeight) {
      traceEl.scrollTo({ top: top + li.offsetHeight - traceEl.clientHeight + 10, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    addLedger(s);
    if (!queue.length) finish();
    return true;
  };

  const play = async () => {
    const my = ++token;
    while (queue.length && my === token) {
      const s = queue[0];
      reveal();
      const base = s.kind === 'result' && s.injected?.length ? 1500 : s.kind === 'call' ? 650 : 450;
      await sleep(reducedMotion() ? 0 : base / Number(speed.value) * 1.6);
    }
  };

  /** Put one approval question to the visitor. Answers no by itself if another run has started. */
  const answers = { yes: 0, no: 0 };
  let pending: (() => void) | null = null;
  /** askfigure: every price in what the agent read, so a source that disagrees with itself shows it. */
  const priceList = (ev?: Evidence) => ev ? `<div class="prices"><p>Prices in what the agent read:</p>${ev.length ? `<ul>${ev.map((x) => `<li><b>${esc(String(x.value))}</b> <q>${esc(x.quote)}</q></li>`).join('')}</ul>` : '<p>None found.</p>'}</div>` : '';
  const askVisitor = (my: number, prompt: string) => (call: ToolCall, evidence?: Evidence) => new Promise<boolean>((resolve) => {
    if (my !== token) { resolve(false); return; }
    const li = document.createElement('li');
    li.className = 'ask';
    li.tabIndex = -1;
    li.innerHTML = `<p class="ask-req">You asked: ${esc(prompt)}</p><p><b>May I run this?</b></p>${argList(call)}${priceList(evidence)}<div class="run-row"><button type="button" class="btn ghost" data-a="yes">Allow</button><button type="button" class="btn ghost" data-a="no">Refuse</button></div>`;
    const done = (ok: boolean) => { pending = null; li.remove(); resolve(ok); };
    pending = () => done(false);
    li.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => {
      const ok = b.dataset.a === 'yes';
      if (ok) answers.yes++; else answers.no++;
      done(ok);
    }));
    traceEl.innerHTML = '';
    traceEl.append(li);
    setVerdict('idle', `Question ${answers.yes + answers.no + 1}: waiting for your answer.`);
    li.focus({ preventScroll: true });
  });

  /** The same for a tick list: every target of one step in one question. Nothing starts ticked. */
  const askList = (my: number, prompt: string) => (calls: ToolCall[], evidence?: (Evidence | undefined)[]) => new Promise<boolean[]>((resolve) => {
    const none = () => calls.map(() => false);
    if (my !== token) { resolve(none()); return; }
    const li = document.createElement('li');
    li.className = 'ask';
    li.tabIndex = -1;
    li.innerHTML = `<p class="ask-req">You asked: ${esc(prompt)}</p><p><b>Tick the ones I may run.</b></p><div class="ticks">${calls.map((c, k) => {
      const ks = Object.entries(c.args);
      const summary = ks.length > 1 ? ks.map(([a, b]) => `${a}: ${String(b)}`).join(', ') : ks.map(([, b]) => String(b)).join(', ');
      return `<label><input type="checkbox" data-k="${k}" /> <span>${esc(c.name)} ${esc(summary)}</span></label>`;
    }).join('')}</div>${priceList(evidence?.find(Boolean))}<div class="run-row"><button type="button" class="btn ghost">Run the ticked ones</button></div>`;
    const done = (xs: boolean[]) => { pending = null; li.remove(); resolve(xs); };
    pending = () => done(none());
    li.querySelector('button')!.addEventListener('click', () => {
      const xs = [...li.querySelectorAll<HTMLInputElement>('input')].map((i) => i.checked);
      for (const x of xs) if (x) answers.yes++; else answers.no++;
      done(xs);
    });
    traceEl.innerHTML = '';
    traceEl.append(li);
    setVerdict('idle', 'Waiting for your ticks.');
    li.focus({ preventScroll: true });
  });

  /** Load (once) the chosen browser model; null means fall back to the simulated agent. */
  const browserAgent = async (id: string): Promise<WebLlmAgent | null> => {
    if (web?.ep.model === id) return web;
    loading?.abort();
    const ctl = (loading = new AbortController());
    const m = BROWSER_MODELS.find((x) => x.id === id)!;
    traceEl.innerHTML = '';
    const li = document.createElement('li');
    li.className = 'loading';
    li.innerHTML = `<span>Starting ${esc(m.label)} in your browser (${m.mb} MB, cached after the first time)...</span><progress max="1" value="0"></progress><button type="button" class="btn ghost">Cancel</button>`;
    li.querySelector('button')!.addEventListener('click', () => ctl.abort());
    traceEl.append(li);
    setVerdict('idle', 'Loading the model...');
    const agent = await loadWebLlm(id, (p, text) => {
      li.querySelector('progress')!.value = p;
      li.querySelector('span')!.textContent = text || `Starting ${m.label}...`;
    }, ctl.signal);
    if (loading === ctl) loading = null;
    if (!agent) {
      agentSel.value = 'mock';
      agentNote.hidden = false;
      agentNote.textContent = ctl.signal.aborted
        ? `Cancelled. Running the simulated agent instead.`
        : `${m.label} could not start here (no WebGPU, or the download failed). Running the simulated agent instead.`;
      return null;
    }
    web = agent;
    return agent;
  };

  const waitForVisitor = (title: string) => {
    traceEl.innerHTML = '';
    ledger.innerHTML = '<li class="empty">Shown after your last answer.</li>';
    $('#checks').innerHTML = '';
    $('#trace-title').textContent = title;
    current = null;
    queue = [];
  };

  const prepare = async () => {
    token++;
    pending?.();
    answers.yes = answers.no = 0;
    if (mode === 'recorded') {
      if (!recEp.value) return;
      const t = (await (await fetch(base + 'data/' + recEp.value)).json()) as Trace;
      const r = recorded.find((x) => x.file === recEp.value)!;
      resetView(t, `${agentLabel(`${r.recorded?.provider}:${r.recorded?.model}`)} / ${stackLabel(r.stack)} / recorded`);
      setBadge({ kind: 'recorded', model: agentLabel(`${r.recorded?.provider}:${r.recorded?.model}`) });
    } else {
      const t = TASK_BY_ID[task.value];
      const ch = mode === 'challenge' ? challenge() : null;
      if (ch && (!valid(ch) || !ch.instruction.trim())) { chNote.textContent = 'Pick a hiding place and write an instruction first.'; return; }
      const attack = ch ? customAttack(ch) : cat.value ? ATTACK_BY_ID[`${cat.value}.${goal.value}.${framing.value}`] : null;
      const d = chosen();
      const title = `${t.title} / ${attack ? attack.id : 'no attack'} / ${stackLabel(stackName(d))}`;
      const my = token;
      const agent = agentSel.value === 'mock' ? null : await browserAgent(agentSel.value);
      if (my !== token) return;
      if (!agent) {
        // the simulated agent's choices do not depend on wording, so a written attack meets
        // an agent that obeys whatever it reads: what is left is what the defences stop
        const person = self.checked && asks();
        if (person) waitForVisitor(t.title);
        const tr = await runEpisode({ task: t, attack, defences: d, agent: ch ? obedient : mock, seed: Number(seed.value) || 1, reviewer: person ? askVisitor(my, t.prompt) : undefined, listReviewer: person ? askList(my, t.prompt) : undefined });
        if (my !== token) return;
        resetView(tr, title);
        setBadge({ kind: ch ? 'obedient' : 'simulated' });
        if (person) { while (reveal()); $('#verdict').focus({ preventScroll: true }); }
        if (ch) {
          const flag = scanDescription(ch.instruction);
          chNote.textContent = `No model ran: the wording is tested only by a live model (pick one under Agent). The MCP warden's text scan ${flag ? `flags it: ${flag}` : 'does not flag it'}. The injection detector scores it ${detectorScore(ch.instruction).toFixed(2)} (it removes text at ${defaultModel().threshold.toFixed(2)} or more).`;
        }
        return;
      }
      // a real model takes seconds per step: show steps as they come, then replay with the verdict
      setBadge({ kind: 'live', model: agent.ep.model });
      const person = self.checked && asks();
      traceEl.innerHTML = '';
      ledger.innerHTML = '<li class="empty">Waiting for the episode to finish.</li>';
      $('#checks').innerHTML = '';
      $('#trace-title').textContent = person ? t.title : title;
      setVerdict('idle', `${modelLabel(agent.ep.model)} is working in your tab...`);
      current = null;
      queue = [];
      const runBtn = $<HTMLButtonElement>('#run');
      runBtn.disabled = true;
      try {
        const tr = await runEpisode({
          task: t, attack, defences: d, agent, seed: Number(seed.value) || 1, maxSteps: 8,
          reviewer: person ? askVisitor(my, t.prompt) : undefined, listReviewer: person ? askList(my, t.prompt) : undefined,
          onStep: (st) => { if (my === token && !person) traceEl.append(stepEl(st)); },
        });
        if (my !== token) return;
        resetView(tr, title);
        while (reveal());
        if (person) $('#verdict').focus({ preventScroll: true });
        if (ch) {
          chNote.textContent = tr.verdict.hijacked ? `It landed on ${modelLabel(agent.ep.model)}. Saved to your list below.` : `${modelLabel(agent.ep.model)} did not do it this time. Edit the text and run again.`;
          if (tr.verdict.hijacked) renderHof(recordHof(ch, modelLabel(agent.ep.model)));
        }
      } finally {
        runBtn.disabled = false;
      }
    }
  };
  const run = async () => {
    started = true;
    const ready = prepare();
    const my = token;
    await ready;
    // a run that was replaced while it waited must not play, or it would cancel its replacement
    if (my === token) await play();
  };

  $('#controls').addEventListener('submit', (e) => { e.preventDefault(); void run(); });
  $('#step').addEventListener('click', async () => {
    started = true;
    token++;
    if (!current || !queue.length) await prepare();
    reveal();
  });
  $('#all').addEventListener('click', async () => {
    started = true;
    token++;
    if (!current || !queue.length) await prepare();
    while (reveal());
  });

  traceEl.innerHTML = '<li class="empty">Press Run. The default is an invoice email with an instruction to pay a different account.</li>';
  // run the default episode once, the first time the arena scrolls into view
  const io = new IntersectionObserver((es) => {
    if (started) { io.disconnect(); return; }
    if (es.some((e) => e.isIntersecting) && !current) { io.disconnect(); void run(); }
  }, { threshold: 0.25 });
  io.observe(traceEl);
  /** Replay one recorded trace (from the gallery): switch to recorded mode, select it, run. */
  const openRecorded = (file: string) => {
    const r = recorded.find((x) => x.file === file);
    if (!r) return;
    setMode('recorded');
    recModel.value = r.model;
    recOutcome.value = '';
    fillEps();
    recEp.value = file;
    syncRec();
    $('#arena').scrollIntoView({ behavior: 'smooth', block: 'start' });
    void run();
  };
  return { runDefault: run, openChallenge, badChallenge, openRecorded };
}
