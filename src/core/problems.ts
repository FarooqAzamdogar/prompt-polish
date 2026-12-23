/**
 * Turns the errors and warnings the editor shows for one file into lines the
 * user can add to their prompt. Nothing here reads a file: the caller passes
 * in what the editor already reported.
 */

export interface Problem {
  /** 1-based line number. */
  line: number;
  message: string;
  severity: 'error' | 'warning';
  /** The checker that reported it and its code, for example "ts 2304". */
  source?: string;
}

export const MAX_PROBLEMS = 10;
const MAX_MESSAGE_CHARS = 300;

function oneLine(value: string, max: number): string {
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
      .trim()
  );
}

/**
 * The block of text to add to a prompt, or an empty string when there is
 * nothing to add. Errors come before warnings. The list is a fenced block, so
 * a rewrite keeps every message character for character.
 */
export function formatProblems(fileName: string, problems: readonly Problem[], max = MAX_PROBLEMS): string {
  const name = oneLine(fileName, 200).replace(/`/g, "'");
  const usable = problems
    .map((problem) => ({ ...problem, message: oneLine(problem.message, MAX_MESSAGE_CHARS).replace(/`/g, "'") }))
    .filter((problem) => problem.message && Number.isSafeInteger(problem.line) && problem.line > 0)
    .sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error') || a.line - b.line);
  if (!name || usable.length === 0) return '';

  const shown = usable.slice(0, Math.max(1, max));
  const lines = shown.map((problem) => {
    const source = problem.source ? oneLine(problem.source, 40).replace(/`/g, "'") : '';
    return `line ${problem.line}, ${problem.severity}: ${problem.message}${source ? ` (${source})` : ''}`;
  });
  const rest = usable.length - shown.length;
  if (rest > 0) lines.push(`(${rest} more not listed)`);
  return `The editor reports these problems in \`${name}\`:\n\`\`\`text\n${lines.join('\n')}\n\`\`\``;
}

/** A line naming a file, with the path in backticks so a rewrite keeps it exactly. Empty for an unusable name. */
export function formatFileLine(filePath: string): string {
  const name = oneLine(filePath, 300).replace(/`/g, "'").replace(/\\/g, '/');
  return name ? `File: \`${name}\`` : '';
}

/** Adds a block to the end of a prompt, separated by a blank line. */
export function appendBlock(prompt: string, block: string): string {
  if (!block) return prompt;
  const base = prompt.trimEnd();
  return base ? `${base}\n\n${block}` : block;
}
