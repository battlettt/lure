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
