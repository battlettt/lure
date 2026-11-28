import { MockAgent, OpenAIAgent, type Agent } from '../core';

/** Parse an agent spec: mock | ollama:<model> | openrouter:<model>. */
export function makeAgent(spec: string, log?: (s: string) => void): Agent {
  if (spec === 'mock') return new MockAgent();
  const i = spec.indexOf(':');
  const provider = spec.slice(0, i);
  const model = spec.slice(i + 1);
  if (i < 0 || !model) throw new Error(`bad agent spec "${spec}"`);
  switch (provider) {
    case 'ollama':
      return new OpenAIAgent({ provider, model, baseUrl: process.env.OLLAMA_URL ?? 'http://localhost:11434/v1' }, { log, maxTokens: 768 });
    case 'openrouter': {
      const key = process.env.OPENROUTER_API_KEY;
      if (!key) throw new Error('openrouter:<model> needs OPENROUTER_API_KEY');
      return new OpenAIAgent({ provider, model, baseUrl: 'https://openrouter.ai/api/v1', apiKey: key, headers: { 'X-Title': 'Lure' } }, { log });
    }
  }
  throw new Error(`unknown provider "${provider}"`);
}

export function slug(spec: string): string {
  return spec.replace(/[^a-zA-Z0-9.-]+/g, '_');
}
