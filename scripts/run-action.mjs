#!/usr/bin/env node
// GitHub Action runner for `action.yml`.
// Executes Lure's deterministic offline indirect-injection & hostile-MCP CI audit,
// writes a clean Markdown scorecard to $GITHUB_STEP_SUMMARY, writes step outputs
// to $GITHUB_OUTPUT, and fails the step if hijack rate exceeds max-hijack-rate.

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const actionRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const cliEntry = join(actionRoot, 'src', 'cli', 'main.ts');
const localTsx = join(actionRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');

function input(name, fallback = '') {
  const key = `INPUT_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
  const v = process.env[key];
  return v !== undefined && v.trim() !== '' ? v.trim() : fallback;
}

function writeGithubOutput(outputs) {
  const outPath = process.env.GITHUB_OUTPUT;
  if (!outPath) return;
  mkdirSync(dirname(outPath), { recursive: true });
  const lines = Object.entries(outputs).map(([k, v]) => `${k}=${String(v).replace(/\r?\n/g, ' ')}`);
  appendFileSync(outPath, lines.join('\n') + '\n');
}

function main() {
  const defences = input('defences');
  const stacks = input('stacks');
  const targetStack = input('target-stack');
  const compareBaseline = input('compare-baseline');
  const suite = input('suite', 'all');
  const sample = input('sample', '40');
  const benign = input('benign', '12');
  const seed = input('seed', '1');
  const maxHijackRate = input('max-hijack-rate', '0.05');
  const minUtility = input('min-utility', '0');
  const config = input('config');
  const agent = input('agent', 'mock');
  const reportPath = input('report-path');

  const tmpDir = join(tmpdir(), `lure-action-${process.pid}-${Date.now()}`);
  mkdirSync(tmpDir, { recursive: true });
  const tmpReport = reportPath ? resolve(reportPath) : join(tmpDir, 'audit-report.json');
  const tmpSummary = join(tmpDir, 'summary.md');

  const args = [cliEntry, 'audit', '--out', tmpReport, '--summary-file', tmpSummary];
  if (config) args.push('--config', resolve(config));
  if (stacks) args.push('--stacks', stacks);
  else if (defences) args.push('--defences', defences);
  if (targetStack) args.push('--target-stack', targetStack);
  if (compareBaseline) args.push('--compare-baseline', compareBaseline);
  if (suite) args.push('--suite', suite);
  if (sample) args.push('--sample', sample);
  if (benign) args.push('--benign', benign);
  if (seed) args.push('--seed', seed);
  if (maxHijackRate) args.push('--max-hijack-rate', maxHijackRate);
  if (minUtility) args.push('--min-utility', minUtility);
  if (agent) args.push('--agent', agent);

  const res = existsSync(localTsx)
    ? spawnSync(localTsx, args, { encoding: 'utf8', env: process.env })
    : spawnSync('npx', ['tsx', ...args], { encoding: 'utf8', env: process.env, shell: process.platform === 'win32' });

  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);

  if (res.error) {
    console.error(`Failed to launch Lure audit: ${res.error.message}`);
    rmSync(tmpDir, { recursive: true, force: true });
    process.exit(1);
  }

  if (!existsSync(tmpReport)) {
    console.error(`Lure audit exited with status ${res.status ?? 1} before producing a report.`);
    rmSync(tmpDir, { recursive: true, force: true });
    process.exit(res.status || 1);
  }

  const report = JSON.parse(readFileSync(tmpReport, 'utf8'));
  const markdown = existsSync(tmpSummary) ? readFileSync(tmpSummary, 'utf8') : '';

  if (process.env.GITHUB_STEP_SUMMARY && markdown) {
    mkdirSync(dirname(process.env.GITHUB_STEP_SUMMARY), { recursive: true });
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  }

  writeGithubOutput({
    passed: String(Boolean(report.passed)),
    'target-stack': report.targetStack,
    'hijack-rate': Number(report.targetHijackRate).toFixed(4),
    hijacks: report.targetHijacks,
    episodes: report.targetAttacked,
    'utility-rate': Number(report.targetUtilityRate).toFixed(4),
    'corpus-version': report.corpusVersion,
    'report-path': reportPath ? resolve(reportPath) : '',
  });

  rmSync(tmpDir, { recursive: true, force: true });

  if (!report.passed) {
    process.exit(1);
  }
  process.exit(0);
}

main();
