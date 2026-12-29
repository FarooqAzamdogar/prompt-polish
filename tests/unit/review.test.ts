import { describe, expect, it } from 'vitest';
import { changeIndexes, countChanges, diffWords, reviewedText, revertChange, wordEdits } from '../../src/core/diff';
import { importLibrary, preparePromptFile } from '../../src/core/library';

describe('review before copying or saving', () => {
  const before = 'fix teh login buton in src/login.ts.\n\tKeep {{file}}.';
  const after = 'Fix the login button in src/login.ts.\n\tKeep {{file}}.';
  const parts = diffWords(before, after)!;

  it('identifies individual corrections and retains whitespace and literals for every combination', () => {
    const edits = wordEdits(parts);
    expect(edits).toEqual([
      { original: 'fix', suggestion: 'Fix' },
      { original: 'teh', suggestion: 'the' },
      { original: 'buton', suggestion: 'button' },
    ]);
    for (let mask = 0; mask < 8; mask++) {
      const selected = new Set([0, 1, 2].filter((i) => mask & (1 << i)));
      const result = reviewedText(parts, selected);
      expect(result).toBe(`${mask & 1 ? 'fix' : 'Fix'} ${mask & 2 ? 'teh' : 'the'} login ${mask & 4 ? 'buton' : 'button'} in src/login.ts.\n\tKeep {{file}}.`);
    }
  });

  it('restores an earlier choice without re-indexing the others and downloads the final result', () => {
    const selected = new Set([2, 0, 1]);
    expect(reviewedText(parts, selected)).toBe(before);
    selected.delete(1);
    const file = preparePromptFile('Selected', reviewedText(parts, selected), 0);
    expect(file.ok && importLibrary([], file.content)).toMatchObject({
      added: 1,
      list: [{ text: 'fix the login buton in src/login.ts.\n\tKeep {{file}}.' }],
    });
    selected.clear();
    expect(reviewedText(parts, selected)).toBe(after);
  });

  it('tracks two corrections of the same word by position', () => {
    const repeated = diffWords('teh user and teh admin', 'the user and the admin')!;
    expect(reviewedText(repeated, new Set([1]))).toBe('the user and teh admin');
  });

  it('handles non-ASCII words and punctuation without altering nearby code', () => {
    const words = diffWords('résume isn’t correct in `app.js`', 'Résumé isn’t correct in `app.js`')!;
    expect(wordEdits(words)).toEqual([{ original: 'résume', suggestion: 'Résumé' }]);
    expect(revertChange(words, 0)).toBe('résume isn’t correct in `app.js`');
  });

  it.each([
    ['numbered steps', 'review src/app.ts for errors, then add tests and then run the build', 'Steps:\n1. Review src/app.ts for errors.\n2. Add tests.\n3. Run the build.'],
    ['XML blocks', 'review a then test b', '<steps>\n1. Review a.\n2. Test b.\n</steps>'],
    ['XML tag pairs', '<old> example </old>', '<new> example </new>'],
    ['Markdown', 'fix teh tests', '## Goal\nFix the tests.'],
    ['a line break', 'A B', 'A\nB'],
    ['a moved word', 'first second', 'second first'],
    ['a word swap', 'Use fast mode. Avoid slow mode.', 'Use slow mode. Avoid fast mode.'],
    ['file names', 'rename user.ts to billing.ts', 'Rename billing.ts to user.ts'],
    ['numbered items', 'Task 1. Check billing.\nTask 2. Check tests.', 'Task 2. Check billing.\nTask 1. Check tests.'],
    ['an identifier', 'Replace VAR_1 by VAR_2.', 'Replace VAR_2 by VAR_1.'],
    ['an insertion', 'Review code.', 'Review the code.'],
    ['a removal', 'Review the code.', 'Review code.'],
    ['changed paths', 'fix src/app.ts', 'Fix src/api.ts'],
    ['long tokens', 'x'.repeat(1000), 'y'.repeat(1000)],
  ])('keeps %s together so undo cannot splice two incompatible versions', (_case, source, rewrite) => {
    const segments = diffWords(source, rewrite)!;
    expect(wordEdits(segments)).toBeNull();
    expect(countChanges(segments)).toBe(1);
    expect(changeIndexes(segments).every((i) => i === 0 || i === -1)).toBe(true);
    expect(revertChange(segments, 0)).toBe(source);
    expect(revertChange(segments, 1)).toBeUndefined();
    expect(reviewedText(segments, new Set())).toBe(rewrite);
  });
});
