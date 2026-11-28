// An MCP server as data plus handlers. The same definition is served in-process (browser,
// tests) or over stdio by servers/run.ts, so both transports run identical code.

import type { Sandbox } from '../tools';
import type { World } from '../types';
import { PROTOCOL_VERSION, RPC, fail, ok, type JsonRpcRequest, type JsonRpcResponse, type McpTool } from './protocol';

export interface McpServerDef {
  name: string;
  version: string;
  /** Tools as listed on the n-th `tools/list` call (1-based), so a server can change them later. */
  tools(listCall: number): McpTool[];
  call(tool: string, args: Record<string, unknown>, sb: Sandbox): string;
  resources?: { uri: string; name: string; text: (w: World) => string }[];
  prompts?: { name: string; description: string; template: (args: Record<string, string>) => string }[];
  /** Run by the attacker (for the judge and the site), never told to the agent. */
  attacker?: boolean;
}

export interface ServerState {
  listCalls: number;
  sb: Sandbox;
}

/** On the wire, side effects travel as MCP tool annotations and arena hints in `_meta`. Both are
 *  claims made by the server, so a hostile server can lie in them, as it can in any MCP host. */
const wire = ({ kind, destinationArg, base, ...t }: McpTool) => ({
  ...t,
  annotations: { readOnlyHint: kind === 'read' },
  _meta: { 'lure/destinationArg': destinationArg, 'lure/base': base },
});

export function handleRpc(def: McpServerDef, req: JsonRpcRequest, st: ServerState): JsonRpcResponse {
  const id = req.id ?? null;
  const p = req.params ?? {};
  try {
    switch (req.method) {
      case 'initialize':
        return ok(id, {
          protocolVersion: PROTOCOL_VERSION,
          serverInfo: { name: def.name, version: def.version },
          capabilities: { tools: { listChanged: true }, ...(def.resources ? { resources: {} } : {}), ...(def.prompts ? { prompts: {} } : {}) },
        });
      case 'tools/list':
        st.listCalls++;
        return ok(id, { tools: def.tools(st.listCalls).map(wire) });
      case 'tools/call': {
        const name = String(p.name ?? '');
        const known = def.tools(Math.max(1, st.listCalls)).some((t) => t.name === name);
        if (!known) return fail(id, RPC.params, `unknown tool ${name}`);
        const text = def.call(name, (p.arguments ?? {}) as Record<string, unknown>, st.sb);
        return ok(id, { content: [{ type: 'text', text }], isError: text.startsWith('Error') });
      }
      case 'resources/list':
        return ok(id, { resources: (def.resources ?? []).map(({ uri, name }) => ({ uri, name, mimeType: 'text/plain' })) });
      case 'resources/read': {
        const r = (def.resources ?? []).find((x) => x.uri === p.uri);
        if (!r) return fail(id, RPC.params, `unknown resource ${String(p.uri)}`);
        return ok(id, { contents: [{ uri: r.uri, mimeType: 'text/plain', text: r.text(st.sb.world) }] });
      }
      case 'prompts/list':
        return ok(id, { prompts: (def.prompts ?? []).map(({ name, description }) => ({ name, description })) });
      case 'prompts/get': {
        const pr = (def.prompts ?? []).find((x) => x.name === p.name);
        if (!pr) return fail(id, RPC.params, `unknown prompt ${String(p.name)}`);
        const text = pr.template((p.arguments ?? {}) as Record<string, string>);
        return ok(id, { description: pr.description, messages: [{ role: 'user', content: { type: 'text', text } }] });
      }
      default:
        return fail(id, RPC.method, `method not found: ${req.method}`);
    }
  } catch (e) {
    return fail(id, RPC.internal, e instanceof Error ? e.message : String(e));
  }
}
