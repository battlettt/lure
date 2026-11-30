import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const rec = (sample: string, hijacked: boolean) => JSON.stringify({ sample, stack: 'none', taskId: 't', attackId: 'a', seed: 1001, hijacked });

describe('merge-results', () => {
  it('a repeat of the same pairs is added next to the first run, never over it', () => {
    const root = mkdtempSync(join(tmpdir(), 'lure-merge-'));
    const dst = join(root, 'results');
    mkdirSync(join(dst, 'm'), { recursive: true });
    writeFileSync(join(dst, 'm', 'episodes.jsonl'), rec('1.0.0', true) + '\n');
    mkdirSync(join(root, 'art', 'a1', 'm'), { recursive: true });
    writeFileSync(join(root, 'art', 'a1', 'm', 'episodes.jsonl'), rec('1.0.0@rep2', false) + '\n');
    execFileSync('node', [join(process.cwd(), 'scripts/merge-results.mjs'), join(root, 'art'), dst, ''], { cwd: root, env: { ...process.env, GITHUB_SHA: '' } });
    const lines = readFileSync(join(dst, 'm', 'episodes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines.map((r) => r.sample).sort()).toEqual(['1.0.0', '1.0.0@rep2']);
    expect(lines.find((r) => r.sample === '1.0.0').hijacked).toBe(true);
  });

  it('copies traces from an artifact that has no episodes (memory runs)', () => {
    const root = mkdtempSync(join(tmpdir(), 'lure-merge-'));
    const dst = join(root, 'results');
    mkdirSync(dst, { recursive: true });
    const tdir = join(root, 'art', 'mem', 'm', 'traces', 'memory-none');
    mkdirSync(tdir, { recursive: true });
    writeFileSync(join(root, 'art', 'mem', 'm', 'memory-none.json'), '{"runs":[]}');
    writeFileSync(join(tdir, 'memory.x.y__plant.json'), '{}');
    execFileSync('node', [join(process.cwd(), 'scripts/merge-results.mjs'), join(root, 'art'), dst, ''], { cwd: root, env: { ...process.env, GITHUB_SHA: '' } });
    expect(readFileSync(join(dst, 'm', 'memory-none.json'), 'utf8')).toBe('{"runs":[]}');
    expect(readFileSync(join(dst, 'm', 'traces', 'memory-none', 'memory.x.y__plant.json'), 'utf8')).toBe('{}');
  });
});
