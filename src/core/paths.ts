/**
 * Finds the project-relative file paths an author named in a prompt, so the
 * editor can check that they exist. A path that is misspelled sends an agent
 * looking for a file that is not there; PromptPolish never corrects a path
 * itself, because the odd spelling may be the real name.
 *
 * Only paths with a folder separator and a file extension are picked up, and
 * only relative ones. Absolute paths, URLs and bare file names are left out.
 */

export const MAX_NAMED_PATHS = 20;
/** Typed prompts only: a huge paste is not scanned on every keystroke. */
export const MAX_PATH_SCAN_CHARS = 20_000;

const SEGMENT = String.raw`[\w@()\[\]-](?:[\w.@()\[\]-]*[\w@()\[\]-])?`;
const NAMED_PATH = new RegExp(
  String.raw`(?<![\w@/\\.:~-])(?:\.{1,2}[\\/])*(?:${SEGMENT}[\\/])+${SEGMENT}\.[A-Za-z][A-Za-z0-9]{0,7}(?![\w/\\]|\.\w)`,
  'g',
);
const FENCED = /(```|~~~)[^\n]*\n[\s\S]*?(?:\n[ \t]*\1|$)/g;
const URL = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const DOMAIN_FIRST = /^[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|ai|co|app|edu|gov|sh|me|uk|de|in|pk)$/i;

/** Forward slashes, no leading "./", and "a/../b" folded. Undefined for a path that climbs out of the project. */
export function normalizePath(raw: string): string | undefined {
  const out: string[] = [];
  for (const part of raw.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return undefined;
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.length > 0 ? out.join('/') : undefined;
}

/** The distinct relative paths named in the prose of a prompt, as typed, in order of first use. */
export function findNamedPaths(text: string): string[] {
  if (text.length > MAX_PATH_SCAN_CHARS) return [];
  // Code blocks hold imports and output of other machines, and URLs are not files here.
  // "#file:src/app.ts" is a mention of src/app.ts.
  const prose = text.replace(FENCED, ' ').replace(URL, ' ').replace(/#file:/g, ' ');
  const found: string[] = [];
  const seen = new Set<string>();
  for (const match of prose.matchAll(NAMED_PATH)) {
    // "@src/app.ts" mentions src/app.ts, and "(src/app.ts)" is in brackets, not part of the name.
    let typed = match[0].replace(/^@/, '');
    if (/^[([]/.test(typed) && !/[)\]]/.test(typed)) typed = typed.slice(1);
    const normal = normalizePath(typed);
    if (!normal || seen.has(normal)) continue;
    if (DOMAIN_FIRST.test(normal.split('/')[0])) continue;
    seen.add(normal);
    found.push(typed);
    if (found.length === MAX_NAMED_PATHS) break;
  }
  return found;
}

/** Edit distance where swapping two neighbouring letters counts as one change. */
export function editDistance(a: string, b: string, limit = 3): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous2: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, previous2[j - 2] + 1);
      current.push(value);
    }
    previous2 = previous;
    previous = current;
  }
  return previous[b.length];
}

/**
 * The one name in a folder that a mistyped name most likely stands for: at
 * most two changes away, and closer than every other name. Undefined when
 * nothing is close or two names are equally close.
 */
export function closestName(typed: string, names: readonly string[]): string | undefined {
  const wanted = typed.toLowerCase();
  // A difference in capitals alone is the same name on some systems and a different one on others: suggest it.
  const sameLetters = names.filter((name) => name !== typed && name.toLowerCase() === wanted);
  if (sameLetters.length === 1) return sameLetters[0];
  const limit = wanted.length <= 4 ? 1 : 2;
  let best: string | undefined;
  let bestDistance = limit + 1;
  let tie = false;
  for (const name of names) {
    const distance = editDistance(wanted, name.toLowerCase(), limit);
    if (distance === 0 || distance > limit) continue;
    if (distance < bestDistance) {
      best = name;
      bestDistance = distance;
      tie = false;
    } else if (distance === bestDistance) {
      tie = true;
    }
  }
  return tie ? undefined : best;
}

export interface PathFinding {
  /** The path as the author typed it. */
  typed: string;
  /** An existing path it most likely stands for, when exactly one is close. */
  suggestion?: string;
}

/** One line per path that was not found, for the tips card. */
export function describeMissingPaths(findings: readonly PathFinding[]): string[] {
  return findings.slice(0, 3).map((finding) =>
    finding.suggestion
      ? `\`${finding.typed}\` was not found in this project. Did you mean \`${finding.suggestion}\`?`
      : `\`${finding.typed}\` was not found in this project. Check the spelling, or ignore this if the file is new.`,
  );
}

export interface FolderReader {
  /** True when a file or folder exists at this project-relative path. */
  exists(relativePath: string): Promise<boolean>;
  /** The names directly inside a project-relative folder ('' is the project root). */
  list(relativeFolder: string): Promise<string[]>;
}

/**
 * Checks the named paths against a project. For a path that does not exist it
 * walks down from the root and, where a folder or file name is not found,
 * tries the closest name in that folder. Only the folders on the way to a
 * named path are listed; nothing else in the project is looked at.
 */
export async function checkNamedPaths(paths: readonly string[], reader: FolderReader): Promise<PathFinding[]> {
  const findings: PathFinding[] = [];
  for (const typed of paths) {
    const normal = normalizePath(typed);
    if (!normal) continue;
    if (await reader.exists(normal)) continue;
    const corrected: string[] = [];
    let changed = false;
    let usable = true;
    for (const part of normal.split('/')) {
      const candidate = [...corrected, part].join('/');
      if (await reader.exists(candidate)) {
        corrected.push(part);
        continue;
      }
      const near = closestName(part, await reader.list(corrected.join('/')));
      if (!near) {
        usable = false;
        break;
      }
      corrected.push(near);
      changed = true;
    }
    findings.push(usable && changed ? { typed, suggestion: corrected.join('/') } : { typed });
  }
  return findings;
}
