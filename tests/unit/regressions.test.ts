import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectTask, reviewPrompt, stripBlankLabels } from '../../src/core/brief';
import { looksNotEnglish } from '../../src/core/language';
import { checkPrompt } from '../../src/core/promptCheck';
import { protect } from '../../src/core/protect';
import { rewritePrompt } from '../../src/core/rewrite';
import { shieldCodeLines } from '../../src/offline/codeLines';
import { contractionFor, isEnglish } from '../../src/offline/mechanics';
import { Speller } from '../../src/offline/speller';
import { classify } from '../../src/offline/structure';
import { TOOL_NAMES } from '../../src/offline/techWords';
import { OfflineProvider, parseWordList } from '../../src/providers/offline';

/**
 * Cases found by an adversarial test pass over the built-in engine on
 * 24 December 2026. Each one changed the meaning of a prompt, damaged
 * technical text or dropped something the author wrote. They are kept here so
 * none of them can come back.
 */

const words = parseWordList(readFileSync(join(__dirname, '..', '..', 'data', 'words-en.txt'), 'utf8'));
const provider = new OfflineProvider(() => words);
const speller = new Speller(words);
type Mode = 'fix' | 'improve' | 'detailed';
const run = async (text: string, mode: Mode = 'fix', refinement?: 'shorter') => rewritePrompt({ text, mode, provider, refinement });
const polish = async (text: string, mode: Mode = 'fix', refinement?: 'shorter') => (await run(text, mode, refinement)).improvedPrompt;

/** Processor time used by this test process, in milliseconds. */
const cpuMs = (): number => {
  const usage = process.cpuUsage();
  return (usage.user + usage.system) / 1000;
};

describe('a negation is never lost', () => {
  it.each([
    ['you musnt push to main', "You mustn't push to main."],
    ['it dosnt work', "It doesn't work."],
    ['it woudnt start', "It wouldn't start."],
    ['it coudnt connect', "It couldn't connect."],
    ['they arnt ready', "They aren't ready."],
    ['donot merge this', 'Do not merge this.'],
    ["it dosen't load", "It doesn't load."],
    ["it does'nt load", "It doesn't load."],
    ['we shoudnt retry', "We shouldn't retry."],
    ['it wasent saved', "It wasn't saved."],
    ['it hasent finished', "It hasn't finished."],
  ])('"%s" becomes "%s"', async (typed, fixed) => {
    expect(await polish(typed)).toBe(fixed);
  });

  it('leaves a contraction with a curly apostrophe exactly as typed', async () => {
    const text = 'The test doesn’t pass. You mustn’t push to main. It hadn’t run. They weren’t ready and it couldn’t start.';
    const outcome = await run(text);
    expect(outcome.improvedPrompt).toBe(text);
    expect(outcome.warnings).toEqual([]);
  });

  it('guesses a contraction only when one fits', () => {
    expect(contractionFor('musnt')).toBe("mustn't");
    expect(contractionFor('coudnt')).toBe("couldn't");
    expect(contractionFor('wernt')).toBe("weren't");
    expect(contractionFor('ddint')).toBe("didn't");
    // Not contractions at all.
    for (const word of ['paymnt', 'curent', 'diffrent', 'wnt', 'accont', 'importnt']) expect(contractionFor(word)).toBeUndefined();
  });

  it('never turns an unknown word ending in "nt" into a word without the "not"', async () => {
    for (const typed of ['musnt', 'mustnt', 'woudnt', 'coudnt', 'shoudnt', 'arnt', 'dosnt', 'dosent', 'didint', 'havnt', 'hasent', 'wasent', 'isint', 'wernt', 'neednt']) {
      const out = await polish(`you ${typed} do that`);
      expect(out, typed).toMatch(/n't|not/);
    }
  });
});

describe('names of tools and coined words are not "corrected"', () => {
  it.each([
    ['restart it with sudo', 'Restart it with sudo.'],
    [
      'add a denylist for the geocode endpoint and deduplicate the results before we rerank them',
      'Add a denylist for the geocode endpoint and deduplicate the results before we rerank them.',
    ],
    ['the eval harness is slow, make the evals run in parallel', 'The eval harness is slow, make the evals run in parallel.'],
    ['after offboarding we uncheck the box and unstage the file', 'After offboarding we uncheck the box and unstage the file.'],
    ['the blocklist and the datetime column need sharding', 'The blocklist and the datetime column need sharding.'],
    ['relogin after the requeue, then mmap the superset', 'Relogin after the requeue, then mmap the superset.'],
  ])('"%s"', async (typed, fixed) => {
    const outcome = await run(typed);
    expect(outcome.improvedPrompt).toBe(fixed);
    expect(outcome.changes.join(' ')).not.toMatch(/Corrected/);
  });

  it('has no correction for any tool name on the list, or for common coined words', () => {
    const coined =
      'denylist allowlist blocklist geocode deduplicate rerank relogin requeue offboarding uncheck unstage datetime superset readonly pubsub typecheck healthcheck lockfile sourcemap hotreload autoscaler configmap kubeconfig filepath classname keydown fullscreen prefetch precompute reindex resync unpin subquery multiselect autofocus overscroll backfill frontmatter sidecar hotkey'.split(
        ' ',
      );
    const changed = [...TOOL_NAMES, ...coined].filter((name) => /^[a-z]+$/.test(name)).map((name) => [name, speller.suggest(name)?.word]).filter(([, to]) => to);
    expect(changed).toEqual([]);
  });

  it('leaves an unknown word of four letters or fewer alone unless two letters are swapped', () => {
    // Not on any list: made up, or names the lists do not have.
    for (const name of ['zxcd', 'qmap', 'vlts', 'hstz', 'pkcx', 'sudx', 'evol', 'tyy', 'ssf']) {
      const to = speller.suggest(name)?.word;
      if (to) expect([name, to, to.length]).toEqual([name, to, name.length]);
    }
    expect(speller.suggest('thsi')?.word).toBe('this');
    expect(speller.suggest('wiht')?.word).toBe('with');
    expect(speller.suggest('bcak')?.word).toBe('back');
  });

  it('still corrects everyday typos, including ones that look like a word with an ending', () => {
    const typos: Array<[string, string]> = [
      ['funtion', 'function'], ['buton', 'button'], ['seperate', 'separate'], ['definately', 'definitely'], ['occured', 'occurred'],
      ['runing', 'running'], ['geting', 'getting'], ['stoped', 'stopped'], ['useing', 'using'], ['depoly', 'deploy'], ['retrun', 'return'],
      ['databse', 'database'], ['migraton', 'migration'], ['porblem', 'problem'], ['mising', 'missing'], ['becuase', 'because'],
      ['paramter', 'parameter'], ['lenght', 'length'], ['varaible', 'variable'], ['improt', 'import'], ['enviroment', 'environment'],
      ['dependancy', 'dependency'], ['compnent', 'component'], ['requst', 'request'], ['updaet', 'update'], ['serach', 'search'],
      ['pasword', 'password'], ['begining', 'beginning'], ['refered', 'referred'], ['writting', 'writing'], ['comming', 'coming'],
      ['diffrent', 'different'], ['arguement', 'argument'], ['succesful', 'successful'], ['adress', 'address'],
    ];
    const missed = typos.filter(([typo, want]) => speller.suggest(typo)?.word !== want);
    expect(missed).toEqual([]);
  });

  it('leaves a typo alone when two words fit about equally, and says why', () => {
    // "respone" is one slip from "respond" and from "response": guessing would put the wrong word in the prompt.
    expect(speller.suggest('respone')).toBeUndefined();
    expect(speller.explain('respone')).toMatchObject({ verdict: 'two-fit' });
    expect(speller.explain('respone').candidates.map((candidate) => candidate.word)).toEqual(['respond', 'response']);
    expect(speller.suggest('dosen')?.word).not.toBe('dozen');
    expect(speller.suggest('responsve')?.word).not.toBe('response');
  });

  it('explains each kind of decision', () => {
    expect(speller.explain('funtion')).toMatchObject({ verdict: 'corrected', correction: 'function' });
    expect(speller.explain('function')).toEqual({ word: 'function', candidates: [], verdict: 'known' });
    expect(speller.explain('sudo').verdict).toBe('known');
    expect(speller.explain('xqzvkw')).toEqual({ word: 'xqzvkw', candidates: [], verdict: 'nothing-close' });
    expect(speller.explain('zxcd').verdict).toMatch(/too-short|nothing-close/);
    expect(speller.explain('user_id').verdict).toBe('not-checked');
    expect(speller.explain('ab').verdict).toBe('not-checked');
    expect(speller.explain('resharding').verdict).toMatch(/coined|nothing-close|unlikely/);
    // What it explains is what it does.
    for (const word of ['funtion', 'buton', 'depoly', 'respone', 'handlr', 'databse', 'xqzvkw', 'stoped']) {
      expect(speller.explain(word).correction, word).toBe(speller.suggest(word)?.word);
    }
    const best = speller.explain('buton').candidates;
    expect(best[0].word).toBe('button');
    expect(best.length).toBeLessThanOrEqual(5);
    expect([...best].sort((a, b) => a.score - b.score)).toEqual(best);
  });

  it('a prompt full of typos is still read as English, and other languages are not', async () => {
    expect(await polish('i recieved an eror after runing the migraton, definately a porblem with the databse')).toBe(
      'I received an error after running the migration, definitely a problem with the database.',
    );
    for (const other of [
      'correggi il bug nel modulo di accesso per favore, non funziona più da ieri sera',
      'de knop werkt niet meer sinds gisteren, kun je dat even nakijken en oplossen',
      'giriş sayfasındaki düğme çalışmıyor, lütfen bunu düzeltir misin acaba',
      'tombol login tidak berfungsi sejak kemarin, tolong diperbaiki secepatnya ya',
      'przycisk logowania nie działa od wczoraj, proszę to naprawić jak najszybciej',
      'bhai login page pe button kaam nahi kar raha, isko theek kar do',
    ]) {
      expect(isEnglish(protect(other).text, speller), other).toBe(false);
      expect(await polish(other), other).toBe(other);
    }
  });
});

describe('headings the author wrote are kept', () => {
  it.each([
    'Expected result:\nThe form saves.\n\nWhat happens now:\nNothing.',
    'Do not change:\nthe Procfile',
    'Steps to reproduce:\n```\nnpm run build\n```',
    'Background:\nWe moved to the new API last week.\n\nTarget:\nUnder 200ms.',
  ])('%j', async (text) => {
    expect(stripBlankLabels(text)).toBe(text);
    const out = await polish(text);
    for (const label of text.match(/^[A-Z][A-Za-z ]+:$/gm) ?? []) expect(out).toContain(label);
  });

  it('still drops labels with nothing under them, and says so when nothing else is left', async () => {
    expect(await polish('Fix the form.\n\nExpected result: \nSteps to reproduce: \nHow to check:')).toBe('Fix the form.');
    await expect(run('Expected result:\nWhy:')).rejects.toThrow(/only empty labels/);
  });
});

describe('sentences are sorted by what they are', () => {
  it.each([
    ['The result is NaN.', true, 'context'],
    ['It crashes at the end of the file.', true, 'context'],
    ['No errors in the console.', true, 'context'],
    ["I click save and don't see the toast.", true, 'context'],
    ['The request is sent.', true, 'context'],
    ['I want to add caching so that it loads faster.', true, 'request'],
    ['Just explain what this function does.', true, 'request'],
    ['No new dependencies.', true, 'constraint'],
    ['No console logs.', true, 'constraint'],
    ["Fix the bug and don't change the api.", false, 'constraint'],
    ['The result should be sorted by date.', true, 'expected'],
  ] as const)('"%s" is %s', (sentence, seenRequest, role) => {
    expect(classify(sentence, seenRequest)).toBe(role);
  });

  it('a symptom is never listed as an acceptance criterion or a constraint', async () => {
    const one = await polish('calcTotal returns the wrong value. The result is NaN. Fix it.', 'detailed');
    expect(one).not.toContain('Acceptance criteria');
    expect(one).toContain('Context:\ncalcTotal returns the wrong value. The result is NaN.');
    const two = await polish('The page is blank on safari. No errors in the console. Fix it.', 'improve');
    expect(two).not.toContain('Constraints');
    const three = await polish("Fix the save button. I click save and don't see the toast. The request is sent.", 'improve');
    expect(three).toBe("Fix the save button.\n\nContext:\nI click save and don't see the toast. The request is sent.");
  });

  it('a sentence that ends with "etc." ends there', async () => {
    expect(await polish('Update deps, docs, etc. Do not touch the lockfile. Run the tests.', 'detailed')).toBe(
      'Goal:\nUpdate deps, docs, etc.\n\nSteps:\n1. Run the tests.\n\nConstraints:\n- Do not touch the lockfile.',
    );
  });

  it('the real request becomes the goal', async () => {
    const out = await polish("Please don't refactor anything. Just explain what this function does. I am new to rust. Keep it short.", 'improve');
    expect(out).toContain('Goal:\nJust explain what this function does.');
    expect(out).toContain("Constraints:\n- Please don't refactor anything.");
  });

  it.each([
    ['The pager is broken. Next page button does nothing. Fix it.', 'Next page button does nothing.'],
    ['The cleanup is wrong. Finally block never runs. Fix it.', 'Finally block never runs.'],
    ['Billing is broken. Plus plan users lose data. Fix it.', 'Plus plan users lose data.'],
    ['The build is red. Next 14 broke the layout. Fix it.', 'Next 14 broke the layout.'],
  ])('"%s" keeps its first word', async (text, sentence) => {
    expect(await polish(text, 'improve')).toContain(sentence);
    expect(await polish(text, 'detailed')).toContain(sentence);
  });
});

describe('the plain layout is stable', () => {
  it.each([
    "The page is slow. Fix it. Don't change the api.",
    'teh login buton dosnt work in src/auth/login.ts. fix it. dont change the api. it should open the dashboard.',
    'Add a dark mode toggle. Currently the settings page has no theme option. Keep the existing colors. The toggle should remember the choice.',
  ])('polishing the result of %j again changes nothing', async (text) => {
    for (const mode of ['improve', 'detailed'] as const) {
      const once = await polish(text, mode);
      expect(await polish(once, mode)).toBe(once);
      expect(await polish(once, 'improve')).toBe(once);
    }
  });

  it('a prompt the author already wrote under labels is left in their order', async () => {
    const text = "Context:\nThe page is slow.\n\nGoal:\nFix it.\n\nConstraints:\n- Don't change the api.";
    expect(await polish(text, 'improve')).toBe(text);
    expect(await polish(text, 'detailed')).toBe(text);
  });
});

describe('code typed without backticks', () => {
  it.each([
    ['git add . and commit', 'git add . and commit.'],
    ['run npm i again', 'Run npm i again.'],
    ['for (const u of users) total += u.age', 'for (const u of users) total += u.age'],
    ['for i in range n, set u = 1', 'for i in range n, set u = 1'],
    ['users:\n  - name: bob\n    role: admin', 'users:\n  - name: bob\n    role: admin'],
    ['the IM service is down', 'The IM service is down.'],
    ['compile the wat file to wasm', 'Compile the wat file to wasm.'],
    ['wat is going on with the build', 'What is going on with the build?'],
    ['COPY . .\nRUN npm ci', 'COPY . .\nRUN npm ci'],
    ['SELECT id, name FROM users\nWHERE active = 1', 'SELECT id, name FROM users\nWHERE active = 1'],
    ['| id | name |\n| 1 | bob |', '| id | name |\n| 1 | bob |'],
  ])('%j', async (typed, fixed) => {
    expect(await polish(typed)).toBe(fixed);
  });

  it('keeps a pasted snippet in one piece in every mode', async () => {
    const code = 'const a = getUser()\nconst b = a.name\nreturn b';
    for (const mode of ['fix', 'improve', 'detailed'] as const) {
      const out = await polish(`this fails:\n${code}\nwhy`, mode);
      expect(out, mode).toContain(code);
    }
    const commands = 'npm install\nnpm run build\nnpm test';
    for (const mode of ['fix', 'improve', 'detailed'] as const) {
      const out = await polish(`run these:\n${commands}\nthen tell me what fails`, mode);
      expect(out, mode).toContain(commands);
      expect(out, mode).not.toMatch(/Npm/);
    }
  });

  it('says how many lines were left as typed', async () => {
    const outcome = await run('run these:\nnpm install\nnpm test\nthen tell me what fails');
    expect(outcome.changes.join(' ')).toContain('Left 2 lines that look like code exactly as typed');
  });

  it.each([
    'return the list sorted by date',
    'import the csv into the users table',
    'for example, the header is too tall',
    'if this fails, try the other endpoint',
    'npm install fails on the build server',
    'git history is a mess, please squash it',
    'make the tests pass',
    'class names should be camelCase',
  ])('an ordinary sentence is not taken for code: "%s"', (line) => {
    expect(shieldCodeLines(protect(line).text).lines).toBe(0);
  });

  it('puts every line back exactly, with its tokens and line endings', () => {
    const text = 'see this:\r\n  const a = [[PP_abcd_1]];\r\n  return a;\r\nthanks';
    const shield = shieldCodeLines(text);
    expect(shield.lines).toBe(2);
    expect(shield.text).not.toContain('const a');
    expect(shield.text).toContain('\r\n');
    expect(shield.restore(shield.text)).toBe(text);
    // A token of the same shape that was already in the text is not confused with a set-aside line.
    const clash = shieldCodeLines('x = 1\n[[PP_code_1]] stays');
    expect(clash.restore(clash.text)).toBe('x = 1\n[[PP_code_1]] stays');
  });

  it('text after a fence that never closes is left alone', async () => {
    const text = 'this function is wrong\n```ts\nfunction teh() {\n  retrun 1\n}\nand more text with teh typo';
    expect(await polish(text)).toBe('This function is wrong.\n```ts\nfunction teh() {\n  retrun 1\n}\nand more text with teh typo');
    expect(checkPrompt(text)[0]).toMatch(/never closed/);
  });

  it('three backticks in the middle of a line do not start a block', () => {
    const literals = [...protect('use ``` to open a block and teh rest is prose\nmore prose').literals.values()];
    expect(literals.join('')).not.toContain('more prose');
  });
});

describe('wrong-word rules keep off correct text', () => {
  it.each([
    'The column and its not null constraint must stay.',
    'Keep its just in time compiler.',
    'Style your not found page like the home page.',
    'Their not found handler is fine.',
    'Cast the id to int, not to long.',
    'Load more older messages on scroll.',
    'We need more faster workers.',
    'Add a column to the feedbacks table.',
    'The total is right in the list but wrong in details.',
    'The rule should except the generated folder.',
    'The dose not shown when dose is due.',
    'The label says “its the end” for now.',
    'Run a A/B test on checkout.',
    'Wrap the logo in a a tag.',
    'Plan A a lot faster.',
  ])('"%s" is unchanged', async (text) => {
    expect(await polish(text)).toBe(text);
  });

  it.each([
    ['its not working', "It's not working."],
    ['your not allowed to push', "You're not allowed to push."],
    ['it is not to hard', 'It is not too hard.'],
    ['make it more faster on mobile', 'Make it faster on mobile.'],
    ['explain it in details', 'Explain it in detail.'],
    ['it dose not work', 'It does not work.'],
    ['how dose this work', 'How does this work?'],
    ['the gap is wrong, its to big', "The gap is wrong, it's too big."],
    ['fix the the header on mobile', 'Fix the header on mobile.'],
  ])('"%s" is still fixed to "%s"', async (typed, fixed) => {
    expect(await polish(typed)).toBe(fixed);
  });
});

describe('quoted text and text about a spelling', () => {
  it('nothing inside double quotes is changed, straight or curly', async () => {
    expect(await polish('the toast says "pls wait, ur file is uploading" and i want it gone')).toBe(
      'The toast says "pls wait, ur file is uploading" and I want it gone.',
    );
    expect(await polish('the button says “clik here to recieve” and thats wrong')).toBe('The button says “clik here to recieve” and that\'s wrong.');
  });

  it('a typo that the sentence is about stays', async () => {
    expect(await polish('rename recieve to receive in api.ts')).toBe('Rename recieve to receive in api.ts');
    expect(await polish('there is a typo: teh should be the')).toContain('teh should be the');
    // With no such cue the same typo is fixed.
    expect(await polish('we recieve the event late')).toBe('We receive the event late.');
  });
});

describe('literal punctuation', () => {
  it.each([
    ['split the line on , and trim', 'Split the line on , and trim.'],
    ['the csv header is id,name,email', 'The csv header is id,name,email.'],
    ['the keys are a,b,c', 'The keys are a,b,c.'],
    ['however,the build fails', 'However, the build fails.'],
    ['the build fails , the tests pass', 'The build fails, the tests pass.'],
    ['where is the config loaded', 'Where is the config loaded?'],
  ])('"%s" becomes "%s"', async (typed, fixed) => {
    expect(await polish(typed)).toBe(fixed);
  });
});

describe('the Shorter refinement removes only filler', () => {
  it.each([
    ['do you know why the build fails', 'Do you know why the build fails?'],
    ['hey cursor position jumps when i type', 'Hey cursor position jumps when I type.'],
    ['hello world example does not compile', 'Hello world example does not compile.'],
    ['hi there is a typo in the header', 'Hi there is a typo in the header.'],
    ['the sort of the table is broken', 'The sort of the table is broken.'],
    ['npm ci hangs, basically every time', 'npm ci hangs, every time.'],
    ['hey, fix the header', 'Fix the header.'],
    ['hey claude fix the header', 'Fix the header.'],
    ['basically the header is broken', 'The header is broken.'],
    ['it kind of works, you know, but slowly', 'It works, but slowly.'],
  ])('"%s" becomes "%s"', async (typed, fixed) => {
    expect(await polish(typed, 'fix', 'shorter')).toBe(fixed);
  });
});

describe('checklist and tips on realistic prompts', () => {
  it.each([
    ['add error handling to the upload function', 'feature'],
    ['create a new error page for 404 and 500', 'feature'],
    ['the bug tracker integration needs a new field', 'feature'],
    ['add a button to switch to dark mode', 'feature'],
    ['add a test user to the seed script', 'feature'],
    ['implement the feedback from the code review', 'feature'],
    ['fix login redirect loop after password reset', 'bug'],
    ['review this function for security problems', 'review'],
    ['migrate the app from webpack to vite', 'migration'],
    ['write unit tests for the parser', 'test'],
  ])('"%s" is a %s', (prompt, task) => {
    expect(detectTask(prompt)).toBe(task);
  });

  it('gives a checklist to terse English, and none to another language', () => {
    expect(reviewPrompt('fix login redirect loop after password reset')?.task).toBe('bug');
    expect(looksNotEnglish('fix login redirect loop after password reset'.split(' '))).toBe(false);
    expect(reviewPrompt('bhai login page pe button kaam nahi kar raha, isko theek kar do')).toBeUndefined();
    expect(reviewPrompt('login fix kar do aur button add karo, phir check karo')).toBeUndefined();
  });

  it('has no false tip for ordinary words', () => {
    const tips = (text: string) => checkPrompt(text).join(' ');
    expect(tips('add error handling to the upload function')).not.toMatch(/says something is wrong/);
    expect(tips('fill in the form with test data and submit it')).not.toMatch(/blank/);
    expect(tips('TODO: fix the parser in src/parse.ts')).not.toMatch(/blank/);
    expect(tips('make email NOT NULL, use UNION ALL instead of UNION, and ANY instead of IN')).not.toMatch(/capitals/);
    expect(tips('This is IMPORTANT. You MUST NEVER touch src/api.ts!!!')).toMatch(/capitals/);
  });
});

describe('speed on long input', () => {
  it('one very long line with a full stop near the end', async () => {
    const start = cpuMs();
    await run(`${'word '.repeat(11_000)}. end`);
    expect(cpuMs() - start).toBeLessThan(3_000);
  }, 60_000);

  it('thousands of tildes in the middle of lines', async () => {
    const start = cpuMs();
    await run(`${'a ~~~ b\n'.repeat(5_000)}\`\`\``);
    expect(cpuMs() - start).toBeLessThan(3_000);
  }, 60_000);
});
