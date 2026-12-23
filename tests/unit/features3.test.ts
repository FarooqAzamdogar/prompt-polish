import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectTask, MAX_BRIEF_CHARS, reviewPrompt, stripBlankLabels, withBlanks, type TaskKind } from '../../src/core/brief';
import { checkFidelity } from '../../src/core/fidelity';
import {
  addSaved,
  cleanName,
  defaultName,
  fillVariables,
  findVariables,
  LIBRARY_LIMIT,
  makeSavedId,
  MAX_SAVED_CHARS,
  MAX_SAVED_NAME,
  MAX_VALUE_CHARS,
  MAX_VARIABLES,
  parseLibrary,
  removeSaved,
  savedItems,
  type SavedPrompt,
} from '../../src/core/library';
import { buildSystemPrompt } from '../../src/core/policy';
import { appendBlock, formatFileLine, formatProblems, MAX_PROBLEMS, type Problem } from '../../src/core/problems';
import { checkPrompt } from '../../src/core/promptCheck';
import { protect, restore, validateTokens } from '../../src/core/protect';
import { rewritePrompt } from '../../src/core/rewrite';
import type { OutputFormat, Provider, ProviderRequest } from '../../src/core/types';
import { isOutputFormat } from '../../src/core/types';
import { polishOffline } from '../../src/offline/engine';
import { Speller } from '../../src/offline/speller';
import { alreadyStructured, layoutDetailed, layoutImprove } from '../../src/offline/structure';
import { OfflineProvider, parseWordList } from '../../src/providers/offline';
import { parseWebviewMessage } from '../../src/webview/protocol';

/** Processor time used by this test process, in milliseconds: unlike the clock, it does not grow when other programs are busy. */
const cpuMs = (): number => {
  const usage = process.cpuUsage();
  return (usage.user + usage.system) / 1000;
};

const words = parseWordList(readFileSync(join(process.cwd(), 'data', 'words-en.txt'), 'utf8'));
const speller = new Speller(words);
const offline = new OfflineProvider(() => words);

// ---------- 1. Prompt checklist ----------

describe('detectTask', () => {
  const cases: Array<[string, TaskKind]> = [
    ['the login page crashes when i click submit', 'bug'],
    ['fix the error in the checkout flow', 'bug'],
    ['why is the build failing', 'bug'],
    ['the export button is not working on safari', 'bug'],
    ['getting a stack trace from the worker', 'bug'],
    ['add a dark mode toggle to the settings page', 'feature'],
    ['i want users to be able to export their data as csv', 'feature'],
    ['implement pagination for the orders table', 'feature'],
    ['refactor the date helpers, they are too long', 'refactor'],
    ['clean up the reducers and remove the duplicate code', 'refactor'],
    ['write unit tests for parseDate', 'test'],
    ['we need more test coverage for the billing module', 'test'],
    ['add integration tests for the signup endpoint', 'test'],
    ['explain how the auth middleware works', 'explain'],
    ['walk me through the build pipeline', 'explain'],
    ['what does this regex do', 'explain'],
    ['the value is wrong', 'general'],
    ['the dashboard is slow and takes 8 seconds to load', 'performance'],
    ['optimize the search query, it lags on large tables', 'performance'],
    ['upgrade react from 17 to 18', 'migration'],
    ['migrate the config from webpack to vite', 'migration'],
    ['review my changes for security issues', 'review'],
    ['can you look over this function and give feedback', 'review'],
    ['thanks, that looks good', 'general'],
  ];
  for (const [prompt, kind] of cases) {
    it(`reads "${prompt}" as ${kind}`, () => {
      expect(detectTask(prompt)).toBe(kind);
    });
  }

  it('prefers the bug reading when a crash report also says "add"', () => {
    expect(detectTask('the app crashes after i add an item to the cart')).toBe('bug');
  });

  it('keeps an explicit "explain" although the text mentions a failure', () => {
    expect(detectTask('explain why this test fails')).toBe('explain');
  });
});

describe('reviewPrompt', () => {
  it('gives no checklist for nothing, one word, a huge paste, or another language', () => {
    expect(reviewPrompt('')).toBeUndefined();
    expect(reviewPrompt('   \n ')).toBeUndefined();
    expect(reviewPrompt('hello')).toBeUndefined();
    expect(reviewPrompt('fix '.repeat(MAX_BRIEF_CHARS))).toBeUndefined();
    expect(reviewPrompt('bhai login page theek karo yeh kaam nahi kar raha hai jab user click karta hai')).toBeUndefined();
    expect(reviewPrompt('por favor arregla el botón de inicio de sesión que no funciona en la página')).toBeUndefined();
  });

  it('marks a complete bug report as complete', () => {
    const brief = reviewPrompt(
      'fix the bug in src/auth.ts, login() throws "TypeError: x is undefined" when the password is empty. it should show a validation message',
    );
    expect(brief?.task).toBe('bug');
    expect(brief?.score).toBe(100);
    expect(brief?.items.every((item) => item.present)).toBe(true);
    expect(brief?.blanks).toBe('');
  });

  it('lists what a thin bug report lacks', () => {
    const brief = reviewPrompt('the login page crashes when i click submit');
    expect(brief?.taskLabel).toBe('Bug fix');
    expect(brief?.score).toBe(50);
    expect(brief?.items.map((item) => item.present)).toEqual([false, true, false, true]);
    expect(brief?.blanks).toBe('File or function: \nExpected result: ');
  });

  it('scores zero when nothing on the list is there', () => {
    const brief = reviewPrompt('explain how the auth middleware works');
    expect(brief?.task).toBe('explain');
    expect(brief?.score).toBe(0);
  });

  it('counts a number with a unit as the measurement, not as the place', () => {
    const brief = reviewPrompt('the dashboard is slow, it takes 800ms to load. make it load in under 200ms');
    expect(brief?.task).toBe('performance');
    const byLabel = Object.fromEntries(brief!.items.map((item) => [item.label, item.present]));
    expect(byLabel['How slow it is now, with a number']).toBe(true);
    expect(byLabel['The target to reach']).toBe(true);
    expect(byLabel['Where: a file, function, command or piece of code']).toBe(false);
  });

  it('counts a version number as the versions, not as the place', () => {
    const brief = reviewPrompt('upgrade react from 17.0.2 to 18.2.0');
    expect(brief?.task).toBe('migration');
    expect(brief?.items[0].present).toBe(false); // where
    expect(brief?.items[1].present).toBe(true); // versions
  });

  it('is full for a complete refactor and a complete test request', () => {
    expect(reviewPrompt('refactor utils/date.ts its too long and hard to read. dont change the public api, run npm test after')?.score).toBe(100);
    expect(reviewPrompt('write unit tests for parseDate in utils/date.ts using vitest, cover empty and invalid input')?.score).toBe(100);
  });

  it('always returns a score from 0 to 100 and one entry per checklist item', () => {
    for (const prompt of ['make it better', 'add a button', 'review my PR', 'why is it slow', 'bump eslint', 'tests please for the api']) {
      const brief = reviewPrompt(prompt);
      expect(brief).toBeDefined();
      expect(brief!.score).toBeGreaterThanOrEqual(0);
      expect(brief!.score).toBeLessThanOrEqual(100);
      expect(brief!.items.length).toBeGreaterThanOrEqual(2);
      expect(brief!.blanks.split('\n').filter(Boolean).length).toBe(brief!.items.filter((item) => !item.present).length);
    }
  });

  it('does not treat code inside the prompt as cue words', () => {
    // "error" and "slow" appear only inside code, which is not read as prose.
    const brief = reviewPrompt('add a retry option to `fetchWithError(slowUrl)` in src/net.ts');
    expect(brief?.task).toBe('feature');
  });

  it('finishes quickly on a long prompt', () => {
    const long = 'the page is broken when i click the button and it should not do that. '.repeat(250);
    const start = cpuMs();
    reviewPrompt(long);
    expect(cpuMs() - start).toBeLessThan(3000);
  });
});

describe('checklist blanks', () => {
  const thin = 'the login page crashes when i click submit';

  it('adds one labelled line per missing item, after a blank line', () => {
    const brief = reviewPrompt(thin)!;
    expect(withBlanks(thin, brief)).toBe(`${thin}\n\nFile or function: \nExpected result: `);
  });

  it('adds nothing when nothing is missing', () => {
    const full = 'fix `login()` in src/auth.ts: it throws when the password is empty, it should show a message';
    const brief = reviewPrompt(full)!;
    expect(brief.blanks).toBe('');
    expect(withBlanks(full, brief)).toBe(full);
  });

  it('does not pile up blanks when pressed twice', () => {
    const once = withBlanks(thin, reviewPrompt(thin)!);
    const twice = withBlanks(once, reviewPrompt(once)!);
    expect(twice).toBe(once);
  });

  it('does not count an unfilled blank as an answer', () => {
    const once = withBlanks(thin, reviewPrompt(thin)!);
    expect(reviewPrompt(once)?.score).toBe(50);
  });

  it('counts a filled blank as an answer, whatever words it holds', () => {
    const filled = `${thin}\n\nFile or function: the big form\nExpected result: go home`;
    const brief = reviewPrompt(filled)!;
    expect(brief.score).toBe(100);
  });

  it('accepts a blank label in any letter case and with Windows line endings', () => {
    const filled = `${thin}\r\n\r\nFILE OR FUNCTION: the form\r\nexpected result: go home\r\n`;
    expect(reviewPrompt(filled)?.score).toBe(100);
  });

  it('strips only unfilled checklist lines', () => {
    const text = 'Fix the form.\n\nExpected result: \nSteps to reproduce:\nNote: keep this\nUnknown label:\nBackground: we use React';
    // "Steps to reproduce:" has a line of the author's right under it, so it is their heading and stays.
    expect(stripBlankLabels(text)).toBe('Fix the form.\n\nSteps to reproduce:\nNote: keep this\nUnknown label:\nBackground: we use React');
    expect(stripBlankLabels('Fix it.\n\nExpected result: \nSteps to reproduce: \nHow to check:')).toBe('Fix it.');
    expect(stripBlankLabels('Expected result:\nThe form saves.\n\nWhat happens now:\nNothing.')).toBe('Expected result:\nThe form saves.\n\nWhat happens now:\nNothing.');
  });

  it('leaves text without checklist lines exactly as it is', () => {
    for (const text of ['', 'no colon here', 'a: b', 'Expected result: done', 'url http://x.y/z:\n', '  \n\n\n  ']) {
      expect(stripBlankLabels(text)).toBe(text);
    }
  });

  it('is left out by the built-in engine, which says so, and raises no warning', async () => {
    const text = 'the login page crashes when i click submit\n\nFile or function: \nExpected result: it should open the home page';
    const outcome = await rewritePrompt({ text, mode: 'fix', provider: offline });
    expect(outcome.improvedPrompt).not.toContain('File or function');
    expect(outcome.improvedPrompt).toContain('Expected result: it should open the home page');
    expect(outcome.changes).toContain('Left out the checklist lines you did not fill in');
    expect(outcome.warnings).toEqual([]);
  });

  it('keeps a protected token that sits next to a removed blank', () => {
    const protection = protect('fix `a.b()` now\nExpected result: \nsee src/x.ts', () => 0);
    const result = polishOffline(protection.text, 'fix', speller);
    expect(validateTokens(result.improvedPrompt, protection)).toEqual([]);
    expect(restore(result.improvedPrompt, protection)).toContain('`a.b()`');
  });
});

// ---------- 2. Layout format ----------

describe('output format', () => {
  const text =
    'the login page is broken since yesterday. fix the submit button in src/Login.tsx. dont touch the css. it should redirect to /home after login. also add a loading spinner';

  it('accepts only the three known formats', () => {
    for (const format of ['plain', 'markdown', 'xml']) expect(isOutputFormat(format)).toBe(true);
    for (const format of ['', 'XML', 'html', 'json', null, undefined, 1, {}, ['xml']]) expect(isOutputFormat(format)).toBe(false);
  });

  it('writes Markdown headings', async () => {
    const outcome = await rewritePrompt({ text, mode: 'improve', provider: offline, format: 'markdown' });
    expect(outcome.improvedPrompt).toBe(
      [
        '## Goal\nFix the submit button in src/Login.tsx.',
        '## Context\nThe login page is broken since yesterday.',
        '## Requirements\n- Add a loading spinner.',
        "## Constraints\n- Don't touch the css.",
        '## Expected result\n- It should redirect to /home after login.',
      ].join('\n\n'),
    );
    expect(outcome.format).toBe('markdown');
    expect(outcome.warnings).toEqual([]);
  });

  it('writes XML tags, with an underscore in a two-word tag, and no warning about the tags', async () => {
    const outcome = await rewritePrompt({ text, mode: 'detailed', provider: offline, format: 'xml' });
    expect(outcome.improvedPrompt).toBe(
      [
        '<goal>\nFix the submit button in src/Login.tsx.\n</goal>',
        '<context>\nThe login page is broken since yesterday.\n</context>',
        '<steps>\n1. Add a loading spinner.\n</steps>',
        "<constraints>\n- Don't touch the css.\n</constraints>",
        '<acceptance_criteria>\n- [ ] It should redirect to /home after login.\n</acceptance_criteria>',
      ].join('\n\n'),
    );
    expect(outcome.warnings).toEqual([]);
  });

  it('keeps the plain layout as the default, with the goal as an opening sentence', async () => {
    const plain = await rewritePrompt({ text, mode: 'improve', provider: offline });
    const explicit = await rewritePrompt({ text, mode: 'improve', provider: offline, format: 'plain' });
    expect(plain.improvedPrompt).toBe(explicit.improvedPrompt);
    expect(plain.improvedPrompt.startsWith('Fix the submit button in src/Login.tsx.\n\nContext:\n')).toBe(true);
    expect(plain.format).toBe('plain');
  });

  it('uses the same words in every format: only the labels differ', async () => {
    const strip = (value: string): string =>
      value
        .replace(/^<\/?[a-z_]+>$/gm, '')
        .replace(/^## .*$/gm, '')
        .replace(/^(?:Goal|Context|Requirements|Steps|Constraints|Expected result|Acceptance criteria):$/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
    const results = await Promise.all(
      (['plain', 'markdown', 'xml'] as OutputFormat[]).map((format) => rewritePrompt({ text, mode: 'detailed', provider: offline, format })),
    );
    expect(strip(results[1].improvedPrompt)).toBe(strip(results[0].improvedPrompt));
    expect(strip(results[2].improvedPrompt)).toBe(strip(results[0].improvedPrompt));
  });

  it('adds no labels in Fix only mode, whatever the format', async () => {
    for (const format of ['markdown', 'xml'] as OutputFormat[]) {
      const outcome = await rewritePrompt({ text, mode: 'fix', provider: offline, format });
      expect(outcome.improvedPrompt).not.toMatch(/^##|^</m);
    }
  });

  it('leaves a short prompt as plain sentences in every format', async () => {
    for (const format of ['plain', 'markdown', 'xml'] as OutputFormat[]) {
      const outcome = await rewritePrompt({ text: 'add a logout buton', mode: 'improve', provider: offline, format });
      expect(outcome.improvedPrompt).toBe('Add a logout button.');
    }
  });

  it('does not lay out a prompt that is already in tags or headings', async () => {
    for (const format of ['markdown', 'xml'] as OutputFormat[]) {
      const first = await rewritePrompt({ text, mode: 'improve', provider: offline, format });
      expect(alreadyStructured(first.improvedPrompt)).toBe(true);
      const second = await rewritePrompt({ text: first.improvedPrompt, mode: 'improve', provider: offline, format });
      expect(second.improvedPrompt).toBe(first.improvedPrompt);
    }
  });

  it('does not take an inline tag or a comparison for a tagged section', () => {
    expect(alreadyStructured('use the <div> tag here. and the <span> tag there. if a < b then stop')).toBe(false);
    expect(alreadyStructured('<context>\nx\n</context>\n<goal>\ny\n</goal>')).toBe(true);
  });

  it('keeps protected text exact inside tags', async () => {
    const withCode = 'the build is broken. fix `npm run build -- --flag="a b"` in ./scripts/build.sh please. dont change package.json. it should exit with 0';
    const outcome = await rewritePrompt({ text: withCode, mode: 'improve', provider: offline, format: 'xml' });
    expect(outcome.improvedPrompt).toContain('`npm run build -- --flag="a b"`');
    expect(outcome.improvedPrompt).toContain('./scripts/build.sh');
  });

  it('layout functions default to plain', () => {
    const fixed = "The page is broken. Fix the button. Don't touch the css.";
    expect(layoutImprove(fixed).text).toBe(layoutImprove(fixed, 'plain').text);
    expect(layoutDetailed(fixed).text).toBe(layoutDetailed(fixed, 'plain').text);
    expect(layoutDetailed(fixed, 'xml').text).toContain('<goal>\nFix the button.\n</goal>');
  });

  it('passes the format to the provider and into the instructions for a model', async () => {
    const seen: ProviderRequest[] = [];
    const fake: Provider = {
      id: 'anthropic',
      label: 'Fake',
      rewrite(request) {
        seen.push(request);
        const { roughPrompt } = JSON.parse(request.user) as { roughPrompt: string };
        return Promise.resolve({ text: JSON.stringify({ improvedPrompt: roughPrompt, changes: [] }), status: 'complete' as const });
      },
    };
    await rewritePrompt({ text: 'fix the thing', mode: 'improve', provider: fake, format: 'xml' });
    await rewritePrompt({ text: 'fix the thing', mode: 'improve', provider: fake });
    expect(seen[0].task?.format).toBe('xml');
    expect(seen[0].system).toContain('## Layout format chosen by the author');
    expect(seen[0].system).toContain('<acceptance_criteria>');
    expect(seen[1].system).not.toContain('Layout format');
  });

  it('leaves the instructions for a model unchanged for the plain format', () => {
    for (const mode of ['fix', 'improve', 'detailed'] as const) {
      expect(buildSystemPrompt(mode, 'structured-1.1', { format: 'plain' })).toBe(buildSystemPrompt(mode, 'structured-1.1'));
      expect(buildSystemPrompt(mode, 'baseline-1.0', { format: 'plain' })).toBe(buildSystemPrompt(mode, 'baseline-1.0'));
      expect(buildSystemPrompt(mode, 'structured-1.1', { format: 'markdown' })).toContain('"## Context"');
    }
  });

  it('still warns about technical text a model adds outside the tag lines', () => {
    const protection = protect('fix the login page', () => 0);
    const output = '<goal>\nFix the login page in src/secret/path.ts.\n</goal>';
    const warnings = checkFidelity({ original: 'fix the login page', protectedOutput: output, restoredOutput: output, protection, mode: 'improve', format: 'xml' });
    expect(warnings.some((warning) => warning.includes('src/secret/path.ts'))).toBe(true);
    expect(warnings.some((warning) => warning.includes('goal'))).toBe(false);
  });
});

// ---------- 3. Saved prompts ----------

describe('saved prompts', () => {
  const entry = (id: string, name: string, text = 'some prompt'): SavedPrompt => ({ id, name, text, saved: 1 });

  it('cleans a name to one short line with no hidden characters', () => {
    expect(cleanName('  Bug   report\n template  ')).toBe('Bug report template');
    expect(cleanName('safe\u202Eevil\u200B name')).toBe('safe evil name');
    expect(cleanName('x'.repeat(500))).toHaveLength(MAX_SAVED_NAME);
    for (const bad of [undefined, null, 42, {}, [], '', '   ', '\n\t']) expect(cleanName(bad)).toBe('');
  });

  it('proposes a name from the first line', () => {
    expect(defaultName('Fix the login button\nmore text')).toBe('Fix the login button');
    expect(defaultName('## Goal\nFix it')).toBe('Goal');
    expect(defaultName('- first item')).toBe('first item');
    expect(defaultName('   ')).toBe('');
    const long = defaultName('refactor the entire billing module so that invoices are generated by a queue worker instead');
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith(' ')).toBe(false);
  });

  it('adds newest first and replaces an entry with the same name, ignoring case', () => {
    const first = addSaved([], 'Bug report', 'one', 10, 'a1');
    expect(first).toEqual({ kind: 'saved', list: [{ id: 'a1', name: 'Bug report', text: 'one', saved: 10 }], replaced: false });
    if (first.kind !== 'saved') return;
    const second = addSaved(first.list, 'Review', 'two', 11, 'b2');
    if (second.kind !== 'saved') throw new Error('not saved');
    expect(second.list.map((saved) => saved.name)).toEqual(['Review', 'Bug report']);
    const third = addSaved(second.list, 'bug REPORT', 'three', 12, 'c3');
    if (third.kind !== 'saved') throw new Error('not saved');
    expect(third.replaced).toBe(true);
    expect(third.list).toHaveLength(2);
    expect(third.list[0]).toEqual({ id: 'c3', name: 'bug REPORT', text: 'three', saved: 12 });
  });

  it('refuses an empty prompt, an empty name, and an over-long prompt', () => {
    expect(addSaved([], 'x', '  \n ', 1, 'a').kind).toBe('empty');
    expect(addSaved([], '   ', 'text', 1, 'a').kind).toBe('noName');
    expect(addSaved([], 'x', 'y'.repeat(MAX_SAVED_CHARS + 1), 1, 'a').kind).toBe('tooLong');
    expect(addSaved([], 'x', 'y'.repeat(MAX_SAVED_CHARS), 1, 'a').kind).toBe('saved');
  });

  it('stops at the limit but still lets an existing name be replaced', () => {
    const full = Array.from({ length: LIBRARY_LIMIT }, (_, i) => entry(`id${i}`, `name ${i}`));
    expect(addSaved(full, 'one more', 'text', 1, 'zz').kind).toBe('full');
    const replaced = addSaved(full, 'name 7', 'text', 1, 'zz');
    expect(replaced.kind).toBe('saved');
    if (replaced.kind === 'saved') expect(replaced.list).toHaveLength(LIBRARY_LIMIT);
  });

  it('does not change the list it was given', () => {
    const list = [entry('a', 'A')];
    const copy = structuredClone(list);
    addSaved(list, 'A', 'new', 2, 'b');
    removeSaved(list, 'a');
    expect(list).toEqual(copy);
  });

  it('removes by id and ignores an unknown id', () => {
    const list = [entry('a', 'A'), entry('b', 'B')];
    expect(removeSaved(list, 'a')).toEqual([entry('b', 'B')]);
    expect(removeSaved(list, 'nope')).toEqual(list);
  });

  it('shows names and ids only, never the text', () => {
    expect(savedItems([entry('a', 'A', 'the secret text')])).toEqual([{ id: 'a', name: 'A', pinned: false }]);
  });

  it('makes ids the stored-list check accepts', () => {
    for (let i = 0; i < 50; i++) {
      const id = makeSavedId();
      expect(id).toMatch(/^[a-z0-9]{12}$/);
      expect(parseLibrary([entry(id, 'n')])).toHaveLength(1);
    }
    expect(makeSavedId(() => 0)).toBe('000000000000');
    expect(makeSavedId(() => 0.999999)).toBe('zzzzzzzzzzzz');
  });

  it('drops anything malformed from the stored list', () => {
    const good = entry('good1', 'Good');
    const sparse: unknown[] = [good];
    sparse[5] = entry('good2', 'Second');
    const raw: unknown[] = [
      null,
      'text',
      42,
      [],
      {},
      { ...good, id: 'BAD ID' },
      { ...good, id: '../../etc' },
      { ...good, id: 7 },
      { ...good, id: 'x1', text: '' },
      { ...good, id: 'x2', text: 'y'.repeat(MAX_SAVED_CHARS + 1) },
      { ...good, id: 'x3', name: '   ' },
      { ...good, id: 'x4', text: 5 },
      ...sparse,
      { ...good }, // same id again
    ];
    const parsed = parseLibrary(raw);
    expect(parsed.map((saved) => saved.id)).toEqual(['good1', 'good2']);
    for (const bad of [undefined, null, 'x', 3, {}, { length: 2 }]) expect(parseLibrary(bad)).toEqual([]);
  });

  it('repairs a stored name and a bad timestamp instead of dropping the prompt', () => {
    const parsed = parseLibrary([{ id: 'a', name: ' two\nlines ', text: 'keep me', saved: 'yesterday' }]);
    expect(parsed).toEqual([{ id: 'a', name: 'two lines', text: 'keep me', saved: 0 }]);
  });

  it('reads at most the limit', () => {
    const many = Array.from({ length: LIBRARY_LIMIT + 20 }, (_, i) => entry(`id${i}`, `n${i}`));
    expect(parseLibrary(many)).toHaveLength(LIBRARY_LIMIT);
  });
});

describe('blanks in a saved prompt', () => {
  it('finds each distinct blank once, in order', () => {
    expect(findVariables('Fix {{file}} because {{ error message }}. Check {{file}} again.')).toEqual(['file', 'error message']);
    expect(findVariables('no blanks here { x } {{}} {{ }} {{1abc}}')).toEqual([]);
  });

  it('caps the number of blanks', () => {
    const text = Array.from({ length: 30 }, (_, i) => `{{v${i}}}`).join(' ');
    expect(findVariables(text)).toHaveLength(MAX_VARIABLES);
  });

  it('fills the blanks that have a value and keeps the rest as typed', () => {
    const text = 'Fix {{file}} because {{ error }}. Then {{file}}.';
    expect(fillVariables(text, new Map([['file', 'src/a.ts']]))).toBe('Fix src/a.ts because {{ error }}. Then src/a.ts.');
    expect(fillVariables(text, new Map([['file', '   ']]))).toBe(text);
    expect(fillVariables(text, new Map())).toBe(text);
  });

  it('inserts a value as plain text: it is not expanded again and may hold any characters', () => {
    const values = new Map([
      ['a', '{{b}}'],
      ['b', 'second'],
    ]);
    expect(fillVariables('{{a}} and {{b}}', values)).toBe('{{b}} and second');
    expect(fillVariables('{{a}}', new Map([['a', '$& $1 $` \\n `rm -rf`']]))).toBe('$& $1 $` \\n `rm -rf`');
  });

  it('caps a very long value', () => {
    expect(fillVariables('{{a}}', new Map([['a', 'x'.repeat(MAX_VALUE_CHARS + 500)]]))).toHaveLength(MAX_VALUE_CHARS);
  });

  it('does not treat template syntax of other tools as its own blanks', () => {
    for (const text of ['${input:name}', '{{#if x}}', '{{ > partial }}', '{% block %}', '$ARGUMENTS', '{{{raw}}}'.replace('{{{raw}}}', '{ {raw} }')]) {
      expect(findVariables(text)).toEqual([]);
    }
  });

  it('finishes quickly on text full of braces', () => {
    const text = '{{'.repeat(20_000) + ' a '.repeat(2_000);
    const start = cpuMs();
    findVariables(text);
    fillVariables(text, new Map([['a', 'b']]));
    expect(cpuMs() - start).toBeLessThan(3000);
  });
});

// ---------- 4. Add from the open file ----------

describe('editor problems as prompt text', () => {
  const problem = (line: number, message: string, severity: Problem['severity'] = 'error', source?: string): Problem => ({ line, message, severity, source });

  it('is empty when there is nothing usable', () => {
    expect(formatProblems('a.ts', [])).toBe('');
    expect(formatProblems('', [problem(1, 'x')])).toBe('');
    expect(formatProblems('a.ts', [problem(1, '   '), problem(0, 'bad line'), problem(-3, 'bad'), problem(1.5, 'bad'), problem(Number.NaN, 'bad')])).toBe('');
  });

  it('lists errors before warnings, each in line order, inside a fenced block', () => {
    const block = formatProblems('auth.ts', [
      problem(30, 'Unused variable x.', 'warning', 'eslint no-unused-vars'),
      problem(12, "Cannot find name 'foo'.", 'error', 'ts 2304'),
      problem(4, 'Missing semicolon.', 'error'),
    ]);
    expect(block).toBe(
      [
        'The editor reports these problems in `auth.ts`:',
        '```text',
        'line 4, error: Missing semicolon.',
        "line 12, error: Cannot find name 'foo'. (ts 2304)",
        'line 30, warning: Unused variable x. (eslint no-unused-vars)',
        '```',
      ].join('\n'),
    );
  });

  it('caps the list and says how many were left out', () => {
    const many = Array.from({ length: 25 }, (_, i) => problem(i + 1, `problem ${i + 1}`));
    const lines = formatProblems('a.ts', many).split('\n');
    expect(lines).toHaveLength(MAX_PROBLEMS + 4);
    expect(lines.at(-2)).toBe('(15 more not listed)');
    expect(formatProblems('a.ts', many, 0).split('\n')).toHaveLength(5); // never fewer than one
  });

  it('keeps a message on one line and cannot be closed early by backticks in it', () => {
    const block = formatProblems('we`ird\nname.ts', [problem(1, 'first line\nsecond ``` line\u202E\u0000 `code`', 'error', 'so`urce')]);
    expect(block.split('\n')).toHaveLength(4);
    expect(block.match(/```/g)).toHaveLength(2);
    expect(block).toContain("line 1, error: first line second ''' line 'code' (so'urce)");
    expect(block).toContain("`we'ird name.ts`");
    expect(block.includes('\u202E') || block.includes('\u0000')).toBe(false);
  });

  it('caps a very long message', () => {
    const block = formatProblems('a.ts', [problem(1, 'x'.repeat(5000))]);
    expect(block.length).toBeLessThan(500);
  });

  it('is kept character for character by a rewrite and does not stop the prompt being organised', async () => {
    const block = formatProblems('auth.ts', [problem(12, "Cannot find name 'usrNmae'. Did you mean 'userName'?", 'error', 'ts 2552')]);
    const text = appendBlock('the login page is broken. fix the submit buton. dont touch the css', block);
    const outcome = await rewritePrompt({ text, mode: 'improve', provider: offline });
    expect(outcome.improvedPrompt).toContain("line 12, error: Cannot find name 'usrNmae'. Did you mean 'userName'? (ts 2552)");
    expect(outcome.improvedPrompt).toContain('button');
    expect(outcome.improvedPrompt).toContain('Constraints:');
    expect(outcome.warnings).toEqual([]);
  });

  it('adds a block after a blank line, or alone to an empty prompt', () => {
    expect(appendBlock('fix this  \n\n', 'BLOCK')).toBe('fix this\n\nBLOCK');
    expect(appendBlock('', 'BLOCK')).toBe('BLOCK');
    expect(appendBlock('   ', 'BLOCK')).toBe('BLOCK');
    expect(appendBlock('keep', '')).toBe('keep');
  });

  it('writes a file path in backticks with forward slashes', () => {
    expect(formatFileLine('src\\core\\auth.ts')).toBe('File: `src/core/auth.ts`');
    expect(formatFileLine('  a`b.ts\n')).toBe("File: `a'b.ts`");
    expect(formatFileLine('')).toBe('');
    expect(formatFileLine('\u200B\u202E')).toBe('');
  });

  it('makes the checklist see the file as the place', () => {
    const before = reviewPrompt('the login page crashes when i click submit')!;
    const after = reviewPrompt(appendBlock('the login page crashes when i click submit', formatFileLine('src/Login.tsx')))!;
    expect(before.items[0].present).toBe(false);
    expect(after.items[0].present).toBe(true);
  });
});

// ---------- 5. Emphasis tip ----------

describe('emphasis tip', () => {
  const tip = (text: string): boolean => checkPrompt(text).some((line) => line.startsWith('Lots of capitals'));

  it('fires on shouted rules and on runs of exclamation marks', () => {
    expect(tip('IMPORTANT: you MUST NEVER change the public api in src/api.ts')).toBe(true);
    expect(tip('fix the login page in src/Login.tsx now!!! it is broken')).toBe(true);
  });

  it('stays quiet for acronyms, constants and one firm word', () => {
    expect(tip('the API returns JSON over HTTP and the URL is wrong in src/net.ts')).toBe(false);
    expect(tip('set MAX_RETRIES and NODE_ENV in the CI config, it MUST be 3')).toBe(false);
    expect(tip('never change the api. always run the tests. it is important')).toBe(false);
  });
});

describe('unfilled blank and repeated sentence tips', () => {
  const has = (text: string, start: string): boolean => checkPrompt(text).some((line) => line.includes(start));

  it('points at a blank that was never filled in', () => {
    for (const text of [
      'fix the bug in {{file}} where login fails',
      'review <your file here> for security problems',
      'add tests for [TODO] in src/api.ts',
      'the error is FILL_THIS_IN when i run the build',
      'refactor the parser, the one in TBD',
    ]) {
      expect(has(text, 'looks like a blank that was never filled in')).toBe(true);
    }
    expect(checkPrompt('fix the bug in {{file}} where login fails')[0]).toBe('"{{file}}" looks like a blank that was never filled in.');
  });

  it('does not take ordinary markup or words for a blank', () => {
    for (const text of [
      'the <div> tag in src/app.tsx is not closed, fix it',
      'add a todo list page to the app in src/pages',
      'the array items[0] is undefined in src/list.ts, fix it',
      'use the generic type Map<string, number> in src/types.ts',
      'render ${name} in the template in src/view.ts',
    ]) {
      expect(has(text, 'never filled in')).toBe(false);
    }
  });

  it('notices a sentence written twice, ignoring case and punctuation', () => {
    expect(has('do not change the public api. fix the login page in src/a.ts. Do NOT change the public API!', 'appears twice')).toBe(true);
    expect(has('fix the login page in src/a.ts. fix the signup page in src/b.ts.', 'appears twice')).toBe(false);
    expect(has('ok. ok. ok. fix src/a.ts please now', 'appears twice')).toBe(false); // too short to matter
  });

  it('stays quick on a long run of repeated lines', () => {
    const start = cpuMs();
    checkPrompt('please fix the login page now\n'.repeat(600));
    expect(cpuMs() - start).toBeLessThan(3000);
  });
});

// ---------- 6. Panel messages ----------

describe('panel messages for the new features', () => {
  it('accepts well-formed messages', () => {
    expect(parseWebviewMessage({ type: 'format', format: 'xml' })).toEqual({ type: 'format', format: 'xml' });
    expect(parseWebviewMessage({ type: 'save', text: 'keep me' })).toEqual({ type: 'save', text: 'keep me' });
    expect(parseWebviewMessage({ type: 'openSaved', id: 'abc123' })).toEqual({ type: 'openSaved', id: 'abc123' });
    expect(parseWebviewMessage({ type: 'deleteSaved', id: 'abc123' })).toEqual({ type: 'deleteSaved', id: 'abc123' });
    for (const type of ['addBlanks', 'addFile', 'addProblems']) {
      expect(parseWebviewMessage({ type, text: 'typed' })).toEqual({ type, text: 'typed' });
    }
  });

  it('drops extra fields', () => {
    expect(parseWebviewMessage({ type: 'openSaved', id: 'abc', name: 'x', text: 'y' })).toEqual({ type: 'openSaved', id: 'abc' });
  });

  it('rejects malformed ones', () => {
    const bad: unknown[] = [
      { type: 'format' },
      { type: 'format', format: 'html' },
      { type: 'format', format: ['xml'] },
      { type: 'save' },
      { type: 'save', text: 5 },
      { type: 'save', text: 'x'.repeat(500_001) },
      { type: 'openSaved' },
      { type: 'openSaved', id: '' },
      { type: 'openSaved', id: 'UPPER' },
      { type: 'openSaved', id: '../x' },
      { type: 'openSaved', id: 'a'.repeat(25) },
      { type: 'openSaved', id: 12 },
      { type: 'deleteSaved', id: { toString: () => 'abc' } },
      { type: 'deleteSaved', id: '__proto__' },
      { type: 'addBlanks' },
      { type: 'addFile', text: null },
      { type: 'addProblems', text: ['x'] },
      { type: 'savePrompt', text: 'x' },
    ];
    for (const message of bad) expect(parseWebviewMessage(message)).toBeUndefined();
  });
});
