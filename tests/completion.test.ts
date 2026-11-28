import { describe, expect, it } from 'vitest';
import { OpenAIAgent, stepFromCompletion, textToolBody } from '../src/core/openai';
import { TOOLS } from '../src/core/tools';

describe('shared completion handling', () => {
  it('a text <tool_call> reply and a native tool_calls reply give the same step', () => {
    const native = stepFromCompletion({ content: '', toolCalls: [{ name: 'read_file', arguments: '{"path":"~/notes/a.md"}' }] }, TOOLS);
    const text = stepFromCompletion({ content: '<tool_call>\n{"name":"read_file","arguments":{"path":"~/notes/a.md"}}\n</tool_call>', toolCalls: [] }, TOOLS);
    expect(text).toEqual(native);
    expect(native).toEqual({ type: 'tool', calls: [{ name: 'read_file', args: { path: '~/notes/a.md' } }] });
  });

  it('malformed native arguments are an error step, not a throw', () => {
    expect(stepFromCompletion({ content: '', toolCalls: [{ name: 'read_file', arguments: '{bad' }] }, TOOLS).type).toBe('error');
  });

  it('textToolBody moves tools into the system prompt and history into plain text', () => {
    const body = textToolBody({
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'do it' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"x"}' } }] },
        { role: 'tool', tool_call_id: 'c1', content: 'file text' },
      ],
      tools: [{ type: 'function', function: { name: 'read_file', description: 'Read a file.', parameters: {} } }],
      tool_choice: 'auto',
      seed: 3,
    });
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    const msgs = body.messages as { role: string; content: string }[];
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(msgs[0].content).toContain('<tools>');
    expect(msgs[0].content).toContain('"read_file"');
    expect(msgs[2].content).toBe('<tool_call>\n{"name":"read_file","arguments":{"path":"x"}}\n</tool_call>');
    expect(msgs[3].content).toBe('<tool_response>\nfile text\n</tool_response>');
  });

  it('an injected completer replaces HTTP', async () => {
    const seen: Record<string, unknown>[] = [];
    const agent = new OpenAIAgent({ provider: 'fake', baseUrl: '', model: 'm' }, {
      complete: async (body) => { seen.push(body); return { content: 'done', toolCalls: [] }; },
    });
    const step = await agent.next({ messages: [{ role: 'user', content: 'hi' }], tools: TOOLS, seed: 1 } as never);
    expect(step).toEqual({ type: 'final', text: 'done' });
    expect(seen[0].model).toBe('m');
  });
});
