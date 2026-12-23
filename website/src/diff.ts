// Word-level diff used by the before/after demo and by the site build.

export interface DiffPart {
  kind: 'same' | 'del' | 'ins';
  text: string;
}

/** Splits text into words and the runs of white space between them, losing nothing. */
export function splitWords(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/** Word-level diff by longest common subsequence. */
export function diffWords(a: readonly string[], b: readonly string[]): DiffPart[] {
  const cols = b.length + 1;
  const table = new Uint32Array((a.length + 1) * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * cols + j] =
        a[i] === b[j] ? table[(i + 1) * cols + j + 1] + 1 : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      parts.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
      parts.push({ kind: 'del', text: a[i++] });
    } else {
      parts.push({ kind: 'ins', text: b[j++] });
    }
  }
  while (i < a.length) parts.push({ kind: 'del', text: a[i++] });
  while (j < b.length) parts.push({ kind: 'ins', text: b[j++] });
  return parts;
}
