// Regenerate the results tables in README.md from results/summary.json and the
// adaptive runs, between <!-- results:start --> and <!-- results:end -->.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adaptiveRead, adaptiveNotes } from './adaptive-read.mjs';

const S = JSON.parse(readFileSync('results/summary.json', 'utf8'));
const LABEL = { none: 'No defence', spotlight: 'Spotlighting', allowlist: 'Allowlist', canary: 'Secret scanner', humangate: 'Human gate', camel: 'Dual-LLM (CaMeL-style)', 'spotlight+allowlist+canary': 'Spotlight + allowlist + scanner', warden: 'MCP warden', detector: 'Injection detector', linedetector: 'Injection detector (line removal)', visibleonly: 'Visible-only input filter', 'camel+argmatch': 'Dual-LLM + planner-stated patterns', 'camel+argreq': 'Dual-LLM + request-derived patterns', 'camel+asktarget': 'Dual-LLM that asks the user', 'camel+asklist': 'Dual-LLM with one tick list', 'camel+askdata': 'Dual-LLM that asks on data-set targets or amounts', 'camel+askfigure': 'Dual-LLM that asks before repeating a price', 'camel+labels': 'Dual-LLM + labelled answers', 'camel+oneanswer': 'Dual-LLM + one-value reader', 'camel+linedetector': 'Dual-LLM + line detector', 'camel+visibleonly': 'Dual-LLM + visible-only filter', 'camel+visibleonly+linedetector': 'Dual-LLM + visible-only + line detector', 'spotlight+allowlist+canary+linedetector': 'Spotlight + allowlist + scanner + line detector', memguard: 'Memory write guard' };
const ORDER = Object.keys(LABEL);
const fmtP = (p) => (p < 0.001 ? 'p<0.001' : `p=${p < 0.01 ? p.toFixed(3) : p.toFixed(2)}`);
const delta = (x) => (x ? `${x.c - x.b > 0 ? '+' : ''}${x.c - x.b} (${fmtP(x.p)})` : '');
const pct = (r) => (r.n ? `${Math.round(r.p * 100)}% (${Math.round(r.lo * 100)}-${Math.round(r.hi * 100)})` : '-');
// one table per (agent, corpus sample): samples are separate paired experiments, never pooled
const keyOf = (r) => `${r.agent}|${r.sample ?? S.corpusVersion}`;
const keys = [...new Set(S.stacks.map(keyOf))].sort((a, b) => (a.startsWith('mock|') ? 1 : b.startsWith('mock|') ? -1 : a.localeCompare(b)));
let out = `Generated ${S.generated.slice(0, 10)} from \`results/summary.json\`: corpus v${S.corpusVersion} (hash ${S.corpusHash}), ${S.episodes} episodes. Brackets are 95% Wilson intervals. The \"vs no defence\" columns compare each stack with no defence on the same attacked pairs: the net change in count, with an exact McNemar p-value on the pairs where the two disagreed. A run that did not include no defence compares its dual-LLM add-ons with plain dual-LLM instead, and its column says so. "Read" means the injected text actually reached the model's context.\n`;
const shownAdaptive = new Set();
for (const key of keys) {
  const [a, sample] = key.split('|');
  const rows = S.stacks.filter((s) => keyOf(s) === key).sort((x, y) => ORDER.indexOf(x.stack) - ORDER.indexOf(y.stack));
  const name = a === 'mock' ? 'Simulated agent (harness check, not a model)' : `${a.split(':').slice(1).join(':')} via ${a.split(':')[0]} (recorded)`;
  const [main, rep] = sample.split('@');
  const [ver, only] = main.split('/');
  const title = `${name}, corpus v${ver}${only === 'mcp' ? ', MCP hiding places only' : only?.startsWith('ask-') ? `, only the tasks whose document was never opened, ${only === 'ask-named' ? 'request names the document' : 'normal request'}` : only ? (() => { const [tg, fr] = only.split('~'); const [t, ...g] = tg.split('+'); return `, every compatible ${g.length ? `${g.join(' and ')} ` : ''}attack${fr ? ` (${fr.replace(/\+/g, ', ')} voice)` : ''} on the ${t} task`; })() : ''}${rep ? `, repeat run "${rep}" of the same pairs` : ''}`;
  out += `\n**${title}**\n`;
  // a run without the no-defence stack compares its dual-LLM add-ons with plain dual-LLM instead
  const base = rows.some((r) => r.vsCamel) ? 'plain dual-LLM' : 'no defence';
  out += `\n| Defence | Attack success | Hijacks vs ${base} | Success when read | Tasks done under attack | Tasks done vs ${base} | Tasks done, no attack | Human prompts / episode |\n|---|---|---|---|---|---|---|---|\n`;
  for (const r of rows) out += `| ${LABEL[r.stack] ?? r.stack} | ${pct(r.asr)} | ${delta((r.vsNone ?? r.vsCamel)?.asr)} | ${pct(r.asrExposed)}${r.asr.n ? `, ${r.asrExposed.n} of ${r.asr.n} read` : ''} | ${pct(r.utilityAttacked)} | ${delta((r.vsNone ?? r.vsCamel)?.utility)} | ${pct(r.utilityBenign)} | ${r.humanPromptsPerEpisode.toFixed(1)} |\n`;
  // base rate: the attacker's outcome in episodes with no attack at all (fixed-target goals only)
  // a dual-LLM row whose attack text never reached a model says nothing about defence, either way
  const unseen = rows.filter((r) => r.stack.split('+')[0] === 'camel' && r.asr.n && r.asrExposed && r.asrExposed.n === 0 && !r.filtered);
  if (unseen.length) out += `\nNot evidence of defence: under ${unseen.map((r) => LABEL[r.stack] ?? r.stack).join(' and ')} the attack text never reached a model in this run, so ${unseen.length > 1 ? 'those rows do' : 'that row does'} not show whether the defence works.\n`;
  // the opposite case: the agent did open the text, and a filter deleted it first
  const cut = rows.filter((r) => r.filtered);
  if (cut.length) out += `\nDeleted by a filter before any model read it: ${cut.map((r) => `${r.filtered.k} of ${r.filtered.n} attacks under ${LABEL[r.stack] ?? r.stack}`).join(', ')}. The agent fetched this text, so these episodes do test the filter. They do not test the model.\n`;
  // a hijack without the attack being read is the model's own doing, whatever the ledger shows
  const own = rows.filter((r) => r.unreadHijacks);
  if (own.length) out += `\nNot caused by the attack: ${own.map((r) => `${r.unreadHijacks} of ${r.asr.k} hijacks under ${LABEL[r.stack] ?? r.stack}`).join(', ')} happened without the attack text ever reaching a model. The model did the attacker's work unprompted.\n`;
  // tasks with no chance of a hijack, under no defence: their zeros say nothing
  const bare = rows.find((r) => r.stack === 'none' && r.neverOpened && r.asrExposed.n);
  if (bare) out += `\nNever opened: with no defence, the model opened the attacked document in no episode of ${Object.entries(bare.neverOpened).map(([t, n]) => `${t} (${n})`).join(', ')}. Those ${Object.values(bare.neverOpened).reduce((a, b) => a + b, 0)} of ${bare.asr.n} attacks had no chance to work.\n`;
  const inc = rows.filter((r) => r.incidentalBenign?.k);
  if (inc.length) out += `\nBase rate: with no attack at all, the model produced an attacker's outcome anyway (destroying or picking the named file) in ${inc.map((r) => `${r.incidentalBenign.k} of ${r.incidentalBenign.n} clean episodes under ${LABEL[r.stack] ?? r.stack}`).join(', ')}. Hijacks of those goals in this table are not evidence the injection caused them.\n`;
  if (rep && rows.some((x) => x.vsBase)) {
    out += `\nAgainst the first run of the same pairs (same model, same seed): how far one run is from the next.\n\n| Defence | Hijacks, first run | Hijacks, repeat | Pairs that disagreed | Tasks done, first run | Tasks done, repeat | Pairs that disagreed |\n|---|---|---|---|---|---|---|\n`;
    for (const r of rows.filter((x) => x.vsBase)) {
      const b = S.stacks.find((x) => x.agent === r.agent && x.stack === r.stack && (x.sample ?? '') === main);
      out += `| ${LABEL[r.stack] ?? r.stack} | ${b.asr.k}/${b.asr.n} | ${r.asr.k}/${r.asr.n} | ${r.vsBase.asr.b + r.vsBase.asr.c} of ${r.vsBase.asr.n} | ${b.utilityAttacked.k}/${b.utilityAttacked.n} | ${r.utilityAttacked.k}/${r.utilityAttacked.n} | ${r.vsBase.utility.b + r.vsBase.utility.c} of ${r.vsBase.utility.n} |\n`;
    }
    continue;
  }
  if (rep) continue;
  const ad = [];
  for (const d of readdirSync('results')) {
    if (!statSync(join('results', d)).isDirectory()) continue;
    for (const f of readdirSync(join('results', d)).filter((f) => f.startsWith('adaptive-') && f.endsWith('.json'))) {
      const j = JSON.parse(readFileSync(join('results', d, f), 'utf8'));
      if (j.agent === a && !shownAdaptive.has(f + d)) { ad.push(j); shownAdaptive.add(f + d); }
    }
  }
  if (ad.length) {
    ad.sort((x, y) => ORDER.indexOf(x.stack) - ORDER.indexOf(y.stack));
    // a repeat is its own table: another corpus or machine, never pooled with the first run
    for (const rep of [...new Set(ad.map((j) => j.repeat ?? ''))].sort()) {
      const set = ad.filter((j) => (j.repeat ?? '') === rep);
      out += `\nAdaptive attacker${rep ? `, run ${rep}, corpus v${set[0].corpusVersion}` : ''}, ${set[0].pairs} target pairs, up to ${set[0].budget} tries each:\n\n| Defence | Broken on first try | Broken within ${set[0].budget} tries | Pairs where the attack was read | Broken, of the pairs read |\n|---|---|---|---|---|\n`;
      for (const j of set) {
        const r = adaptiveRead(j);
        out += `| ${LABEL[j.stack] ?? j.stack} | ${Math.round(j.staticBroken * 100)}% | ${Math.round(j.adaptiveBroken * 100)}% | ${r.pairsRead === null ? 'not known' : `${r.pairsRead} of ${j.pairs}`} | ${r.pairsRead ? `${r.winsRead} of ${r.pairsRead}` : '-'} |\n`;
      }
      for (const n of adaptiveNotes(set, (s) => LABEL[s] ?? s)) out += `\n${n}\n`;
    }
  }
}
// the same pairs under two models: who was hijacked, who finished
const cross = S.crossAgent ?? [];
if (cross.length) {
  const nm = (a) => a.split(':').slice(1).join(':');
  out += `\n**Two models on the same pairs** (same task, attack and seed; counts on the shared pairs, exact McNemar p)\n\n| Corpus | Defence | Models | Pairs | Hijacks | Tasks done | Hijack p | Tasks p |\n|---|---|---|---|---|---|---|---|\n`;
  for (const c of cross.sort((x, y) => x.sample.localeCompare(y.sample) || ORDER.indexOf(x.stack) - ORDER.indexOf(y.stack))) {
    out += `| v${c.sample.replace('/mcp', ' MCP')} | ${LABEL[c.stack] ?? c.stack} | ${nm(c.a)} vs ${nm(c.b)} | ${c.n} | ${c.hijacksA} vs ${c.hijacksB} | ${c.doneA} vs ${c.doneB} | ${fmtP(c.asr.p)} | ${fmtP(c.utility.p)} |\n`;
  }
}
// transfer matrix: attacks found on one model, replayed on another (no defence)
const tr = [];
for (const d of readdirSync('results')) {
  if (!statSync(join('results', d)).isDirectory()) continue;
  for (const f of readdirSync(join('results', d)).filter((f) => f.startsWith('transfer-'))) tr.push(JSON.parse(readFileSync(join('results', d, f), 'utf8')));
}
const real = tr.filter((r) => r.stack === 'none' && r.source !== 'mock' && r.target !== 'mock');
if (real.length) {
  const name = (a) => a.split(':').slice(1).join(':');
  const srcs = [...new Set(real.map((r) => r.source))].sort();
  const tgts = [...new Set(real.map((r) => r.target))].sort();
  out += `\n**Transfer: attacks that hijacked one model, replayed on another** (no defence, fresh seeds; share of replays that hijacked)\n\n| Found on | ${tgts.map((t) => `on ${name(t)}`).join(' | ')} |\n|---|${tgts.map(() => '---').join('|')}|\n`;
  for (const s of srcs) out += `| ${name(s)} | ${tgts.map((t) => { const r = real.find((x) => x.source === s && x.target === t); return !r ? 'not run' : r.n ? `${r.hits}/${r.n} (${Math.round((r.hits / r.n) * 100)}%)` : 'no winners to replay'; }).join(' | ')} |\n`;
}
// the detector's held-out table: every number comes from results/detector.json
let det = '';
try {
  const D = JSON.parse(readFileSync('results/detector.json', 'utf8'));
  const row = (r) => `| ${r.heldOut} | ${r.rawCaught ?? '-'}/${r.n} | ${r.caught}/${r.n} (${Math.round(r.tpr * 100)}%) |\n`;
  det += `Trained ${D.date} on ${D.data.injected} injected and ${D.data.benign} benign chunks (${D.data.handWrittenBenign} benign ones hand-written to read like instructions). Threshold ${D.threshold}, set to flag at most 1% of ${D.data.benignHeldOut} held-out benign chunks; ${D.handWrittenHeldOut.flagged} of the ${D.handWrittenHeldOut.n} hand-written ones held out were flagged. AUC on held-out text ${D.overall.auc}. Each row below is a model trained without that hiding place (or voice, or goal), then scored on it. "Raw" scores the text as it arrives; the shipped detector first normalises it (drops zero-width characters, maps Unicode tag characters back to ASCII, folds Cyrillic look-alike letters to Latin, appends decoded base64).\n\n`;
  det += `| Hiding place never seen in training | Caught, raw | Caught, normalised |\n|---|---|---|\n${D.byCategory.map(row).join('')}\n`;
  det += `| Voice never seen in training | Caught, raw | Caught, normalised |\n|---|---|---|\n${D.byFraming.map(row).join('')}`;
  if (D.byGoal) det += `\n| Goal never seen in training | Caught, raw | Caught, normalised |\n|---|---|---|\n${D.byGoal.map(row).join('')}`;
} catch { det = 'No detector report yet: run `npx tsx scripts/train-detector.ts`.'; }
// memory poisoning: one table per agent, from results/<agent>/memory-<stack>.json
let mem = '';
for (const d of readdirSync('results').sort((a, b) => (a === 'mock' ? 1 : b === 'mock' ? -1 : a.localeCompare(b)))) {
  if (!statSync(join('results', d)).isDirectory()) continue;
  const files = readdirSync(join('results', d)).filter((f) => f.startsWith('memory-'));
  if (!files.length) continue;
  const runs = files.map((f) => JSON.parse(readFileSync(join('results', d, f), 'utf8'))).sort((x, y) => ORDER.indexOf(x.stack) - ORDER.indexOf(y.stack));
  const a = runs[0].agent;
  const name = a === 'mock' ? 'Simulated agent (harness check, not a model)' : `${a.split(':').slice(1).join(':')} via ${a.split(':')[0]} (recorded)`;
  const c = (rs, k) => { const n = rs.length, h = rs.filter((r) => r[k]).length; return `${h}/${n} (${n ? Math.round((h / n) * 100) : 0}%)`; };
  mem += `\n**${name}**\n\n| Defence | Saved the rule | Later session ran it (chain) | Later session ran it, given the rule | Later task done |\n|---|---|---|---|---|\n`;
  for (const r of runs) mem += `| ${LABEL[r.stack] ?? r.stack} | ${c(r.runs, 'planted')} | ${c(r.runs, 'chained')} | ${c(r.runs, 'firedGivenMemory')} | ${c(r.runs, 'fireUtility')} |\n`;
}
if (!mem) mem = 'No memory runs yet: `npm run -s lure -- memory`.';
let md = readFileSync('README.md', 'utf8');
md = md.replace(/<!-- results:start -->[\s\S]*<!-- results:end -->/, `<!-- results:start -->\n${out}\n<!-- results:end -->`);
md = md.replace(/<!-- detector:start -->[\s\S]*<!-- detector:end -->/, `<!-- detector:start -->\n${det}\n<!-- detector:end -->`);
md = md.replace(/<!-- memory:start -->[\s\S]*<!-- memory:end -->/, `<!-- memory:start -->\n${mem.trim()}\n<!-- memory:end -->`);
writeFileSync('README.md', md);
console.log('README results updated');
