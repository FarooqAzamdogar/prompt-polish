// Reads the saved evaluation results. Every prompt and rewrite the site shows
// comes from these files, so the site never displays text nobody produced.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DemoData, DemoExample, Rewrite } from '../src/types';

/** Output of the built-in engine (no AI) for the 30 corpus prompts. */
export const BUILTIN_RESULTS = '2026-12-23-built-in-engine-30.json';
/** Output of a Claude Opus model for the same prompts, scored by the extension's validation. */
export const LLM_RESULTS = '2026-12-22-claude-opus-subagents-30.json';
const LLM_POLICY = 'structured-1.1';

export interface EvalRow {
  id: string;
  policy: string;
  mode: string;
  original: string;
  improvedPrompt: string;
  changes: string[];
  warnings: string[];
}

const EXAMPLES: ReadonlyArray<{ id: string; title: string; lang: string | null }> = [
  { id: 'paths-identifiers', title: 'Paths and odd names', lang: null },
  { id: 'code-block', title: 'Code block', lang: null },
  { id: 'exact-error', title: 'Exact error message', lang: null },
  { id: 'roman-urdu', title: 'Roman Urdu', lang: 'ur-Latn' },
  { id: 'spanish', title: 'Spanish', lang: 'es' },
  { id: 'ambiguity', title: 'Ambiguous request', lang: null },
  { id: 'negation', title: 'Constraints', lang: null },
  { id: 'long-rambling', title: 'Long request', lang: null },
];

const MODE_LABELS: Readonly<Record<string, string>> = { fix: 'Fix only', improve: 'Improve', detailed: 'Detailed' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

/** Accepted rewrites only. A rejected one has no text the site could show. */
function readRows(path: string): EvalRow[] {
  const data = readJson(path);
  if (!Array.isArray(data)) throw new Error(`${path} is not a list of results`);
  const rows: EvalRow[] = [];
  for (const item of data as unknown[]) {
    if (!isRecord(item) || item.accepted !== true) continue;
    const { id, policy, mode, original, improvedPrompt, changes, warnings } = item;
    if (
      typeof id !== 'string' ||
      typeof policy !== 'string' ||
      typeof mode !== 'string' ||
      typeof original !== 'string' ||
      typeof improvedPrompt !== 'string' ||
      !isStringArray(changes) ||
      !isStringArray(warnings)
    ) {
      throw new Error(`${path} has an accepted result with an unexpected shape`);
    }
    rows.push({ id, policy, mode, original, improvedPrompt, changes, warnings });
  }
  return rows;
}

export interface SavedResults {
  builtin: EvalRow[];
  llm: EvalRow[];
}

export function loadResults(root: string): SavedResults {
  const dir = join(root, 'evals', 'results');
  return {
    builtin: readRows(join(dir, BUILTIN_RESULTS)),
    llm: readRows(join(dir, LLM_RESULTS)).filter((row) => row.policy === LLM_POLICY),
  };
}

export function findRow(rows: readonly EvalRow[], id: string): EvalRow {
  const row = rows.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`No accepted saved result for "${id}"`);
  return row;
}

export function modeLabel(mode: string): string {
  const label = MODE_LABELS[mode];
  if (!label) throw new Error(`Unknown mode "${mode}" in the saved results`);
  return label;
}

/**
 * The technical text PromptPolish locked in a corpus prompt, read from the
 * request the evaluation runner saved for it (`npm run eval -- emit`). Each
 * request lists the placeholder tokens and the exact text they stand for.
 */
export function loadLockedText(root: string, id: string): string[] {
  const path = join(root, 'evals', 'requests', `${id}.${LLM_POLICY}.request.json`);
  const request = readJson(path);
  if (!isRecord(request) || typeof request.user !== 'string') throw new Error(`${path} has no "user" message`);
  const user = JSON.parse(request.user) as unknown;
  if (!isRecord(user) || !isRecord(user.protectedLiterals)) throw new Error(`${path} has no "protectedLiterals"`);
  const locked = Object.values(user.protectedLiterals);
  if (!isStringArray(locked)) throw new Error(`${path} has a protected literal that is not text`);
  return locked;
}

function rewriteOf(row: EvalRow): Rewrite {
  return { mode: modeLabel(row.mode), after: row.improvedPrompt, changes: row.changes, warnings: row.warnings };
}

export function buildDemoData(results: SavedResults): DemoData {
  const examples: DemoExample[] = EXAMPLES.map(({ id, title, lang }) => {
    const builtin = findRow(results.builtin, id);
    const llm = findRow(results.llm, id);
    if (builtin.original !== llm.original) throw new Error(`"${id}" has a different prompt in the two result files`);
    return { id, title, lang, before: builtin.original, results: { builtin: rewriteOf(builtin), llm: rewriteOf(llm) } };
  });
  return {
    engines: { builtin: 'Built-in engine, no AI', llm: 'Claude Opus model' },
    examples,
  };
}
