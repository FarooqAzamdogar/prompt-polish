import { describe, expect, it } from 'vitest';
import { CORPUS } from '../../evals/corpus';
import { protect, restore } from '../../src/core/protect';

describe('evaluation corpus', () => {
  it('has 30 cases with unique ids', () => {
    expect(CORPUS).toHaveLength(30);
    expect(new Set(CORPUS.map((testCase) => testCase.id)).size).toBe(CORPUS.length);
  });

  it.each(CORPUS.map((testCase) => [testCase.id, testCase] as const))('%s is well formed', (_id, testCase) => {
    expect(testCase.id).toMatch(/^[a-z0-9-]+$/);
    expect(testCase.text.trim()).not.toBe('');
    expect(testCase.covers).not.toBe('');
    expect(testCase.review).not.toBe('');
    expect(testCase.maxRatio).toBeGreaterThanOrEqual(1);
    for (const literal of testCase.mustContain) {
      expect(testCase.text).toContain(literal);
    }
  });

  it.each(CORPUS.map((testCase) => [testCase.id, testCase] as const))('%s survives protect and restore unchanged', (_id, testCase) => {
    const protection = protect(testCase.text, () => 0);
    expect(restore(protection.text, protection)).toBe(testCase.text);
  });
});
