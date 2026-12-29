/**
 * Prompts the user chose to keep. Unlike the session history, these are
 * written to the editor's own storage for this extension, and only when the
 * user chooses Save or imports a file.
 */
import { findSecrets } from './secrets';

export interface SavedPrompt {
  id: string;
  name: string;
  text: string;
  /** Milliseconds since the epoch. */
  saved: number;
  /** Kept at the top of the list. */
  pinned?: boolean;
}

/** What the panel shows for one saved prompt: its name, not its text. */
export interface SavedItem {
  id: string;
  name: string;
  pinned: boolean;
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
    const { id, name, text, saved, pinned } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !ID.test(id) || seen.has(id)) continue;
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_SAVED_CHARS) continue;
    const clean = cleanName(name);
    if (!clean) continue;
    seen.add(id);
    out.push({
      id,
      name: clean,
      text,
      saved: typeof saved === 'number' && Number.isFinite(saved) ? saved : 0,
      ...(pinned === true ? { pinned: true } : {}),
    });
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
  // A prompt saved again under its name keeps its pin.
  const pinned = list.some((entry) => entry.pinned && entry.name.toLowerCase() === clean.toLowerCase());
  return { kind: 'saved', list: [{ id, name: clean, text, saved, ...(pinned ? { pinned: true } : {}) }, ...rest], replaced };
}

export function removeSaved(list: readonly SavedPrompt[], id: string): SavedPrompt[] {
  return list.filter((entry) => entry.id !== id);
}

/** What the panel lists: pinned prompts first, each group newest first. */
export function savedItems(list: readonly SavedPrompt[]): SavedItem[] {
  const items = list.map(({ id, name, pinned }) => ({ id, name, pinned: pinned === true }));
  return [...items.filter((item) => item.pinned), ...items.filter((item) => !item.pinned)];
}

/** Pins a saved prompt to the top of the list, or unpins it. */
export function togglePinned(list: readonly SavedPrompt[], id: string): SavedPrompt[] {
  return list.map((entry) => {
    if (entry.id !== id) return entry;
    const { pinned, ...rest } = entry;
    return pinned ? rest : { ...rest, pinned: true };
  });
}

export const LIBRARY_FILE_FORMAT = 'promptpolish-library';
const LIBRARY_FILE_VERSION = 1;
/** Maximum decoded file length. The host also limits bytes before reading. */
export const MAX_LIBRARY_FILE_CHARS = 2_000_000;

/** The saved prompts as the text of a backup file. Ids are left out: they mean nothing on another computer. */
export function serializeLibrary(list: readonly SavedPrompt[]): string {
  const prompts = list.map(({ name, text, saved, pinned }) => ({ name, text, saved, ...(pinned ? { pinned: true } : {}) }));
  return `${JSON.stringify({ format: LIBRARY_FILE_FORMAT, version: LIBRARY_FILE_VERSION, prompts }, null, 2)}\n`;
}

export function hasSavedSecret({ name, text }: SavedPrompt): boolean {
  return findSecrets(name).length > 0 || findSecrets(text).length > 0;
}

/** A one-prompt file for the playground. Validate the same fields the editor will keep. */
export function preparePromptFile(name: string, text: string, saved: number): { ok: true; content: string } | { ok: false; message: string } {
  if (name.length > MAX_SAVED_NAME) return { ok: false, message: `Use a name of up to ${MAX_SAVED_NAME} characters.` };
  const result = addSaved([], name, text, saved, makeSavedId());
  if (result.kind !== 'saved') return { ok: false, message: SAVE_MESSAGES[result.kind] };
  if (result.list.some(hasSavedSecret)) {
    return { ok: false, message: 'Remove the possible password, key or token from the name or prompt before downloading.' };
  }
  return { ok: true, content: serializeLibrary(result.list) };
}

export type ImportResult =
  | { kind: 'imported'; list: SavedPrompt[]; added: number; same: number; renamed: number; skipped: number }
  | { kind: 'notALibrary' | 'unsupportedVersion' | 'tooLarge' };

export const IMPORT_MESSAGES: Record<Exclude<ImportResult['kind'], 'imported'>, string> = {
  notALibrary: 'That file is not a PromptPolish saved-prompts file. Nothing was imported.',
  unsupportedVersion: `Only version ${LIBRARY_FILE_VERSION} of the PromptPolish file format is supported. Nothing was imported.`,
  tooLarge: 'That file is too large to be a PromptPolish saved-prompts file. Nothing was imported.',
};

/** Return null for an existing copy, even if a lower-numbered copy has since been deleted. */
function importName(names: ReadonlyMap<string, string>, name: string, text: string): string | null {
  const existing = names.get(name.toLowerCase());
  if (existing === undefined) return name;
  if (existing === text) return null;

  const suffixLength = ` (imported ${LIBRARY_LIMIT})`.length;
  const base = name.slice(0, MAX_SAVED_NAME - suffixLength).replace(/[\ud800-\udbff]$/, '').trim();
  let free: string | null = null;
  for (let n = 1; n <= LIBRARY_LIMIT; n++) {
    const candidate = n === 1 ? `${base} (imported)` : `${base} (imported ${n})`;
    const other = names.get(candidate.toLowerCase());
    if (other === text) return null;
    if (other === undefined) free ??= candidate;
  }
  return free;
}

/**
 * Adds the prompts of a backup file to the list. Nothing already saved is
 * changed or removed: a prompt that is already there word for word is passed
 * over, and one whose name is taken by different text is added under a new
 * name. Entries that are malformed, or that do not fit, are counted as
 * skipped.
 */
export function importLibrary(list: readonly SavedPrompt[], fileText: string, makeId: () => string = makeSavedId): ImportResult {
  if (fileText.length > MAX_LIBRARY_FILE_CHARS) return { kind: 'tooLarge' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fileText.replace(/^\ufeff/, ''));
  } catch {
    return { kind: 'notALibrary' };
  }
  if (!parsed || typeof parsed !== 'object') return { kind: 'notALibrary' };
  const file = parsed as Record<string, unknown>;
  if (file.format !== LIBRARY_FILE_FORMAT || !Array.isArray(file.prompts)) return { kind: 'notALibrary' };
  if (file.version !== LIBRARY_FILE_VERSION) return { kind: 'unsupportedVersion' };

  const out = [...list];
  const names = new Map(out.map((entry) => [entry.name.toLowerCase(), entry.text]));
  let added = 0;
  let same = 0;
  let renamed = 0;
  let skipped = 0;
  const taken = new Set(out.map((entry) => entry.id));
  for (const raw of Array.from(file.prompts as unknown[])) {
    const entry = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const text = entry.text;
    const originalName = cleanName(entry.name);
    if (typeof text !== 'string' || text.length > MAX_SAVED_CHARS || !text.trim() || !originalName) {
      skipped++;
      continue;
    }
    const name = importName(names, originalName, text);
    if (name === null) {
      same++;
      continue;
    }
    if (out.length >= LIBRARY_LIMIT) {
      skipped++;
      continue;
    }
    let id = makeId();
    for (let attempt = 0; attempt < 20 && (taken.has(id) || !ID.test(id)); attempt++) id = makeSavedId();
    if (taken.has(id) || !ID.test(id)) {
      skipped++;
      continue;
    }
    taken.add(id);
    names.set(name.toLowerCase(), text);
    if (name !== originalName) renamed++;
    out.push({
      id,
      name,
      text,
      saved: typeof entry.saved === 'number' && Number.isFinite(entry.saved) ? entry.saved : 0,
      ...(entry.pinned === true ? { pinned: true } : {}),
    });
    added++;
  }
  return { kind: 'imported', list: out, added, same, renamed, skipped };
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
