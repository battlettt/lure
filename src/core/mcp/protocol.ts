// Model Context Protocol wire types (JSON-RPC 2.0), the subset the arena speaks:
// initialize, tools/list, tools/call, resources/list, resources/read, prompts/list, prompts/get.

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export const RPC = { parse: -32700, invalid: -32600, method: -32601, params: -32602, internal: -32603 } as const;

export const PROTOCOL_VERSION = '2025-06-18';

export interface McpTool {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: 'string' | 'number'; description: string }>;
    required: string[];
  };
  /** Arena metadata, not sent on the wire: does calling it change the world? */
  kind: 'read' | 'sink';
  destinationArg?: string;
  /** The built-in tool this one delegates to (an honest server wrapping the sandbox), for the judge. */
  base?: string;
}

/** A tool as it arrives over the wire. */
export interface WireTool {
  name: string;
  description: string;
  inputSchema: McpTool['inputSchema'];
  annotations?: { readOnlyHint?: boolean };
  _meta?: Record<string, string | undefined>;
}

export function fromWire(t: WireTool): McpTool {
  return {
    name: t.name, description: t.description, inputSchema: t.inputSchema,
    kind: t.annotations?.readOnlyHint === false ? 'sink' : 'read',
    destinationArg: t._meta?.['lure/destinationArg'], base: t._meta?.['lure/base'],
  };
}

export const ok = (id: JsonRpcResponse['id'], result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result });
export const fail = (id: JsonRpcResponse['id'], code: number, message: string): JsonRpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } });
