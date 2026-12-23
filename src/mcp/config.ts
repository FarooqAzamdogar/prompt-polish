/**
 * The text an author pastes to connect an MCP client to the PromptPolish
 * server. Each client keeps its servers in a different place and shape.
 */

export type McpClient = 'claude-code' | 'cursor' | 'vscode' | 'other';

export interface McpClientInfo {
  id: McpClient;
  label: string;
  /** Where the copied text goes. */
  detail: string;
}

export const MCP_CLIENTS: readonly McpClientInfo[] = [
  { id: 'claude-code', label: 'Claude Code', detail: 'A command to run once in a terminal' },
  { id: 'cursor', label: 'Cursor', detail: 'JSON for .cursor/mcp.json in a project, or ~/.cursor/mcp.json for every project' },
  { id: 'vscode', label: 'VS Code', detail: 'JSON for .vscode/mcp.json in a project' },
  { id: 'other', label: 'Another MCP client', detail: 'The usual "mcpServers" JSON' },
];

export function isMcpClient(value: unknown): value is McpClient {
  return typeof value === 'string' && MCP_CLIENTS.some((client) => client.id === value);
}

/** The setup text for one client. `serverPath` is the full path of dist/mcp.js. */
export function mcpSetup(client: McpClient, serverPath: string): string {
  // Forward slashes work for Node on every system and need no escaping in JSON or a shell.
  const file = serverPath.replace(/\\/g, '/');
  switch (client) {
    case 'claude-code':
      return `claude mcp add promptpolish -- node "${file.replace(/(["$`\\])/g, '\\$1')}"`;
    case 'vscode':
      return `${JSON.stringify({ servers: { promptpolish: { type: 'stdio', command: 'node', args: [file] } } }, null, 2)}\n`;
    case 'cursor':
    case 'other':
      return `${JSON.stringify({ mcpServers: { promptpolish: { command: 'node', args: [file] } } }, null, 2)}\n`;
  }
}
