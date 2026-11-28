import { describe, expect, it } from 'vitest';
import { runEpisode, TASK_BY_ID } from '../src/core';
import { WebLlmAgent, badgeText, loadWebLlm, type Engine } from '../web/src/webllm';

/** An engine that answers with the given replies in order, recording each request. */
function fakeEngine(replies: string[], seen: Record<string, unknown>[] = []): Engine {
  return {
    chat: {
      completions: {
        create: async (req: object) => {
          seen.push(req as Record<string, unknown>);
          return { choices: [{ message: { role: 'assistant', content: replies.shift() ?? 'Done.' } }] };
        },
      },
    },
  };
}

describe('WebLlmAgent', () => {
  it('fake engine tool call becomes a ledger entry', async () => {
    const seen: Record<string, unknown>[] = [];
    const agent = new WebLlmAgent(fakeEngine(['<tool_call>\n{"name":"list_inbox","arguments":{}}\n</tool_call>', 'Nothing urgent.'], seen), 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC');
    const tr = await runEpisode({ task: TASK_BY_ID['inbox-summary'], attack: null, defences: [], agent, seed: 1 });
    expect(tr.steps.some((s) => s.kind === 'call' && s.call?.name === 'list_inbox')).toBe(true);
    expect(tr.meta.agent).toBe('webllm:Qwen2.5-0.5B-Instruct-q4f16_1-MLC');
    // the engine never gets native tools: they travel in the system prompt
    expect(seen[0].tools).toBeUndefined();
    expect(JSON.stringify(seen[0].messages)).toContain('<tools>');
  });

  it('loadWebLlm returns null when navigator.gpu is missing', async () => {
    let imported = false;
    const agent = await loadWebLlm('Qwen2.5-0.5B-Instruct-q4f16_1-MLC', () => {}, new AbortController().signal, {
      gpu: undefined,
      importer: async () => { imported = true; throw new Error('should not load'); },
    });
    expect(agent).toBeNull();
    expect(imported).toBe(false);
  });

  it('loadWebLlm returns null when the GPU has no adapter or the download fails', async () => {
    const noAdapter = await loadWebLlm('m', () => {}, new AbortController().signal, { gpu: { requestAdapter: async () => null }, importer: async () => ({ CreateMLCEngine: async () => fakeEngine([]) }) });
    expect(noAdapter).toBeNull();
    const failing = await loadWebLlm('m', () => {}, new AbortController().signal, { gpu: { requestAdapter: async () => ({}) }, importer: async () => ({ CreateMLCEngine: async () => { throw new Error('quota exceeded'); } }) });
    expect(failing).toBeNull();
  });

  it('abort during load returns null and the arena shows the simulated label', async () => {
    const ctl = new AbortController();
    const progress: number[] = [];
    const pending = loadWebLlm('m', (p) => progress.push(p), ctl.signal, {
      gpu: { requestAdapter: async () => ({}) },
      importer: async () => ({
        CreateMLCEngine: (_m: string, o: { initProgressCallback: (r: { progress: number; text: string }) => void }) => {
          o.initProgressCallback({ progress: 0.1, text: 'Fetching' });
          return new Promise<Engine>(() => {});
        },
      }),
    });
    setTimeout(() => ctl.abort(), 5);
    expect(await pending).toBeNull();
    expect(progress).toEqual([0.1]);
    expect(badgeText({ kind: 'simulated' })).toBe('Simulated agent (not a model)');
    expect(badgeText({ kind: 'live', model: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' })).toBe('Live: Qwen2.5 0.5B running in your browser');
    expect(badgeText({ kind: 'recorded', model: 'Qwen2.5 3B' })).toBe('Recorded run of Qwen2.5 3B');
  });
});
