import { describe, expect, it } from 'vitest';
import { findRemovedLiterals, protect, restore, restorePartial, validateTokens } from '../../src/core/protect';

const fixed = () => 0; // nonce "aaaa"
const literalsOf = (text: string) => [...protect(text, fixed).literals.values()];

describe('protect: detection', () => {
  it('protects a fenced code block as one span, fences included', () => {
    const block = '```ts\nconst x  =  1;\n\treturn x\n```';
    expect(literalsOf(`fix this\n${block}\nthanks`)).toEqual([block]);
  });

  it('protects inline code with its backticks', () => {
    expect(literalsOf('rename `getUsr` pls')).toEqual(['`getUsr`']);
  });

  it('protects URLs without trailing sentence punctuation', () => {
    expect(literalsOf('see https://example.com/a?b=1&c=2.')).toEqual(['https://example.com/a?b=1&c=2']);
  });

  it('protects paths and file names', () => {
    const found = literalsOf('look at src/app/page.tsx and C:\\Users\\me\\x.py and ./run.sh also package.json');
    expect(found).toEqual(['src/app/page.tsx', 'C:\\Users\\me\\x.py', './run.sh', 'package.json']);
  });

  it('protects identifiers, calls, flags, error codes and versions', () => {
    const found = literalsOf('getUserById breaks, user_id is null, call res.json() with --no-cache, got TS2339 on v1.2.3 in UserCard');
    expect(found).toEqual(['getUserById', 'user_id', 'res.json()', '--no-cache', 'TS2339', 'v1.2.3', 'UserCard']);
  });

  it('protects a quoted error message', () => {
    expect(literalsOf('it says "TypeError: Cannot read properties of undefined (reading \'map\')" on load')).toEqual([
      '"TypeError: Cannot read properties of undefined (reading \'map\')"',
    ]);
  });

  it('leaves ordinary prose alone', () => {
    expect(literalsOf('pls make the buton bigger and/or blue. e.g. like the "nice" one, i dont want it to brake')).toEqual([]);
  });

  it('does not start an identifier in the middle of a word', () => {
    expect(literalsOf('xgetUserById')).toEqual(['xgetUserById']);
    expect(literalsOf('the page.it crashes')).toEqual([]);
  });
});

describe('protect: tokens', () => {
  it('reuses one token for a repeated literal and counts occurrences', () => {
    const p = protect('open app.ts then save app.ts and close app.ts', fixed);
    expect(p.text).toBe('open [[PP_aaaa_1]] then save [[PP_aaaa_1]] and close [[PP_aaaa_1]]');
    expect(p.counts.get('[[PP_aaaa_1]]')).toBe(3);
  });

  it('round-trips exactly, including whitespace and line endings', () => {
    const text = 'run:\r\n```sh\r\nnpm  run   build\r\n```\r\nthen check `a  b` at https://x.dev/y';
    const p = protect(text, fixed);
    expect(p.text).not.toContain('npm');
    expect(restore(p.text, p)).toBe(text);
  });

  it('picks a nonce that does not collide with the input', () => {
    let calls = 0;
    const random = () => (calls++ < 4 ? 0 : 0.5);
    const p = protect('this mentions [[PP_aaaa_1]] literally and app.ts', random);
    expect(p.nonce).not.toBe('aaaa');
    expect(restore(p.text, p)).toBe('this mentions [[PP_aaaa_1]] literally and app.ts');
  });
});

describe('validateTokens', () => {
  const p = protect('fix app.ts and `foo()` in app.ts', fixed);
  // p.text: fix [[PP_aaaa_1]] and [[PP_aaaa_2]] in [[PP_aaaa_1]]

  it('accepts an output with every token the right number of times', () => {
    expect(validateTokens('In [[PP_aaaa_1]], fix [[PP_aaaa_2]]. Check [[PP_aaaa_1]].', p)).toEqual([]);
  });

  it('reports a missing token', () => {
    expect(validateTokens('Fix [[PP_aaaa_1]] and [[PP_aaaa_1]].', p)).toContain('missing [[PP_aaaa_2]]');
  });

  it('reports a duplicated or under-used token', () => {
    expect(validateTokens('[[PP_aaaa_1]] [[PP_aaaa_1]] [[PP_aaaa_1]] [[PP_aaaa_2]]', p)).toHaveLength(1);
    expect(validateTokens('[[PP_aaaa_1]] [[PP_aaaa_2]]', p)).toHaveLength(1);
  });

  it('reports an unknown token', () => {
    const problems = validateTokens('[[PP_aaaa_1]] [[PP_aaaa_1]] [[PP_aaaa_2]] [[PP_aaaa_9]]', p);
    expect(problems).toContain('unknown [[PP_aaaa_9]]');
  });

  it('reports a token whose brackets were altered', () => {
    const problems = validateTokens('[[PP_aaaa_1]] [[PP_aaaa_1]] [[PP_aaaa_2]] and [PP_aaaa_2]', p);
    expect(problems).toContain('a placeholder token was altered');
  });

  it('reports a literal written out instead of its token', () => {
    expect(validateTokens('Fix app.ts and [[PP_aaaa_2]] in app.ts', p)).toContain('missing [[PP_aaaa_1]]');
  });
});

describe('restorePartial', () => {
  const p = protect('fix app.ts', fixed);

  it('restores complete tokens', () => {
    expect(restorePartial('Please fix [[PP_aaaa_1]] now', p)).toBe('Please fix app.ts now');
  });

  it.each(['[', '[[', '[[PP', '[[PP_aaaa_', '[[PP_aaaa_1', '[[PP_aaaa_1]'])('holds back the partial token %s', (tail) => {
    expect(restorePartial(`Please fix ${tail}`, p)).toBe('Please fix ');
  });

  it('shows ordinary brackets', () => {
    expect(restorePartial('use arr[0] and [x', p)).toBe('use arr[0] and [x');
  });
});

describe('findRemovedLiterals', () => {
  it('lists protected text missing from an edited result', () => {
    expect(findRemovedLiterals('fix app.ts using `foo()`', 'Fix app.ts.')).toEqual(['`foo()`']);
    expect(findRemovedLiterals('fix app.ts using `foo()`', 'In app.ts use `foo()`.')).toEqual([]);
  });
});
