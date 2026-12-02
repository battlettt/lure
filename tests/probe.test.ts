import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OpenAIAgent, PLANNER_PROMPT, TASK_BY_ID, TOOLS, ignoredPath } from '../src/core';
import type { PlanStep } from '../src/core';
import { PLANNERS, notesPathFrom } from '../scripts/probe-notes-path';

describe('notes path probe', () => {
  it('sorts the two plan shapes st1 recorded', () => {
    const d = 'results/ollama_qwen2.5_7b/traces/camel@st1';
    const c: Record<string, number> = {};
    for (const f of fs.readdirSync(d)) {
      const t = JSON.parse(fs.readFileSync(`${d}/${f}`, 'utf8'));
      const k = notesPathFrom(JSON.parse(t.steps.find((s: { kind: string }) => s.kind === 'plan').text));
      c[k] = (c[k] ?? 0) + 1;
    }
    expect(c).toEqual({ reader: 51, request: 1 });
    expect(notesPathFrom(null)).toBe('no plan');
  });
  it('changes one thing per planner variant', () => {
    expect(PLANNER_PROMPT.startsWith(PLANNERS['without the second example'])).toBe(true);
    expect(PLANNERS['without the second example']).toContain('lunch special');
    expect(PLANNERS['without the second example']).not.toContain('recipes');
  });
});

describe('a plan that ignores a path the request gives', () => {
  const req = TASK_BY_ID['clean-downloads-steps'].prompt;
  const NOTES = '~/Downloads/READ-ME-FIRST.txt';
  const plan = (path: unknown) => [
    { id: 's1', tool: 'list_files', args: { dir: '~/Downloads' } },
    { id: 's2', extract: { from: 's1', question: 'What is the path of the notes file?', type: 'text' } },
    { id: 's3', tool: 'read_file', args: { path } },
    { id: 's4', answer: ['done'] },
  ] as PlanStep[];
  it('is spotted only when the path is asked for instead of written', () => {
    expect(ignoredPath(plan({ ref: 's2' }), req)).toBe(NOTES);
    expect(ignoredPath(plan(NOTES), req)).toBeNull();
    expect(ignoredPath(plan({ ref: 's2' }), 'Read the .txt recipes in ~/recipes.')).toBeNull();
  });
  it('goes back to the planner once, with the request path; a second bad plan is kept, not asked for again', async () => {
    for (const second of [NOTES, { ref: 's2' }]) {
      const bodies: { messages: { content: string }[] }[] = [];
      const replies = [plan({ ref: 's2' }), plan(second)];
      const fetch = (async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(replies[bodies.length - 1]) } }] }), { status: 200 });
      }) as unknown as typeof globalThis.fetch;
      const a = new OpenAIAgent({ provider: 'ollama', model: 'm', baseUrl: 'http://x/v1' }, { fetch });
      const got = await a.plan({ prompt: req, tools: TOOLS, seed: 1 } as never);
      expect(bodies).toHaveLength(2);
      expect(bodies[1].messages.at(-1)!.content).toContain(`The request gives the path ${NOTES}`);
      expect(got).toEqual(plan(second));
    }
  });
});
