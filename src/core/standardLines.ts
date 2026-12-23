/**
 * Standing instructions an author can add to a prompt with one choice, such
 * as "make a plan first". Each one is advice the coding-agent guides repeat
 * (Claude Code best practices, the Codex prompting guide, Cursor's agent
 * guide): plan before coding, say what must not change, give a check to run,
 * and ask for the commands and their output as evidence.
 *
 * Nothing is added on its own. The author picks the lines, they are added to
 * the prompt box as ordinary sentences, and they can be edited or deleted
 * like anything else the author typed.
 */

export interface StandardLine {
  id: string;
  /** Short name shown in the picker. */
  label: string;
  /** The sentence added to the prompt. */
  text: string;
}

export const STANDARD_LINES: readonly StandardLine[] = [
  { id: 'plan', label: 'Plan first', text: 'Make a plan first and show it to me before changing any code.' },
  { id: 'ask', label: 'Ask instead of assuming', text: 'Check with me before assuming anything that is not stated here.' },
  { id: 'reproduce', label: 'Reproduce first', text: 'First reproduce the problem, before changing anything.' },
  { id: 'minimal', label: 'Smallest change', text: 'Keep the change as small as possible, and do not touch unrelated code.' },
  { id: 'no-deps', label: 'No new dependencies', text: 'Do not add new libraries or dependencies.' },
  { id: 'conventions', label: 'Follow the project', text: 'Use the patterns and conventions this project already follows.' },
  { id: 'tests', label: 'Run the tests', text: 'Run the tests when you are done, and keep going until they pass.' },
  { id: 'evidence', label: 'Show the evidence', text: 'When you are done, list the commands you ran and their output.' },
  { id: 'explain', label: 'Explain the change', text: 'Explain what you changed and why.' },
];

const BY_ID = new Map(STANDARD_LINES.map((line) => [line.id, line]));

export function isStandardLineId(value: unknown): value is string {
  return typeof value === 'string' && BY_ID.has(value);
}

function flat(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Adds the chosen lines to the end of a prompt, one per line. A line the
 * prompt already contains is not added twice, and an unknown id is ignored.
 */
export function addStandardLines(prompt: string, ids: readonly string[]): { text: string; added: number } {
  const have = flat(prompt);
  const lines: string[] = [];
  for (const id of new Set(ids)) {
    const line = BY_ID.get(id);
    if (line && !have.includes(flat(line.text))) lines.push(line.text);
  }
  if (lines.length === 0) return { text: prompt, added: 0 };
  const base = prompt.trimEnd();
  return { text: base ? `${base}\n\n${lines.join('\n')}` : lines.join('\n'), added: lines.length };
}
