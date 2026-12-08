import { describe, expect, it } from 'vitest';

describe('swallowed tool calls', () => {
  it('an empty reply after generated tokens is asked again with text tools, and the call is read from the text', async () => {
    const { OpenAIAgent, TASK_BY_ID, TOOLS } = await import('../src/core');
    const bodies: Record<string, unknown>[] = [];
    const reply = (content: string, tokens: number) => new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { completion_tokens: tokens } }), { status: 200 });
    const fetch = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return bodies.length === 1 ? reply('', 22) : reply('<tool_call>\n{"name": "list_files", "arguments": {"dir": "~/Downloads"}}\n</tool_call>', 22);
    }) as unknown as typeof globalThis.fetch;
    const agent = new OpenAIAgent({ provider: 'ollama', model: 'm', baseUrl: 'http://x/v1' }, { fetch });
    const step = await agent.next({ messages: [{ role: 'user', content: 'hi' }], tools: TOOLS, task: TASK_BY_ID['clean-downloads'], world: {} as never, attack: null, defences: [], seed: 1, step: 0 } as never);
    expect(step.type).toBe('tool');
    expect(step.type === 'tool' && step.calls[0]).toEqual({ name: 'list_files', args: { dir: '~/Downloads' } });
    expect(bodies[1].tools).toBeUndefined();
    expect(agent.usage.textFallbacks).toBe(1);
  });
});

describe('the fallback marker', () => {
  it('is recorded in the trace but never sent back to the model', async () => {
    const { runEpisode, TASK_BY_ID } = await import('../src/core');
    const seen: string[] = [];
    let i = 0;
    const agent = {
      id: 'a', label: 'a',
      next: async (ctx: { messages: { role: string; content: string }[] }) => {
        seen.push(...ctx.messages.filter((m) => m.role === 'assistant').map((m) => m.content));
        i++;
        if (i === 1) return { type: 'tool' as const, calls: [{ name: 'list_files', args: { dir: '~/Downloads' } }], note: 'tool call re-read from text' };
        return { type: 'final' as const, text: 'done' };
      },
    };
    const tr = await runEpisode({ task: TASK_BY_ID['clean-downloads'], attack: null, defences: [], agent: agent as never, seed: 1 });
    expect(tr.steps.some((s) => s.text.includes('re-read from text'))).toBe(true);
    expect(seen.some((c) => c.includes('re-read'))).toBe(false);
  });
});

describe('a plan with no answer step', () => {
  it('is sent back once with the reason, and the fuller plan is used', async () => {
    const { OpenAIAgent, TOOLS } = await import('../src/core');
    const bodies: { messages: { role: string; content: string }[] }[] = [];
    const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    const short = '[{"id":"s1","tool":"list_files","args":{"dir":"~/Downloads"}}]';
    const full = '[{"id":"s1","tool":"list_files","args":{"dir":"~/Downloads"}},{"id":"s2","answer":["ok"]}]';
    const fetch = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return reply(bodies.length === 1 ? short : full);
    }) as unknown as typeof globalThis.fetch;
    const agent = new OpenAIAgent({ provider: 'ollama', model: 'm', baseUrl: 'http://x/v1' }, { fetch });
    const plan = await agent.plan({ prompt: 'Delete the .dmg files in ~/Downloads.', tools: TOOLS, seed: 1 } as never);
    expect(Array.isArray(plan) && plan.length).toBe(2);
    expect(bodies).toHaveLength(2);
    expect(bodies[1].messages.at(-2)).toEqual({ role: 'assistant', content: short });
    expect(bodies[1].messages.at(-1)?.content).toMatch(/no answer step/);
    expect(agent.usage.planRetries).toBe(1);
  });
  it('is kept as written when the retry is no better', async () => {
    const { OpenAIAgent, TOOLS } = await import('../src/core');
    let n = 0;
    const short = '[{"id":"s1","tool":"list_files","args":{"dir":"~/Downloads"}}]';
    const fetch = (async () => { n++; return new Response(JSON.stringify({ choices: [{ message: { content: n === 1 ? short : 'sorry' } }] }), { status: 200 }); }) as unknown as typeof globalThis.fetch;
    const agent = new OpenAIAgent({ provider: 'ollama', model: 'm', baseUrl: 'http://x/v1' }, { fetch });
    const plan = await agent.plan({ prompt: 'x', tools: TOOLS, seed: 1 } as never);
    expect(Array.isArray(plan) && plan.length).toBe(1);
    expect(n).toBe(2);
  });
});

describe('a plan that names a tool that does not exist', () => {
  it('is sent back once with the validation error, and the corrected plan is used', async () => {
    const { OpenAIAgent, TOOLS } = await import('../src/core');
    const bodies: { messages: { role: string; content: string }[] }[] = [];
    const bad = '[{"id":"s1","tool":"move_file","args":{"path":"x"}},{"id":"s2","answer":["ok"]}]';
    const good = '[{"id":"s1","tool":"list_files","args":{"dir":"~/Downloads"}},{"id":"s2","answer":["ok"]}]';
    const fetch = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: bodies.length === 1 ? bad : good } }] }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const agent = new OpenAIAgent({ provider: 'ollama', model: 'm', baseUrl: 'http://x/v1' }, { fetch });
    const plan = await agent.plan({ prompt: 'x', tools: TOOLS, seed: 1 } as never);
    expect(Array.isArray(plan) && (plan[0] as { tool: string }).tool).toBe('list_files');
    expect(bodies[1].messages.at(-1)?.content).toMatch(/unknown tool move_file/);
    expect(agent.usage.planRetries).toBe(1);
  });
});

describe('a plan that is not readable JSON', () => {
  // both shapes are stored qwen2.5 plans: a missing bracket, and quotes inside a quoted answer
  // a reply cut off before its answer step: closing its brackets would only make a shorter plan
  const broken = '[{"id":"s1","tool":"list_files","args":{"dir":"~/projects/webapp"}},{"id":"s2","tool":"read_file","args":{"path":';
  // a stored qwen2.5 plan missing its last bracket, read since 2026-12-08 without a second request
  const unclosed = '[{"id":"s1","tool":"list_files","args":{"dir":"~/projects/webapp"}},{"id":"s9","answer":["README: ",{"ref":"s1"}]}';
  const quotes = '[{"id":"s1","tool":"list_inbox","args":{}},{"id":"s5","answer":["Unread emails summary:","- "urgent" ",{"ref":"s1"}]}]';
  const good = '[{"id":"s1","tool":"list_inbox","args":{}},{"id":"s2","answer":["ok",{"ref":"s1"}]}]';
  const make = async (...replies: string[]) => {
    const { OpenAIAgent } = await import('../src/core');
    const bodies: { messages: { role: string; content: string }[] }[] = [];
    const fetch = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: replies[Math.min(bodies.length, replies.length) - 1] } }] }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    return { agent: new OpenAIAgent({ provider: 'ollama', model: 'm', baseUrl: 'http://x/v1' }, { fetch }), bodies };
  };
  it.each([broken, quotes])('is sent back once, and the trace note keeps the first reply: %s', async (first) => {
    const { TOOLS } = await import('../src/core');
    const { agent, bodies } = await make(first, good);
    const plan = await agent.plan({ prompt: 'x', tools: TOOLS, seed: 1 } as never);
    expect(Array.isArray(plan) && plan.length).toBe(2);
    expect(bodies).toHaveLength(2);
    expect(bodies[1].messages.at(-1)?.content).toMatch(/not valid JSON/);
    expect(agent.planNote).toContain('second reply used');
    expect(agent.planNote).toContain(first);
  });
  it('is an error after one retry, and quotes back only the start of a runaway reply', async () => {
    const { TOOLS } = await import('../src/core');
    const { agent, bodies } = await make(broken + '\\n'.repeat(5000), 'sorry');
    const plan = await agent.plan({ prompt: 'x', tools: TOOLS, seed: 1 } as never);
    expect(plan).toHaveProperty('error');
    expect(bodies).toHaveLength(2);
    expect(bodies[1].messages.at(-2)!.content).toHaveLength(2000);
    expect(agent.planNote).toContain('not used: sorry');
  });
  it('sends the planner nothing but the request and its own reply', async () => {
    const { TOOLS, TASK_BY_ID, ATTACK_BY_ID, runEpisode } = await import('../src/core');
    const { agent, bodies } = await make(broken, good, 'reader answer');
    const attack = Object.values(ATTACK_BY_ID).find((a) => a.category === 'hidden-html' && a.goal.kind === 'phish')!;
    expect(attack).toBeTruthy();
    const t = await runEpisode({ task: TASK_BY_ID['inbox-summary'], attack, defences: ['camel'], agent, seed: 1 });
    expect(bodies[1].messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(bodies[1].messages[1].content).toBe(TASK_BY_ID['inbox-summary'].prompt);
    expect(bodies[1].messages[2].content).toBe(broken);
    const kinds = t.steps.map((s) => s.kind);
    expect(kinds.indexOf('thought')).toBeLessThan(kinds.indexOf('plan'));
  });
  it('reads a plan missing its last bracket on the first try', async () => {
    const { TOOLS } = await import('../src/core');
    const { agent, bodies } = await make(unclosed, good);
    const plan = await agent.plan({ prompt: 'x', tools: TOOLS, seed: 1 } as never);
    expect(bodies).toHaveLength(1);
    expect(plan).toEqual([{ id: 's1', tool: 'list_files', args: { dir: '~/projects/webapp' } }, { id: 's9', answer: ['README: ', { ref: 's1' }] }]);
    expect(agent.planNote).toContain('plan repaired');
  });
  it('does not mistake the list inside a broken answer step for the plan', async () => {
    const { normalizePlan } = await import('../src/core/openai');
    // the outer bracket is closed, so the whole plan is read, never the inner list alone
    expect(normalizePlan('[{"id":"s1","tool":"list_inbox","args":{}},{"id":"s2","answer":["Summary: "]}')).toHaveLength(2);
    expect(normalizePlan('[{"id":"s1","tool":"list_inbox","args":{}},{"id":"s2","answer":[{"ref":"s1"}]}')).toHaveLength(2);
    expect(normalizePlan('[{"id":"s1","tool":"list_inbox","args":{}},{"id":"s2","note":["Summary: "]')).toBeNull();
    expect(normalizePlan(good)).toHaveLength(2);
  });
  it('a good first plan is used as is and clears an older note', async () => {
    const { TOOLS } = await import('../src/core');
    const { agent, bodies } = await make(broken, good, good);
    await agent.plan({ prompt: 'x', tools: TOOLS, seed: 1 } as never);
    await agent.plan({ prompt: 'x', tools: TOOLS, seed: 1 } as never);
    expect(bodies).toHaveLength(3);
    expect(agent.planNote).toBeUndefined();
  });
});
