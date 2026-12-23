import { describe, expect, it } from 'vitest';
import { PolishError } from '../../src/core/errors';
import { parseRewritePayload } from '../../src/validation/schema';

const LIMIT = 10_000;
const parse = (raw: string) => parseRewritePayload(raw, LIMIT);

function expectInvalid(raw: string): void {
  try {
    parse(raw);
  } catch (err) {
    expect(err).toBeInstanceOf(PolishError);
    expect((err as PolishError).kind).toBe('invalid_output');
    return;
  }
  throw new Error('expected the payload to be rejected');
}

describe('parseRewritePayload', () => {
  it('accepts the exact schema', () => {
    const result = parse('{"improvedPrompt":"Fix the login bug.","changes":["Fixed spelling"]}');
    expect(result).toEqual({ improvedPrompt: 'Fix the login bug.', changes: ['Fixed spelling'] });
  });

  it('accepts an empty change list', () => {
    expect(parse('{"improvedPrompt":"Same text","changes":[]}').changes).toEqual([]);
  });

  it('does not trim or normalize the improved prompt', () => {
    const result = parse(JSON.stringify({ improvedPrompt: '  keep\r\n\tthis  \n', changes: [] }));
    expect(result.improvedPrompt).toBe('  keep\r\n\tthis  \n');
  });

  it('decodes JSON escapes and Unicode', () => {
    const result = parse('{"improvedPrompt":"say \\"hi\\"\\n\\u00e9 \\ud83d\\ude00 C:\\\\tmp","changes":[]}');
    expect(result.improvedPrompt).toBe('say "hi"\né 😀 C:\\tmp');
  });

  it('removes a markdown fence around the object', () => {
    const result = parse('```json\n{"improvedPrompt":"x","changes":[]}\n```');
    expect(result.improvedPrompt).toBe('x');
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   \n'],
    ['not JSON', 'Here is your improved prompt: fix the bug'],
    ['truncated JSON', '{"improvedPrompt":"Fix the lo'],
    ['an array', '[{"improvedPrompt":"x","changes":[]}]'],
    ['a string', '"just text"'],
    ['prose around the object', 'Sure! {"improvedPrompt":"x","changes":[]}'],
    ['an extra key', '{"improvedPrompt":"x","changes":[],"notes":"y"}'],
    ['the old key name', '{"improved_prompt":"x","changes":[]}'],
    ['a missing prompt', '{"changes":[]}'],
    ['a non-string prompt', '{"improvedPrompt":42,"changes":[]}'],
    ['an empty prompt', '{"improvedPrompt":"  ","changes":[]}'],
    ['missing changes', '{"improvedPrompt":"x"}'],
    ['changes as a string', '{"improvedPrompt":"x","changes":"fixed"}'],
    ['a non-string change', '{"improvedPrompt":"x","changes":["a",1]}'],
    ['too many changes', JSON.stringify({ improvedPrompt: 'x', changes: Array(11).fill('c') })],
    ['an oversized change', JSON.stringify({ improvedPrompt: 'x', changes: ['c'.repeat(401)] })],
    ['an oversized prompt', JSON.stringify({ improvedPrompt: 'x'.repeat(LIMIT + 1), changes: [] })],
  ])('rejects %s', (_name, raw) => {
    expectInvalid(raw);
  });

  it('never echoes the reply text in the error message', () => {
    try {
      parse('SECRET-PROMPT-TEXT not json');
    } catch (err) {
      expect((err as Error).message).not.toContain('SECRET-PROMPT-TEXT');
    }
  });
});
