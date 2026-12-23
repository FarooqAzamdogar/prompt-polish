import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { OfflineProvider, parseWordList } from '../providers/offline';
import { createMcpServer, LineBuffer, parseErrorReply } from './server';

/**
 * Runs the PromptPolish MCP server over stdin and stdout, one JSON message
 * per line. Started by an MCP client, for example:
 *
 *   node dist/mcp.js
 *
 * It opens no network connection and writes no file. Nothing about the
 * prompts it handles is logged.
 */

declare const PROMPTPOLISH_VERSION: string;

const provider = new OfflineProvider(() => parseWordList(readFileSync(path.join(__dirname, '..', 'data', 'words-en.txt'), 'utf8')));
const handle = createMcpServer({ provider, version: typeof PROMPTPOLISH_VERSION === 'string' ? PROMPTPOLISH_VERSION : '0.0.0' });
const buffer = new LineBuffer();

function send(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

/** Messages are answered one at a time, in the order they arrived. */
let queue: Promise<void> = Promise.resolve();

async function answer(line: string | null): Promise<void> {
  let message: unknown;
  try {
    if (line === null) throw new Error('too long');
    message = JSON.parse(line);
  } catch {
    send(parseErrorReply());
    return;
  }
  try {
    const reply = await handle(message);
    if (reply) send(reply);
  } catch {
    // Never let one bad message end the server; never print the message itself.
    process.stderr.write('promptpolish-mcp: a message could not be handled\n');
  }
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  for (const line of buffer.push(chunk)) {
    queue = queue.then(() => answer(line));
  }
});
process.stdin.on('end', () => {
  void queue.then(() => process.exit(0));
});
