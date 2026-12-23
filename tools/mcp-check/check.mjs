// Starts dist/mcp.js the way an MCP client would and talks to it with the
// official client library, so the server is checked against an implementation
// of the protocol that this project did not write.
//
//   npm run mcp:setup     install the client library (once)
//   npm run test:mcp      build, then run this check
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { LATEST_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const server = resolve(root, 'dist', 'mcp.js');
assert.ok(existsSync(server), 'dist/mcp.js is missing: run "npm run compile" first');

const transport = new StdioClientTransport({ command: process.execPath, args: [server], stderr: 'pipe' });
let stderr = '';
transport.stderr?.on('data', (chunk) => (stderr += chunk));
const client = new Client({ name: 'promptpolish-mcp-check', version: '1.0.0' });
const text = (result) => result.content.map((part) => part.text).join('\n');

try {
  await client.connect(transport);
  const info = client.getServerVersion();
  assert.equal(info.name, 'promptpolish');
  assert.deepEqual(client.getServerCapabilities(), { tools: { listChanged: false } });
  assert.match(client.getInstructions() ?? '', /no AI model/);

  await client.ping();

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name), ['polish_prompt', 'check_prompt']);
  for (const tool of tools) assert.equal(tool.inputSchema.type, 'object');

  const polished = await client.callTool({
    name: 'polish_prompt',
    arguments: { prompt: 'teh getUsrName funtion in src/componets/UserCard.tsx returns undefined. fix it. you musnt change the api', mode: 'improve' },
  });
  assert.notEqual(polished.isError, true);
  assert.match(text(polished), /getUsrName function in src\/componets\/UserCard\.tsx/);
  assert.match(text(polished), /mustn't change the api/);

  const checked = await client.callTool({ name: 'check_prompt', arguments: { prompt: 'fix the login bug' } });
  assert.match(text(checked), /Task guess: Bug fix/);

  const refused = await client.callTool({ name: 'polish_prompt', arguments: { prompt: '   ' } });
  assert.equal(refused.isError, true);

  await assert.rejects(client.callTool({ name: 'no_such_tool', arguments: {} }), /Unknown tool/);
  // Tools are all this server has: asking for anything else is an error, not a hang.
  await assert.rejects(client.listResources());

  assert.equal(stderr, '', 'the server wrote nothing to stderr');
  console.log(
    `MCP check passed with @modelcontextprotocol/sdk (latest protocol ${LATEST_PROTOCOL_VERSION}; the client supports ${SUPPORTED_PROTOCOL_VERSIONS.join(', ')}). ` +
      `Server ${info.name} ${info.version}, protocol agreed: ${transport.protocolVersion ?? 'not reported by this client version'}.`,
  );
} finally {
  await client.close();
}
