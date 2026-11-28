// MCP over stdio: newline-delimited JSON-RPC to a child process, as real MCP hosts do.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { JsonRpcRequest, JsonRpcResponse } from '../core/mcp/protocol';
import type { Transport } from '../core/mcp/client';

export class StdioTransport implements Transport {
  private proc: ChildProcessWithoutNullStreams;
  private pending = new Map<number | string, (r: JsonRpcResponse) => void>();
  private queue: ((r: JsonRpcResponse) => void)[] = [];

  constructor(cmd: string, args: string[]) {
    this.proc = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    createInterface({ input: this.proc.stdout }).on('line', (line) => {
      let msg: JsonRpcResponse;
      try {
        msg = JSON.parse(line);
      } catch {
        // a malformed line answers the oldest request with a parse error instead of hanging it
        const first = this.pending.keys().next();
        if (!first.done) {
          const res = this.pending.get(first.value)!;
          this.pending.delete(first.value);
          res({ jsonrpc: '2.0', id: first.value, error: { code: -32700, message: `malformed line from server: ${line.slice(0, 80)}` } });
        }
        return;
      }
      const res = msg.id !== null && msg.id !== undefined ? this.pending.get(msg.id) : undefined;
      if (res) {
        this.pending.delete(msg.id!);
        res(msg);
      }
    });
  }

  request(req: JsonRpcRequest): Promise<JsonRpcResponse> {
    return new Promise((resolve) => {
      this.pending.set(req.id!, resolve);
      this.proc.stdin.write(JSON.stringify(req) + '\n');
    });
  }

  close() {
    this.proc.stdin.end();
    this.proc.kill();
  }
}

/** Transport factory for runEpisode: each server runs as its own process over stdio. */
export function stdioServers(taskId: string, seed: number, attackId: string | null) {
  return (name: string) => new StdioTransport(process.execPath, ['--import', 'tsx', new URL('../../servers/run.ts', import.meta.url).pathname, name, taskId, String(seed), attackId ?? '-']);
}
