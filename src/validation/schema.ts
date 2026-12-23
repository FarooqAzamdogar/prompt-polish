import { PolishError } from '../core/errors';

export interface RewritePayload {
  improvedPrompt: string;
  changes: string[];
}

const MAX_CHANGES = 10;
const MAX_CHANGE_CHARS = 400;

function invalid(detail: string): PolishError {
  return new PolishError(
    'invalid_output',
    `The model's reply was not usable (${detail}), so nothing was changed. Your text is intact. You can try again.`,
    ['retry'],
  );
}

/**
 * Models without structured output sometimes wrap the JSON object in a
 * markdown fence. Removing that wrapper is the only leniency: the object
 * itself must then satisfy the schema exactly.
 */
function stripCodeFence(raw: string): string {
  const match = raw.match(/^```[a-zA-Z]*[ \t]*\r?\n([\s\S]*?)\r?\n```$/);
  return match ? match[1] : raw;
}

/**
 * The single local schema applied to every provider's reply. Accepts exactly
 * `{ "improvedPrompt": string, "changes": string[] }` and rejects anything
 * malformed, truncated, empty, oversized, extra-keyed or wrongly typed.
 * `improvedPrompt` is returned untouched: no trimming or normalizing.
 */
export function parseRewritePayload(raw: string, maxPromptChars: number): RewritePayload {
  const body = stripCodeFence(raw.trim());
  if (!body) {
    throw invalid('it was empty');
  }

  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw invalid('it was not valid JSON, or was cut off');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalid('it was not a JSON object');
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== 'improvedPrompt' && key !== 'changes') {
      throw invalid(`it had an unexpected field "${key.slice(0, 40)}"`);
    }
  }

  const { improvedPrompt, changes } = record;
  if (typeof improvedPrompt !== 'string') {
    throw invalid('the improved prompt was missing');
  }
  if (!improvedPrompt.trim()) {
    throw invalid('the improved prompt was empty');
  }
  if (improvedPrompt.length > maxPromptChars) {
    throw invalid('the improved prompt was far longer than expected');
  }
  if (!Array.isArray(changes) || changes.some((item) => typeof item !== 'string')) {
    throw invalid('the change list was missing or malformed');
  }
  if (changes.length > MAX_CHANGES || changes.some((item: string) => item.length > MAX_CHANGE_CHARS)) {
    throw invalid('the change list was too long');
  }

  return { improvedPrompt, changes: (changes as string[]).filter((item) => item.trim().length > 0) };
}
