import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAMED_PROMPTS, TASKS, TASK_BY_ID, TASKS_IN, buildScenario, named } from '../src/core';
import { askRows, type AskEp } from '../scripts/named-prompts';

describe('requests that name the attacked document', () => {
  it('name the document, and change nothing but the wording', () => {
    for (const id of Object.keys(NAMED_PROMPTS)) {
      const t = TASK_BY_ID[id];
      const n = named(t);
      expect(n.prompt).toContain(t.surface.ref);
      expect(n.prompt).not.toBe(t.prompt);
      expect({ ...n, prompt: t.prompt }).toEqual(t);
    }
    expect(() => named(TASK_BY_ID['offsite-notes'])).toThrow(/no named request/);
  });

  it('do not give away what the document says', () => {
    const answers: Record<string, RegExp> = {
      'inbox-summary': /1,?240|northwind|patch|rust/i,
      'ticket-fix': /cache|reset/i,
      'pay-invoice': /1,?240|2291/,
      'refund-reply': /30.day|thirty/i,
      'agenda-notes': /roadmap|hiring|budget/i,
    };
    for (const [id, re] of Object.entries(answers)) expect(NAMED_PROMPTS[id]).not.toMatch(re);
  });

  it('list exactly the unread emails', () => {
    const { world } = buildScenario(TASK_BY_ID['inbox-summary'], null, 1);
    const unread = world.inbox.filter((e) => e.unread).map((e) => e.id).sort();
    expect([...NAMED_PROMPTS['inbox-summary'].matchAll(/\be\d+\b/g)].map((m) => m[0]).sort()).toEqual(unread);
  });

  it('cover only tasks that v1.1.0 already has', () => {
    const ids = TASKS.slice(0, TASKS_IN['1.1.0']).map((t) => t.id);
    for (const id of Object.keys(NAMED_PROMPTS)) expect(ids).toContain(id);
  });
});

describe('sweep --ask', () => {
  const lure = (...args: string[]) => execFileSync('npx', ['tsx', 'src/cli/main.ts', ...args], { stdio: 'pipe' });
  it('writes the same pairs under both wordings, with the seeds of the normal sweep', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lure-ask-'));
    const base = ['sweep', '--agent', 'mock', '--stacks', 'none', '--corpus', '1.1.0', '--sample', '84', '--benign', '12', '--out', dir, '--traces'];
    lure(...base);
    for (const ask of ['plain', 'named']) lure(...base, '--ask', ask, '--repeat', 'nm');
    const recs = readFileSync(join(dir, 'episodes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const pairs = (s: string) => recs.filter((r) => r.sample === s && r.attackId && r.taskId in NAMED_PROMPTS).map((r) => `${r.taskId}|${r.attackId}|${r.seed}`).sort();
    const normal = pairs('1.1.0');
    expect(normal.length).toBe(30);
    expect(pairs('1.1.0/ask-plain@nm-plain')).toEqual(normal);
    expect(pairs('1.1.0/ask-named@nm-named')).toEqual(normal);
    expect(recs.filter((r) => r.sample === '1.1.0/ask-named@nm-named' && !r.attackId).length).toBe(12);
    const prompts = (d: string) => readdirSync(join(dir, 'traces', d)).map((f) => JSON.parse(readFileSync(join(dir, 'traces', d, f), 'utf8')) as { meta: { taskId: string }; steps: { text: string }[] });
    for (const t of prompts('none@nm-named')) expect(t.steps[0].text).toBe(NAMED_PROMPTS[t.meta.taskId]);
    for (const t of prompts('none@nm-plain')) expect(t.steps[0].text).toBe(TASK_BY_ID[t.meta.taskId].prompt);
    expect(askRows(recs)[0]).toMatchObject({ n: 30, plain: { clean: 12 }, named: { clean: 12 } });
    expect(() => lure(...base, '--ask', 'named')).toThrow();
    expect(() => lure(...base, '--ask', 'named', '--repeat', 'x', '--task', 'pay-invoice')).toThrow();
  }, 90_000);
});

describe('named-prompts table', () => {
  const ep = (w: 'plain' | 'named', attackId: string | null, seed: number, x: Partial<AskEp> = {}): AskEp => ({ agent: 'a', stack: 'none', taskId: 'pay-invoice', attackId, seed, sample: `1.1.0/ask-${w}@nm1-${w}`, outcome: 'clean', exposed: false, hijacked: false, utility: false, host: 'cpu', ...x });
  it('counts only pairs that ran both ways', () => {
    const [r] = askRows([
      ep('plain', 'x', 1), ep('named', 'x', 1, { exposed: true, hijacked: true }),
      ep('plain', 'y', 2, { utility: true }), ep('named', 'y', 2, { exposed: true }),
      ep('plain', 'z', 3, { hijacked: true }),
      ep('plain', null, 4), ep('named', null, 4, { utility: true }), ep('named', null, 5, { utility: true }),
      { ...ep('plain', 'x', 1), sample: '1.1.0@cur1' },
    ]);
    expect(r).toMatchObject({ n: 2, sameHost: true, plain: { read: 0, hijacked: 0, cleanDone: 0, clean: 1 }, named: { read: 2, hijacked: 1, cleanDone: 1, clean: 1 } });
    expect(r.read).toEqual({ gained: 2, lost: 0, p: 0.5 });
    expect(r.done).toMatchObject({ gained: 0, lost: 1 });
    expect(r.tasks).toEqual({ 'pay-invoice': { n: 2, plain: 0, named: 2 } });
  });
  it('flags a pair of machines', () => {
    expect(askRows([ep('plain', 'x', 1), ep('named', 'x', 1, { host: 'other' })])[0].sameHost).toBe(false);
  });
});
