/**
 * Text the author can add to a prompt from what the editor already knows:
 * file references, the code they selected, and the names of files with
 * uncommitted changes. Nothing here reads anything: the caller passes the
 * facts in, and only after the author pressed a button for them.
 */

/** How a file is written in the prompt. Agents differ in what they treat as a file mention. */
export type FileRefStyle = 'plain' | 'at' | 'hash';

export const FILE_REF_STYLES: readonly FileRefStyle[] = ['plain', 'at', 'hash'];

export function isFileRefStyle(value: unknown): value is FileRefStyle {
  return typeof value === 'string' && (FILE_REF_STYLES as readonly string[]).includes(value);
}

export const MAX_FILE_REFS = 20;
export const MAX_SELECTION_CHARS = 8_000;
export const MAX_CHANGED_FILES = 30;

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

/** A path on one line with forward slashes. Backticks would end the code span it is written in. */
function cleanPath(filePath: string): string {
  return oneLine(filePath, 300).replace(/`/g, "'").replace(/\\/g, '/');
}

function reference(name: string, style: FileRefStyle): string {
  // A mention cannot contain a space, so such a name is written as code instead.
  if (style === 'plain' || /[\s,;()"']/.test(name)) return `\`${name}\``;
  return style === 'at' ? `@${name}` : `#file:${name}`;
}

/**
 * A line naming one or more files. `plain` writes each path in backticks,
 * `at` writes `@path` (Claude Code, Codex, Cursor, Gemini CLI) and `hash`
 * writes `#file:path` (Copilot Chat in VS Code). Empty when no name is usable.
 */
export function formatFileRefs(paths: readonly string[], style: FileRefStyle = 'plain'): string {
  const names = [...new Set(paths.map(cleanPath).filter(Boolean))];
  if (names.length === 0) return '';
  const shown = names.slice(0, MAX_FILE_REFS).map((name) => reference(name, style));
  const rest = names.length - shown.length;
  const more = rest > 0 ? ` (and ${rest} more not listed)` : '';
  // One line, not a list: a list would make the prompt look already organised.
  return `${shown.length === 1 ? 'File' : 'Files'}: ${shown.join(style === 'plain' ? ', ' : ' ')}${more}`;
}

export type SelectionBlock = { kind: 'block'; text: string } | { kind: 'empty' | 'tooLong' | 'fences' };

export const SELECTION_MESSAGES: Record<Exclude<SelectionBlock['kind'], 'block'>, string> = {
  empty: 'select some code in the editor first.',
  tooLong: `the selection is over ${MAX_SELECTION_CHARS.toLocaleString('en-US')} characters. Select a smaller part: nothing was added.`,
  fences: 'the selection contains both ``` and ~~~ lines, so it cannot be wrapped safely. Paste it by hand.',
};

/**
 * The selected code as a fenced block with the file and line range above it,
 * so a rewrite keeps it character for character. A selection that is too
 * long is refused, never cut short.
 */
export function formatSelection(filePath: string, startLine: number, endLine: number, code: string, languageId = ''): SelectionBlock {
  const body = code.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
  if (!body.trim()) return { kind: 'empty' };
  if (body.length > MAX_SELECTION_CHARS) return { kind: 'tooLong' };
  const hasBackticks = /^[ \t]*```/m.test(body);
  const hasTildes = /^[ \t]*~~~/m.test(body);
  if (hasBackticks && hasTildes) return { kind: 'fences' };
  const fence = hasBackticks ? '~~~' : '```';
  const language = /^[a-z0-9+#-]{1,20}$/.test(languageId) && languageId !== 'plaintext' ? languageId : '';
  const name = cleanPath(filePath);
  const lines =
    Number.isSafeInteger(startLine) && Number.isSafeInteger(endLine) && startLine > 0 && endLine >= startLine
      ? startLine === endLine
        ? `, line ${startLine}`
        : `, lines ${startLine} to ${endLine}`
      : '';
  const heading = name ? `Selected code from \`${name}\`${lines}:` : 'Selected code:';
  return { kind: 'block', text: `${heading}\n${fence}${language}\n${body}\n${fence}` };
}

/**
 * The current branch and the names of files with uncommitted changes. Names
 * only: no file contents and no diff. Empty when there is nothing to say.
 */
export function formatChangedFiles(branch: string | undefined, files: readonly string[], max = MAX_CHANGED_FILES): string {
  const lines: string[] = [];
  const name = branch ? oneLine(branch, 200).replace(/`/g, "'") : '';
  if (name) lines.push(`Git branch: \`${name}\``);
  const names = [...new Set(files.map(cleanPath).filter(Boolean))].sort();
  if (names.length > 0) {
    const shown = names.slice(0, Math.max(1, max));
    const rest = names.length - shown.length;
    lines.push(`Files with uncommitted changes: ${shown.map((file) => `\`${file}\``).join(', ')}${rest > 0 ? ` (and ${rest} more not listed)` : ''}`);
  }
  return lines.join('\n');
}
