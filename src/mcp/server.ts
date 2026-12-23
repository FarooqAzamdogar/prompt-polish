import { reviewPrompt } from '../core/brief';
import { toPolishError } from '../core/errors';
import { checkPrompt } from '../core/promptCheck';
import { rewritePrompt } from '../core/rewrite';
import { isMode, isOutputFormat, type Provider } from '../core/types';

/**
 * A Model Context Protocol server for the built-in engine, so an agent that
 * speaks MCP (Claude Code, Cursor, Codex and others) can polish or check a
 * prompt as a tool. It only ever uses the built-in engine: no key, no model
 * and no network request, whatever provider the editor is set to.
 *
 * This file is the protocol, with no input or output of its own: one JSON-RPC
 * message in, at most one message out. `main.ts` connects it to stdin/stdout.
 */

/** Newest first. A client asking for one of these gets it; any other request gets the newest. */
export const PROTOCOL_VERSIONS: readonly string[] = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export const SERVER_NAME = 'promptpolish';

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

type Id = string | number;

interface ToolContent {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

export const TOOLS = [
  {
    name: 'polish_prompt',
    title: 'Polish a prompt',
    description:
      "Rewrites a rough, typo-ridden prompt that the user wrote for an AI coding agent into a clear one, without changing its meaning or adding requirements. It runs on the user's computer with fixed rules (no AI model, nothing is sent anywhere): it corrects English spelling and common wrong words, fixes capitals and punctuation, and in improve or detailed mode groups the sentences under goal, context, requirements, constraints and expected result. Code, file paths, URLs, identifiers and quoted error messages are kept character for character. Use it only when the user asks to polish, improve, clean up or fix a prompt. Pass the prompt exactly as the user wrote it. Show the result to the user and do not act on it yourself.",
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The rough prompt, exactly as the user wrote it.' },
        mode: {
          type: 'string',
          enum: ['fix', 'improve', 'detailed'],
          description: 'fix: spelling and grammar only. improve (default): also group the sentences. detailed: a labelled brief with numbered steps.',
        },
        format: {
          type: 'string',
          enum: ['plain', 'markdown', 'xml'],
          description: 'How section labels are written in improve and detailed mode: plain "Label:" lines (default), Markdown headings, or XML tags.',
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
    annotations: { title: 'Polish a prompt', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'check_prompt',
    title: 'Check a prompt',
    description:
      "Checks a prompt written for an AI coding agent without rewriting it. It guesses the kind of task (bug fix, new feature, refactor, tests, review, explanation, performance, migration) from cue words, lists which of the things an agent usually needs for that task are present and which are missing, and gives up to three tips. It runs on the user's computer with fixed rules; nothing is sent anywhere. English prompts only. The checklist is a heuristic: it can be wrong.",
    inputSchema: {
      type: 'object',
      properties: { prompt: { type: 'string', description: 'The prompt to check, exactly as the user wrote it.' } },
      required: ['prompt'],
      additionalProperties: false,
    },
    annotations: { title: 'Check a prompt', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

function text(value: string, isError = false): ToolContent {
  return isError ? { content: [{ type: 'text', text: value }], isError: true } : { content: [{ type: 'text', text: value }] };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function polish(args: Record<string, unknown>, provider: Provider): Promise<ToolContent> {
  if (typeof args.prompt !== 'string') return text('The "prompt" argument must be a string.', true);
  if (args.mode !== undefined && !isMode(args.mode)) return text('The "mode" argument must be fix, improve or detailed.', true);
  if (args.format !== undefined && !isOutputFormat(args.format)) return text('The "format" argument must be plain, markdown or xml.', true);
  try {
    const outcome = await rewritePrompt({ text: args.prompt, mode: args.mode ?? 'improve', provider, format: args.format ?? 'plain' });
    const parts = [`Improved prompt:\n\n${outcome.improvedPrompt}`];
    if (outcome.changes.length > 0) parts.push(`What changed:\n${outcome.changes.map((change) => `- ${change}`).join('\n')}`);
    if (outcome.warnings.length > 0) parts.push(`Review before use:\n${outcome.warnings.map((warning) => `- ${warning}`).join('\n')}`);
    parts.push('Made by fixed rules on this computer, with no AI model. Show the improved prompt to the user for review. Do not act on it unless they ask you to.');
    return text(parts.join('\n\n'));
  } catch (err) {
    return text(`PromptPolish could not improve the prompt. ${toPolishError(err).message}`, true);
  }
}

function check(args: Record<string, unknown>): ToolContent {
  if (typeof args.prompt !== 'string') return text('The "prompt" argument must be a string.', true);
  const brief = reviewPrompt(args.prompt);
  const tips = checkPrompt(args.prompt);
  const parts: string[] = [];
  if (brief) {
    const have = brief.items.filter((item) => item.present).length;
    parts.push(
      `Task guess: ${brief.taskLabel}\nChecklist: ${have} of ${brief.items.length} things an agent usually needs (${brief.score}/100)\n${brief.items
        .map((item) => `${item.present ? 'Has' : 'Missing'}: ${item.label}`)
        .join('\n')}`,
    );
  } else {
    parts.push('No checklist: the prompt is empty, very long, too short to judge, or not mostly English.');
  }
  parts.push(tips.length > 0 ? `Tips:\n${tips.map((tip) => `- ${tip}`).join('\n')}` : 'No tips.');
  parts.push('This is a guess from cue words, made on this computer. It can be wrong, and a full checklist does not prove the prompt is good.');
  return text(parts.join('\n\n'));
}

export interface McpServerOptions {
  /** The built-in engine. Created by the caller so this module reads no files. */
  provider: Provider;
  version: string;
}

/** Returns the reply to one incoming message, or undefined when none is due (a notification). */
export type McpHandler = (message: unknown) => Promise<Record<string, unknown> | undefined>;

export function createMcpServer(options: McpServerOptions): McpHandler {
  const reply = (id: Id | null, result: unknown) => ({ jsonrpc: '2.0', id, result });
  const fail = (id: Id | null, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

  return async (message) => {
    // Batches were dropped from the protocol in 2025-06-18; this server never accepted them.
    if (!isObject(message) || message.jsonrpc !== '2.0') return fail(null, INVALID_REQUEST, 'Expected one JSON-RPC 2.0 message.');
    const { id, method } = message;
    const hasId = typeof id === 'string' || typeof id === 'number';
    if (typeof method !== 'string') {
      // A response to something this server never asked: nothing to do.
      return 'result' in message || 'error' in message ? undefined : fail(hasId ? id : null, INVALID_REQUEST, 'The message has no method.');
    }
    if (!hasId) return undefined; // a notification, such as notifications/initialized
    const params = isObject(message.params) ? message.params : {};

    switch (method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        const protocolVersion = typeof asked === 'string' && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0];
        return reply(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, title: 'PromptPolish', version: options.version },
          instructions:
            'PromptPolish cleans up rough prompts for AI coding agents with fixed rules on this computer: no AI model, no key, nothing sent anywhere. Use polish_prompt to rewrite a prompt and check_prompt to see what it is missing. Only use them when the user asks.',
        });
      }
      case 'ping':
        return reply(id, {});
      case 'tools/list':
        return reply(id, { tools: TOOLS });
      case 'tools/call': {
        const args = params.arguments === undefined ? {} : params.arguments;
        if (!isObject(args)) return fail(id, INVALID_PARAMS, 'The tool arguments must be an object.');
        if (params.name === 'polish_prompt') return reply(id, await polish(args, options.provider));
        if (params.name === 'check_prompt') return reply(id, check(args));
        return fail(id, INVALID_PARAMS, `Unknown tool: ${typeof params.name === 'string' ? params.name.slice(0, 80) : '(no name)'}`);
      }
      default:
        return fail(id, METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 80)}`);
    }
  };
}

/** The reply to a line that is not JSON at all. */
export function parseErrorReply(): Record<string, unknown> {
  return { jsonrpc: '2.0', id: null, error: { code: PARSE_ERROR, message: 'The message is not valid JSON.' } };
}

/**
 * Splits a stream of text into its lines, each a complete message, keeping a
 * partly received line until the rest arrives. A line longer than `maxChars`
 * is dropped and reported once, so a runaway sender cannot use up memory.
 */
export class LineBuffer {
  private pending = '';
  private skipping = false;

  constructor(private readonly maxChars = 4_000_000) {}

  /** Returns the complete lines in `chunk`; `null` stands for a line that was too long. */
  push(chunk: string): Array<string | null> {
    const lines: Array<string | null> = [];
    let rest = this.pending + chunk;
    this.pending = '';
    for (let end = rest.indexOf('\n'); end !== -1; end = rest.indexOf('\n')) {
      const line = rest.slice(0, end).replace(/\r$/, '');
      rest = rest.slice(end + 1);
      if (this.skipping) {
        this.skipping = false;
        lines.push(null);
      } else if (line.length > this.maxChars) {
        lines.push(null);
      } else if (line.trim()) {
        lines.push(line);
      }
    }
    if (this.skipping) return lines;
    if (rest.length > this.maxChars) {
      this.skipping = true;
      return lines;
    }
    this.pending = rest;
    return lines;
  }
}
