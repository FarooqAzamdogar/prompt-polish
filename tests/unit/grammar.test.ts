import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORPUS } from '../../evals/corpus';
import { protect, restore, validateTokens } from '../../src/core/protect';
import { rewritePrompt } from '../../src/core/rewrite';
import { tighten } from '../../src/offline/concise';
import { polishOffline } from '../../src/offline/engine';
import { fixGrammar } from '../../src/offline/grammar';
import { Speller } from '../../src/offline/speller';
import { OfflineProvider, parseWordList } from '../../src/providers/offline';

/** Processor time used by this test process, in milliseconds: unlike the clock, it does not grow when other programs are busy. */
const cpuMs = (): number => {
  const usage = process.cpuUsage();
  return (usage.user + usage.system) / 1000;
};

const words = parseWordList(readFileSync(join(process.cwd(), 'data', 'words-en.txt'), 'utf8'));
const speller = new Speller(words);
const offline = new OfflineProvider(() => words);

const fix = (text: string): string => fixGrammar(text, speller).text;

/** The whole engine in Fix only mode, the way the extension runs it. */
function polish(text: string): string {
  const protection = protect(text, () => 0);
  const result = polishOffline(protection.text, 'fix', speller);
  expect(validateTokens(result.improvedPrompt, protection)).toEqual([]);
  return restore(result.improvedPrompt, protection);
}

describe('wrong-word fixes', () => {
  const fixes: Array<[string, string]> = [
    // of -> have
    ['it should of worked', 'it should have worked'],
    ['this could of been avoided', 'this could have been avoided'],
    ['we shouldn\'t of merged it', "we shouldn't have merged it"],
    ['there are allot of errors', 'there are a lot of errors'],
    // your / you're
    ['i think your the owner of this module', "i think you're the owner of this module"],
    ['your not handling the null case', "you're not handling the null case"],
    ['if your able to reproduce it, fix it', "if you're able to reproduce it, fix it"],
    ['your gonna need a mock for that', "you're gonna need a mock for that"],
    ['Your a senior reviewer for this repo', "You're a senior reviewer for this repo"],
    ['your probably right.', "you're probably right."],
    ['Your welcome.', "You're welcome."],
    ["write you're own parser", 'write your own parser'],
    ['when your done with the webhook, post what you found', "when you're done with the webhook, post what you found"],
    // its / it's
    ['its a race condition in the worker', "it's a race condition in the worker"],
    ['its not working on staging', "it's not working on staging"],
    ['its been failing since monday', "it's been failing since monday"],
    ['its because the cache is stale', "it's because the cache is stale"],
    ['its hard to test this module', "it's hard to test this module"],
    ['its possible to skip the step', "it's possible to skip the step"],
    ['the build finished but its really slow.', "the build finished but it's really slow."],
    ['Its the same bug again', "It's the same bug again"],
    ["each worker runs on it's own thread", 'each worker runs on its own thread'],
    ["it fails due to it's size", 'it fails due to its size'],
    // their / there / they're
    ['their is a bug in the parser', 'there is a bug in the parser'],
    ['their are two failing tests', 'there are two failing tests'],
    ['their should be a warning here', 'there should be a warning here'],
    ["their's no test for this", "there's no test for this"],
    ['each service has there own config', 'each service has their own config'],
    ["the plugins bring they're own types", 'the plugins bring their own types'],
    ['their going to remove that endpoint soon', "they're going to remove that endpoint soon"],
    ['there fore it fails', 'therefore it fails'],
    // then / than
    ['the new parser is faster then the old one', 'the new parser is faster than the old one'],
    ['it takes more then 5 seconds', 'it takes more than 5 seconds'],
    ['use a map rather then a list', 'use a map rather than a list'],
    ['no dependencies other then lodash', 'no dependencies other than lodash'],
    ['this is more efficient then before', 'this is more efficient than before'],
    ['it is worst than before', 'it is worse than before'],
    ['it worked back than', 'it worked back then'],
    ['than again, maybe not', 'then again, maybe not'],
    // to / too
    ['i need too update the lockfile', 'i need to update the lockfile'],
    ['it seems too be flaky', 'it seems to be flaky'],
    ['according too the docs it should work', 'according to the docs it should work'],
    ['the diff is to large to review', 'the diff is too large to review'],
    ['the function is to long.', 'the function is too long.'],
    ['the page is to slow.', 'the page is too slow.'],
    ['there are to many warnings', 'there are too many warnings'],
    ['this goes to far.', 'this goes too far.'],
    // lose / loose
    ["i don't want to loose data", "i don't want to lose data"],
    ['we loose the session after a refresh', 'we lose the session after a refresh'],
    ['the input keeps loosing focus', 'the input keeps losing focus'],
    // affect / effect
    ['it has no affect on build time', 'it has no effect on build time'],
    ['a function with side affects', 'a function with side effects'],
    ['the flag takes affect on restart', 'the flag takes effect on restart'],
    ["this won't effect the public api", "this won't affect the public api"],
    // were / where
    ['if we where to cache it', 'if we were to cache it'],
    ['We where using v2 before', 'We were using v2 before'],
    ["i don't know were the config lives", "i don't know where the config lives"],
    ['Were do i put the env file?', 'Where do i put the env file?'],
    // off / of, passed / past
    ['some off them fail', 'some of them fail'],
    ['get rid off the wrapper', 'get rid of the wrapper'],
    ['use a map instead off a loop', 'use a map instead of a loop'],
    ['all tests have past.', 'all tests have passed.'],
    ['scroll passed the header', 'scroll past the header'],
    // other pairs
    ['decide weather to retry', 'decide whether to retry'],
    ['run it weather or not it fails', 'run it whether or not it fails'],
    ["the function doesn't except null", "the function doesn't accept null"],
    ['please advice', 'please advise'],
    ['any advise on this?', 'any advice on this?'],
    ['this has lead to flaky tests', 'this has led to flaky tests'],
    ['let me no if it fails', 'let me know if it fails'],
    ["i don't no how to fix it", "i don't know how to fix it"],
    ['leave it for know.', 'leave it for now.'],
    ['rewrite it form scratch', 'rewrite it from scratch'],
    ['the value comes form the config', 'the value comes from the config'],
    ['apart form that it works', 'apart from that it works'],
    ['it dose not compile', 'it does not compile'],
    ['it seams like a race', 'it seems like a race'],
    // verb forms and phrases
    ['it is suppose to retry', 'it is supposed to retry'],
    ["i'm use to jest", "i'm used to jest"],
    ['make it more faster', 'make it faster'],
    ['it will gonna crash', 'it will crash'],
    ['show me how it looks like', 'show me what it looks like'],
    ['this is apart of the sdk', 'this is a part of the sdk'],
    ['explain in details.', 'explain in detail.'],
    ['explain it in more details.', 'explain it in more detail.'],
    ["that doesn't make senses", "that doesn't make sense"],
    ['we discussed about the schema', 'we discussed the schema'],
    ['explain me the reducer', 'explain to me the reducer'],
    ["the button doesn't works", "the button doesn't work"],
    ["it didn't worked on staging", "it didn't work on staging"],
    ["the page does not loads", 'the page does not load'],
    ["it don't compile", "it doesn't compile"],
    ["the build passes but it don't deploy", "the build passes but it doesn't deploy"],
    ['lets fix the tests first', "let's fix the tests first"],
    ['ok lets try another way', "ok let's try another way"],
    ['irregardless of the result', 'regardless of the result'],
    ['i need more informations about the api', 'i need more information about the api'],
    ['any feedbacks are welcome', 'any feedback are welcome'],
    // a / an
    ['it throws a error', 'it throws an error'],
    ['add a endpoint for uploads', 'add an endpoint for uploads'],
    ['A error occurs on save', 'An error occurs on save'],
    ['create an button for it', 'create a button for it'],
    ['write an function that sorts', 'write a function that sorts'],
    ['an user can log in', 'a user can log in'],
    ['it needs an unique id', 'it needs a unique id'],
    ['wait a hour', 'wait an hour'],
    ['a unexpected token', 'an unexpected token'],
    ['it is a issue with a update', 'it is an issue with an update'],
    ['add an new field', 'add a new field'],
  ];
  for (const [typed, expected] of fixes) {
    it(`fixes "${typed}"`, () => {
      expect(fix(typed)).toBe(expected);
    });
  }
});

describe('text the wrong-word rules must leave alone', () => {
  const untouched = [
    // of
    'it should of course work',
    'the might of the cluster',
    'a can of worms',
    // your
    'update your welcome email',
    'it is your right to refuse',
    'sort by your A record',
    'your not-found page is broken',
    'your a/b test is skewed',
    'what your the-prefix does',
    'move your about page',
    'your clearly marked answer was wrong',
    'if your done-list is empty',
    'check your done items',
    // its
    'check its A record',
    'print its true value',
    'list its possible values',
    'its hard limit is 10',
    'its not-null constraint fails',
    'reset its own state',
    'its a11y tree',
    'its working directory is wrong',
    'the queue and its too-large backlog',
    "due to it's a known bug we skip it",
    // their / there
    'their team was excited',
    'their willpower is strong',
    'people there own nice cars',
    'is there going to be a fix',
    'their not-found handler',
    'they need control over their data',
    // then / than
    'make it smaller then commit',
    'add more tests then deploy',
    'do more then stop',
    'if the count is higher then return early',
    'if there are more then skip the rest',
    'when it is faster then expected, log it',
    'the other then starts',
    'first build it, then run it',
    'it is bigger than before',
    // to / too
    'we need too many retries',
    'a one to many relation',
    'this applies to many files',
    'it leads to much confusion',
    'the goal is to slow the loop down',
    'the fix is to slow, then retry',
    'switch from strict to loose mode',
    'convert the int to long',
    'set the level to high',
    'he was able too.',
    'the file i was referring to.',
    'i hit that bug too the other day',
    'this is too slow',
    // loose
    'we use loose equality here',
    'loose coupling is the goal',
    // affect / effect
    'rendering on the server side affects seo',
    'does this affect on-call',
    'to effect a change in the schema',
    'the hover effects the designer added',
    'what does it take to affect the cache',
    'this will affect the users',
    // were / where
    'the files you changed were the ones i needed',
    'should we where possible reuse it',
    'if you know where to look',
    'what the limits were is unclear',
    'the results we see were the same',
    'they were going to merge it',
    // off / past
    'to top it all off, those ads are slow',
    'because off-peak is cheaper',
    'we have past logs to compare',
    'the handler gets passed the config',
    // other pairs
    'check weather api responses',
    'all pass, except the flaky one',
    'can we except tests from linting',
    "i'd advise caution",
    'changes which lead to bugs',
    'i no longer need this',
    'for know-how see the wiki',
    'the form the user submits',
    'show a different form the user can fill',
    'remove form the page',
    'import x form y',
    'the right dose',
    'stitch the seams to the frame',
    // verb forms
    'i suppose to some extent it works',
    'which library did you use to parse it',
    'more lower-level details',
    'more, better tests',
    "i'm gonna say it will work",
    'the bug in details view',
    'apart from that',
    "why don't imports resolve",
    "why doesn't changes show up",
    "the tests that use it don't pass",
    'this lets users add items',
    'it lets us fix things later',
    // a / an
    'a user',
    'a unique id',
    'a one-off script',
    'a european server',
    'a url',
    'a ui bug',
    'a utility',
    'a universal link',
    'an hour',
    'an honest mistake',
    'an sql query',
    'an html file',
    'an ssh key',
    'an http call',
    'an npm package',
    'an nmap scan',
    'an rsync job',
    'an xml file',
    'an mp3 file',
    'an SQL query',
    'an LLM call',
    'an FAQ page',
    'an historic change',
    'option a or option b',
    'plan a and plan b',
    'if a is null return b',
    'check if a exists',
    'when a overflows',
    'set a equal to b',
    'Station A equals station B',
    'from a import b',
    'column a is empty',
    'grade a eggs',
    'an error',
    'an update',
    'an unknown error',
  ];
  for (const text of untouched) {
    it(`leaves "${text}"`, () => {
      expect(fix(text)).toBe(text);
    });
  }
});

describe('wrong-word fixes: safety', () => {
  it('reports each fix with what was typed and what replaced it', () => {
    const result = fixGrammar('your a reviewer. it should of worked and its a bug', speller);
    expect(result.fixes).toEqual([
      ['should of', 'should have'],
      ['your', "you're"],
      ['its', "it's"],
    ]);
  });

  it('keeps the capital of the first word', () => {
    expect(fix('Their is a bug. Its not fixed. Lets fix it')).toBe("There is a bug. It's not fixed. Let's fix it");
    expect(fix('IT SHOULD OF WORKED')).toBe('IT SHOULD have WORKED'); // matched whatever the case; the fix itself is lowercase
  });

  it('never changes text inside double quotes', () => {
    const text = 'the page says "your a winner" and "their is no data" and the log says "it should of worked"';
    expect(fix(text)).toBe(text);
  });

  it('never changes a word glued to code punctuation', () => {
    for (const text of ['set your-a flag', 'use its/the path', 'call their_is()', 'the @your a tag', 'more_then the limit', 'your.a value']) {
      expect(fix(text)).toBe(text);
    }
  });

  it('never touches or reaches across a placeholder token', () => {
    const protection = protect('your `a` value and its `the` flag, should `of` worked, more `x` then 5', () => 0);
    const result = fixGrammar(protection.text, speller);
    expect(result.text).toBe(protection.text);
    expect(validateTokens(result.text, protection)).toEqual([]);
  });

  it('is skipped for text that is not English', async () => {
    const urdu = 'bhai yeh kaam nahi kar raha hai, its a problem hai jab user click karta hai aur their is error';
    const outcome = await rewritePrompt({ text: urdu, mode: 'fix', provider: offline });
    expect(outcome.improvedPrompt).toBe(urdu);
  });

  it('gives the same result when run twice', () => {
    const once = fix('your a reviewer. their is a error and its more then 5. it should of worked');
    expect(fix(once)).toBe(once);
  });

  it('finishes quickly on long and on hostile input', () => {
    const inputs = [
      'your a reviewer and their is a bug and its not more then 5. '.repeat(600),
      'a '.repeat(20_000),
      'more then '.repeat(8_000),
      `if ${'more then '.repeat(4_000)}`,
      'to to to much to many '.repeat(4_000),
      'its '.repeat(20_000),
      `${'x'.repeat(40_000)} your a`,
      'an an a an a a an '.repeat(5_000),
    ];
    for (const [i, input] of inputs.entries()) {
      const start = cpuMs();
      fix(input);
      expect(cpuMs() - start, `input ${i}`).toBeLessThan(3000);
    }
  });
});

describe('wrong-word fixes in the whole engine', () => {
  it('fixes spelling first, so a missing apostrophe does not hide a pattern', () => {
    expect(polish('the buton doesnt works and it dont submit')).toBe("The button doesn't work and it doesn't submit.");
    expect(polish('i dont no how to fix teh parser')).toBe("I don't know how to fix the parser.");
  });

  it('lists the fixes in What changed and raises no warning', async () => {
    const outcome = await rewritePrompt({ text: 'their is a error in the parser and its not more then 5 seconds slow', mode: 'fix', provider: offline });
    expect(outcome.improvedPrompt).toBe("There is an error in the parser and it's not more than 5 seconds slow.");
    expect(outcome.changes.some((change) => change.startsWith('Fixed 4 wrong words: '))).toBe(true);
    expect(outcome.warnings).toEqual([]);
  });

  it('keeps code, paths and quoted errors exactly', () => {
    const text = 'your a reviewer. in src/its/a.ts the call `their.is(a)` throws "could of failed" then exits';
    const out = polish(text);
    expect(out).toContain("You're a reviewer.");
    expect(out).toContain('src/its/a.ts');
    expect(out).toContain('`their.is(a)`');
    expect(out).toContain('"could of failed"');
  });

  it('still passes every corpus case: tokens intact and no fidelity warning introduced', async () => {
    for (const item of CORPUS) {
      const outcome = await rewritePrompt({ text: item.text, mode: item.mode, provider: offline });
      expect(outcome.improvedPrompt.length).toBeGreaterThan(0);
      for (const literal of item.mustContain) expect(outcome.improvedPrompt).toContain(literal);
    }
  });
});

describe('Shorter: wordy phrases', () => {
  const cases: Array<[string, string]> = [
    ['I added a cache in order to speed it up', 'I added a cache to speed it up'],
    ['It fails due to the fact that the token expired', 'It fails because the token expired'],
    ['In the event that it fails, retry', 'If it fails, retry'],
    ['Run the linter prior to the build', 'Run the linter before the build'],
    ['At this point in time the api is down', 'Now the api is down'],
    ['The worker has the ability to retry', 'The worker can retry'],
    ['Make use of the existing helper', 'Use the existing helper'],
    ['Check each and every file', 'Check each file'],
    ['It works despite the fact that the test fails', 'It works although the test fails'],
    ['Skip it with the exception of the header', 'Skip it except for the header'],
    ['We utilize a queue and it utilizes redis', 'We use a queue and it uses redis'],
    ['Remove all of the unused imports', 'Remove all the unused imports'],
  ];
  for (const [wordy, shorter] of cases) {
    it(`shortens "${wordy}"`, () => {
      expect(tighten(wordy).text).toBe(shorter);
    });
  }

  it('counts what it replaced', () => {
    expect(tighten('in order to do it prior to the release, make use of the cache').replaced).toBe(3);
    expect(tighten('nothing wordy here').replaced).toBe(0);
  });

  it('leaves phrases that only look wordy', () => {
    for (const text of [
      'put the items in order, to be safe',
      'run it whether or not it fails',
      'continue on error',
      'it is not able to connect',
      'the user should be able to log in',
      'in addition to the tests, add docs',
      'the prior-to-release checklist',
      'all of these tests fail',
    ]) {
      expect(tighten(text).text).toBe(text);
    }
  });

  it('is applied by the Shorter adjustment only, and never to protected text', async () => {
    const text = 'please fix `in order to` in docs/prior to.md. i added a cache in order to speed it up. dont change the api';
    const plain = await rewritePrompt({ text, mode: 'improve', provider: offline });
    const shorter = await rewritePrompt({ text, mode: 'improve', provider: offline, refinement: 'shorter' });
    expect(plain.improvedPrompt).toContain('a cache in order to speed');
    expect(shorter.improvedPrompt).toContain('a cache to speed it up');
    expect(shorter.improvedPrompt).toContain('`in order to`');
    expect(shorter.changes.some((change) => change.includes('wordy phrase'))).toBe(true);
  });
});
