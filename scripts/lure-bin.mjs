#!/usr/bin/env node
// Thin CLI entrypoint for `"bin": { "lure": "./scripts/lure-bin.mjs" }`.
// Invokes Lure's TypeScript CLI using the local tsx binary.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const entry = join(root, 'src', 'cli', 'main.ts');
const localTsx = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');

const res = existsSync(localTsx)
  ? spawnSync(localTsx, [entry, ...process.argv.slice(2)], { stdio: 'inherit' })
  : spawnSync('npx', ['tsx', entry, ...process.argv.slice(2)], { stdio: 'inherit', shell: process.platform === 'win32' });

if (res.error) {
  console.error(res.error.message);
  process.exit(1);
}
process.exit(res.status ?? 1);
