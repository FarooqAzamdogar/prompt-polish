import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reviewPrompt } from '../../src/core/brief';
import { checkPrompt, MAX_TIPS } from '../../src/core/promptCheck';
import { shieldQuotations } from '../../src/core/prose';
import { rewritePrompt } from '../../src/core/rewrite';
import type { Mode, OutputFormat } from '../../src/core/types';
import { fixGrammar } from '../../src/offline/grammar';
import { Speller } from '../../src/offline/speller';
import { OfflineProvider, parseWordList } from '../../src/providers/offline';

const words = parseWordList(readFileSync('data/words-en.txt', 'utf8'));
const provider = new OfflineProvider(() => words);
const speller = new Speller(words);
const run = (text: string, mode: Mode = 'fix', format: OutputFormat = 'plain') => rewritePrompt({ text, mode, format, provider });

describe('editing English requests', () => {
  it.each([
    ['as asenior english professor check the flows and the issues and them implent new features and the chnages',
      'As a senior English professor, check the flows and the issues and then implement new features and the changes.'],
    ['as an english teacher please proofread the following text', 'As an English teacher, please proofread the following text.'],
    ['please implent the requested changes', 'Please implement the requested changes.'],
    ['the tests is failing and the button are broken', 'The tests are failing and the button is broken.'],
    ['the app do not work and the logs is empty', 'The app does not work and the logs are empty.'],
    ["these changes doesn't work on mobile", "These changes don't work on mobile."],
    ['the login button dont works', "The login button doesn't work."],
    ['the  unit tests  is failing', 'The unit tests are failing.'],
    ['the server have two settings', 'The server has two settings.'],
    ['i has a issue with the app', 'I have an issue with the app.'],
    ['there is two errors in the form', 'There are two errors in the form.'],
    ['there are one warning left', 'There is one warning left.'],
    ['can you explains why the tests is failing', 'Can you explain why the tests are failing?'],
    ['why does the server crashes', 'Why does the server crash?'],
    ['how does it works', 'How does it work?'],
    ['can you help', 'Can you help?'],
    ['what changed', 'What changed?'],
    ['please tell me how can i run the tests', 'Please tell me how I can run the tests.'],
    ['can you explain why is it slow', 'Can you explain why it is slow?'],
    ['can you explain why does it fail', 'Can you explain why it fails?'],
    ['please explain how does the app work', 'Please explain how the app works.'],
    ['tell me why does the server crash', 'Tell me why the server crashes.'],
    ['the tests fails when i click the button', 'The tests fail when I click the button.'],
    ['the app crash when i submit the form', 'The app crashes when I submit the form.'],
    ['why do the app crash', 'Why does the app crash?'],
    ['why does the tests fail', 'Why do the tests fail?'],
    ['we needs to fix the errors', 'We need to fix the errors.'],
    ['what if the server is down', 'What if the server is down?'],
    ['as a user i want to upload a file', 'As a user, I want to upload a file.'],
    ['the login fails due to the fact that the files is missing', 'The login fails due to the fact that the files are missing.'],
  ])('edits %s and stops there', async (input, expected) => {
    const result = await run(input);
    expect(result.improvedPrompt).toBe(expected);
    expect(result.warnings).toEqual([]);
    expect((await run(expected)).improvedPrompt).toBe(expected);
  });

  it.each([
    'The server and the client are ready.',
    'The list of files is empty.',
    'Downloading the files is slow.',
    'The tests that use it are passing.',
    'Please let both you and them review the changes.',
    'The surgeon will implant the device.',
    'Explain how it works.',
    'How it works',
    'If it were possible, I would use it.',
    'There is one error and two warnings.',
    'Do the tests pass?',
    'Do the same for the settings page.',
    'The app crash report is missing.',
    'The client and the server run together.',
    'I saw Alex and them review the code.',
    'por favor  arregla el error en el texto!!!',
  ])('keeps %s', async (input) => {
    expect((await run(input)).improvedPrompt).toBe(input);
  });
});

describe('quoted examples belong to the author', () => {
  it.each(['fix', 'improve', 'detailed'] as const)('preserves complete examples in %s, including Shorter', async (mode) => {
    for (const example of [
      '"a orange  and the the error!!!"',
      '“basically fix the the bug. do not change it. in order to see it!!!”',
      '"the tests is failing. do not delete `temp`. then run it."',
      '"he said \\"its a bug\\".  the tests is failing!!!"',
      '"the issue  is here. ' + 'this is an example. '.repeat(30) + 'your a winner!!!"',
    ]) {
      const text = `show ${example} in the footer. fix teh form. keep the layout unchanged.`;
      const result = await rewritePrompt({ text, mode, provider, refinement: 'shorter' });
      expect(result.improvedPrompt.split(example)).toHaveLength(2);
      expect(result.improvedPrompt).toMatch(/fix the form/i);
      expect(result.improvedPrompt).not.toMatch(/\[\[PP_/);
    }
  });

  it('does not edit an article inside quotes or borrow a subject across a quote', () => {
    expect(fixGrammar('print “a orange”, then add a example', speller).text).toBe('print “a orange”, then add an example');
    expect(fixGrammar('the tests "for login" is the label', speller).fixes).toEqual([]);
  });

  it('keeps unfinished quoted text on one line and resumes editing on the next', async () => {
    const input = 'the label says "dont no wen  teh tests is failing\nplease fix teh button';
    expect((await run(input)).improvedPrompt).toContain('"dont no wen  teh tests is failing\nPlease fix the button.');
  });

  it('round-trips repeated messages, token-shaped text and CRLF', () => {
    const input = '[[PP_quote_1]] "hello  world"\r\n“hi” "hello  world" [[PP_quote0_1]]';
    const masked = shieldQuotations(input);
    expect(masked.restore(masked.text)).toBe(input);
  });
});

describe('sequence and conditions', () => {
  const chain = 'review the patch, then add tests and then run the build';
  it.each(['plain', 'markdown', 'xml'] as const)('formats ordered actions once in %s', async (format) => {
    const result = await run(chain, 'improve', format);
    expect(result.improvedPrompt).toContain('1. Review the patch.\n2. Add tests.\n3. Run the build.');
    expect(result.changes.join(' ')).toContain('Numbered');
    expect(result.warnings).toEqual([]);
    expect((await run(result.improvedPrompt, 'detailed', format)).improvedPrompt).toBe(result.improvedPrompt);
  });

  it('respects mode and leaves code intact', async () => {
    expect((await run(chain)).improvedPrompt).toBe('Review the patch, then add tests and then run the build.');
    const two = 'update src/app.ts then run `npm test`';
    expect((await run(two, 'improve')).improvedPrompt).toBe('Update src/app.ts then run `npm test`');
    expect((await run(two, 'detailed')).improvedPrompt).toBe('Steps:\n1. Update src/app.ts\n2. Run `npm test`');
  });

  it.each([
    'Validate the input. If it fails, do not save it. Otherwise, submit it.',
    'Run the tests. If they fail, stop. If not, deploy.',
    'Do not build then test then deploy.',
    "Check the form. Don't update the database. Then tell me what went wrong.",
    'Review the patch only if tests pass then publish the report.',
    'Check this and then explain why the server fails.',
    'Run the tests or stop then deploy the app.',
  ])('does not separate conditions or promote alternatives to steps in %s', async (text) => {
    expect((await run(text, 'improve')).improvedPrompt).toBe(text);
    expect((await run(text, 'detailed')).improvedPrompt).toBe(text);
  });
});

describe('writing feedback before rewriting', () => {
  const tips = (text: string) => checkPrompt(text).join(' ');
  it('points out a missing reference without guessing one', () => {
    expect(tips('please revise this paragraph')).not.toMatch(/refer to/);
    expect(tips('Update them before the meeting')).toContain('“them” refer to');
    expect(tips('Review these changes before the meeting')).not.toMatch(/refer to/);
    expect(tips('The tests are slow. Update them.')).not.toMatch(/refer to/);
  });
  it('flags long sentences, not long quoted messages or short paragraphs', () => {
    const draft = 'We need to review the page and find the issues and fix the labels and run the tests and then check the layout and make sure the text still fits when someone zooms in on a small phone';
    expect(tips(draft)).toContain(`${draft.split(' ').length} words`);
    expect(tips(`Display "${draft}" in the footer.`)).not.toMatch(/sentence contains/);
    expect(tips('Please review the buttons in the footer. '.repeat(7))).not.toMatch(/sentence contains/);
    expect(checkPrompt(draft).length).toBeLessThanOrEqual(MAX_TIPS);
  });
  it('suggests concise phrasing and avoids a spurious bug report', () => {
    expect(tips('The form fails due to the fact that a field is blank.')).toContain('“because”');
    expect(tips('Validate the input. If it fails, stop.')).not.toMatch(/not what happens/);
    expect(tips('Proofread the English grammar and check the sentence structure.')).toContain('passage');
  });
  it('ignores commands inside quotations and distinguishes files', () => {
    const prompt = 'Add the label “do not add tests. add tests. the app is broken!!!” to the form.';
    expect(tips(prompt)).toBe('');
    expect(reviewPrompt(prompt)?.task).toBe('feature');
    expect(tips('Check the spelling in a.ts. Check the spelling in b.ts.')).not.toMatch(/appears twice/);
  });
});
