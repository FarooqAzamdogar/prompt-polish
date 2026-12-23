/**
 * Writes a prompt in the file format a coding agent loads as a reusable
 * command, so a prompt that works can be run again by name.
 *
 * The formats are the ones each tool documents (read on 23 December 2026):
 * a Copilot prompt file, a Claude Code skill, a Codex skill and a Gemini CLI
 * custom command, plus a plain Markdown file. This module only builds the
 * path and the text; the caller writes the file after the author confirms.
 */

export type ExportKind = 'markdown' | 'copilot' | 'claude' | 'codex' | 'gemini';

export interface ExportTarget {
  kind: ExportKind;
  label: string;
  /** Where the file goes and how it is used, for the picker. */
  detail: string;
}

export const EXPORT_TARGETS: readonly ExportTarget[] = [
  { kind: 'markdown', label: 'Markdown file', detail: 'A plain .md file with the prompt, saved where you choose' },
  { kind: 'claude', label: 'Claude Code skill', detail: '.claude/skills/<name>/SKILL.md · run it as /<name>' },
  { kind: 'copilot', label: 'Copilot prompt file', detail: '.github/prompts/<name>.prompt.md · run it as /<name> in Copilot Chat' },
  { kind: 'codex', label: 'Codex skill', detail: '.agents/skills/<name>/SKILL.md · mention it as $<name>' },
  { kind: 'gemini', label: 'Gemini CLI command', detail: '.gemini/commands/<name>.toml · run it as /<name>' },
];

export function isExportKind(value: unknown): value is ExportKind {
  return typeof value === 'string' && EXPORT_TARGETS.some((target) => target.kind === value);
}

export const MAX_EXPORT_CHARS = 20_000;

/** A file-safe command name: lowercase letters, digits and hyphens. Empty when nothing usable is left. */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
}

function oneLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200).trim();
}

/** A YAML double-quoted scalar on one line. */
function yamlString(value: string): string {
  return `"${oneLine(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function tomlBasicString(value: string): string {
  return `"${oneLine(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** A TOML multi-line string that holds the text exactly. */
function tomlMultiline(text: string): string {
  // A literal string takes no escapes at all, but cannot hold three single quotes in a row.
  // eslint-disable-next-line no-control-regex
  if (!text.includes("'''") && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return `'''\n${text}\n'''`;
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `"""\n${escaped}\n"""`;
}

/** {{file name}} becomes ${input:file_name}, the form a Copilot prompt file asks the user for. */
function copilotVariables(text: string): string {
  return text.replace(/\{\{[ \t]*([A-Za-z][\w .-]{0,39}?)[ \t]*\}\}/g, (_whole, name: string) => `\${input:${name.trim().replace(/[^A-Za-z0-9]+/g, '_')}}`);
}

export type ExportFile =
  | { kind: 'file'; /** Project-relative path with forward slashes. */ relativePath: string; content: string }
  | { kind: 'empty' | 'tooLong' | 'noName' };

export const EXPORT_MESSAGES: Record<Exclude<ExportFile['kind'], 'file'>, string> = {
  empty: 'there is no prompt to export.',
  tooLong: `this prompt is over ${MAX_EXPORT_CHARS.toLocaleString('en-US')} characters, which is too long to export as a command.`,
  noName: 'the name needs at least one letter or digit.',
};

/** The path and the contents of the file for one target. The prompt text is written as it is. */
export function buildExport(kind: ExportKind, name: string, text: string): ExportFile {
  const body = text.replace(/\r\n?/g, '\n').trim();
  if (!body) return { kind: 'empty' };
  if (body.length > MAX_EXPORT_CHARS) return { kind: 'tooLong' };
  const slug = slugify(name);
  if (!slug) return { kind: 'noName' };
  const description = yamlString(name);
  switch (kind) {
    case 'markdown':
      return { kind: 'file', relativePath: `${slug}.md`, content: `${body}\n` };
    case 'claude':
      return { kind: 'file', relativePath: `.claude/skills/${slug}/SKILL.md`, content: `---\ndescription: ${description}\n---\n\n${body}\n` };
    case 'copilot':
      return {
        kind: 'file',
        relativePath: `.github/prompts/${slug}.prompt.md`,
        content: `---\ndescription: ${description}\n---\n\n${copilotVariables(body)}\n`,
      };
    case 'codex':
      return {
        kind: 'file',
        relativePath: `.agents/skills/${slug}/SKILL.md`,
        content: `---\nname: ${slug}\ndescription: ${description}\n---\n\n${body}\n`,
      };
    case 'gemini':
      return {
        kind: 'file',
        relativePath: `.gemini/commands/${slug}.toml`,
        content: `description = ${tomlBasicString(name)}\nprompt = ${tomlMultiline(body)}\n`,
      };
  }
}
