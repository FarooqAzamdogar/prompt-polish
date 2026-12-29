import type { DiffSegment } from './types';

/** Above this many cell comparisons the diff is skipped instead of freezing the editor. */
const MAX_CELLS = 4_000_000;

export function splitWords(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/**
 * Word-level diff (longest common subsequence). Returns null when the texts
 * are too large to compare cheaply.
 */
export function diffWords(before: string, after: string): DiffSegment[] | null {
  const a = splitWords(before);
  const b = splitWords(after);
  if (a.length * b.length > MAX_CELLS) {
    return null;
  }

  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Uint32Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * cols + j] =
        a[i] === b[j] ? table[(i + 1) * cols + j + 1] + 1 : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }

  const segments: DiffSegment[] = [];
  const push = (kind: DiffSegment['kind'], text: string) => {
    const last = segments[segments.length - 1];
    if (last && last.kind === kind) last.text += text;
    else segments.push({ kind, text });
  };

  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('same', a[i]);
      i++;
      j++;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
      push('del', a[i++]);
    } else {
      push('add', b[j++]);
    }
  }
  while (i < a.length) push('del', a[i++]);
  while (j < b.length) push('add', b[j++]);
  return segments;
}

/** Counts of words removed and added, measured locally from the diff. */
export function diffStats(segments: DiffSegment[]): { removed: number; added: number } {
  const words = (text: string) => (text.match(/\S+/g) ?? []).length;
  let removed = 0;
  let added = 0;
  for (const segment of segments) {
    if (segment.kind === 'del') removed += words(segment.text);
    else if (segment.kind === 'add') added += words(segment.text);
  }
  return { removed, added };
}

export interface WordEdit {
  original: string;
  suggestion: string;
}

// Keep numbers, identifiers, paths and markup out of independently selectable pairs.
function plainWord(text: string): string | undefined {
  if (text.length > 80) return undefined;
  const match = /^(\p{L}[\p{L}\p{M}’'-]*)[.,!?;:]*$/u.exec(text);
  return match?.[1].normalize().toLowerCase();
}

/**
 * Only split one-for-one word replacements. A shared space can otherwise
 * separate an insertion from its deletion, duplicating steps or breaking
 * paired markup on undo. Null means keep the rewrite together.
 */
export function wordEdits(segments: readonly DiffSegment[]): WordEdit[] | null {
  const edits: WordEdit[] = [];
  const removed = new Set<string>();
  const inserted = new Set<string>();
  for (let i = 0; i < segments.length; i++) {
    const before = segments[i];
    if (before.kind === 'same') continue;
    const after = segments[++i];
    if (before.kind !== 'del' || after?.kind !== 'add') return null;
    const original = plainWord(before.text);
    const suggestion = plainWord(after.text);
    if (!original || !suggestion) return null;
    // A word that moved between changes must not be restored in two places.
    if (original !== suggestion) {
      if (inserted.has(original) || removed.has(suggestion)) return null;
      removed.add(original);
      inserted.add(suggestion);
    }
    edits.push({ original: before.text, suggestion: after.text });
  }
  return edits;
}

/** Stable indexes for selectable changes. Unchanged text has no index. */
export function changeIndexes(segments: readonly DiffSegment[]): number[] {
  if (!wordEdits(segments)) return segments.map((segment) => segment.kind === 'same' ? -1 : 0);
  let change = -1;
  return segments.map((segment) => {
    if (segment.kind === 'del') change++;
    return segment.kind === 'same' ? -1 : change;
  });
}

export function countChanges(segments: readonly DiffSegment[]): number {
  return wordEdits(segments)?.length ?? 1;
}

/** Rebuild from the initial comparison so choices never drift as other words change. */
export function reviewedText(segments: readonly DiffSegment[], originals: ReadonlySet<number>): string {
  const indexes = changeIndexes(segments);
  let text = '';
  segments.forEach((segment, i) => {
    const original = originals.has(indexes[i]);
    if (segment.kind === 'same' || segment.kind === (original ? 'del' : 'add')) text += segment.text;
  });
  return text;
}

export function revertChange(segments: readonly DiffSegment[], index: number): string | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= countChanges(segments)) return undefined;
  return reviewedText(segments, new Set([index]));
}
