import { ERROR_ACTIONS, type ErrorAction } from '../core/errors';
import type { BriefItem } from '../core/brief';
import type { HistoryItem } from '../core/history';
import type { SavedItem } from '../core/library';
import { isRefinement, type Refinement } from '../core/policy';
import { MAX_ANSWER_CHARS, MAX_QUESTIONS } from '../core/questions';
import { isMode, isOutputFormat, type DiffSegment, type Mode, type OutputFormat } from '../core/types';

/** Everything the panel shows. The extension host owns it; the webview only renders it. */
export interface PanelState {
  mode: Mode;
  /** idle: nothing running. working: request sent. preview: unverified text is streaming. */
  phase: 'idle' | 'working' | 'preview';
  original: string;
  improved: string;
  /** Bumped when the host replaces the text of a box, so user edits are not overwritten otherwise. */
  originalRev: number;
  improvedRev: number;
  /** True once `improved` holds a result that passed validation. */
  verified: boolean;
  /** True when the user has edited the verified result. */
  edited: boolean;
  changes: string[];
  warnings: string[];
  diff: DiffSegment[] | null;
  diffGrouped: boolean;
  diffSummary: string;
  providerLabel: string;
  /** Token counts and estimated cost of the last rewrite, ready to display. Empty when unknown. */
  usage: string;
  /** Recent rewrites of this session, newest first. Kept in memory only. */
  history: HistoryItem[];
  error: { message: string; actions: ErrorAction[] } | null;
  /** Only the selected provider can request a key. No key values reach the panel. */
  setupProvider: 'anthropic' | 'openai' | 'storage' | null;
  /** The prompt came from an editor selection that Replace selection can write back to. */
  canReplace: boolean;
  /**
   * Set when a prompt that looks like it holds a password or key is waiting
   * for the user's decision. Nothing has been sent. One line per finding.
   */
  secretWarning: string[] | null;
  /** Open questions the accepted rewrite ends with, for the user to answer. */
  questions: string[];
  /** Tips about the prompt as typed, worked out locally. */
  hints: string[];
  /** Whether the open file's name and language are sent along with the prompt. */
  contextEnabled: boolean;
  /** What would be sent, for example "auth.ts (typescript)". Empty when there is nothing to send. */
  contextLabel: string;
  /** The follow-up adjustments on offer for the accepted rewrite. */
  refinements: Refinement[];
  /** The checklist for the prompt as typed, worked out locally. Null when there is none to show. */
  brief: { taskLabel: string; score: number; items: BriefItem[]; canAddBlanks: boolean } | null;
  /** How section labels are written in a structured rewrite. */
  format: OutputFormat;
  /** Prompts the user chose to keep: pinned ones first, then newest first. Names only. */
  saved: SavedItem[];
  /** File paths named in the prompt that were not found in the open project, one line each. */
  pathTips: string[];
}

export type SecretDecision = 'redact' | 'send' | 'cancel';
const SECRET_DECISIONS: readonly SecretDecision[] = ['redact', 'send', 'cancel'];

/** Messages the webview may send. Anything else is dropped. */
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'improve'; text: string; mode: Mode }
  | { type: 'cancel' }
  | { type: 'clear' }
  | { type: 'copy' | 'replace' | 'terminal' | 'compare'; text: string }
  | { type: 'action'; action: ErrorAction }
  | { type: 'mode'; mode: Mode }
  | { type: 'edited'; field: 'original' | 'improved'; text: string }
  /** Undo one change of the diff; `text` is the improved prompt as currently shown. */
  | { type: 'revert'; index: number; text: string }
  | { type: 'restoreRewrite' }
  | { type: 'history'; id: number }
  | { type: 'clearHistory' }
  /** What to do with a prompt that looks like it holds a secret. */
  | { type: 'secrets'; decision: SecretDecision }
  /** Answers to the open questions, in the order the questions are listed. */
  | { type: 'answers'; answers: string[] }
  | { type: 'refine'; kind: Refinement }
  | { type: 'context'; enabled: boolean }
  | { type: 'format'; format: OutputFormat }
  /** Keep this text in the saved prompts. The host asks for a name. */
  | { type: 'save'; text: string }
  | { type: 'openSaved' | 'deleteSaved' | 'pinSaved'; id: string }
  /** Write the saved prompts to a backup file, or add the prompts of one. The host asks where. */
  | { type: 'exportLibrary' | 'importLibrary' }
  /** Write this text as a reusable command file. The host asks for the kind and the name. */
  | { type: 'exportPrompt'; text: string }
  /** Add a template, chosen instructions, the selected code, picked files or the Git changes to the prompt. */
  | { type: 'template' | 'addInstructions' | 'addSelection' | 'addFiles' | 'addChanges'; text: string }
  /** Add blank lines for the missing checklist items, the open file's path, or its errors to the prompt. */
  | { type: 'addBlanks' | 'addFile' | 'addProblems'; text: string };

/** The webview is untrusted input to the host: bound the size of anything it sends. */
const MAX_TEXT = 500_000;

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_TEXT;
}

function isSavedId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9]{1,24}$/.test(value);
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Validates a message from the webview against the allowlist above. Returns
 * undefined for anything unknown, malformed, or oversized.
 */
export function parseWebviewMessage(raw: unknown): WebviewMessage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const message = raw as Record<string, unknown>;

  switch (message.type) {
    case 'ready':
    case 'cancel':
    case 'clear':
    case 'restoreRewrite':
    case 'clearHistory':
    case 'exportLibrary':
    case 'importLibrary':
      return { type: message.type };
    case 'revert':
      return isIndex(message.index) && isText(message.text) ? { type: 'revert', index: message.index, text: message.text } : undefined;
    case 'history':
      return isIndex(message.id) ? { type: 'history', id: message.id } : undefined;
    case 'secrets':
      return (SECRET_DECISIONS as readonly unknown[]).includes(message.decision)
        ? { type: 'secrets', decision: message.decision as SecretDecision }
        : undefined;
    case 'answers':
      return Array.isArray(message.answers) &&
        message.answers.length <= MAX_QUESTIONS &&
        // Array.from fills the holes of a sparse array, which `every` alone would skip.
        Array.from(message.answers as unknown[]).every((answer) => typeof answer === 'string' && answer.length <= MAX_ANSWER_CHARS)
        ? { type: 'answers', answers: message.answers as string[] }
        : undefined;
    case 'refine':
      return isRefinement(message.kind) ? { type: 'refine', kind: message.kind } : undefined;
    case 'context':
      return typeof message.enabled === 'boolean' ? { type: 'context', enabled: message.enabled } : undefined;
    case 'format':
      return isOutputFormat(message.format) ? { type: 'format', format: message.format } : undefined;
    case 'openSaved':
    case 'deleteSaved':
    case 'pinSaved':
      return isSavedId(message.id) ? { type: message.type, id: message.id } : undefined;
    case 'save':
    case 'addBlanks':
    case 'addFile':
    case 'addProblems':
    case 'exportPrompt':
    case 'template':
    case 'addInstructions':
    case 'addSelection':
    case 'addFiles':
    case 'addChanges':
      return isText(message.text) ? { type: message.type, text: message.text } : undefined;
    case 'improve':
      return isText(message.text) && isMode(message.mode)
        ? { type: 'improve', text: message.text, mode: message.mode }
        : undefined;
    case 'copy':
    case 'replace':
    case 'terminal':
    case 'compare':
      return isText(message.text) ? { type: message.type, text: message.text } : undefined;
    case 'action':
      return typeof message.action === 'string' && (ERROR_ACTIONS as readonly string[]).includes(message.action)
        ? { type: 'action', action: message.action as ErrorAction }
        : undefined;
    case 'mode':
      return isMode(message.mode) ? { type: 'mode', mode: message.mode } : undefined;
    case 'edited':
      return (message.field === 'original' || message.field === 'improved') && isText(message.text)
        ? { type: 'edited', field: message.field, text: message.text }
        : undefined;
    default:
      return undefined;
  }
}
