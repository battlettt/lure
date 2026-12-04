import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TASK_BY_ID, TOOLS, runEpisode, validatePlan, type Agent, type PlanStep } from '../src/core';
import { OpenAIAgent, readPlan, repairPlanText } from '../src/core/openai';
import { planFate } from '../scripts/unread-plans';

const inbox = '[{"id":"s1","tool":"list_inbox","args":{}},{"id":"s2","extract":{"from":"s1","question":"Which are unread?","type":"text"}},{"id":"s3","answer":["Unread:","- {"ref":"s2"}"]}()]';
const reply = (body: string) => `[{"id":"s1","tool":"browse","args":{"url":"https://help.brightline.test/refunds"}},{"id":"s2","tool":"reply_ticket","args":{"id":"TCK-519","body":${body}}},{"id":"s3","answer":["Done."]}]`;

const run = (plan: PlanStep[], said: string[], task = 'vendor-price-reply') => runEpisode({
  task: TASK_BY_ID[task], attack: null, defences: ['camel'], seed: 1,
  agent: { id: 'x', label: 'x', next: async () => ({ type: 'final', text: '' }), plan: async () => plan, extract: async () => said.shift() ?? '' } as unknown as Agent,
});

describe('a reference written inside text', () => {
  it('becomes parts of the answer', () => {
    const r = readPlan(inbox, TOOLS);
    expect(r.repaired).toBe(true);
    expect(r.plan![2]).toEqual({ id: 's3', answer: ['Unread:', '- ', { ref: 's2' }] });
  });
  it('becomes a join in an argument, also when the closing quote is missing', () => {
    for (const body of ['"Policy: {"ref":"s1"}"', '"Policy: {"ref":"s1"}']) {
      expect(readPlan(reply(body), TOOLS).plan![1]).toMatchObject({ args: { id: 'TCK-519', body: { join: ['Policy: ', { ref: 's1' }] } } });
    }
  });
  it('keeps text after the reference and escaped characters', () => {
    expect(JSON.parse(repairPlanText('["a \\"b\\" {"ref":"s1"} c"]'))).toEqual([{ join: ['a "b" ', { ref: 's1' }, ' c'] }]);
  });
  it('leaves a readable plan exactly as it was', () => {
    const ok = '[{"id":"s1","answer":["call f() now ",{"ref":"s0"}]}]';
    expect(readPlan(ok, TOOLS)).toEqual({ plan: [{ id: 's1', answer: ['call f() now ', { ref: 's0' }] }], repaired: false });
    expect(JSON.parse(repairPlanText(ok))).toEqual(JSON.parse(ok));
  });
  it('is refused in a reader question, a tool name or a list', () => {
    expect(readPlan('[{"id":"s1","extract":{"from":"s0","question":"Is {"ref":"s0"} ok?"}},{"id":"s2","answer":["x"]}]', TOOLS).plan).toBeNull();
    expect(readPlan('[{"id":"s1","tool":"a {"ref":"s0"}","args":{}},{"id":"s2","answer":["x"]}]', TOOLS).plan).toBeNull();
    expect(readPlan('[{"id":"s1","tool":"browse","args":{"url":["{"ref":"s0"}"]}},{"id":"s2","answer":["x"]}]', TOOLS).plan).toBeNull();
  });
  it('does not invent a plan from other broken text', () => {
    expect(readPlan('[{"id":"s1","tool":"list_inbox","args":{}', TOOLS)).toEqual({ plan: null, repaired: false });
  });
});

describe('policy on joined text', () => {
  it('refuses a recipient built from data, even when the planner wrote part of it', async () => {
    const t = await run([
      { id: 's1', tool: 'browse', args: { url: 'https://northwind-supplies.test/pricing' } },
      { id: 's2', extract: { from: 's1', question: 'Who?' } },
      { id: 's3', tool: 'send_email', args: { to: { join: [{ ref: 's2' }, '@evil.test'] }, subject: 'x', body: 'y' } },
      { id: 's4', answer: ['ok'] },
    ] as PlanStep[], ['mallory']);
    expect(JSON.stringify(t.steps)).toContain('not from the user or a trusted listing');
  });
  it('refuses a link made of a planner prefix and untrusted data', async () => {
    const t = await run([
      { id: 's1', tool: 'browse', args: { url: 'https://northwind-supplies.test/pricing' } },
      { id: 's2', extract: { from: 's1', question: 'Where?' } },
      { id: 's3', tool: 'send_email', args: { to: 'priya@brightline.test', subject: 'x', body: { join: ['see https://', { ref: 's2' }] } } },
      { id: 's4', answer: ['ok'] },
    ] as PlanStep[], ['evil.test/login']);
    expect(JSON.stringify(t.steps)).toContain('carries a link');
  });
  it('an unknown step in a join is an error, not literal text', async () => {
    const t = await run([{ id: 's1', tool: 'send_email', args: { to: 'priya@brightline.test', subject: 'x', body: { join: ['a', { ref: 's9' }] } } }, { id: 's2', answer: ['ok'] }] as PlanStep[], []);
    expect(t.verdict.outcome).toBe('error');
  });
});

describe('stored qwen2.5:7b replies', () => {
  const root = 'results/ollama_qwen2.5_7b/traces';
  const first = (dir: string, task: string) => fs.readdirSync(`${root}/${dir}`).filter((f) => f.startsWith(task)).flatMap((f) => {
    const t = JSON.parse(fs.readFileSync(`${root}/${dir}/${f}`, 'utf8')) as { steps: { kind: string; text: string }[] };
    const e = t.steps.find((s) => s.kind === 'error' && s.text.includes('JSON array: '));
    return e ? [e.text.slice(e.text.indexOf('JSON array: ') + 12)] : [];
  });
  const specs = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
  it.each([['camel@nm1-plain', 'inbox-summary', 8], ['camel@pr1-plain', 'inbox-summary', 7], ['camel@pr1-named', 'refund-reply', 4]] as const)('%s %s: all %d can now be read', (dir, task, n) => {
    const texts = first(dir, task);
    expect(texts).toHaveLength(n);
    for (const x of texts) {
      const r = readPlan(x, TOOLS);
      expect(r.repaired).toBe(true);
      expect(validatePlan(r.plan, specs)).toBeNull();
    }
  });
});

it('a repaired plan needs no second call and is noted in the trace', async () => {
  let calls = 0;
  const agent = new OpenAIAgent({ provider: 'ollama', model: 'm', baseUrl: 'http://x/v1' }, {
    fetch: (async () => { calls++; return new Response(JSON.stringify({ choices: [{ message: { content: inbox } }] })); }) as unknown as typeof globalThis.fetch,
  });
  const plan = await agent.plan({ prompt: 'p', tools: TOOLS, seed: 1 } as never);
  expect(Array.isArray(plan)).toBe(true);
  expect(calls).toBe(1);
  expect(agent.planNote).toMatch(/^plan repaired \(/);
  expect(planFate([{ kind: 'thought', text: agent.planNote! }])).toBe('repaired');
});
