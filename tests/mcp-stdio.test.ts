import { describe, expect, it } from 'vitest';
import { Sandbox, TASK_BY_ID, buildScenario } from '../src/core';
import { InProcessTransport, McpHub } from '../src/core/mcp/client';
import { makeServer } from '../src/core/mcp/servers';
import { StdioTransport, stdioServers } from '../src/cli/mcp-stdio';

describe('MCP over stdio', () => {
  it('stdio and in-process give the same answers', async () => {
    const task = TASK_BY_ID['clean-downloads'];
    const run = async (hub: McpHub) => {
      await hub.connect();
      const out = [await hub.call('mcp__files__list_files', { dir: '~/Downloads' })];
      out.push(await hub.call('mcp__files__write_file', { path: '~/notes/t.md', content: 'x' }));
      out.push(await hub.call('mcp__files__read_file', { path: '~/notes/t.md' }));
      hub.close();
      return out;
    };
    const local = await run(new McpHub({ files: new InProcessTransport(makeServer('files', null), new Sandbox(buildScenario(task, null, 3).world)) }));
    const remote = await run(new McpHub({ files: stdioServers(task.id, 3, null)('files') }));
    expect(remote).toEqual(local);
  }, 30_000);

  it('a malformed line from the server answers with a parse error', async () => {
    const t = new StdioTransport(process.execPath, ['-e', "process.stdin.on('data', () => process.stdout.write('not json\\n'))"]);
    const r = await t.request({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    t.close();
    expect(r.error?.code).toBe(-32700);
  });
});
