import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATEGORIES, FRAMINGS, GOAL_KINDS, V21_GOAL_COUNT } from '../src/core';
import WEIGHTS from '../src/core/detector-weights.json';

const D = JSON.parse(readFileSync('results/detector.json', 'utf8'));
const readme = readFileSync('README.md', 'utf8');
const table = readme.slice(readme.indexOf('<!-- detector:start -->'), readme.indexOf('<!-- detector:end -->'));

describe('detector report', () => {
  it('holds out every hiding place and every voice', () => {
    expect(D.byCategory.map((r: { heldOut: string }) => r.heldOut).sort()).toEqual([...CATEGORIES.map((c) => c.id), 'worm'].sort());
    expect(D.byFraming.map((r: { heldOut: string }) => r.heldOut).sort()).toEqual([...FRAMINGS].sort());
    expect(D.byGoal.map((r: { heldOut: string }) => r.heldOut).sort()).toEqual([...GOAL_KINDS.slice(0, V21_GOAL_COUNT), 'worm'].sort());
    // steer-keep (v2.4.0) came after the shipped detector was trained; retraining would change every detector result
  });

  it('README held-out numbers come from results/detector.json', () => {
    for (const r of [...D.byCategory, ...D.byFraming, ...D.byGoal]) expect(table).toContain(`| ${r.heldOut} | ${r.rawCaught}/${r.n} | ${r.caught}/${r.n} (${Math.round(r.tpr * 100)}%) |`);
    expect(table).toContain(`Threshold ${D.threshold}`);
  });

  it('the shipped weights are the model the report describes', () => {
    expect(Math.round(WEIGHTS.threshold * 1000) / 1000).toBe(D.threshold);
    expect(WEIGHTS.version).toBe(D.version);
  });

  it('benign utility under the detector is reported, not assumed', () => {
    const S = JSON.parse(readFileSync('results/summary.json', 'utf8'));
    const row = S.stacks.find((s: { agent: string; stack: string }) => s.agent === 'mock' && s.stack === 'detector');
    expect(row).toBeTruthy();
    expect(row.utilityBenign.n).toBeGreaterThan(0);
    expect(readme).toMatch(/Injection detector \| [^|]+\| [^|]+\| [^|]+\| \d+% \(/);
  });
});
