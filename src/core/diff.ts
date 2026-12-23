import type { DiffSegment } from './types';

/** Above this many cell comparisons the diff is skipped instead of freezing the editor. */
const MAX_CELLS = 4_000_000;

function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/**
 * Word-level diff (longest common subsequence). Returns null when the texts
 * are too large to compare cheaply.
 */
export function diffWords(before: string, after: string): DiffSegment[] | null {
  const a = tokenize(before);
  const b = tokenize(after);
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

/**
 * A change is one run of removed and added text between two unchanged
 * stretches. Returns the index of the change each segment belongs to, or -1
 * for unchanged text, so a view can label them.
 */
export function changeIndexes(segments: readonly DiffSegment[]): number[] {
  const indexes: number[] = [];
  let change = -1;
  let inChange = false;
  for (const segment of segments) {
    if (segment.kind === 'same') {
      inChange = false;
      indexes.push(-1);
    } else {
      if (!inChange) change++;
      inChange = true;
      indexes.push(change);
    }
  }
  return indexes;
}

export function countChanges(segments: readonly DiffSegment[]): number {
  return Math.max(-1, ...changeIndexes(segments)) + 1;
}

/**
 * The rewritten text with one change undone: that change's removed text is
 * put back and its added text left out. Every other change is kept. Returns
 * undefined when there is no change with that index.
 */
export function revertChange(segments: readonly DiffSegment[], index: number): string | undefined {
  const indexes = changeIndexes(segments);
  if (!Number.isInteger(index) || index < 0 || !indexes.includes(index)) return undefined;
  let text = '';
  segments.forEach((segment, i) => {
    const reverted = indexes[i] === index;
    if (segment.kind === 'same') text += segment.text;
    else if (segment.kind === 'del' && reverted) text += segment.text;
    else if (segment.kind === 'add' && !reverted) text += segment.text;
  });
  return text;
}
