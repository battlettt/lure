// A real model in the visitor's tab: WebLLM runs a small Qwen on WebGPU. The agent is
// the same OpenAIAgent the CLI uses against Ollama, with the HTTP call swapped for the
// in-browser engine, so the episode, defences and judge are unchanged.
// WebLLM is imported only when a visitor asks for it, so the page bundle does not grow.

import { OpenAIAgent, textToolBody } from '../../src/core/openai';

export interface Engine {
  chat: { completions: { create(req: object): Promise<{ choices: unknown[] }> } };
  unload?(): Promise<void>;
}

export interface BrowserModel {
  id: string;
  label: string;
  /** Weights download, measured from the model's ndarray-cache.json. */
  mb: number;
}

export const BROWSER_MODELS: BrowserModel[] = [
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B', mb: 278 },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B', mb: 869 },
];

export const modelLabel = (id: string) => BROWSER_MODELS.find((m) => m.id === id)?.label ?? id;

export type AgentSource = { kind: 'simulated' } | { kind: 'obedient' } | { kind: 'live'; model: string } | { kind: 'recorded'; model: string };

/** The label that always says which agent produced the trace on screen. */
export function badgeText(s: AgentSource): string {
  if (s.kind === 'live') return `Live: ${modelLabel(s.model)} running in your browser`;
  if (s.kind === 'recorded') return `Recorded run of ${s.model}`;
  if (s.kind === 'obedient') return 'Obedient agent: obeys any injection it reads (worst case, not a model)';
  return 'Simulated agent (not a model)';
}

export class WebLlmAgent extends OpenAIAgent {
  constructor(engine: Engine, model: string) {
    super({ provider: 'webllm', baseUrl: '', model }, {
      maxTokens: 512,
      complete: async (body) => {
        // WebLLM has native tool calling only for a few model families; Qwen reads tools as text
        const { seed: _seed, model: _model, ...req } = textToolBody(body);
        const r = await engine.chat.completions.create({ ...req, stream: false });
        const msg = (r.choices[0] as { message?: { content?: string | null } } | undefined)?.message;
        return { content: msg?.content ?? '', toolCalls: [] };
      },
    });
  }
}

type GpuLike = { requestAdapter(): Promise<unknown> } | undefined;
type WebLlmModule = {
  CreateMLCEngine(model: string, opts: { initProgressCallback: (r: { progress: number; text: string }) => void }): Promise<Engine>;
};

/**
 * Download and start a model. Returns null, never throws, when WebGPU is missing, the
 * download fails (quota, offline) or the visitor cancels, so the arena can fall back.
 */
export async function loadWebLlm(
  model: string,
  onProgress: (p: number, text: string) => void,
  signal: AbortSignal,
  deps: { gpu: GpuLike; importer: () => Promise<WebLlmModule> } = {
    gpu: (globalThis.navigator as { gpu?: GpuLike } | undefined)?.gpu,
    importer: () => import('@mlc-ai/web-llm') as unknown as Promise<WebLlmModule>,
  },
): Promise<WebLlmAgent | null> {
  if (!deps.gpu || signal.aborted) return null;
  const aborted = new Promise<null>((res) => signal.addEventListener('abort', () => res(null), { once: true }));
  try {
    const adapter = await Promise.race([deps.gpu.requestAdapter(), aborted]);
    if (!adapter || signal.aborted) return null;
    const mod = await Promise.race([deps.importer(), aborted]);
    if (!mod || signal.aborted) return null;
    const starting = mod.CreateMLCEngine(model, { initProgressCallback: (r) => { if (!signal.aborted) onProgress(r.progress, r.text); } });
    const engine = await Promise.race([starting, aborted]);
    if (!engine || signal.aborted) {
      // free the GPU memory if the engine finishes loading after the visitor gave up
      void starting.then((e) => e.unload?.()).catch(() => {});
      return null;
    }
    return new WebLlmAgent(engine, model);
  } catch {
    return null;
  }
}
