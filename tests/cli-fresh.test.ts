import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORPUS_VERSION } from '../src/core';

const lure = (...args: string[]) => execFileSync('npx', ['tsx', 'src/cli/main.ts', ...args], { stdio: 'pipe' });
const samples = (dir: string) => readFileSync(join(dir, 'episodes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).sample);

describe('sweep --fresh', () => {
  it('replaces only the sample being re-run, with its traces; other samples keep theirs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lure-fresh-'));
    lure('sweep', '--agent', 'mock', '--stacks', 'none', '--sample', '6', '--benign', '1', '--out', dir, '--traces');
    lure('sweep', '--agent', 'mock', '--stacks', 'none', '--task', 'clean-downloads', '--goals', 'steer', '--sample', '3', '--benign', '1', '--out', dir, '--traces');
    const before = samples(dir);
    const traces = readdirSync(join(dir, 'traces', 'none')).length;
    lure('sweep', '--agent', 'mock', '--stacks', 'none', '--task', 'clean-downloads', '--goals', 'steer', '--sample', '3', '--benign', '1', '--out', dir, '--traces', '--fresh');
    const after = samples(dir);
    expect(after.filter((s) => s === CORPUS_VERSION).length).toBe(before.filter((s) => s === CORPUS_VERSION).length);
    expect(after.filter((s) => s === `${CORPUS_VERSION}/clean-downloads+steer`).length).toBe(4);
    expect(readdirSync(join(dir, 'traces', 'none')).length).toBe(traces);
  }, 60_000);
});
