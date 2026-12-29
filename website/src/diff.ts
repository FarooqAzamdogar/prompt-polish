// Compare with the same word boundaries and grouping as the extension.
import { changeIndexes, diffWords, splitWords } from '../../src/core/diff';
import type { DiffSegment } from '../../src/core/types';

// Keep the browser's lower memory limit, even though the editor can compare more.
export function canShowDiff(before: string, after: string): boolean {
  const a = splitWords(before).length;
  const b = splitWords(after).length;
  return (a + 1) * (b + 1) <= 2_000_000 && a + b <= 5000;
}

/** The guide's read-only comparison. */
export function renderDiff(draft: HTMLElement, result: HTMLElement, before: string, after: string): void {
  const segments = canShowDiff(before, after) ? diffWords(before, after) : null;
  if (segments) renderSegments(draft, result, segments);
  else {
    draft.textContent = before;
    result.textContent = after;
  }
}

function revealWord(pane: HTMLElement): void {
  const mark = pane.querySelector('.current-word');
  if (!mark) return;
  const box = pane.getBoundingClientRect();
  const word = mark.getBoundingClientRect();
  // Scroll just the text inside this pane. Keep the review controls in place.
  if (word.top < box.top || word.bottom > box.bottom) pane.scrollTop += word.top - box.top - box.height / 3;
}

/** Both panes remain plain selectable text, without any action labels mixed in. */
export function renderSegments(
  draft: HTMLElement,
  result: HTMLElement,
  segments: readonly DiffSegment[],
  originals: ReadonlySet<number> = new Set(),
  current?: number,
): void {
  const indexes = changeIndexes(segments);
  const left = document.createDocumentFragment();
  const right = document.createDocumentFragment();
  segments.forEach((part, i) => {
    if (part.kind === 'same') {
      left.append(part.text);
      right.append(part.text);
      return;
    }
    const kept = originals.has(indexes[i]);
    const active = indexes[i] === current;
    const add = (target: DocumentFragment): void => {
      if (!part.text.trim() || (kept && !active)) {
        target.append(part.text);
        return;
      }
      const node = document.createElement(kept ? 'mark' : part.kind === 'del' ? 'del' : 'ins');
      node.textContent = part.text;
      if (active) node.className = 'current-word';
      target.append(node);
    };
    if (part.kind === 'del') add(left);
    if (part.kind === (kept ? 'del' : 'add')) add(right);
  });
  draft.replaceChildren(left);
  result.replaceChildren(right);
  if (current !== undefined) {
    revealWord(draft);
    revealWord(result);
  }
}
