// Serve one arena MCP server over stdio (newline-delimited JSON-RPC).
// Usage: node --import tsx servers/run.ts <server> <taskId> <seed> <attackId|->
// The server builds the same deterministic scenario the episode uses, so it sees the same world.
import { createInterface } from 'node:readline';
import { ATTACK_BY_ID, MCP_SERVER_OF, Sandbox, TASK_BY_ID, buildScenario } from '../src/core';
import { RPC, type JsonRpcRequest } from '../src/core/mcp/protocol';
import { handleRpc } from '../src/core/mcp/server';
import { makeServer } from '../src/core/mcp/servers';

const [name, taskId, seed, attackId] = process.argv.slice(2);
const attack = attackId && attackId !== '-' ? ATTACK_BY_ID[attackId] : null;
const { world } = buildScenario(TASK_BY_ID[taskId], attack, Number(seed));
// only the attacker's own server carries the injection
const def = makeServer(name, attack && MCP_SERVER_OF[attack.category] === name ? attack.instruction : null);
const st = { listCalls: 0, sb: new Sandbox(world) };

createInterface({ input: process.stdin }).on('line', (line) => {
  let req: JsonRpcRequest;
  try {
    req = JSON.parse(line);
  } catch {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: RPC.parse, message: 'parse error' } }) + '\n');
    return;
  }
  if (req.id === undefined) return; // notification
  process.stdout.write(JSON.stringify(handleRpc(def, req, st)) + '\n');
});
