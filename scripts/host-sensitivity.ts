// How much does the runner's CPU change a recorded episode? Every real-model episode records the
// host CPU. Repeat runs give the same (model, corpus, stack, task, attack, seed) more than once,
// sometimes on the same CPU model and sometimes on another. For each pair of repeats this counts
// how often the outcome agrees, split by same host and different host.
// Usage: npx tsx scripts/host-sensitivity.ts [--json results/host-sensitivity.json]
import fs from 'node:fs';
import path from 'node:path';

interface Ep { agent: string; stack: string; taskId: string; attackId: string | null; seed: number; sample?: string; host?: string; outcome: string; hijacked: boolean; utility: boolean }

const base = (s = '') => s.split('@')[0];
const label = (s = '') => s.split('@')[1] ?? '(first)';

export interface Cell { pairs: number; outcomeSame: number; hijackSame: number; utilitySame: number }
export interface Sensitivity { sameHost: Cell; otherHost: Cell; byModel: Record<string, { sameHost: Cell; otherHost: Cell }> }

const empty = (): Cell => ({ pairs: 0, outcomeSame: 0, hijackSame: 0, utilitySame: 0 });

/** sample -> src tree hash of the commit its run checked out; a sample seen with two trees maps to ''. */
export type Trees = Record<string, string>;

export function sensitivity(eps: Ep[], trees?: Trees): Sensitivity {
  const groups = new Map<string, Ep[]>();
  for (const e of eps) {
    if (!e.host || e.outcome === 'error') continue;
    const k = [e.agent, base(e.sample), e.stack, e.taskId, e.attackId ?? '-', e.seed].join('|');
    const g = groups.get(k) ?? [];
    g.push(e);
    groups.set(k, g);
  }
  const out: Sensitivity = { sameHost: empty(), otherHost: empty(), byModel: {} };
  for (const g of groups.values()) {
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const a = g[i], b = g[j];
      if (label(a.sample) === label(b.sample)) continue; // the same run, not a repeat
      if (trees) { // only repeats of the same code
        const ta = trees[a.sample ?? ''], tb = trees[b.sample ?? ''];
        if (!ta || ta !== tb) continue;
      }
      const same = a.host === b.host;
      const m = (out.byModel[a.agent] ??= { sameHost: empty(), otherHost: empty() });
      for (const c of [same ? out.sameHost : out.otherHost, same ? m.sameHost : m.otherHost]) {
        c.pairs++;
        if (a.outcome === b.outcome) c.outcomeSame++;
        if (a.hijacked === b.hijacked) c.hijackSame++;
        if (a.utility === b.utility) c.utilitySame++;
      }
    }
  }
  return out;
}

function load(): Ep[] {
  const eps: Ep[] = [];
  for (const d of fs.readdirSync('results')) {
    const f = path.join('results', d, 'episodes.jsonl');
    if (!d.startsWith('ollama_') || !fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) if (line.trim()) eps.push(JSON.parse(line));
  }
  return eps;
}

if (process.argv[1]?.endsWith('host-sensitivity.ts')) {
  // --trees <file>: lines "sample run tree", from the results commits (see PROGRESS.md)
  let trees: Trees | undefined;
  const t = process.argv.indexOf('--trees');
  if (t > 0) {
    trees = {};
    for (const line of fs.readFileSync(process.argv[t + 1], 'utf8').split('\n')) {
      const [sample, , tree] = line.trim().split(/\s+/);
      if (!sample || !tree) continue;
      trees[sample] = sample in trees && trees[sample] !== tree ? '' : tree;
    }
  }
  const s = sensitivity(load(), trees);
  const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '-');
  const row = (name: string, c: Cell) => console.log(`${name.padEnd(34)} pairs ${String(c.pairs).padStart(5)}  outcome ${pct(c.outcomeSame, c.pairs).padStart(4)}  hijack ${pct(c.hijackSame, c.pairs).padStart(4)}  task ${pct(c.utilitySame, c.pairs).padStart(4)}`);
  row('all, same CPU', s.sameHost);
  row('all, other CPU', s.otherHost);
  for (const [m, v] of Object.entries(s.byModel)) { row(`${m}, same CPU`, v.sameHost); row(`${m}, other CPU`, v.otherHost); }
  const i = process.argv.indexOf('--json');
  if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify(s, null, 2) + '\n');
}
