/**
 * Prompts the user chose to keep. Unlike the session history, these are
 * written to the editor's own storage for this extension, and only when the
 * user chooses Save. Nothing is saved on its own.
 */

export interface SavedPrompt {
  id: string;
  name: string;
  text: string;
  /** Milliseconds since the epoch. */
  saved: number;
}

/** What the panel shows for one saved prompt: its name, not its text. */
export interface SavedItem {
  id: string;
  name: string;
}

export const LIBRARY_LIMIT = 50;
export const MAX_SAVED_NAME = 80;
export const MAX_SAVED_CHARS = 20_000;
const ID = /^[a-z0-9]{1,24}$/;

/** A name on one line, without control or direction-changing characters. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return (
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_SAVED_NAME)
      .trim()
  );
}

/** A name made from the first words of the prompt, for the user to accept or change. */
export function defaultName(text: string): string {
  const firstLine = text.trim().split(/\r?\n/, 1)[0] ?? '';
  const name = cleanName(firstLine.replace(/^(?:#+|[-*•]|\d+[.)])\s*/, ''));
  if (name.length <= 40) return name;
  const cut = name.slice(0, 40);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 20)).trim();
}

/** Reads the stored list. Anything malformed is dropped, so a damaged store cannot break the panel. */
export function parseLibrary(raw: unknown): SavedPrompt[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SavedPrompt[] = [];
  for (const entry of Array.from(raw as unknown[])) {
    if (!entry || typeof entry !== 'object') continue;
    const { id, name, text, saved } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !ID.test(id) || seen.has(id)) continue;
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_SAVED_CHARS) continue;
    const clean = cleanName(name);
    if (!clean) continue;
    seen.add(id);
    out.push({ id, name: clean, text, saved: typeof saved === 'number' && Number.isFinite(saved) ? saved : 0 });
    if (out.length === LIBRARY_LIMIT) break;
  }
  return out;
}

export type SaveResult = { kind: 'saved'; list: SavedPrompt[]; replaced: boolean } | { kind: 'empty' | 'tooLong' | 'noName' | 'full' };

export const SAVE_MESSAGES: Record<Exclude<SaveResult['kind'], 'saved'>, string> = {
  empty: 'There is no prompt to save.',
  tooLong: `This prompt is over ${MAX_SAVED_CHARS.toLocaleString('en-US')} characters, which is too long to save.`,
  noName: 'A saved prompt needs a name.',
  full: `You have ${LIBRARY_LIMIT} saved prompts, which is the most PromptPolish keeps. Delete one first.`,
};

/**
 * Adds a prompt, newest first. Saving under a name that exists (ignoring
 * case) replaces that entry, so a prompt can be updated.
 */
export function addSaved(list: readonly SavedPrompt[], name: string, text: string, saved: number, id: string): SaveResult {
  if (!text.trim()) return { kind: 'empty' };
  if (text.length > MAX_SAVED_CHARS) return { kind: 'tooLong' };
  const clean = cleanName(name);
  if (!clean) return { kind: 'noName' };
  const rest = list.filter((entry) => entry.name.toLowerCase() !== clean.toLowerCase());
  const replaced = rest.length !== list.length;
  if (!replaced && list.length >= LIBRARY_LIMIT) return { kind: 'full' };
  return { kind: 'saved', list: [{ id, name: clean, text, saved }, ...rest], replaced };
}

export function removeSaved(list: readonly SavedPrompt[], id: string): SavedPrompt[] {
  return list.filter((entry) => entry.id !== id);
}

export function savedItems(list: readonly SavedPrompt[]): SavedItem[] {
  return list.map(({ id, name }) => ({ id, name }));
}

export function makeSavedId(random: () => number = Math.random): string {
  let id = '';
  for (let i = 0; i < 12; i++) id += Math.floor(random() * 36).toString(36);
  return id;
}

/** Blanks such as {{file}} or {{error message}} that a saved prompt leaves for later. */
const VARIABLE = /\{\{[ \t]*([A-Za-z][\w .-]{0,39}?)[ \t]*\}\}/g;
export const MAX_VARIABLES = 10;
export const MAX_VALUE_CHARS = 2_000;

/** The distinct blank names in a prompt, in order of first use. */
export function findVariables(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(VARIABLE)) {
    if (!names.includes(match[1])) names.push(match[1]);
    if (names.length === MAX_VARIABLES) break;
  }
  return names;
}

/**
 * Fills the blanks that have a value. A blank with no value, or an empty one,
 * stays as it was, so nothing is silently removed. Values are inserted as
 * plain text: a value that itself contains {{...}} is not expanded again.
 */
export function fillVariables(text: string, values: ReadonlyMap<string, string>): string {
  return text.replace(VARIABLE, (whole, name: string) => {
    const value = values.get(name);
    return typeof value === 'string' && value.trim() ? value.slice(0, MAX_VALUE_CHARS) : whole;
  });
}
