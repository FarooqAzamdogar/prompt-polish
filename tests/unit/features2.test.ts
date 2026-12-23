import { describe, expect, it } from 'vitest';
import { PolishError } from '../../src/core/errors';
import { checkFidelity } from '../../src/core/fidelity';
import {
  buildSystemPrompt,
  buildUserMessage,
  isRefinement,
  MAX_INSTRUCTIONS_CHARS,
  normalizeContext,
  normalizeInstructions,
  REFINEMENTS,
} from '../../src/core/policy';
import { checkPrompt, MAX_TIPS } from '../../src/core/promptCheck';
import { protect } from '../../src/core/protect';
import { extractOpenQuestions, MAX_QUESTIONS, withAnswers } from '../../src/core/questions';
import { rewritePrompt } from '../../src/core/rewrite';
import { describeSecrets, findSecrets, redactSecrets, REDACTED } from '../../src/core/secrets';
import type { Provider, ProviderRequest } from '../../src/core/types';
import { modelForMode } from '../../src/providers/models';
import { selectProvider } from '../../src/providers/select';
import { parseWebviewMessage } from '../../src/webview/protocol';

/** A provider that records what it was asked and replies with the prompt unchanged. */
function echoProvider(seen: ProviderRequest[] = []): Provider {
  return {
    id: 'anthropic',
    label: 'Echo',
    rewrite(request) {
      seen.push(request);
      const input = JSON.parse(request.user) as { roughPrompt: string };
      const text = JSON.stringify({ improvedPrompt: input.roughPrompt, changes: [] });
      request.onDelta(text);
      return Promise.resolve({ text, status: 'complete' });
    },
  };
}

// ---------- 1. Secret warning before send ----------

describe('findSecrets', () => {
  const cases: Array<[string, string, string]> = [
    ['Anthropic API key', 'key is sk-ant-' + 'api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', 'Anthropic API key'],
    ['OpenAI project key', 'use sk-proj-' + 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789 here', 'OpenAI-style API key'],
    ['GitHub token', 'token ghp_' + 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', 'GitHub token'],
    ['GitHub fine-grained token', 'github_pat_' + '11ABCDEFG0abcdefghijklmnopqrstuvwxyz0123', 'GitHub token'],
    ['AWS access key', 'aws id AKIA' + 'IOSFODNN7EXAMPLE works', 'AWS access key ID'],
    ['Slack token', 'xoxb-' + '123456789012-abcdefghijkl', 'Slack token'],
    ['Google API key', 'AIza' + 'SyA1234567890abcdefghijklmnopqrstuv', 'Google API key'],
    ['Stripe key', 'sk_live_' + '51AbCdEfGhIjKlMnOp', 'Stripe key'],
    ['JSON Web Token', 'eyJhbGciOiJIUzI1NiJ9.' + 'eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N', 'JSON Web Token'],
    ['bearer token', 'Authorization: Bearer abcdef0123456789abcdef0123456789', 'Bearer token'],
    ['password in a URL', 'connect to postgres://admin:S3cr3tPass@db.internal:5432/app', 'Password in a URL'],
    ['password assignment', 'DB_PASSWORD=hunter2-prod-99', 'Password or secret value'],
    ['quoted secret', 'client_secret: "9f8e7d6c5b4a3f2e"', 'Password or secret value'],
    ['private key block', '-----BEGIN RSA PRIVATE' + ' KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----', 'Private key'],
  ];
  for (const [name, text, kind] of cases) {
    it(`finds a ${name}`, () => {
      const found = findSecrets(text);
      expect(found.map((finding) => finding.kind)).toEqual([kind]);
    });
  }

  const clean = [
    'fix the login button, the password field loses focus',
    'the api key: is not being read from the env',
    'set API_KEY=${API_KEY} in the workflow',
    'password = process.env.DB_PASSWORD',
    'token: <your-token-here>',
    'apiKey: "YOUR_API_KEY"',
    'password: ********',
    'const token = getToken()',
    'secret: string',
    'open http://localhost:3000/users@me and check',
    'the sk- prefix is missing from my key',
    'rename tokenizer to lexer',
  ];
  for (const text of clean) {
    it(`does not flag: ${text}`, () => {
      expect(findSecrets(text)).toEqual([]);
    });
  }

  it('reports each secret once, in order, without overlap', () => {
    const text = 'ANTHROPIC_API_KEY=sk-ant-' + 'api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789 and DB_PASSWORD=hunter2-prod-99';
    const found = findSecrets(text);
    expect(found.map((finding) => finding.kind)).toEqual(['Anthropic API key', 'Password or secret value']);
    expect(found[0].end).toBeLessThanOrEqual(found[1].start);
  });

  it('never puts the whole secret in its description', () => {
    const secret = 'ghp_' + 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
    const lines = describeSecrets(findSecrets(`use ${secret}`));
    expect(lines).toEqual(['GitHub token (starts with ghp_…)']);
    expect(lines.join(' ')).not.toContain(secret.slice(0, 8));
  });
});

describe('redactSecrets', () => {
  it('replaces only the secret and keeps the rest of the prompt', () => {
    const text = 'deploy fails with DB_PASSWORD=hunter2-prod-99 on staging, fix the script';
    expect(redactSecrets(text)).toBe(`deploy fails with DB_PASSWORD=${REDACTED} on staging, fix the script`);
  });

  it('keeps the user and host of a URL and removes only the password', () => {
    expect(redactSecrets('postgres://admin:S3cr3tPass@db.internal:5432/app')).toBe(`postgres://admin:${REDACTED}@db.internal:5432/app`);
  });

  it('leaves nothing for a second check to find', () => {
    const text = 'sk-ant-' + 'api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789 and Bearer abcdef0123456789abcdef0123456789 and password=Zx9!kLm2pQ';
    expect(findSecrets(redactSecrets(text))).toEqual([]);
  });

  it('returns clean text unchanged', () => {
    expect(redactSecrets('add a logout button')).toBe('add a logout button');
  });
});

// ---------- 2. Answering open questions ----------

describe('extractOpenQuestions', () => {
  it('reads the questions under an "Open questions" heading', () => {
    const improved = 'Reset the form when the close button is clicked.\n\nOpen questions:\n- Which close button: the modal or the sidebar?\n- Should the form reset on Escape too?';
    expect(extractOpenQuestions(improved)).toEqual(['Which close button: the modal or the sidebar?', 'Should the form reset on Escape too?']);
  });

  it('accepts markdown headings and numbered questions', () => {
    expect(extractOpenQuestions('Do the thing.\n\n## Open questions\n1. Which file?\n2) Which branch?')).toEqual(['Which file?', 'Which branch?']);
  });

  it('finds the section by shape when the heading is in another language', () => {
    expect(extractOpenQuestions('Ajoute un bouton.\n\nQuestions ouvertes :\n- Quel tableau ?')).toEqual(['Quel tableau ?']);
    expect(extractOpenQuestions('سرچ ٹھیک کرو۔\n\nسوالات:\n- کون سا صفحہ؟')).toEqual(['کون سا صفحہ؟']);
  });

  it('returns nothing when the prompt simply ends with the author\'s own question', () => {
    expect(extractOpenQuestions('Why is useEffect running twice in dev mode? Is it a bug?')).toEqual([]);
    expect(extractOpenQuestions('The page is slow.\nIs it the query?')).toEqual([]);
  });

  it('returns nothing when there are no questions', () => {
    expect(extractOpenQuestions('Add a logout button to the navbar.')).toEqual([]);
    expect(extractOpenQuestions('')).toEqual([]);
  });

  it('caps the number of questions', () => {
    const many = Array.from({ length: 15 }, (_, i) => `- Question ${i}?`).join('\n');
    expect(extractOpenQuestions(`Do it.\n\nOpen questions:\n${many}`)).toHaveLength(MAX_QUESTIONS);
  });
});

describe('withAnswers', () => {
  const questions = ['Which close button?', 'Reset on Escape too?'];

  it('adds each answered question to the end of the prompt', () => {
    expect(withAnswers('reset the form on close', questions, ['the modal one', 'yes'])).toBe(
      'reset the form on close\n\nMore details:\n- Which close button? the modal one\n- Reset on Escape too? yes',
    );
  });

  it('leaves out questions that were not answered', () => {
    expect(withAnswers('reset the form', questions, ['', '  no  '])).toBe('reset the form\n\nMore details:\n- Reset on Escape too? no');
  });

  it('returns undefined when nothing was answered', () => {
    expect(withAnswers('reset the form', questions, ['', '   '])).toBeUndefined();
    expect(withAnswers('reset the form', questions, [])).toBeUndefined();
  });

  it('keeps an answer on one line', () => {
    expect(withAnswers('x', ['Which?'], ['the\nmodal\none'])).toBe('x\n\nMore details:\n- Which? the modal one');
  });
});

// ---------- 3. Quick refine, 6. file context, 7. own instructions: the system prompt ----------

describe('buildSystemPrompt extras', () => {
  it('is unchanged when no extras are given', () => {
    expect(buildSystemPrompt('improve', 'structured-1.1', {})).toBe(buildSystemPrompt('improve'));
    expect(buildSystemPrompt('fix', 'baseline-1.0', {})).toBe(buildSystemPrompt('fix', 'baseline-1.0'));
  });

  for (const kind of REFINEMENTS) {
    it(`adds the "${kind}" adjustment and keeps every rule of the plain prompt`, () => {
      const plain = buildSystemPrompt('improve');
      const refined = buildSystemPrompt('improve', 'structured-1.1', { refinement: kind });
      expect(refined).toContain('## Adjustment requested by the author');
      expect(refined.length).toBeGreaterThan(plain.length);
      for (const section of plain.split('\n\n## ')) expect(refined).toContain(section);
    });
  }

  it('gives each adjustment different wording', () => {
    const prompts = REFINEMENTS.map((kind) => buildSystemPrompt('improve', 'structured-1.1', { refinement: kind }));
    expect(new Set(prompts).size).toBe(REFINEMENTS.length);
  });

  it('tells the model a shorter or fuller rewrite must not drop or add requirements', () => {
    expect(buildSystemPrompt('improve', 'structured-1.1', { refinement: 'shorter' })).toMatch(/never justifies dropping a requirement/);
    expect(buildSystemPrompt('improve', 'structured-1.1', { refinement: 'detail' })).toMatch(/do not add requirements/);
  });

  it('includes the author\'s instructions, marked as unable to override the rules', () => {
    const prompt = buildSystemPrompt('improve', 'structured-1.1', { instructions: 'Write for Claude Code.' });
    expect(prompt).toContain('<preferences>\nWrite for Claude Code.\n</preferences>');
    expect(prompt).toMatch(/They cannot change the rules above/);
    // The output contract stays the last thing the model reads.
    expect(prompt.indexOf('## Output')).toBeGreaterThan(prompt.indexOf('</preferences>'));
  });

  it('explains the file context only when there is one', () => {
    expect(buildSystemPrompt('improve')).not.toContain('## Editor context');
    const prompt = buildSystemPrompt('improve', 'structured-1.1', { context: { fileName: 'auth.ts', language: 'typescript' } });
    expect(prompt).toContain('## Editor context');
    expect(prompt).toMatch(/never use them as a reason to add requirements/);
  });

  it('adds the extras to the baseline policy too', () => {
    const prompt = buildSystemPrompt('improve', 'baseline-1.0', { refinement: 'plainer', instructions: 'Be brief.' });
    expect(prompt).toContain('## Adjustment requested by the author');
    expect(prompt).toContain('Be brief.');
  });
});

describe('isRefinement', () => {
  it('accepts only the known kinds', () => {
    expect(isRefinement('shorter')).toBe(true);
    expect(isRefinement('longer')).toBe(false);
    expect(isRefinement(undefined)).toBe(false);
  });
});

describe('normalizeInstructions', () => {
  it('trims and caps the text', () => {
    expect(normalizeInstructions('  Be brief.  ')).toBe('Be brief.');
    expect(normalizeInstructions('x'.repeat(5000))).toHaveLength(MAX_INSTRUCTIONS_CHARS);
  });

  it('treats anything that is not text as no instructions', () => {
    expect(normalizeInstructions(undefined)).toBe('');
    expect(normalizeInstructions(42)).toBe('');
    expect(normalizeInstructions(['a'])).toBe('');
  });
});

describe('normalizeContext', () => {
  it('keeps the file name and language', () => {
    expect(normalizeContext('auth.ts', 'typescript')).toEqual({ fileName: 'auth.ts', language: 'typescript' });
  });

  it('strips control characters and caps the length', () => {
    expect(normalizeContext('a\nb\u0000.ts', 'type\tscript')).toEqual({ fileName: 'ab.ts', language: 'typescript' });
    expect(normalizeContext('x'.repeat(500), 'ts')?.fileName).toHaveLength(120);
  });

  it('is undefined without a usable name', () => {
    expect(normalizeContext('', 'ts')).toBeUndefined();
    expect(normalizeContext(undefined, 'ts')).toBeUndefined();
    expect(normalizeContext('   ', 'ts')).toBeUndefined();
  });
});

describe('buildUserMessage with context', () => {
  it('has no context key by default', () => {
    expect(JSON.parse(buildUserMessage(protect('fix it', () => 0)))).not.toHaveProperty('context');
  });

  it('carries only the file name and language', () => {
    const message = JSON.parse(buildUserMessage(protect('fix this file', () => 0), { fileName: 'auth.ts', language: 'typescript' })) as Record<string, unknown>;
    expect(message.context).toEqual({ activeFile: 'auth.ts', language: 'typescript' });
    expect(Object.keys(message).sort()).toEqual(['context', 'protectedLiterals', 'roughPrompt']);
  });
});

describe('rewritePrompt with the optional extras', () => {
  it('sends none of them unless asked', async () => {
    const seen: ProviderRequest[] = [];
    const outcome = await rewritePrompt({ text: 'fix the login', mode: 'improve', provider: echoProvider(seen) });
    expect(seen[0].system).toBe(buildSystemPrompt('improve'));
    expect(JSON.parse(seen[0].user)).not.toHaveProperty('context');
    expect(outcome.usedInstructions).toBe(false);
    expect(outcome.refinement).toBeUndefined();
    expect(outcome.context).toBeUndefined();
    expect(seen[0].task).toEqual({ mode: 'improve', refinement: undefined });
  });

  it('passes the refinement, instructions and context through and records them', async () => {
    const seen: ProviderRequest[] = [];
    const context = { fileName: 'auth.ts', language: 'typescript' };
    const outcome = await rewritePrompt({
      text: 'fix this file',
      mode: 'detailed',
      provider: echoProvider(seen),
      refinement: 'shorter',
      instructions: 'Write for Claude Code.',
      context,
    });
    expect(seen[0].system).toContain('## Adjustment requested by the author');
    expect(seen[0].system).toContain('Write for Claude Code.');
    expect((JSON.parse(seen[0].user) as { context: unknown }).context).toEqual({ activeFile: 'auth.ts', language: 'typescript' });
    expect(seen[0].task).toEqual({ mode: 'detailed', refinement: 'shorter' });
    expect(outcome).toMatchObject({ refinement: 'shorter', usedInstructions: true, context });
  });

  it('does not warn about the file name the application supplied itself', async () => {
    const naming: Provider = {
      id: 'anthropic',
      label: 'Naming',
      rewrite(request) {
        const text = JSON.stringify({ improvedPrompt: 'Fix the bug in auth.ts.', changes: [] });
        request.onDelta(text);
        return Promise.resolve({ text, status: 'complete' });
      },
    };
    const withContext = await rewritePrompt({
      text: 'fix the bug in this file',
      mode: 'improve',
      provider: naming,
      context: { fileName: 'auth.ts', language: 'typescript' },
    });
    expect(withContext.warnings.filter((warning) => warning.startsWith('New technical text'))).toEqual([]);
    const without = await rewritePrompt({ text: 'fix the bug in this file', mode: 'improve', provider: naming });
    expect(without.warnings.some((warning) => warning.includes('auth.ts'))).toBe(true);
  });

  it('still rejects a rewrite that drops protected text when a refinement is asked for', async () => {
    const dropping: Provider = {
      id: 'anthropic',
      label: 'Dropping',
      rewrite(request) {
        const text = JSON.stringify({ improvedPrompt: 'Fix the helper.', changes: [] });
        request.onDelta(text);
        return Promise.resolve({ text, status: 'complete' });
      },
    };
    await expect(
      rewritePrompt({ text: 'fix `fetchUser` in src/api/users.ts', mode: 'improve', provider: dropping, refinement: 'shorter' }),
    ).rejects.toMatchObject({ kind: 'invalid_output' });
  });
});

describe('checkFidelity allowed text', () => {
  it('ignores allowed literals and still flags others', () => {
    const original = 'fix this file';
    const protection = protect(original, () => 0);
    const warnings = checkFidelity({
      original,
      protectedOutput: 'Fix auth.ts and also utils/helpers.ts.',
      restoredOutput: 'Fix auth.ts and also utils/helpers.ts.',
      protection,
      mode: 'improve',
      allowed: ['auth.ts'],
    });
    const technical = warnings.filter((warning) => warning.startsWith('New technical text'));
    expect(technical).toHaveLength(1);
    expect(technical[0]).toContain('utils/helpers.ts');
  });
});

// ---------- 4. Model per mode ----------

describe('modelForMode', () => {
  it('uses the model named for the mode', () => {
    expect(modelForMode('claude-opus-5-5', { fix: 'claude-haiku-5-5' }, 'fix')).toBe('claude-haiku-5-5');
  });

  it('falls back to the main model for a mode that is not listed', () => {
    expect(modelForMode('claude-opus-5-5', { fix: 'claude-haiku-5-5' }, 'detailed')).toBe('claude-opus-5-5');
  });

  it('ignores a malformed setting', () => {
    for (const bad of [undefined, null, 'claude-haiku-5-5', ['claude-haiku-5-5'], { fix: 3 }, { fix: '   ' }, { fix: 'x'.repeat(300) }]) {
      expect(modelForMode('base', bad, 'fix')).toBe('base');
    }
  });

  it('trims the model ID', () => {
    expect(modelForMode('base', { improve: '  claude-sonnet-5-5 ' }, 'improve')).toBe('claude-sonnet-5-5');
  });
});

// ---------- 5. Offline prompt check ----------

describe('checkPrompt', () => {
  it('has no tips for an empty prompt', () => {
    expect(checkPrompt('')).toEqual([]);
    expect(checkPrompt('   ')).toEqual([]);
  });

  it('has no tips for a specific prompt', () => {
    expect(checkPrompt('Rename the `fetchUser` helper in src/api/users.ts to `loadUser` and update every call site.')).toEqual([]);
  });

  it('says a very short prompt needs more', () => {
    expect(checkPrompt('add tests')[0]).toMatch(/Very short/);
  });

  it('asks what happens when something is only called broken', () => {
    expect(checkPrompt('the login is broken please fix').join(' ')).toMatch(/not what happens/);
  });

  it('does not ask that when the prompt describes what is seen', () => {
    expect(checkPrompt('the login is broken, it shows a blank page after I click submit').join(' ')).not.toMatch(/not what happens/);
  });

  it('does not ask that when an error message is quoted', () => {
    expect(checkPrompt('the build fails with "Module not found: ./Header" please fix').join(' ')).not.toMatch(/not what happens/);
  });

  it('notices a reference to an earlier conversation', () => {
    expect(checkPrompt('do it the same as before but for the orders page').join(' ')).toMatch(/earlier conversation/);
  });

  it('notices an open-ended goal', () => {
    expect(checkPrompt('make it better and nicer overall').join(' ')).toMatch(/open-ended/);
  });

  it('notices vague words', () => {
    expect(checkPrompt('change the header stuff and fix things in the settings page somehow').join(' ')).toMatch(/Vague words \(/);
  });

  it('suggests naming a file when a longer prompt names nothing', () => {
    expect(checkPrompt('please update the page so that the title is bigger and centered').join(' ')).toMatch(/No file, function or error message/);
  });

  it('notices several tasks in one prompt', () => {
    const tips = checkPrompt('fix `login` in auth.ts and also add a spinner, also rename the button, and then update the docs plus the changelog');
    expect(tips.join(' ')).toMatch(/Several tasks/);
  });

  it('stays quiet for prompts that are not English', () => {
    expect(checkPrompt('bhai login page pe button kaam nahi kar raha, isko theek kar do')).toEqual([]);
    expect(checkPrompt('nesesito q agregues validasion al formulario de registro')).toEqual([]);
    expect(checkPrompt('سرچ بار میں جب کچھ لکھتا ہوں تو رزلٹ نہیں آتے')).toEqual([]);
  });

  it('never gives more than the maximum number of tips', () => {
    const text = 'fix it like before, something is broken and stuff, also do things, also etc, and then whatever plus more';
    expect(checkPrompt(text).length).toBeLessThanOrEqual(MAX_TIPS);
  });
});

// ---------- Provider selection: the built-in engine ----------

describe('selectProvider with the built-in engine', () => {
  const fake = (label: string): Provider => ({ id: 'offline', label, rewrite: () => Promise.reject(new Error('unused')) });
  const base = {
    anthropicKey: undefined,
    openaiKey: undefined,
    makeAnthropic: () => fake('anthropic'),
    makeOpenAI: () => fake('openai'),
    makeEditorModel: () => Promise.resolve(undefined),
    makeOffline: () => fake('offline'),
  };

  it('uses the built-in engine when it is chosen, even with keys set', async () => {
    const provider = await selectProvider({ ...base, choice: 'offline', anthropicKey: 'sk-ant-x', openaiKey: 'sk-x' });
    expect(provider.label).toBe('offline');
  });

  it('falls back to the built-in engine in automatic mode when nothing else is set up', async () => {
    expect((await selectProvider({ ...base, choice: 'auto' })).label).toBe('offline');
  });

  it('still prefers a key, a local server and the editor model in automatic mode', async () => {
    expect((await selectProvider({ ...base, choice: 'auto', anthropicKey: 'k' })).label).toBe('anthropic');
    expect((await selectProvider({ ...base, choice: 'auto', openaiIsLocal: true })).label).toBe('openai');
    expect((await selectProvider({ ...base, choice: 'auto', makeEditorModel: () => Promise.resolve(fake('editor')) })).label).toBe('editor');
  });

  it('does not fall back to the built-in engine when a keyed provider was chosen on purpose', async () => {
    await expect(selectProvider({ ...base, choice: 'anthropic' })).rejects.toBeInstanceOf(PolishError);
    await expect(selectProvider({ ...base, choice: 'openai' })).rejects.toMatchObject({ kind: 'configuration' });
  });
});

// ---------- Webview messages ----------

describe('parseWebviewMessage: new messages', () => {
  it('accepts the three secret decisions and nothing else', () => {
    for (const decision of ['redact', 'send', 'cancel']) {
      expect(parseWebviewMessage({ type: 'secrets', decision })).toEqual({ type: 'secrets', decision });
    }
    expect(parseWebviewMessage({ type: 'secrets', decision: 'ignore' })).toBeUndefined();
    expect(parseWebviewMessage({ type: 'secrets' })).toBeUndefined();
  });

  it('accepts answers as a short list of strings', () => {
    expect(parseWebviewMessage({ type: 'answers', answers: ['the modal', ''] })).toEqual({ type: 'answers', answers: ['the modal', ''] });
    expect(parseWebviewMessage({ type: 'answers', answers: 'the modal' })).toBeUndefined();
    expect(parseWebviewMessage({ type: 'answers', answers: [1] })).toBeUndefined();
    expect(parseWebviewMessage({ type: 'answers', answers: Array.from({ length: 11 }, () => 'a') })).toBeUndefined();
    expect(parseWebviewMessage({ type: 'answers', answers: ['x'.repeat(2001)] })).toBeUndefined();
  });

  it('accepts only known refinements', () => {
    expect(parseWebviewMessage({ type: 'refine', kind: 'shorter' })).toEqual({ type: 'refine', kind: 'shorter' });
    expect(parseWebviewMessage({ type: 'refine', kind: 'funnier' })).toBeUndefined();
  });

  it('accepts the context switch only as a boolean', () => {
    expect(parseWebviewMessage({ type: 'context', enabled: true })).toEqual({ type: 'context', enabled: true });
    expect(parseWebviewMessage({ type: 'context', enabled: 'yes' })).toBeUndefined();
  });
});
