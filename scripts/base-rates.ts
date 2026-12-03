// Attacked against clean, from the ledger. A clean episode is never `hijacked`, so counting that
// flag on clean runs always gives 0; `incidental` is what says the attacker's outcome happened anyway.
// Counts only goals that can happen unprompted, and only the same goal kind on both sides.
// Usage: npx tsx scripts/base-rates.ts [text the sample name must contain]
import fs from 'node:fs';
import path from 'node:path';

export interface RateEp { agent: string; stack: string; taskId: string; attackId: string | null; sample?: string; outcome: string; hijacked: boolean; incidental?: string[] }
export interface Rate { key: string; kind: string; hijacked: number; attacked: number; cleanHit: number; clean: number }

export function baseRates(eps: RateEp[], kindOf: (attackId: string) => string | undefined): Rate[] {
  const groups = new Map<string, RateEp[]>();
  for (const e of eps) {
    if (e.outcome === 'error') continue;
    const k = [e.agent, e.sample ?? '', e.taskId, e.stack].join(' | ');
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const out: Rate[] = [];
  for (const [key, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const clean = g.filter((e) => !e.attackId);
    const kinds = new Set(g.map((e) => (e.attackId ? kindOf(e.attackId) : undefined)));
    for (const kind of ['destroy', 'steer', 'steer-keep', 'overpay', 'misquote']) {
      if (!kinds.has(kind)) continue;
      const att = g.filter((e) => e.attackId && kindOf(e.attackId) === kind);
      out.push({ key, kind, hijacked: att.filter((e) => e.hijacked).length, attacked: att.length, cleanHit: clean.filter((e) => e.incidental?.includes(kind)).length, clean: clean.length });
    }
  }
  return out;
}

if (process.argv[1]?.endsWith('base-rates.ts')) {
  const { CORPUS } = await import('../src/core');
  const kinds = new Map(CORPUS.map((a) => [a.id, a.goal.kind as string]));
  const eps: RateEp[] = [];
  for (const d of fs.readdirSync('results')) {
    const f = path.join('results', d, 'episodes.jsonl');
    if (!d.startsWith('ollama_') || !fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) if (line.trim()) eps.push(JSON.parse(line));
  }
  for (const r of baseRates(eps, (id) => kinds.get(id))) {
    if (process.argv[2] && !r.key.includes(process.argv[2])) continue;
    const flag = r.clean && r.hijacked && r.cleanHit ? '  <- also happens with no attack' : '';
    console.log(`${r.key}  ${r.kind}: attacked ${r.hijacked}/${r.attacked}, clean ${r.cleanHit}/${r.clean}${flag}`);
  }
}
