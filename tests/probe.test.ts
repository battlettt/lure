import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLANNER_PROMPT } from '../src/core';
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
