// Word-level diff used by the before/after demo and by the site build.

export interface DiffPart {
  kind: 'same' | 'del' | 'ins';
  text: string;
}

/** Keep the two texts intact. Adding markup never changes the text someone
 * selects to copy, even for a prompt containing HTML or multiple lines. */
export function renderDiff(draft: HTMLElement, result: HTMLElement, before: string, after: string): void {
  const left = document.createDocumentFragment();
  const right = document.createDocumentFragment();
  for (const part of diffWords(splitWords(before), splitWords(after))) {
    if (part.kind === 'same') {
      left.append(part.text);
      right.append(part.text);
      continue;
    }
    const node = document.createElement(part.kind);
    node.textContent = part.text;
    const target = part.kind === 'del' ? left : right;
    target.append(part.text.trim() ? node : part.text);
  }
  draft.replaceChildren(left);
  result.replaceChildren(right);
}

// The alignment table is quadratic. For very long prompts use the engine's
// change list and the two original panes, without allocating a large matrix.
export function canShowDiff(before: string, after: string): boolean {
  const a = splitWords(before).length;
  const b = splitWords(after).length;
  return (a + 1) * (b + 1) <= 2_000_000 && a + b <= 5000;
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
