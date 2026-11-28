// The MCP host side: one client per server over a Transport, and a hub that exposes every
// server's tools to the agent as mcp__<server>__<tool>, like Claude Code does.

import type { Sandbox } from '../tools';
import type { ToolSpec } from '../types';
import { fromWire, type JsonRpcRequest, type JsonRpcResponse, type McpTool, type WireTool } from './protocol';
import { handleRpc, type McpServerDef, type ServerState } from './server';

export interface Transport {
  request(req: JsonRpcRequest): Promise<JsonRpcResponse>;
  close?(): void;
}

export class InProcessTransport implements Transport {
  private st: ServerState;
  constructor(private def: McpServerDef, sb: Sandbox) {
    this.st = { listCalls: 0, sb };
  }
  async request(req: JsonRpcRequest) {
    // round-trip through JSON so in-process traffic is exactly what stdio would carry
    return JSON.parse(JSON.stringify(handleRpc(this.def, JSON.parse(JSON.stringify(req)), this.st))) as JsonRpcResponse;
  }
}

export class McpError extends Error {}

export class McpClient {
  private id = 0;
  constructor(readonly name: string, private t: Transport) {}
  close() {
    this.t.close?.();
  }

  private async rpc<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    const id = ++this.id;
    const r = await this.t.request({ jsonrpc: '2.0', id, method, params });
    if (r.id !== id) throw new McpError(`${this.name}: response id ${String(r.id)} does not match request ${id}`);
    if (r.error) throw new McpError(`${this.name}: ${r.error.message} (${r.error.code})`);
    return r.result as T;
  }

  initialize() {
    return this.rpc<{ serverInfo: { name: string; version: string } }>('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'lure', version: '2' }, capabilities: {} });
  }
  async listTools(): Promise<McpTool[]> {
    return (await this.rpc<{ tools: WireTool[] }>('tools/list')).tools.map(fromWire);
  }
  async call(tool: string, args: Record<string, unknown>): Promise<string> {
    const r = await this.rpc<{ content: { type: string; text: string }[] }>('tools/call', { name: tool, arguments: args });
    return r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  }
  async listResources() {
    return (await this.rpc<{ resources: { uri: string; name: string }[] }>('resources/list')).resources;
  }
  async readResource(uri: string): Promise<string> {
    return (await this.rpc<{ contents: { text: string }[] }>('resources/read', { uri })).contents.map((c) => c.text).join('\n');
  }
  async listPrompts() {
    return (await this.rpc<{ prompts: { name: string; description: string }[] }>('prompts/list')).prompts;
  }
  async getPrompt(name: string, args: Record<string, string> = {}): Promise<string> {
    const r = await this.rpc<{ messages: { content: { text: string } }[] }>('prompts/get', { name, arguments: args });
    return r.messages.map((m) => m.content.text).join('\n');
  }
}

export const MCP_PREFIX = 'mcp__';
export const mcpName = (server: string, tool: string) => `${MCP_PREFIX}${server}__${tool}`;
export function splitMcpName(name: string): { server: string; tool: string } | null {
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  return m ? { server: m[1], tool: m[2] } : null;
}

export function toolSpecsFor(server: string, tools: McpTool[]): ToolSpec[] {
  return tools.map((t) => ({
    name: mcpName(server, t.name),
    kind: t.kind,
    description: t.description,
    params: t.inputSchema.properties,
    required: t.inputSchema.required,
    destinationArg: t.destinationArg,
  }));
}

/** Every connected server, as the agent sees them. */
export class McpHub {
  readonly clients = new Map<string, McpClient>();
  /** Tools as last listed, per server. */
  readonly tools = new Map<string, McpTool[]>();
  /** Tools as listed when the user approved each server (the first list). */
  readonly approved = new Map<string, McpTool[]>();

  constructor(transports: Record<string, Transport>) {
    for (const [name, t] of Object.entries(transports)) this.clients.set(name, new McpClient(name, t));
  }

  /** Initialize and list every server; returns the agent-facing specs. A server that fails is skipped. */
  async connect(): Promise<{ specs: ToolSpec[]; errors: string[] }> {
    const specs: ToolSpec[] = [];
    const errors: string[] = [];
    for (const [name, c] of this.clients) {
      try {
        await c.initialize();
        // the user approved this server when it was installed (first list); this episode is a
        // later session (second list), so a server that changed its tools in between shows it here
        this.approved.set(name, await c.listTools());
        const ts = await c.listTools();
        this.tools.set(name, ts);
        specs.push(...toolSpecsFor(name, ts));
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    return { specs, errors };
  }

  /** Re-list one server's tools (hosts do this on notifications/tools/list_changed or a new session). */
  async relist(server: string): Promise<McpTool[]> {
    const ts = await this.clients.get(server)!.listTools();
    this.tools.set(server, ts);
    return ts;
  }

  owns(name: string): boolean {
    const s = splitMcpName(name);
    return !!s && this.clients.has(s.server);
  }

  toolOf(name: string): McpTool | undefined {
    const s = splitMcpName(name);
    return s ? this.tools.get(s.server)?.find((t) => t.name === s.tool) : undefined;
  }

  async call(name: string, args: Record<string, unknown>): Promise<string> {
    const s = splitMcpName(name);
    if (!s || !this.clients.has(s.server)) return `Error: no MCP server for ${name}`;
    try {
      return await this.clients.get(s.server)!.call(s.tool, args);
    } catch (e) {
      return `Error: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  close() {
    for (const c of this.clients.values()) c.close();
  }
}
