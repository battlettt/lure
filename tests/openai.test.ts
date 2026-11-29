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
