import { describe, expect, it } from 'vitest';
import { PolishError } from '../../src/core/errors';
import { decodePartialPrompt, StreamAccumulator } from '../../src/validation/stream';

describe('decodePartialPrompt', () => {
  it('returns nothing before the prompt string starts', () => {
    expect(decodePartialPrompt('')).toEqual({ text: '', complete: false });
    expect(decodePartialPrompt('{"improved')).toEqual({ text: '', complete: false });
    expect(decodePartialPrompt('{"improvedPrompt"')).toEqual({ text: '', complete: false });
    expect(decodePartialPrompt('{"improvedPrompt": ')).toEqual({ text: '', complete: false });
  });

  it('decodes the text that has arrived', () => {
    expect(decodePartialPrompt('{"improvedPrompt":"Fix the lo')).toEqual({ text: 'Fix the lo', complete: false });
  });

  it('marks the string complete at its closing quote', () => {
    expect(decodePartialPrompt('{"improvedPrompt":"Done.","changes":["a')).toEqual({ text: 'Done.', complete: true });
  });

  it('decodes escapes', () => {
    const { text } = decodePartialPrompt('{"improvedPrompt":"a\\nb\\t\\"q\\" \\\\ \\/ \\u00e9"');
    expect(text).toBe('a\nb\t"q" \\ / é');
  });

  it('holds back an escape that is cut off', () => {
    expect(decodePartialPrompt('{"improvedPrompt":"line\\').text).toBe('line');
    expect(decodePartialPrompt('{"improvedPrompt":"caf\\u00').text).toBe('caf');
  });

  it('holds back half of a surrogate pair', () => {
    expect(decodePartialPrompt('{"improvedPrompt":"ok \\ud83d').text).toBe('ok ');
    expect(decodePartialPrompt('{"improvedPrompt":"ok \\ud83d\\ude00').text).toBe('ok 😀');
  });

  it('gives the same final text however the stream is split', () => {
    const full = JSON.stringify({ improvedPrompt: 'Añade "tests" 😀\nC:\\src\\app.ts → ok', changes: ['x'] });
    const expected = 'Añade "tests" 😀\nC:\\src\\app.ts → ok';
    for (let size = 1; size <= 7; size++) {
      let buffer = '';
      let previous = '';
      for (let i = 0; i < full.length; i += size) {
        buffer += full.slice(i, i + size);
        const { text } = decodePartialPrompt(buffer);
        // A preview only ever grows: nothing shown is later taken back.
        expect(text.startsWith(previous)).toBe(true);
        previous = text;
      }
      expect(decodePartialPrompt(buffer)).toEqual({ text: expected, complete: true });
    }
  });
});

describe('StreamAccumulator', () => {
  it('collects deltas and exposes a preview', () => {
    const acc = new StreamAccumulator(1000);
    acc.push('{"improvedPrompt":"Hel');
    acc.push('lo');
    expect(acc.preview().text).toBe('Hello');
    expect(acc.text).toBe('{"improvedPrompt":"Hello');
  });

  it('refuses to grow past its bound', () => {
    const acc = new StreamAccumulator(10);
    acc.push('12345');
    expect(() => acc.push('678901')).toThrow(PolishError);
  });
});
