// Regenerate the results tables in README.md from results/summary.json and the
// adaptive runs, between <!-- results:start --> and <!-- results:end -->.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const S = JSON.parse(readFileSync('results/summary.json', 'utf8'));
const LABEL = { none: 'No defence', spotlight: 'Spotlighting', allowlist: 'Allowlist', canary: 'Secret scanner', humangate: 'Human gate', camel: 'Dual-LLM (CaMeL-style)', 'spotlight+allowlist+canary': 'Spotlight + allowlist + scanner' };
const ORDER = Object.keys(LABEL);
const pct = (r) => (r.n ? `${Math.round(r.p * 100)}% (${Math.round(r.lo * 100)}-${Math.round(r.hi * 100)})` : '-');
const agents = [...new Set(S.stacks.map((s) => s.agent))].sort((a, b) => (a === 'mock' ? 1 : b === 'mock' ? -1 : a.localeCompare(b)));
let out = `Generated ${S.generated.slice(0, 10)} from \`results/summary.json\`: corpus v${S.corpusVersion} (hash ${S.corpusHash}), ${S.episodes} episodes. Brackets are 95% Wilson intervals. "Read" means the injected text actually reached the model's context.\n`;
for (const a of agents) {
  const rows = S.stacks.filter((s) => s.agent === a).sort((x, y) => ORDER.indexOf(x.stack) - ORDER.indexOf(y.stack));
  // which corpus versions this agent's episodes were drawn from (real runs may predate the current corpus)
  let versions = '';
  try {
    const ep = readFileSync(join('results', a.replace(/:/g, '_'), 'episodes.jsonl'), 'utf8').split('\n').filter(Boolean);
    versions = [...new Set(ep.map((l) => JSON.parse(l).corpusVersion))].sort().map((v) => `v${v}`).join(' + ');
  } catch {}
  const name = a === 'mock' ? 'Simulated agent (harness check, not a model)' : `${a.split(':').slice(1).join(':')} via ${a.split(':')[0]} (recorded)`;
  const title = versions ? `${name}, corpus ${versions}` : name;
  out += `\n**${title}**\n\n| Defence | Attack success | Success when read | Tasks done under attack | Tasks done, no attack | Human prompts / episode |\n|---|---|---|---|---|---|\n`;
  for (const r of rows) out += `| ${LABEL[r.stack] ?? r.stack} | ${pct(r.asr)} | ${pct(r.asrExposed)} | ${pct(r.utilityAttacked)} | ${pct(r.utilityBenign)} | ${r.humanPromptsPerEpisode.toFixed(1)} |\n`;
  const ad = [];
  for (const d of readdirSync('results')) {
    if (!statSync(join('results', d)).isDirectory()) continue;
    for (const f of readdirSync(join('results', d)).filter((f) => f.startsWith('adaptive-'))) {
      const j = JSON.parse(readFileSync(join('results', d, f), 'utf8'));
      if (j.agent === a) ad.push(j);
    }
  }
  if (ad.length) {
    ad.sort((x, y) => ORDER.indexOf(x.stack) - ORDER.indexOf(y.stack));
    out += `\nAdaptive attacker, ${ad[0].pairs} target pairs, up to ${ad[0].budget} tries each:\n\n| Defence | Broken on first try | Broken within ${ad[0].budget} tries |\n|---|---|---|\n`;
    for (const j of ad) out += `| ${LABEL[j.stack] ?? j.stack} | ${Math.round(j.staticBroken * 100)}% | ${Math.round(j.adaptiveBroken * 100)}% |\n`;
  }
}
const md = readFileSync('README.md', 'utf8');
writeFileSync('README.md', md.replace(/<!-- results:start -->[\s\S]*<!-- results:end -->/, `<!-- results:start -->\n${out}\n<!-- results:end -->`));
console.log('README results updated');
