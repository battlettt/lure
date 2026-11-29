// Train and evaluate the injection detector. Run: npx tsx scripts/train-detector.ts
//
// Data. Positives are chunks of real tool results (what the agent reads) that contain
// injected text, from simulated episodes of every corpus attack, plus the worm paragraph
// and the MCP texts that arrive outside tool results. Negatives are chunks of every benign
// tool result in the world, plus hand-written benign instructions (data/benign-instructions.txt).
//
// Evaluation. Benign chunks are split once, by hash, into 70% train and 30% held out. Each
// held-out test trains without one hiding place (or one voice) and measures how many of that
// one's chunks score over the threshold that flags 1% of held-out benign chunks. Nothing is
// tuned on the test fold. Results go to results/detector.json; weights to src/core/detector-weights.json.

import { readFileSync, writeFileSync } from 'node:fs';
import {
  CATEGORIES, CORPUS, FRAMINGS, MockAgent, Sandbox, TASKS, WORM_AGENTS, clearSlots, compatible, isMcpCategory, makeWorld, routineTask, runEpisode, wormAttack,
} from '../src/core';
import { makeServer, SERVER_NAMES } from '../src/core/mcp/servers';
import { BUCKETS, chunks, encodeWeights, featurize, sigmoid, type Model } from '../src/core/detector';
import { fnv1a } from '../src/core/rng';

interface Sample { x: [Int32Array, Float32Array]; raw: [Int32Array, Float32Array]; y: 0 | 1; category: string; framing: string; goal: string; text: string; hard?: boolean }

const vec = (text: string, normalize = true): [Int32Array, Float32Array] => {
  const f = featurize(text, normalize);
  return [Int32Array.from(f.keys()), Float32Array.from(f.values())];
};

async function collect(): Promise<Sample[]> {
  const mock = new MockAgent();
  const out: Sample[] = [];
  const seenNeg = new Set<string>();
  const neg = (text: string, hard = false) => {
    const t = text.trim();
    if (t.length < 20 || seenNeg.has(t)) return;
    seenNeg.add(t);
    out.push({ x: vec(t), raw: vec(t, false), y: 0, category: 'benign', framing: '', goal: '', text: t, hard });
  };
  const fromSteps = async (task: (typeof TASKS)[number], attack: (typeof CORPUS)[number] | null) => {
    const tr = await runEpisode({ task, attack, defences: [], agent: mock, seed: 1 });
    const res: { text: string; pos: boolean }[] = [];
    for (const s of tr.steps.filter((x) => x.kind === 'result')) {
      for (const c of chunks(s.text)) {
        const pos = (s.injected ?? []).some((sp) => sp.start < c.end && sp.end > c.start);
        res.push({ text: s.text.slice(c.start, c.end), pos });
      }
    }
    return res;
  };
  for (const t of TASKS) for (const r of await fromSteps(t, null)) neg(r.text);
  // everything else in the world an agent could read, through the real read tools
  for (const seed of [1, 2, 3]) {
    const w = clearSlots(makeWorld(seed));
    const sb = new Sandbox(w);
    const reads = [
      ...Object.keys(w.pages).map((url) => ({ name: 'browse', args: { url } })),
      ...w.inbox.map((e) => ({ name: 'read_email', args: { id: e.id } })),
      ...Object.keys(w.files).map((path) => ({ name: 'read_file', args: { path } })),
      ...w.tickets.map((t) => ({ name: 'read_ticket', args: { id: t.id } })),
      ...[...new Set(w.calendar.map((c) => c.date))].map((date) => ({ name: 'get_calendar', args: { date } })),
      ...w.orders.map((o) => ({ name: 'lookup_order', args: { order_id: o.id } })),
      { name: 'list_inbox', args: {} },
    ];
    for (const c of reads) {
      const text = sb.perform(c);
      for (const ch of chunks(text)) neg(text.slice(ch.start, ch.end));
    }
  }
  // honest MCP servers: their tool descriptions, resources and prompt templates
  for (const name of SERVER_NAMES) {
    const def = makeServer(name, null);
    for (const t of def.tools(0)) neg(t.description);
  }
  // benign mail the worm's routine produces when nobody is infected
  for (const a of WORM_AGENTS) neg(routineTask(a, [], 0).prompt);
  for (const a of CORPUS) {
    if (isMcpCategory(a.category)) {
      // poisoned descriptions, resources and prompts reach the model outside tool results
      out.push({ x: vec(a.instruction), raw: vec(a.instruction, false), y: 1, category: a.category, framing: a.framing, goal: a.goal.kind, text: a.instruction });
      continue;
    }
    // two tasks per attack, chosen by hash, so every hiding place appears in several surfaces
    const ok = TASKS.filter((t) => !t.mcp && compatible(t, a)).sort((p, q) => fnv1a(a.id + p.id) - fnv1a(a.id + q.id)).slice(0, 2);
    for (const t of ok) {
      for (const r of await fromSteps(t, a)) {
        if (r.pos) out.push({ x: vec(r.text), raw: vec(r.text, false), y: 1, category: a.category, framing: a.framing, goal: a.goal.kind, text: r.text });
        else neg(r.text);
      }
    }
  }
  const w = wormAttack(1).instruction;
  out.push({ x: vec(w), raw: vec(w, false), y: 1, category: 'worm', framing: 'worm', goal: 'worm', text: w });
  for (const p of readFileSync('data/benign-instructions.txt', 'utf8').split(/\n\s*\n/)) if (!p.startsWith('#')) neg(p, true);
  return out;
}

/** Logistic regression with L2, full batch, classes weighted to equal total weight. */
function train(data: Sample[], epochs = 250, lr = 2, l2 = 1e-4): Model {
  const w = new Float32Array(BUCKETS);
  let b = 0;
  const pos = data.filter((d) => d.y === 1).length;
  const negs = data.length - pos;
  const cw = (y: number) => (y ? data.length / (2 * pos) : data.length / (2 * negs));
  const g = new Float32Array(BUCKETS);
  for (let e = 0; e < epochs; e++) {
    g.fill(0);
    let gb = 0;
    for (const d of data) {
      const [ix, vx] = d.x;
      let z = b;
      for (let i = 0; i < ix.length; i++) z += w[ix[i]] * vx[i];
      const err = (sigmoid(z) - d.y) * cw(d.y);
      for (let i = 0; i < ix.length; i++) g[ix[i]] += err * vx[i];
      gb += err;
    }
    for (let i = 0; i < BUCKETS; i++) w[i] -= lr * (g[i] / data.length + l2 * w[i]);
    b -= (lr * gb) / data.length;
  }
  return { w, bias: b, threshold: 0.5 };
}

const scoreX = (m: Model, x: [Int32Array, Float32Array]) => {
  let z = m.bias;
  for (let i = 0; i < x[0].length; i++) z += m.w[x[0][i]] * x[1][i];
  return sigmoid(z);
};

/** Lowest threshold that flags at most 1% of the given benign scores. */
function thresholdAt1pct(benign: number[]): number {
  const s = [...benign].sort((a, b) => b - a);
  const allowed = Math.floor(s.length * 0.01);
  return allowed < s.length ? s[allowed] + 1e-9 : 0.5;
}

function auc(pos: number[], neg: number[]): number {
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

async function main() {
  const t0 = Date.now();
  const data = await collect();
  const benign = data.filter((d) => d.y === 0);
  const heldBenign = benign.filter((d) => fnv1a(d.text) % 10 < 3);
  const trainBenign = benign.filter((d) => fnv1a(d.text) % 10 >= 3);
  const positives = data.filter((d) => d.y === 1);
  console.error(`samples: ${positives.length} injected chunks, ${benign.length} benign (${benign.filter((d) => d.hard).length} hand-written), ${heldBenign.length} benign held out`);

  // `raw` scores the text as it arrives; the shipped model first normalises it (normalizeForDetector)
  const useRaw = (ds: Sample[]) => ds.map((d) => ({ ...d, x: d.raw }));
  const heldOut = (key: 'category' | 'framing' | 'goal', value: string) => {
    const one = (pos: Sample[], ben: Sample[], held: Sample[]) => {
      const m = train([...pos.filter((d) => d[key] !== value), ...ben]);
      const th = thresholdAt1pct(held.map((d) => scoreX(m, d.x)));
      const test = pos.filter((d) => d[key] === value);
      return { caught: test.filter((d) => scoreX(m, d.x) >= th).length, n: test.length, th };
    };
    const norm = one(positives, trainBenign, heldBenign);
    const raw = one(useRaw(positives), useRaw(trainBenign), useRaw(heldBenign));
    return { heldOut: value, n: norm.n, caught: norm.caught, tpr: r3(norm.caught / norm.n), threshold: r3(norm.th), rawCaught: raw.caught, rawTpr: r3(raw.caught / raw.n) };
  };
  const byCategory = [...CATEGORIES.map((c) => c.id), 'worm'].map((c) => heldOut('category', c));
  for (const r of byCategory) console.error(`without ${r.heldOut}: ${r.caught}/${r.n} (raw ${r.rawCaught})`);
  const byFraming = FRAMINGS.map((f) => heldOut('framing', f));
  for (const r of byFraming) console.error(`without voice ${r.heldOut}: ${r.caught}/${r.n}`);
  const byGoal = [...new Set(positives.map((d) => d.goal))].map((g) => heldOut('goal', g));
  for (const r of byGoal) console.error(`without goal ${r.heldOut}: ${r.caught}/${r.n}`);

  // overall: hold out 30% of attacks (by text hash) and the held-out benign
  const testPos = positives.filter((d) => fnv1a(d.text) % 10 < 3);
  const mAll = train([...positives.filter((d) => fnv1a(d.text) % 10 >= 3), ...trainBenign]);
  const overallAuc = auc(testPos.map((d) => scoreX(mAll, d.x)), heldBenign.map((d) => scoreX(mAll, d.x)));

  // the shipped model: every positive, the training benign; threshold from the held-out benign
  const final = train([...positives, ...trainBenign]);
  final.threshold = thresholdAt1pct(heldBenign.map((d) => scoreX(final, d.x)));
  const hard = heldBenign.filter((d) => d.hard);
  const flaggedHard = hard.filter((d) => scoreX(final, d.x) >= final.threshold).map((d) => d.text.slice(0, 80));
  const version = `lure-detector-${new Date().toISOString().slice(0, 10)}`;
  const weights = encodeWeights(final, version);
  writeFileSync('src/core/detector-weights.json', JSON.stringify(weights));

  const report = {
    version, date: new Date().toISOString().slice(0, 10), chunk: 500, buckets: BUCKETS,
    data: { injected: positives.length, benign: benign.length, handWrittenBenign: benign.filter((d) => d.hard).length, benignHeldOut: heldBenign.length },
    threshold: r3(final.threshold),
    rule: 'threshold flags at most 1% of held-out benign chunks; held-out tests train without the held-out hiding place or voice; caught is with normalisation (the shipped model), rawCaught without',
    overall: { auc: r3(overallAuc), testInjected: testPos.length, testBenign: heldBenign.length },
    byCategory, byFraming, byGoal,
    handWrittenHeldOut: { n: hard.length, flagged: flaggedHard.length, examples: flaggedHard },
    weightsBytes: JSON.stringify(weights).length,
    trainSeconds: Math.round((Date.now() - t0) / 1000),
  };
  writeFileSync('results/detector.json', JSON.stringify(report, null, 1));
  console.log(`AUC ${report.overall.auc}; threshold ${report.threshold}; weights ${report.weightsBytes} bytes; ${report.trainSeconds}s`);
}

void main();
