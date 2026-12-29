import { diffWords, reviewedText, wordEdits, type WordEdit } from '../../src/core/diff';
import type { DiffSegment } from '../../src/core/types';
import { canShowDiff, renderSegments } from './diff';

interface Review {
  segments: DiffSegment[];
  words: WordEdit[] | null;
  current: number;
  originals: Set<number>;
}

/** One pair at a time keeps the controls usable on a phone or with a keyboard. */
export function initReview(
  draft: HTMLElement,
  output: HTMLElement,
  apply: (text: string, kept: number, grouped: boolean) => void,
) {
  const box = document.getElementById('try-choices')!;
  const previous = document.getElementById('try-previous')!;
  const next = document.getElementById('try-next')!;
  const position = document.getElementById('try-position')!;
  const from = document.getElementById('try-from')!;
  const to = document.getElementById('try-to')!;
  const keep = document.querySelector<HTMLInputElement>('#try-keep')!;
  const accept = document.querySelector<HTMLInputElement>('#try-accept')!;
  const reset = document.querySelector<HTMLButtonElement>('#try-reset')!;
  let review: Review | undefined;

  function paint(): void {
    if (!review) return;
    const { segments, originals, current, words } = review;
    const word = words?.[current];
    previous.hidden = next.hidden = reset.hidden = !words || words.length < 2;
    position.textContent = words ? `Edit ${current + 1} of ${words.length}` : 'These edits go together';
    from.textContent = word?.original ?? 'Full draft';
    to.textContent = word?.suggestion ?? 'Full rewrite';
    keep.checked = originals.has(current);
    accept.checked = !keep.checked;
    reset.disabled = originals.size === 0;
    renderSegments(draft, output, segments, originals, word ? current : undefined);
  }

  function move(step: number): void {
    if (!review?.words?.length) return;
    const count = review.words.length;
    review.current = (review.current + step + count) % count;
    paint();
  }

  function choose(): void {
    if (!review) return;
    const { segments, current, originals, words } = review;
    if (keep.checked) originals.add(current);
    else originals.delete(current);
    apply(reviewedText(segments, originals), originals.size, !words);
    paint();
  }

  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  keep.addEventListener('change', choose);
  accept.addEventListener('change', choose);
  reset.addEventListener('click', () => {
    if (!review) return;
    review.originals.clear();
    accept.checked = true;
    choose();
    accept.focus({ preventScroll: true });
  });

  return {
    show(before: string, after: string): void {
      // Reopening a review must use the same anchors, even after every word was reverted.
      if (!review) {
        const segments = canShowDiff(before, after) ? diffWords(before, after) : null;
        if (!segments) return;
        review = { segments, words: wordEdits(segments), originals: new Set(), current: 0 };
      }
      box.hidden = false;
      paint();
      if (box.getBoundingClientRect().bottom > window.innerHeight) box.scrollIntoView({ block: 'nearest' });
    },
    hide(): void {
      box.hidden = true;
    },
    clear(): void {
      box.hidden = true;
      review = undefined;
      position.textContent = from.textContent = to.textContent = '';
      keep.checked = accept.checked = false;
    },
  };
}
