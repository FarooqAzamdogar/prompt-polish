import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORPUS } from '../../evals/corpus';
import { protect, restore, validateTokens } from '../../src/core/protect';
import { rewritePrompt } from '../../src/core/rewrite';
import { polishOffline } from '../../src/offline/engine';
import { englishShare, fixMechanics } from '../../src/offline/mechanics';
import { letterDifference, MAX_DEEP_COST, MAX_LETTER_DIFFERENCE, Speller, typoCost } from '../../src/offline/speller';
import { alreadyStructured, classify, layoutDetailed, layoutImprove, splitSentences } from '../../src/offline/structure';
import { OFFLINE_LABEL, OfflineProvider, parseWordList } from '../../src/providers/offline';

const words = parseWordList(readFileSync(join(process.cwd(), 'data', 'words-en.txt'), 'utf8'));
const speller = new Speller(words);
const provider = new OfflineProvider(() => words);

/** Runs the engine the way the extension does: protect, rewrite, validate, restore. */
function polish(text: string, mode: 'fix' | 'improve' | 'detailed' = 'fix', refinement?: 'shorter' | 'detail' | 'plainer'): string {
  const protection = protect(text, () => 0);
  const result = polishOffline(protection.text, mode, speller, refinement);
  expect(validateTokens(result.improvedPrompt, protection)).toEqual([]);
  return restore(result.improvedPrompt, protection);
}

describe('the bundled word list', () => {
  it('is large and starts with the most common words', () => {
    expect(words.length).toBeGreaterThan(80_000);
    expect(words.slice(0, 3)).toEqual(['the', 'of', 'and']);
  });
});

describe('typoCost', () => {
  it('is zero for the same word', () => {
    expect(typoCost('button', 'button')).toBe(0);
  });

  it('makes common slips cheaper than a full edit', () => {
    expect(typoCost('teh', 'the')).toBeLessThan(1); // swapped neighbours
    expect(typoCost('buton', 'button')).toBeLessThan(1); // missing doubled letter
    expect(typoCost('untill', 'until')).toBeLessThan(1); // extra doubled letter
    expect(typoCost('fucntion', 'function')).toBeLessThan(1);
    expect(typoCost('tesr', 'test')).toBeLessThan(1); // neighbouring key
  });

  it('charges more for an unlikely replacement and for a wrong first letter', () => {
    expect(typoCost('tezt', 'text')).toBeLessThan(typoCost('tept', 'text'));
    expect(typoCost('cunction', 'function')).toBeGreaterThan(typoCost('funcsion', 'function'));
  });
});

describe('the shortcut in the two-edit search', () => {
  /** The straightforward version of typoCost, kept here to check the tuned one against. */
  function referenceCost(a: string, b: string): number {
    const rows = a.length + 1;
    const cols = b.length + 1;
    const d: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
    const gap = (s: string, i: number): number => (s[i] === s[i - 1] || s[i] === s[i + 1] ? 0.6 : 1);
    // The cost of replacing one letter is taken from the real function on one-letter words,
    // so this reference does not need its own copy of the keyboard table.
    const substitution = (x: string, y: string): number => (x === y ? 0 : typoCost(`q${x}`, `q${y}`));
    for (let i = 1; i < rows; i++) d[i][0] = d[i - 1][0] + gap(a, i - 1);
    for (let j = 1; j < cols; j++) d[0][j] = d[0][j - 1] + gap(b, j - 1);
    for (let i = 1; i < rows; i++) {
      for (let j = 1; j < cols; j++) {
        let best = Math.min(d[i - 1][j] + gap(a, i - 1), d[i][j - 1] + gap(b, j - 1), d[i - 1][j - 1] + substitution(a[i - 1], b[j - 1]));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] && a[i - 1] !== a[i - 2]) best = Math.min(best, d[i - 2][j - 2] + 0.7);
        d[i][j] = best;
      }
    }
    return d[a.length][b.length] + (a[0] === b[0] ? 0 : 0.6);
  }

  let seed = 99;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const randomWord = (length: number): string => Array.from({ length }, () => letters[Math.floor(random() * 26)]).join('');
  /** A word a few slips away from another: a letter dropped, added, replaced or swapped. */
  function mutate(word: string, edits: number): string {
    let out = word;
    for (let n = 0; n < edits; n++) {
      const at = Math.floor(random() * (out.length + 1));
      const kind = Math.floor(random() * 4);
      if (kind === 0 && out.length > 2) out = out.slice(0, at) + out.slice(at + 1);
      else if (kind === 1) out = out.slice(0, at) + letters[Math.floor(random() * 26)] + out.slice(at);
      else if (kind === 2 && at < out.length) out = out.slice(0, at) + letters[Math.floor(random() * 26)] + out.slice(at + 1);
      else if (at + 1 < out.length) out = out.slice(0, at) + out[at + 1] + out[at] + out.slice(at + 2);
    }
    return out;
  }

  it('counts letters added or removed, ignoring order', () => {
    expect(letterDifference('listen', 'silent')).toBe(0);
    expect(letterDifference('button', 'buton')).toBe(1);
    expect(letterDifference('cat', 'dog')).toBe(6);
    expect(letterDifference('', 'abc')).toBe(3);
    expect(letterDifference("user's", 'users')).toBe(0); // a character that is not a letter is ignored
  });

  it('gives the same cost as the straightforward version, on 3,000 pairs', { timeout: 60_000 }, () => {
    for (let n = 0; n < 3000; n++) {
      const a = randomWord(1 + Math.floor(random() * 14));
      const b = n % 2 === 0 ? mutate(a, 1 + Math.floor(random() * 3)) : randomWord(1 + Math.floor(random() * 14));
      if (!b) continue;
      expect(typoCost(a, b), `${a} / ${b}`).toBe(referenceCost(a, b));
    }
    // Longer than the scratch table starts out.
    const long = randomWord(60);
    const longTypo = mutate(long, 3);
    expect(typoCost(long, longTypo)).toBe(referenceCost(long, longTypo));
    // A short pair straight after a long one: nothing is left over in the table.
    expect(typoCost('teh', 'the')).toBe(referenceCost('teh', 'the'));
  });

  it('never skips a pair that is close enough: on 8,000 near pairs and on real typos against the word list', { timeout: 60_000 }, () => {
    let close = 0;
    for (let n = 0; n < 8_000; n++) {
      const a = randomWord(5 + Math.floor(random() * 8));
      const b = mutate(a, 1 + Math.floor(random() * 4));
      if (typoCost(a, b) <= MAX_DEEP_COST) {
        close++;
        expect(letterDifference(a, b), `${a} / ${b}`).toBeLessThanOrEqual(MAX_LETTER_DIFFERENCE);
      }
    }
    expect(close).toBeGreaterThan(2000); // the check above really ran

    // Real words against real typos: whatever is within reach by cost is within reach by letters.
    for (const typo of ['defintely', 'enviromnet', 'authentcaiton', 'recieveing', 'seperatly', 'occurence', 'neccesary', 'funtionality']) {
      for (const candidate of words) {
        if (candidate[0] !== typo[0] || Math.abs(candidate.length - typo.length) > 2) continue;
        if (typoCost(typo, candidate) <= MAX_DEEP_COST) expect(letterDifference(typo, candidate), `${typo} / ${candidate}`).toBeLessThanOrEqual(MAX_LETTER_DIFFERENCE);
      }
    }
  });
});

describe('Speller', () => {
  it('knows ordinary and technical words, ignoring case', () => {
    for (const word of ['button', 'Button', 'API', 'json', 'frontend', 'middleware', "user's", 'localhost']) {
      expect(speller.has(word)).toBe(true);
    }
    expect(speller.has('buton')).toBe(false);
  });

  const typos: Array<[string, string]> = [
    ['buton', 'button'],
    ['funtion', 'function'],
    ['fucntion', 'function'],
    ['suposed', 'supposed'],
    ['alwys', 'always'],
    ['becuase', 'because'],
    ['seperate', 'separate'],
    ['definately', 'definitely'],
    ['occured', 'occurred'],
    ['enviroment', 'environment'],
    ['lenght', 'length'],
    ['databse', 'database'],
    ['componet', 'component'],
    ['valdiation', 'validation'],
    ['reponse', 'response'],
    ['pasword', 'password'],
    ['authentcation', 'authentication'],
    ['improt', 'import'],
    ['conection', 'connection'],
    ['untill', 'until'],
    ['tommorow', 'tomorrow'],
    ['accross', 'across'],
    ['suports', 'supports'],
    ['dependancies', 'dependencies'],
    ['mesage', 'message'],
    ['histroy', 'history'],
  ];
  for (const [typed, expected] of typos) {
    it(`corrects ${typed} to ${expected}`, () => {
      expect(speller.suggest(typed)?.word).toBe(expected);
    });
  }

  it('suggests nothing for a correct word', () => {
    for (const word of ['form', 'from', 'their', 'there', 'config']) expect(speller.suggest(word)).toBeUndefined();
  });

  it('leaves a word alone rather than guess between close candidates', () => {
    expect(speller.suggest('wich')).toBeUndefined(); // which, with, wish
    expect(speller.suggest('masla')).toBeUndefined(); // Roman Urdu, not a typo of an English word
    expect(speller.suggest('dekho')).toBeUndefined();
  });

  it('does not judge very short or non-alphabetic words', () => {
    expect(speller.suggest('fo')).toBeUndefined();
    expect(speller.suggest('v2x9')).toBeUndefined();
  });

  it('answers quickly for a long unknown word', () => {
    const started = Date.now();
    speller.suggest('healthcheckendpoint');
    speller.suggest('internationalisationn');
    expect(Date.now() - started).toBeLessThan(1500);
  });
});

describe('fixMechanics', () => {
  it('corrects spelling, shorthand, capitals and the final full stop', () => {
    expect(polish('fix teh login buton pls, it doesnt work wen i click')).toBe("Fix the login button please, it doesn't work when I click.");
  });

  it('counts what it changed', () => {
    const result = fixMechanics('fix teh buton, i cant see it', speller);
    expect(result.spelling).toEqual([['buton', 'button']]);
    expect(result.expanded).toBe(3); // teh, i, cant
    expect(result.english).toBe(true);
  });

  it('never changes code, paths or identifiers', () => {
    const text = 'in src/componets/UserCard.tsx the getUsrName funtion returns undefined, also check utils/formater.ts';
    const fixed = polish(text);
    for (const literal of ['src/componets/UserCard.tsx', 'getUsrName', 'utils/formater.ts']) expect(fixed).toContain(literal);
    expect(fixed).toContain('function returns');
  });

  it('leaves a fenced code block exactly as written', () => {
    const code = '```js\nfunction total(items){\n  let sum  =  0\n  retrun sum\n}\n```';
    expect(polish(`this funtion is wrong\n${code}\ndont rename it`)).toBe(`This function is wrong.\n${code}\nDon't rename it.`);
  });

  it('keeps names with capitals inside them and all-capital words', () => {
    expect(polish('the OrdrTable and the APIX client are slow in the dashbord')).toBe('The OrdrTable and the APIX client are slow in the dashboard.');
  });

  it('keeps a capitalised name in the middle of a sentence', () => {
    expect(polish('ask Rahim or the Zentrix team about the deploy steps')).toBe('Ask Rahim or the Zentrix team about the deploy steps.');
  });

  it('keeps words joined to other technical text', () => {
    const fixed = polish('use the pre-comit hook and the buton-primary class with v2beta');
    expect(fixed).toContain('pre-comit');
    expect(fixed).toContain('buton-primary');
    expect(fixed).toContain('v2beta');
  });

  it('leaves a word typed the same unusual way twice, since it may be a real name', () => {
    expect(polish('the kelvar service is down, restart kelvar and check the logs please')).toContain('kelvar service');
  });

  it('still corrects an everyday word that was mistyped twice', () => {
    expect(polish('it fails becuase of the cache, and becuase of the old token')).toBe('It fails because of the cache, and because of the old token.');
  });

  it('adds the right plural ending', () => {
    expect(polish('the app crashs and the retrys never stop on this page')).toBe('The app crashes and the retries never stop on this page.');
  });

  it('keeps a repeated word that is correct', () => {
    expect(polish('when i click it it should reset the form')).toBe('When I click it it should reset the form.');
  });

  it('removes an accidentally doubled small word', () => {
    expect(polish('open the the settings page and go to to billing')).toBe('Open the settings page and go to billing.');
  });

  it('fixes spacing around punctuation', () => {
    expect(polish('fix the header , the footer and the sidebar,then test it   again')).toBe('Fix the header, the footer and the sidebar, then test it again.');
  });

  it('ends a question with a question mark', () => {
    expect(polish('can you check why the build is slow')).toBe('Can you check why the build is slow?');
    expect(polish('why is the page blank after login??')).toBe('Why is the page blank after login?');
  });

  it('does not put a full stop after a short label', () => {
    expect(polish('Context\nthe page is slow on mobile devices')).toBe('Context\nthe page is slow on mobile devices.');
  });

  it('does not capitalise a tool name or a name such as iOS', () => {
    expect(polish('npm install fails on the build server every time')).toMatch(/^npm install fails/);
    expect(polish('iOS users see a blank screen after login today')).toMatch(/^iOS users/);
  });

  it('does not start a new sentence after "e.g."', () => {
    expect(polish('add more colours, e.g. red and blue, to the theme picker')).toBe('Add more colours, e.g. red and blue, to the theme picker.');
  });

  it('leaves text that is already correct unchanged', () => {
    const text = 'Rename the `fetchUser` helper in src/api/users.ts to `loadUser` and update every call site. Do not change its behaviour.';
    const protection = protect(text, () => 0);
    const result = polishOffline(protection.text, 'fix', speller);
    expect(restore(result.improvedPrompt, protection)).toBe(text);
    expect(result.changes).toEqual([]);
  });

  it('keeps numbers, units and versions', () => {
    const fixed = polish('set the limit to 2.5MB and the timeout to 30s, react stays at 18.2.0 and uptime at 99.9%');
    for (const literal of ['2.5MB', '30s', '18.2.0', '99.9%']) expect(fixed).toContain(literal);
  });

  it('keeps every negation', () => {
    const fixed = polish('dont change the api and never log the token, also do not touch the tests');
    expect(fixed).toBe("Don't change the api and never log the token, also do not touch the tests.");
  });
});

describe('text that is not English', () => {
  const samples = [
    'bhai login page pe button kaam nahi kar raha, jab click karta hun to kuch nahi hota. isko theek kar do lekin css ko mat chherna',
    'nesesito q agregues validasion al formulario de registro, el email no se esta validando. no cambies el backend',
    'سرچ بار میں جب کچھ لکھتا ہوں تو رزلٹ نہیں آتے، اسکو ٹھیک کرو لیکن ڈیزائن مت بدلنا',
    'ajoute un bouton pour exporter le tableau en csv, il faut que ca marche aussi quand le tableau est filtré',
    'yar handleSubmit function me validateForm call nahi ho raha, form.tsx dekho aur batao masla kya hai',
  ];
  for (const text of samples) {
    it(`is left word for word: ${text.slice(0, 30)}…`, () => {
      expect(englishShare(text, speller)).toBeLessThan(0.6);
      for (const mode of ['fix', 'improve', 'detailed'] as const) expect(polish(text, mode)).toBe(text);
    });
  }

  it('says so in the change list', () => {
    const result = polishOffline('isko theek kar do lekin css ko mat chherna', 'improve', speller);
    expect(result.changes.join(' ')).toMatch(/only corrects English/);
  });
});

describe('sentence sorting', () => {
  it('splits on sentence ends but not after an abbreviation', () => {
    expect(splitSentences('Fix the login. It shows a blank page, e.g. After a refresh. Do not touch the css.')).toEqual([
      'Fix the login.',
      'It shows a blank page, e.g. After a refresh.',
      'Do not touch the css.',
    ]);
  });

  it('keeps a line that is only code attached to the sentence above', () => {
    const protection = protect('this is slow\n```sql\nSELECT 1;\n```\nmake it faster', () => 0);
    expect(splitSentences(protection.text)).toHaveLength(2);
  });

  const roles: Array<[string, boolean, string]> = [
    ['Fix the login button.', false, 'request'],
    ['Please add a spinner.', false, 'request'],
    ['I want pagination, 50 per page.', false, 'request'],
    ['Can you look at the build?', false, 'request'],
    ["Don't change the backend.", true, 'constraint'],
    ['Never log the token.', true, 'constraint'],
    ['Keep the current table styling as is.', true, 'constraint'],
    ['No new npm packages for any of this.', true, 'constraint'],
    ['The url must stay the same.', true, 'constraint'],
    ['It should show the dashboard after login.', true, 'expected'],
    ['The search box should still work.', true, 'expected'],
    ['Currently the page takes 8 seconds to load.', false, 'context'],
    ['When I click submit nothing happens.', false, 'context'],
    ['I tried clearing the cache.', true, 'context'],
    ['The dashboard is the main screen.', false, 'context'],
    // A plain statement about the program is an observation, also after a request.
    ['The dashboard is the main screen.', true, 'context'],
    ['Email and password fields.', true, 'request'],
  ];
  for (const [sentence, seenRequest, role] of roles) {
    it(`reads "${sentence}"${seenRequest ? ' after a request' : ''} as ${role}`, () => {
      expect(classify(sentence, seenRequest)).toBe(role);
    });
  }

  it('recognises a prompt the author already structured', () => {
    expect(alreadyStructured('Goal: tidy up\n- squash the commits\n- run the tests')).toBe(true);
    expect(alreadyStructured('First fix the email. Second update the footer. Third check the export.')).toBe(true);
    expect(alreadyStructured('Fix the login. It is broken.')).toBe(false);
  });

  it('lays an Improve prompt out with the goal first and the wording unchanged', () => {
    const layout = layoutImprove(
      "The dashboard is really slow. I want pagination, 50 per page. Add a loading spinner. Don't change the backend. The search box should still work.",
    );
    expect(layout.text).toBe(
      [
        'I want pagination, 50 per page.',
        'Context:\nThe dashboard is really slow.',
        'Requirements:\n- Add a loading spinner.',
        "Constraints:\n- Don't change the backend.",
        'Expected result:\n- The search box should still work.',
      ].join('\n\n'),
    );
    expect(layout.parts).toEqual(['goal', 'context', 'requirements', 'constraints', 'expected result']);
  });

  it('leaves a short prompt as plain sentences', () => {
    const text = 'Fix the login button. It is not working.';
    expect(layoutImprove(text)).toEqual({ text, parts: [] });
  });

  it('leaves a prompt with nothing to do in it alone', () => {
    const text = 'The page is slow. Currently it takes 8 seconds. There are 20000 orders.';
    expect(layoutImprove(text).parts).toEqual([]);
  });

  it('lays a Detailed prompt out with numbered steps and only stated acceptance criteria', () => {
    const layout = layoutDetailed('Add pagination to the orders table. Also add a spinner. Never change the backend. It should load in under a second.');
    expect(layout.text).toBe(
      [
        'Goal:\nAdd pagination to the orders table.',
        'Steps:\n1. Add a spinner.',
        'Constraints:\n- Never change the backend.',
        'Acceptance criteria:\n- [ ] It should load in under a second.',
      ].join('\n\n'),
    );
  });

  it('invents no acceptance criteria when the author stated none', () => {
    expect(layoutDetailed('Add a logout button. Put it in the navbar.').text).not.toContain('Acceptance criteria');
  });

  it('does not reorder a prompt whose tasks are counted off', () => {
    const text = 'First fix the email. Second update the footer year. Third make the export stream.';
    expect(layoutImprove(text).parts).toEqual([]);
    expect(layoutDetailed(text).parts).toEqual([]);
  });
});

describe('polishOffline', () => {
  it('only fixes mechanics in Fix only mode', () => {
    const text = "the dashboard is realy slow. i want pagination. add a spinner. dont change the backend";
    expect(polish(text, 'fix')).toBe("The dashboard is really slow. I want pagination. Add a spinner. Don't change the backend.");
  });

  it('groups the sentences in Improve mode and reports it', () => {
    const protection = protect("the dashboard is realy slow. i want pagination. add a spinner. dont change the backend", () => 0);
    const result = polishOffline(protection.text, 'improve', speller);
    expect(result.improvedPrompt).toBe("I want pagination.\n\nContext:\nThe dashboard is really slow.\n\nRequirements:\n- Add a spinner.\n\nConstraints:\n- Don't change the backend.");
    expect(result.changes).toEqual([
      'Corrected 1 spelling: realy → really',
      'Wrote out 2 contractions and shorthand words',
      'Fixed capital letters, spacing and end punctuation',
      'Grouped your sentences under goal, context, requirements, constraints, without rewording them',
    ]);
  });

  it('adds no word of its own apart from the section labels', () => {
    const text = 'the dashboard is slow. i want pagination. add a spinner. dont change the backend. it should load fast';
    const out = polish(text, 'detailed');
    const labels = new Set(['goal', 'context', 'steps', 'constraints', 'acceptance', 'criteria', "don't"]);
    const original = new Set(text.toLowerCase().match(/[a-z']+/g));
    for (const word of out.toLowerCase().match(/[a-z']+/g) ?? []) {
      expect(original.has(word) || labels.has(word), word).toBe(true);
    }
  });

  it('removes filler when asked for a shorter version, and keeps hedges', () => {
    const out = polish('hey, basically the login is kind of slow, maybe add a cache if possible', 'improve', 'shorter');
    expect(out).toBe('The login is slow, maybe add a cache if possible.');
  });

  it('uses the detailed layout when asked for more detail', () => {
    const out = polish('add pagination to the table. also add a spinner. never change the backend', 'improve', 'detail');
    expect(out).toMatch(/^Goal:\n/);
    expect(out).toContain('Steps:\n1. Add a spinner.');
  });

  it('lists at most five changes', () => {
    const result = polishOffline('basicaly teh page is slow. i want speed. add a cache. dont break it', 'improve', speller, 'shorter');
    expect(result.changes.length).toBeLessThanOrEqual(5);
  });
});

describe('OfflineProvider', () => {
  it('describes itself as sending nothing', () => {
    expect(provider.id).toBe('offline');
    expect(provider.local).toBe(true);
    expect(provider.label).toBe(OFFLINE_LABEL);
  });

  it('loads the word list only when first used, and only once', async () => {
    let loads = 0;
    const lazy = new OfflineProvider(() => {
      loads++;
      return words;
    });
    expect(loads).toBe(0);
    await rewritePrompt({ text: 'fix teh buton', mode: 'fix', provider: lazy });
    await rewritePrompt({ text: 'fix teh form', mode: 'fix', provider: lazy });
    expect(loads).toBe(1);
  });

  it('goes through the same pipeline as a model and is accepted', async () => {
    const outcome = await rewritePrompt({ text: 'fix teh login buton in `auth.ts`, dont touch the css', mode: 'fix', provider });
    expect(outcome.improvedPrompt).toBe("Fix the login button in `auth.ts`, don't touch the css.");
    expect(outcome.providerId).toBe('offline');
    expect(outcome.local).toBe(true);
    expect(outcome.usage).toBeUndefined();
    expect(outcome.changes[0]).toBe('Corrected 1 spelling: buton → button');
  });

  it('streams its result as one preview', async () => {
    const previews: string[] = [];
    await rewritePrompt({ text: 'fix teh buton', mode: 'fix', provider, onPreview: (text) => previews.push(text) });
    expect(previews).toEqual(['Fix the button']);
  });

  it('reports a clear error when the word list cannot be read', async () => {
    const broken = new OfflineProvider(() => {
      throw new Error('ENOENT: words-en.txt');
    });
    await expect(rewritePrompt({ text: 'fix it', mode: 'fix', provider: broken })).rejects.toMatchObject({ kind: 'provider' });
  });

  it('needs no network: it works with fetch removed', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error('network used');
    });
    try {
      const outcome = await rewritePrompt({ text: 'add a logout buton to the navbar', mode: 'improve', provider });
      expect(outcome.improvedPrompt).toBe('Add a logout button to the navbar.');
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('the built-in engine on the 30-case corpus', () => {
  for (const testCase of CORPUS) {
    it(`${testCase.id}: is accepted, keeps every literal and stays in proportion`, async () => {
      const outcome = await rewritePrompt({ text: testCase.text, mode: testCase.mode, provider, random: () => 0 });
      for (const literal of testCase.mustContain) expect(outcome.improvedPrompt).toContain(literal);
      expect(outcome.improvedPrompt.length / testCase.text.length).toBeLessThanOrEqual(testCase.maxRatio);
      // It moves and corrects words but never writes new sentences.
      expect(outcome.warnings.filter((warning) => warning.startsWith('The rewrite may say something you did not'))).toEqual([]);
      expect(outcome.warnings.filter((warning) => warning.startsWith('A "not"'))).toEqual([]);
    });
  }
});
