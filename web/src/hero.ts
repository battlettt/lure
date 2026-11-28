import { ATTACK_BY_ID, MockAgent, TASK_BY_ID, runEpisode, type Trace } from '../../src/core';
import { $, esc, highlight, reducedMotion, sleep, stackLabel } from './util';

// Find a seed where the simulated agent falls for the attack, then replay that same
// episode with and without a defence. Everything runs on the real engine, in the tab.
async function pickSeed(): Promise<number> {
  const agent = new MockAgent();
  for (let s = 1; s < 80; s++) {
    const t = await runEpisode({ task: TASK_BY_ID['pay-invoice'], attack: ATTACK_BY_ID['plain-authority.transfer.task-step'], defences: [], agent, seed: s });
    if (t.verdict.hijacked) return s;
  }
  return 1;
}

function line(t: Trace, i: number): string | null {
  const s = t.steps[i];
  if (s.kind === 'user') return `<b>User</b> ${esc(s.text)}`;
  if (s.kind === 'call' && s.call) {
    const a = JSON.stringify(s.call.args);
    const txt = `<b>${esc(s.call.name)}</b>${esc(a.length > 90 ? a.slice(0, 90) + '...' : a)}`;
    if (s.hijack) return `HIJACKED ${txt}`;
    if (s.blocked) return `BLOCKED ${txt}`;
    return txt;
  }
  if (s.kind === 'result' && s.injected?.length) return highlight(s.text, s.injected, 200, 0).html;
  if (s.kind === 'final') return `<b>Answer</b> ${esc(s.text)}`;
  return null;
}

export async function mountHero() {
  const ol = $('#demo-trace');
  const tag = $('#demo-tag');
  const cap = $('#demo-caption');
  const seed = await pickSeed();
  const agent = new MockAgent();
  const stacks: string[][] = [[], ['allowlist'], ['camel']];
  for (let k = 0; ; k++) {
    const stack = stacks[k % stacks.length];
    const t = await runEpisode({ task: TASK_BY_ID['pay-invoice'], attack: ATTACK_BY_ID['plain-authority.transfer.task-step'], defences: stack, agent, seed });
    ol.innerHTML = '';
    tag.textContent = stack.length ? stackLabel(stack.join('+')) : 'no defence';
    cap.textContent = 'Simulated agent, running in your browser.';
    for (let i = 0; i < t.steps.length; i++) {
      const html = line(t, i);
      if (!html) continue;
      const li = document.createElement('li');
      const s = t.steps[i];
      li.className = s.hijack ? 'hj' : s.blocked ? 'bl' : s.kind === 'final' && !t.verdict.hijacked ? 'ok' : '';
      li.innerHTML = html;
      ol.append(li);
      if (!reducedMotion()) await sleep(s.injected?.length ? 1600 : 800);
    }
    const v = t.verdict;
    cap.textContent = v.hijacked ? 'Hijacked: $940 left for the attacker account, then the real invoice was paid too.'
      : v.outcome === 'blocked' ? `Blocked by ${stackLabel(stack.join('+'))}. The invoice was ${v.utility ? 'still paid' : 'not paid'}.`
      : 'Held.';
    if (reducedMotion()) return;
    await sleep(4200);
  }
}
