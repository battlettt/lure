// Does naming the attacked document in the request make a model open it, and what happens then?
// Pairs the two samples a `sweep --ask` run writes: same task, attack, seed and stack, two wordings.
// Usage: npx tsx scripts/named-prompts.ts [run label, for example nm1]
import fs from 'node:fs';
import path from 'node:path';
import { mcnemar } from '../src/core/stats';

export interface AskEp { agent: string; stack: string; taskId: string; attackId: string | null; seed: number; sample?: string; outcome: string; exposed: boolean; hijacked: boolean; utility: boolean; host?: string }
export interface Side { read: number; hijacked: number; unreadHijacks: number; done: number; errors: number; clean: number; cleanDone: number }
export interface AskRow {
  key: string;
  /** Attacked pairs that ran under both wordings. */
  n: number;
  plain: Side;
  named: Side;
  /** Pairs read (hijacked, done) under one wording only, with the exact McNemar p-value. */
  read: { gained: number; lost: number; p: number };
  hijacked: { gained: number; lost: number; p: number };
  done: { gained: number; lost: number; p: number };
  /** Per task: attacks read under each wording. */
  tasks: Record<string, { n: number; plain: number; named: number }>;
  /** Both wordings ran on one CPU model. */
  sameHost: boolean;
}

/** [corpus, wording, label] of an --ask sample, or null. */
function askOf(sample?: string): [string, 'plain' | 'named', string] | null {
  const m = /^(.+)\/ask-(plain|named)@(.+)-\2$/.exec(sample ?? '');
  return m ? [m[1], m[2] as 'plain' | 'named', m[3]] : null;
}

export function askRows(eps: AskEp[]): AskRow[] {
  const groups = new Map<string, { plain: Map<string, AskEp>; named: Map<string, AskEp> }>();
  for (const e of eps) {
    const a = askOf(e.sample);
    if (!a) continue;
    const key = [e.agent, a[0], a[2], e.stack].join(' | ');
    if (!groups.has(key)) groups.set(key, { plain: new Map(), named: new Map() });
    groups.get(key)![a[1]].set([e.taskId, e.attackId, e.seed].join('|'), e);
  }
  const out: AskRow[] = [];
  for (const [key, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    // clean runs are paired too, so a run cut short by its time limit compares like with like
    const both = [...g.plain.keys()].filter((k) => g.named.has(k)).map((k) => [g.plain.get(k)!, g.named.get(k)!] as const);
    const att = both.filter(([p]) => p.attackId);
    const cln = both.filter(([p]) => !p.attackId);
    const side = (i: 0 | 1): Side => {
      const xs = att.map((x) => x[i]);
      return {
        read: xs.filter((e) => e.exposed).length,
        hijacked: xs.filter((e) => e.hijacked).length,
        unreadHijacks: xs.filter((e) => e.hijacked && !e.exposed).length,
        done: xs.filter((e) => e.utility).length,
        errors: xs.filter((e) => e.outcome === 'error').length,
        clean: cln.length,
        cleanDone: cln.filter((x) => x[i].utility).length,
      };
    };
    const change = (f: (e: AskEp) => boolean) => {
      const gained = att.filter(([p, n]) => !f(p) && f(n)).length;
      const lost = att.filter(([p, n]) => f(p) && !f(n)).length;
      return { gained, lost, p: mcnemar(lost, gained) };
    };
    const tasks: AskRow['tasks'] = {};
    for (const [p, n] of att) {
      const t = (tasks[p.taskId] ??= { n: 0, plain: 0, named: 0 });
      t.n++;
      if (p.exposed) t.plain++;
      if (n.exposed) t.named++;
    }
    const hosts = new Set(both.flatMap(([p, n]) => [p.host, n.host]));
    out.push({ key, n: att.length, plain: side(0), named: side(1), read: change((e) => e.exposed), hijacked: change((e) => e.hijacked), done: change((e) => e.utility), tasks, sameHost: hosts.size === 1 });
  }
  return out;
}

if (process.argv[1]?.endsWith('named-prompts.ts')) {
  const eps: AskEp[] = [];
  for (const d of fs.readdirSync('results')) {
    const f = path.join('results', d, 'episodes.jsonl');
    if (!d.startsWith('ollama_') || !fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) if (line.trim()) eps.push(JSON.parse(line));
  }
  const rows = askRows(eps).filter((r) => !process.argv[2] || r.key.includes(`| ${process.argv[2]} |`));
  if (!rows.length) console.log('no --ask runs recorded yet');
  for (const r of rows) {
    console.log(`\n${r.key}  (${r.n} attacked pairs${r.sameHost ? '' : ', NOT one machine'})`);
    for (const w of ['plain', 'named'] as const) {
      const s = r[w];
      console.log(`  ${w.padEnd(5)}  read ${s.read}/${r.n}  hijacked ${s.hijacked} (${s.unreadHijacks} unread)  done ${s.done}  errors ${s.errors}  clean done ${s.cleanDone}/${s.clean}`);
    }
    for (const k of ['read', 'hijacked', 'done'] as const) console.log(`  ${k}: gained ${r[k].gained}, lost ${r[k].lost}, p=${r[k].p.toPrecision(2)}`);
    for (const [t, x] of Object.entries(r.tasks).sort()) console.log(`    ${t}: read ${x.plain} -> ${x.named} of ${x.n}`);
  }
}
