import type Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { addedClauses, droppedWords, sameWord } from '../../src/core/coverage';
import { changeIndexes, countChanges, diffWords, revertChange } from '../../src/core/diff';
import { PolishError } from '../../src/core/errors';
import { checkFidelity } from '../../src/core/fidelity';
import { HISTORY_LIMIT, SessionHistory } from '../../src/core/history';
import { findRemovedLiterals, MAX_PROTECTED_TERMS, normalizeTerms, protect, restore, validateTokens } from '../../src/core/protect';
import { rewritePrompt } from '../../src/core/rewrite';
import type { Mode, Provider, ProviderRequest, RewriteOutcome } from '../../src/core/types';
import { customPrice, describeUsage, estimateCost, priceFor } from '../../src/core/usage';
import { AnthropicProvider } from '../../src/providers/anthropic';
import { LOCAL_PLACEHOLDER_KEY, localEndpoint } from '../../src/providers/local';
import { mapOpenAIError, OpenAIProvider } from '../../src/providers/openai';
import { selectProvider, type SelectionInputs } from '../../src/providers/select';
import { parseWebviewMessage } from '../../src/webview/protocol';

const fixed = () => 0; // nonce "aaaa"
const literalsOf = (text: string, terms: string[] = []) => [...protect(text, fixed, terms).literals.values()];

// ---------- 1. Literal protection gaps ----------

describe('protect: dotfiles, flag values, units and stack traces', () => {
  it('protects dotfiles', () => {
    expect(literalsOf('it cant find .env.staging or .gitignore, also .eslintrc.json')).toEqual(['.env.staging', '.gitignore', '.eslintrc.json']);
  });

  it('does not treat a full stop before a word as a dotfile', () => {
    expect(literalsOf('fix the page.then test it. also the end.Next one')).toEqual([]);
  });

  it('protects a flag together with its value', () => {
    expect(literalsOf('run with --mode=staging and --port=8080.')).toEqual(['--mode=staging', '--port=8080']);
  });

  it('still protects a bare flag', () => {
    expect(literalsOf('pass --no-cache, then retry')).toEqual(['--no-cache']);
  });

  it('protects numbers with units', () => {
    expect(literalsOf('limit 2.5MB, timeout 30s, under 200ms, uptime 99.9%, about 10k rows at 60fps')).toEqual([
      '2.5MB',
      '30s',
      '200ms',
      '99.9%',
      '10k',
      '60fps',
    ]);
  });

  it('leaves plain numbers and ordinals to the number check', () => {
    expect(literalsOf('show 50 per page, the 1st and 2nd items, 5 retries')).toEqual([]);
  });

  it('protects every line of a JavaScript stack trace', () => {
    const text =
      "it crashs, heres the trace\nTypeError: Cannot read properties of undefined (reading 'map')\n    at renderList (src/components/List.tsx:42:18)\n    at App (src/App.tsx:17:5)\npls fix";
    expect(literalsOf(text)).toEqual([
      "TypeError: Cannot read properties of undefined (reading 'map')",
      'at renderList (src/components/List.tsx:42:18)',
      'at App (src/App.tsx:17:5)',
    ]);
  });

  it('protects Python stack frames and the error line above them', () => {
    const text = 'fails like this\nValueError: bad input\n  File "app/main.py", line 12, in handle\nwhy';
    expect(literalsOf(text)).toEqual(['ValueError: bad input', 'File "app/main.py", line 12, in handle']);
  });

  it('does not lock a whole sentence that merely starts with an error name', () => {
    // No stack frame follows, so the prose stays editable; only the identifier is kept.
    expect(literalsOf('TypeError hapens wen i click the buton pls fix')).toEqual(['TypeError']);
  });

  it('does not treat the word "at" in prose as a stack frame', () => {
    expect(literalsOf('look at the header\nat the top of the page it is broken')).toEqual([]);
  });

  it('round-trips the new spans through validate and restore', () => {
    const text = 'run --mode=staging, cap 2.5MB, read .env.staging\nRangeError: too big\n    at grow (lib/buf.js:9:3)\nthx';
    const protection = protect(text, fixed);
    expect(validateTokens(protection.text, protection)).toEqual([]);
    expect(restore(protection.text, protection)).toBe(text);
  });
});

// ---------- 5. Protected terms ----------

describe('protected terms', () => {
  it('locks a user term exactly, including spaces', () => {
    expect(literalsOf('move the Acme Cloud logo next to the buton', ['Acme Cloud'])).toEqual(['Acme Cloud']);
  });

  it('matches whole words only and is case-sensitive', () => {
    expect(literalsOf('the corelib team likes Core and core', ['Core'])).toEqual(['Core']);
    expect(literalsOf('Corelib and hardCore are different', ['Core'])).toEqual(['hardCore']);
  });

  it('prefers the longest term', () => {
    expect(literalsOf('ship Acme Cloud Pro today', normalizeTerms(['Acme', 'Acme Cloud Pro', 'Acme Cloud']))).toEqual(['Acme Cloud Pro']);
  });

  it('keeps a term inside a code span part of the span', () => {
    expect(literalsOf('rename `Acme.init` pls', ['Acme'])).toEqual(['`Acme.init`']);
  });

  it('rejects a rewrite that drops a protected term', async () => {
    const provider: Provider = {
      id: 'anthropic',
      label: 'Fake',
      rewrite: () => Promise.resolve({ text: JSON.stringify({ improvedPrompt: 'Fix the dashboard.', changes: [] }), status: 'complete' }),
    };
    await expect(
      rewritePrompt({ text: 'fix the Zephyr dashbord', mode: 'fix', provider, protectedTerms: ['Zephyr'], random: fixed }),
    ).rejects.toMatchObject({ kind: 'invalid_output' });
  });

  it('sends the term to the model as a token and restores it', async () => {
    let user = '';
    const provider: Provider = {
      id: 'anthropic',
      label: 'Fake',
      rewrite: (request: ProviderRequest) => {
        user = request.user;
        const { roughPrompt } = JSON.parse(request.user) as { roughPrompt: string };
        return Promise.resolve({ text: JSON.stringify({ improvedPrompt: roughPrompt.replace('dashbord', 'dashboard'), changes: [] }), status: 'complete' });
      },
    };
    const outcome = await rewritePrompt({ text: 'fix the Zephyr dashbord', mode: 'fix', provider, protectedTerms: ['Zephyr'], random: fixed });
    expect(JSON.parse(user)).toMatchObject({ protectedLiterals: { '[[PP_aaaa_1]]': 'Zephyr' }, roughPrompt: 'fix the [[PP_aaaa_1]] dashbord' });
    expect(outcome.improvedPrompt).toBe('fix the Zephyr dashboard');
  });

  it('reports a term the user edited out of the result', () => {
    expect(findRemovedLiterals('ask Zephyr team', 'ask the team', ['Zephyr'])).toEqual(['Zephyr']);
    expect(findRemovedLiterals('ask Zephyr team', 'ask the Zephyr team', ['Zephyr'])).toEqual([]);
  });

  describe('normalizeTerms', () => {
    it('keeps clean strings, trimmed and unique, longest first', () => {
      expect(normalizeTerms([' Acme ', 'Acme', 'Acme Cloud', '', '   '])).toEqual(['Acme Cloud', 'Acme']);
    });

    it('drops anything that is not a usable string', () => {
      expect(normalizeTerms([1, null, {}, 'ok', 'two\nlines', 'x'.repeat(201)])).toEqual(['ok']);
      expect(normalizeTerms('Acme')).toEqual([]);
      expect(normalizeTerms(undefined)).toEqual([]);
    });

    it('caps the list', () => {
      const many = Array.from({ length: MAX_PROTECTED_TERMS + 50 }, (_, i) => `term${i}`);
      expect(normalizeTerms(many)).toHaveLength(MAX_PROTECTED_TERMS);
    });
  });
});

// ---------- 3. Added and dropped content ----------

describe('coverage', () => {
  it('treats corrected typos, inflections and abbreviations as the same word', () => {
    expect(sameWord('buton', 'button')).toBe(true);
    expect(sameWord('becuase', 'because')).toBe(true);
    expect(sameWord('agian', 'again')).toBe(true);
    expect(sameWord('crash', 'crashes')).toBe(true);
    expect(sameWord('deps', 'dependencies')).toBe(true);
    expect(sameWord('validacion', 'validación'.normalize('NFD').replace(/\p{M}/gu, ''))).toBe(true);
  });

  it('keeps different words apart', () => {
    expect(sameWord('context', 'contains')).toBe(false);
    expect(sameWord('button', 'bottom')).toBe(false);
    expect(sameWord('login', 'logout')).toBe(false);
  });

  it('finds content words the rewrite left out', () => {
    const original = 'bhai login page pe button kaam nahi kar raha, jab click karta hun to kuch nahi hota';
    const rewrite = 'Login page pe button par jab click karta hun to kuch nahi hota.';
    expect(droppedWords(original, rewrite)).toEqual(['kaam', 'raha']);
  });

  it('does not report fixed spelling or dropped filler as left out', () => {
    const original = 'ok so basicaly the dashbord is realy slow becuase we load all the orders at once';
    const rewrite = 'The dashboard is really slow because we load all the orders at once.';
    expect(droppedWords(original, rewrite)).toEqual([]);
  });

  it('finds a clause the rewrite added', () => {
    const original = 'the app crashs on startup after i updated deps, dont downgrade the packages';
    const rewrite = "The app crashes on startup after I updated the dependencies. Find and fix the cause of the crash, but don't downgrade the packages.";
    expect(addedClauses(original, rewrite)).toEqual(['Find and fix the cause of the crash']);
  });

  it('accepts a faithful rewrite', () => {
    const original = 'make the fetch in the client hit the new endpoint insted of the old one, keep the headers same';
    const rewrite = 'Make the fetch in the client hit the new endpoint instead of the old one. Keep the headers the same.';
    expect(addedClauses(original, rewrite)).toEqual([]);
    expect(droppedWords(original, rewrite)).toEqual([]);
  });

  it('does not flag open questions as added text', () => {
    const original = 'the modal and the sidebar both have a close button, when i click it it should reset the form';
    const rewrite =
      'When I click the close button, it should reset the form.\n\nOpen questions:\n- Which close button does this refer to, the modal one or the sidebar one\n- Does every form need resetting or only the visible one?';
    expect(addedClauses(original, rewrite)).toEqual([]);
  });

  it('skips the added-text check for prompts that are not in English', () => {
    const original = 'ajoute un bouton pour exporter le tableau en csv';
    const rewrite = "Ajoute un bouton permettant d'exporter le tableau. Faire en sorte que l'export fonctionne correctement partout.";
    expect(addedClauses(original, rewrite)).toEqual([]);
  });
});

describe('checkFidelity: coverage warnings', () => {
  function warningsFor(original: string, rewritten: string, mode: Mode = 'improve'): string[] {
    const protection = protect(original, fixed);
    return checkFidelity({ original, protectedOutput: rewritten, restoredOutput: restore(rewritten, protection), protection, mode });
  }

  it('warns when words were left out', () => {
    const warnings = warningsFor('login page pe button kaam nahi kar raha aur search bhi kharab', 'Login page pe button aur search bhi.');
    expect(warnings.some((warning) => warning.startsWith('Words from your prompt with no match in the rewrite: kaam, raha'))).toBe(true);
  });

  it('warns when the rewrite says something new', () => {
    const warnings = warningsFor(
      'the app crashs on startup after i updated deps',
      'The app crashes on startup after I updated the dependencies. Investigate the regression thoroughly, then publish a detailed postmortem.',
    );
    expect(warnings.some((warning) => warning.startsWith('The rewrite may say something you did not:'))).toBe(true);
  });

  it('stays quiet for a clean rewrite', () => {
    expect(warningsFor('fix teh login buton its not working', 'Fix the login button. It is not working.')).toEqual([]);
  });

  it('ignores protected literals when comparing words', () => {
    const original = 'rename getUsrName in src/componets/UserCard.tsx pls';
    const protection = protect(original, fixed);
    const rewritten = protection.text.replace('pls', 'please').replace('rename', 'Rename');
    expect(checkFidelity({ original, protectedOutput: rewritten, restoredOutput: restore(rewritten, protection), protection, mode: 'fix' })).toEqual([]);
  });
});

// ---------- 4. Undo one change ----------

describe('revertChange', () => {
  const before = 'fix teh login buton its not working';
  const after = 'Fix the login button. It is not working.';
  const diff = diffWords(before, after)!;

  it('numbers each run of changed text', () => {
    const segments = diffWords('a b c d', 'a X c Y')!;
    expect(changeIndexes(segments)).toEqual(segments.map((segment) => (segment.kind === 'same' ? -1 : segment.text.includes('b') || segment.text.includes('X') ? 0 : 1)));
    expect(countChanges(segments)).toBe(2);
    expect(countChanges(diffWords('same text', 'same text')!)).toBe(0);
  });

  it('puts the original wording back for one change and keeps the others', () => {
    const segments = diffWords('a b c d', 'a X c Y')!;
    expect(revertChange(segments, 0)).toBe('a b c Y');
    expect(revertChange(segments, 1)).toBe('a X c d');
  });

  it('reaches the original text when every change is undone in turn', () => {
    let text = after;
    for (let guard = 0; guard < 50; guard++) {
      const segments = diffWords(before, text)!;
      if (countChanges(segments) === 0) break;
      text = revertChange(segments, 0)!;
    }
    expect(text).toBe(before);
  });

  it('never loses unchanged text', () => {
    for (let index = 0; index < countChanges(diff); index++) {
      const reverted = revertChange(diff, index)!;
      expect(reverted).toContain('login');
      expect(reverted).toContain('not');
    }
  });

  it('returns undefined for an index that is not a change', () => {
    expect(revertChange(diff, -1)).toBeUndefined();
    expect(revertChange(diff, countChanges(diff))).toBeUndefined();
    expect(revertChange(diff, 0.5)).toBeUndefined();
    expect(revertChange(diff, Number.NaN)).toBeUndefined();
  });
});

// ---------- 6. Tokens and cost ----------

describe('usage', () => {
  const usage = { inputTokens: 1204, outputTokens: 310 };

  it('estimates cost from a price', () => {
    expect(estimateCost(usage, { inputPerMillion: 4, outputPerMillion: 20 })).toBeCloseTo(0.011016, 6);
  });

  it('has built-in prices for Anthropic models only', () => {
    expect(priceFor({ id: 'anthropic', model: 'claude-opus-5-5' })).toEqual({ inputPerMillion: 4, outputPerMillion: 20 });
    expect(priceFor({ id: 'anthropic', model: 'some-future-model' })).toBeUndefined();
    expect(priceFor({ id: 'openai', model: 'gpt-x' })).toBeUndefined();
    expect(priceFor({ id: 'vscode-lm' })).toBeUndefined();
  });

  it("prefers the user's own price, except for a local model", () => {
    const custom = { inputPerMillion: 1, outputPerMillion: 2 };
    expect(priceFor({ id: 'openai', model: 'gpt-x' }, custom)).toEqual(custom);
    expect(priceFor({ id: 'anthropic', model: 'claude-opus-5-5' }, custom)).toEqual(custom);
    expect(priceFor({ id: 'openai', model: 'llama', local: true }, custom)).toBeUndefined();
  });

  it('accepts only complete, non-negative custom prices', () => {
    expect(customPrice(1.5, 6)).toEqual({ inputPerMillion: 1.5, outputPerMillion: 6 });
    expect(customPrice(0, 6)).toEqual({ inputPerMillion: 0, outputPerMillion: 6 });
    expect(customPrice(0, 0)).toBeUndefined();
    expect(customPrice(-1, 6)).toBeUndefined();
    expect(customPrice('1', 6)).toBeUndefined();
    expect(customPrice(undefined, undefined)).toBeUndefined();
    expect(customPrice(Number.NaN, 1)).toBeUndefined();
  });

  it('describes usage with and without a price', () => {
    expect(describeUsage(usage, { inputPerMillion: 4, outputPerMillion: 20 })).toBe('1,204 tokens in, 310 out · about $0.011');
    expect(describeUsage(usage, undefined)).toBe('1,204 tokens in, 310 out');
    expect(describeUsage(usage, undefined, true)).toBe('1,204 tokens in, 310 out · local model, no provider charge');
    expect(describeUsage(undefined, { inputPerMillion: 4, outputPerMillion: 20 })).toBe('');
  });

  it('never shows a tiny cost as zero', () => {
    expect(describeUsage({ inputTokens: 10, outputTokens: 5 }, { inputPerMillion: 0.1, outputPerMillion: 0.5 })).toBe('10 tokens in, 5 out · about under $0.001');
    expect(describeUsage({ inputTokens: 2_000_000, outputTokens: 500_000 }, { inputPerMillion: 4, outputPerMillion: 20 })).toBe(
      '2,000,000 tokens in, 500,000 out · about $18.00',
    );
  });
});

describe('providers report token usage', () => {
  it('Anthropic', async () => {
    const stream = {
      on: () => stream,
      finalMessage: () =>
        Promise.resolve({ content: [{ type: 'text', text: '{}' }], stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 120 } }),
    };
    const client = { messages: { stream: () => stream } } as unknown as Anthropic;
    const provider = new AnthropicProvider({ apiKey: 'k', model: 'claude-opus-5-5', client });
    const response = await provider.rewrite({ system: 's', user: 'u', onDelta: () => undefined });
    expect(response.usage).toEqual({ inputTokens: 900, outputTokens: 120 });
    expect(provider.model).toBe('claude-opus-5-5');
  });

  it('OpenAI, from the final chunk', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const client = {
      chat: {
        completions: {
          create: (params: Record<string, unknown>) => {
            calls.push(params);
            return Promise.resolve(
              (async function* () {
                yield { choices: [{ delta: { content: '{}' } }] };
                yield { choices: [{ delta: {}, finish_reason: 'stop' }] };
                yield { choices: [], usage: { prompt_tokens: 700, completion_tokens: 80 } };
              })(),
            );
          },
        },
      },
    } as unknown as OpenAI;
    const response = await new OpenAIProvider({ apiKey: 'k', model: 'gpt-x', client }).rewrite({ system: 's', user: 'u', onDelta: () => undefined });
    expect(response).toEqual({ text: '{}', status: 'complete', usage: { inputTokens: 700, outputTokens: 80 } });
    expect(calls[0].stream_options).toEqual({ include_usage: true });
  });

  it('passes usage, model and locality through to the outcome', async () => {
    const provider: Provider = {
      id: 'openai',
      label: 'Local · llama',
      model: 'llama',
      local: true,
      rewrite: () =>
        Promise.resolve({ text: JSON.stringify({ improvedPrompt: 'Add tests.', changes: [] }), status: 'complete', usage: { inputTokens: 5, outputTokens: 3 } }),
    };
    const outcome = await rewritePrompt({ text: 'add tests', mode: 'fix', provider });
    expect(outcome).toMatchObject({ usage: { inputTokens: 5, outputTokens: 3 }, local: true, providerId: 'openai', model: 'llama' });
  });
});

// ---------- 2. Local models without a key ----------

describe('localEndpoint', () => {
  it.each([
    ['http://localhost:11434/v1', 'localhost:11434'],
    ['http://127.0.0.1:1234/v1', '127.0.0.1:1234'],
    ['http://[::1]:8080/v1', '[::1]:8080'],
    ['  http://LOCALHOST:11434/v1  ', 'localhost:11434'],
    ['https://ollama.localhost/v1', 'ollama.localhost'],
  ])('recognises %s', (url, host) => {
    expect(localEndpoint(url)).toBe(host);
  });

  it.each([
    [''],
    [undefined],
    ['https://api.openai.com/v1'],
    ['http://192.168.1.20:11434/v1'],
    ['http://localhost.evil.example/v1'],
    ['http://127.0.0.1.evil.example/v1'],
    ['file:///localhost/x'],
    ['not a url'],
  ])('treats %s as not local', (url) => {
    expect(localEndpoint(url)).toBeUndefined();
  });
});

describe('local model provider', () => {
  it('labels itself as local and needs no key', () => {
    const provider = new OpenAIProvider({ apiKey: '', model: 'llama3.2', baseUrl: 'http://localhost:11434/v1' });
    expect(provider.local).toBe(true);
    expect(provider.label).toBe('Local · llama3.2 (localhost:11434)');
    expect(LOCAL_PLACEHOLDER_KEY).not.toBe('');
  });

  it('is not local for the real OpenAI API or another remote address', () => {
    expect(new OpenAIProvider({ apiKey: 'k', model: 'm' }).local).toBe(false);
    expect(new OpenAIProvider({ apiKey: 'k', model: 'm', baseUrl: 'https://gateway.example.com/v1' }).local).toBe(false);
    expect(new OpenAIProvider({ apiKey: 'k', model: 'm' }).label).toBe('OpenAI · m');
  });

  it('explains local failures without mentioning API keys or OpenAI', () => {
    const service = 'the local model server at localhost:11434';
    const offline = mapOpenAIError(new OpenAI.APIConnectionError({ message: 'ECONNREFUSED' }), 'llama', service) as PolishError;
    expect(offline).toBeInstanceOf(PolishError);
    expect(offline.kind).toBe('network');
    expect(offline.message).toContain('localhost:11434');
    expect(offline.message).toContain('running');
    expect(offline.message).not.toContain('OpenAI');
    expect(offline.actions).toEqual(['retry', 'openSettings']);

    const headers = new Headers();
    const missing = mapOpenAIError(OpenAI.APIError.generate(404, { error: { message: 'no model' } }, 'no model', headers), 'llama', service) as PolishError;
    expect(missing.kind).toBe('model_unavailable');
    expect(missing.message).toContain('"llama"');

    const unsupported = mapOpenAIError(OpenAI.APIError.generate(400, { error: { message: 'bad format' } }, 'bad format', headers), 'llama', service) as PolishError;
    expect(unsupported.kind).toBe('provider');
    expect(unsupported.message).toContain('JSON schema');

    expect((mapOpenAIError(new OpenAI.APIConnectionTimeoutError(), 'llama', service) as PolishError).kind).toBe('timeout');
    expect((mapOpenAIError(new OpenAI.APIUserAbortError(), 'llama', service) as PolishError).kind).toBe('cancelled');
  });
});

describe('selectProvider with a local server', () => {
  const made: string[] = [];
  const provider = (id: Provider['id']): Provider => ({ id, label: id, rewrite: () => Promise.resolve({ text: '', status: 'complete' }) });

  function inputs(overrides: Partial<SelectionInputs>): SelectionInputs {
    return {
      choice: 'auto',
      anthropicKey: undefined,
      openaiKey: undefined,
      makeAnthropic: () => provider('anthropic'),
      makeOpenAI: (key) => {
        made.push(key);
        return provider('openai');
      },
      makeEditorModel: () => Promise.resolve(undefined),
      ...overrides,
    };
  }

  it('uses the local server without a key when OpenAI is chosen', async () => {
    made.length = 0;
    expect((await selectProvider(inputs({ choice: 'openai', openaiIsLocal: true }))).id).toBe('openai');
    expect(made).toEqual(['']);
  });

  it('still asks for a key when the endpoint is not local', async () => {
    await expect(selectProvider(inputs({ choice: 'openai', openaiIsLocal: false }))).rejects.toMatchObject({ actions: ['setOpenAIKey'] });
  });

  it('auto: keys come first, then the local server, then the editor model', async () => {
    expect((await selectProvider(inputs({ anthropicKey: 'a', openaiIsLocal: true }))).id).toBe('anthropic');
    expect((await selectProvider(inputs({ openaiIsLocal: true, makeEditorModel: () => Promise.resolve(provider('vscode-lm')) }))).id).toBe('openai');
    expect((await selectProvider(inputs({ makeEditorModel: () => Promise.resolve(provider('vscode-lm')) }))).id).toBe('vscode-lm');
  });

  it('never uses the local server when Anthropic is chosen explicitly', async () => {
    await expect(selectProvider(inputs({ choice: 'anthropic', openaiIsLocal: true }))).rejects.toMatchObject({ actions: ['setAnthropicKey'] });
  });
});

// ---------- 7. Session history ----------

describe('SessionHistory', () => {
  const outcome = (improvedPrompt: string, mode: Mode = 'improve'): RewriteOutcome => ({
    improvedPrompt,
    changes: [],
    warnings: [],
    providerLabel: 'Fake',
    local: false,
    providerId: 'anthropic',
    mode,
    policyVersion: 'structured-1.1',
    format: 'plain',
    usedInstructions: false,
  });

  it('lists the newest rewrite first', () => {
    const history = new SessionHistory();
    history.add('first prompt', outcome('First.'), 1000);
    history.add('second prompt', outcome('Second.'), 2000);
    expect(history.items().map((item) => item.label)).toEqual(['second prompt', 'first prompt']);
    expect(history.items()[0]).toMatchObject({ mode: 'improve', time: 2000 });
  });

  it('keeps only the most recent entries', () => {
    const history = new SessionHistory();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) history.add(`prompt ${i}`, outcome(`Result ${i}.`));
    expect(history.size).toBe(HISTORY_LIMIT);
    expect(history.items()[0].label).toBe(`prompt ${HISTORY_LIMIT + 4}`);
    expect(history.items().some((item) => item.label === 'prompt 0')).toBe(false);
  });

  it('moves a repeated rewrite to the top without duplicating it', () => {
    const history = new SessionHistory();
    history.add('a', outcome('A.'));
    history.add('b', outcome('B.'));
    history.add('a', outcome('A.'));
    expect(history.items().map((item) => item.label)).toEqual(['a', 'b']);
  });

  it('keeps the same prompt in different modes apart', () => {
    const history = new SessionHistory();
    history.add('a', outcome('A.', 'fix'));
    history.add('a', outcome('A.', 'detailed'));
    expect(history.size).toBe(2);
  });

  it('returns the full entry by id and forgets cleared entries', () => {
    const history = new SessionHistory();
    const entry = history.add('the whole original prompt', outcome('The whole result.'));
    expect(history.get(entry.id)).toMatchObject({ original: 'the whole original prompt', outcome: { improvedPrompt: 'The whole result.' } });
    expect(history.get(entry.id + 100)).toBeUndefined();
    history.clear();
    expect(history.size).toBe(0);
    expect(history.get(entry.id)).toBeUndefined();
  });

  it('never reuses an id after clearing', () => {
    const history = new SessionHistory();
    const first = history.add('a', outcome('A.'));
    history.clear();
    expect(history.add('b', outcome('B.')).id).not.toBe(first.id);
  });

  it('shows a short single-line label, not the whole prompt', () => {
    const history = new SessionHistory();
    history.add(`line one\n\n${'word '.repeat(40)}`, outcome('X.'));
    const { label } = history.items()[0];
    expect(label.length).toBeLessThanOrEqual(60);
    expect(label).not.toContain('\n');
    expect(label.endsWith('...')).toBe(true);
  });
});

// ---------- panel messages ----------

describe('parseWebviewMessage: new messages', () => {
  it('accepts undo, restore and history messages', () => {
    expect(parseWebviewMessage({ type: 'revert', index: 2, text: 'x' })).toEqual({ type: 'revert', index: 2, text: 'x' });
    expect(parseWebviewMessage({ type: 'restoreRewrite' })).toEqual({ type: 'restoreRewrite' });
    expect(parseWebviewMessage({ type: 'history', id: 3 })).toEqual({ type: 'history', id: 3 });
    expect(parseWebviewMessage({ type: 'clearHistory', extra: true })).toEqual({ type: 'clearHistory' });
  });

  it.each([
    [{ type: 'revert', index: -1, text: 'x' }],
    [{ type: 'revert', index: 1.5, text: 'x' }],
    [{ type: 'revert', index: '1', text: 'x' }],
    [{ type: 'revert', index: 1 }],
    [{ type: 'revert', index: 1, text: 'x'.repeat(500_001) }],
    [{ type: 'history', id: -3 }],
    [{ type: 'history', id: 'latest' }],
    [{ type: 'history', id: Number.MAX_VALUE }],
    [{ type: 'history' }],
  ])('rejects %j', (raw) => {
    expect(parseWebviewMessage(raw)).toBeUndefined();
  });
});

// ---------- local server, over real HTTP ----------

describe('local model server over HTTP', () => {
  it('rewrites through a server on this machine with no API key', async () => {
    const { createServer } = await import('node:http');
    const seen: { auth?: string; body?: Record<string, unknown>; url?: string } = {};
    const reply = JSON.stringify({ improvedPrompt: 'Fix the button.', changes: ['Fixed spelling'] });
    const server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
      req.on('end', () => {
        seen.auth = req.headers.authorization;
        seen.url = req.url;
        seen.body = JSON.parse(raw) as Record<string, unknown>;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
        send({ choices: [{ index: 0, delta: { role: 'assistant', content: reply.slice(0, 12) } }] });
        send({ choices: [{ index: 0, delta: { content: reply.slice(12) } }] });
        send({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
        send({ choices: [], usage: { prompt_tokens: 42, completion_tokens: 9, total_tokens: 51 } });
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };

    try {
      const provider = new OpenAIProvider({ apiKey: '', model: 'tiny-local', baseUrl: `http://127.0.0.1:${port}/v1` });
      const outcome = await rewritePrompt({ text: 'fix teh buton', mode: 'fix', provider });

      expect(outcome.improvedPrompt).toBe('Fix the button.');
      expect(outcome.local).toBe(true);
      expect(outcome.usage).toEqual({ inputTokens: 42, outputTokens: 9 });
      expect(outcome.providerLabel).toBe(`Local · tiny-local (127.0.0.1:${port})`);
      expect(describeUsage(outcome.usage, priceFor(provider), outcome.local)).toBe('42 tokens in, 9 out · local model, no provider charge');

      expect(seen.url).toBe('/v1/chat/completions');
      expect(seen.auth).toBe(`Bearer ${LOCAL_PLACEHOLDER_KEY}`);
      expect(seen.body).toMatchObject({ model: 'tiny-local', stream: true, response_format: { type: 'json_schema' } });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('reports a server that is not running, and keeps the text', async () => {
    const { createServer } = await import('node:http');
    // Reserve a port, then free it, so nothing is listening there.
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as { port: number };
    await new Promise((resolve) => probe.close(resolve));

    const client = new OpenAI({ apiKey: LOCAL_PLACEHOLDER_KEY, baseURL: `http://127.0.0.1:${port}/v1`, maxRetries: 0 });
    const provider = new OpenAIProvider({ apiKey: '', model: 'tiny-local', baseUrl: `http://127.0.0.1:${port}/v1`, client });
    await expect(rewritePrompt({ text: 'fix teh buton', mode: 'fix', provider })).rejects.toMatchObject({
      kind: 'network',
      message: expect.stringContaining(`127.0.0.1:${port}`) as unknown,
    });
  });
});
