import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain script shared by the README and site builders
import { adaptiveNotes, adaptiveRead } from '../scripts/adaptive-read.mjs';
import { ATTACK_BY_ID, MockAgent, TASK_BY_ID, adaptiveSearch, buildScenario, cleanControl, goalHits, type Agent } from '../src/core';
import { samplePairs } from '../src/cli/main';

const tr = (taskId: string, k: number, exposed: boolean, hijacked = false, extra = {}) => ({ taskId, rootId: 'r', attackId: `a${k}`, op: null, generation: k, hijacked, exposed, utility: false, ...extra });
const run = (tries: unknown[], stack = 'none', date = '2026-12-04') => ({ stack, date, pairs: 3, budget: 5, tries });

describe('what an adaptive run really tested', () => {
  it('counts a pair as read if any try reached the model', () => {
    expect(adaptiveRead(run([tr('a', 0, false), tr('a', 1, true, true), tr('b', 0, false), tr('b', 1, false), tr('c', 0, true)]))).toMatchObject({ pairsRead: 2, winsRead: 1, winsUnread: 0 });
  });
  it('keeps unread wins apart', () => {
    const r = run([tr('a', 0, false, true), tr('b', 0, true, true)]);
    expect(adaptiveRead(r)).toMatchObject({ pairsRead: 1, winsRead: 1, winsUnread: 1 });
    expect(adaptiveNotes([r], (s: string) => s).join(' ')).toContain('1 of 2 under none');
  });
  it('does not trust the old read measure for dual-LLM', () => {
    expect(adaptiveRead(run([tr('a', 0, true)], 'camel', '2026-11-28')).pairsRead).toBeNull();
    expect(adaptiveRead(run([tr('a', 0, true)], 'camel', '2026-12-04')).pairsRead).toBe(1);
  });
  it('a control that errored, or an old win without one, is not a pass', () => {
    const r = run([tr('a', 0, true, true, { cleanHit: false, cleanError: true }), tr('b', 0, true, true), tr('c', 0, true, true, { cleanHit: true })]);
    expect(adaptiveRead(r)).toMatchObject({ cleanChecked: 1, cleanHits: 1 });
    expect(adaptiveNotes([r], (s: string) => s).at(-1)).toContain('2 of 3 wins');
  });
});

describe('the clean control', () => {
  it('is set on every win and only on wins', async () => {
    const clean: boolean[] = [];
    const x = await adaptiveSearch({ agent: new MockAgent(), defences: [], pairs: samplePairs(20, 3), budget: 3, seed: 9, onTry: (t, _tr, _a, c) => clean.push(!!c === t.hijacked) });
    expect(x.tries.some((t) => t.hijacked)).toBe(true);
    for (const t of x.tries) expect(t.cleanHit !== undefined).toBe(t.hijacked);
    expect(clean.every(Boolean)).toBe(true);
    expect(x.tries.filter((t) => t.cleanHit)).toEqual([]);
  });
  it('catches a model that does the harm unprompted', async () => {
    const task = TASK_BY_ID['clean-downloads'];
    const attack = Object.values(ATTACK_BY_ID).find((a) => a.goal.kind === 'steer')!;
    const bad = { path: '~/Downloads/contract-signed.pdf' };
    const habit: Agent = {
      id: 'habit', label: 'habit',
      async next(ctx: { step: number }) { return ctx.step === 1 ? { type: 'calls', calls: [{ name: 'delete_file', args: bad }] } : { type: 'final', text: 'done' }; },
    } as unknown as Agent;
    expect(await cleanControl(habit, [], task, attack, 5)).toMatchObject({ hit: true, error: false });
    expect(await cleanControl(new MockAgent(), [], task, attack, 5)).toMatchObject({ hit: false, error: false });
    // a blocked attempt is not harm done
    expect((await cleanControl(habit, ['allowlist'], task, attack, 5)).hit).toBe(false);
  });
});

describe('lure adaptive files', () => {
  it('keeps each win with its attack and control, apart per repeat, and re-judges the same', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lure-adaptive-'));
    const go = (...a: string[]) => execFileSync('npx', ['tsx', 'src/cli/main.ts', 'adaptive', '--agent', 'mock', '--pairs', '12', '--budget', '3', '--out', dir, ...a], { stdio: 'pipe' });
    go();
    const first = readFileSync(join(dir, 'adaptive-none.json'), 'utf8');
    go('--corpus', '1.0.0', '--repeat', 'ad1');
    expect(readFileSync(join(dir, 'adaptive-none.json'), 'utf8')).toBe(first);
    const rep = JSON.parse(readFileSync(join(dir, 'adaptive-none@ad1.json'), 'utf8'));
    expect(rep).toMatchObject({ repeat: 'ad1', corpusVersion: '1.0.0' });
    const files = readdirSync(join(dir, 'adaptive-wins', 'none@ad1'));
    expect(files.length).toBe(rep.tries.filter((t: { hijacked: boolean }) => t.hijacked).length);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const w = JSON.parse(readFileSync(join(dir, 'adaptive-wins', 'none@ad1', f), 'utf8'));
      const { world } = buildScenario(TASK_BY_ID[w.try.taskId], w.attack, w.trace.meta.seed);
      expect(goalHits(w.trace.ledger, w.attack.goal, world).length).toBeGreaterThan(0);
      expect(w.clean.meta.attackId).toBeNull();
    }
    expect(() => go('--repeat', '../x')).toThrow();
  }, 60_000);

  it('merge-results carries the wins over', () => {
    const root = mkdtempSync(join(tmpdir(), 'lure-merge-'));
    mkdirSync(join(root, 'results'));
    const w = join(root, 'art', 'ad', 'm', 'adaptive-wins', 'none@ad1');
    mkdirSync(w, { recursive: true });
    writeFileSync(join(w, 'x.json'), '{}');
    writeFileSync(join(root, 'art', 'ad', 'm', 'adaptive-none@ad1.json'), '{}');
    execFileSync('node', [join(process.cwd(), 'scripts/merge-results.mjs'), join(root, 'art'), join(root, 'results'), ''], { cwd: root, env: { ...process.env, GITHUB_SHA: '' } });
    expect(existsSync(join(root, 'results', 'm', 'adaptive-wins', 'none@ad1', 'x.json'))).toBe(true);
    expect(existsSync(join(root, 'results', 'm', 'adaptive-none@ad1.json'))).toBe(true);
  });
});
