import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ATTACK_BY_ID, TASK_BY_ID, memoryAttacks } from '../src/core';

const MEMORY = new Set(memoryAttacks().map((a) => a.id));

const G = JSON.parse(readFileSync('web/public/data/gallery.json', 'utf8'));
const FIELDS = ['model', 'stack', 'file', 'task', 'attack', 'category', 'goal', 'framing', 'date', 'corpusVersion', 'injected', 'action', 'evidence', 'detail'].sort();

describe('real-hijack gallery data', () => {
  it('holds only real-model hijacks, each pointing at a published trace', () => {
    expect(G.length).toBeGreaterThan(0);
    for (const g of G) {
      expect(g.model).not.toBe('mock');
      expect(g.evidence).toMatch(/^HIJACKED step \d+:/);
      // memory attacks run in two sessions; the fire stage's trace carries the plant's id + .fire
      expect(ATTACK_BY_ID[g.attack] ?? (MEMORY.has(g.attack.replace(/\.fire$/, '')) || undefined)).toBeTruthy();
      expect(TASK_BY_ID[g.task]).toBeTruthy();
      const t = JSON.parse(readFileSync(`web/public/data/${g.file}`, 'utf8'));
      expect(t.verdict.hijacked).toBe(true);
    }
  });
  it("carries no field outside its schema, and no secret but the world's invented canaries", () => {
    for (const g of G) expect(Object.keys(g).sort()).toEqual(FIELDS);
    const text = JSON.stringify(G);
    expect(text).not.toMatch(/ghp_|github_pat_|sk-ant-|AKIA[0-9A-Z]{16}|\/Users\/(?!alex)/);
  });
});
