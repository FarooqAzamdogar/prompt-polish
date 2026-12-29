import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InputBoxOptions, SecretStorage } from 'vscode';
import { KeyStore } from '../../src/commands/keys';
import { toPolishError } from '../../src/core/errors';
import { AnthropicProvider } from '../../src/providers/anthropic';
import { selectEditorModel } from '../../src/providers/vscodeLm';
import { selectProvider, type SelectionInputs } from '../../src/providers/select';
import { LOCAL_PLACEHOLDER_KEY } from '../../src/providers/local';
import { OpenAIProvider } from '../../src/providers/openai';

const ui = vi.hoisted(() => ({
  showInputBox: vi.fn<(options: InputBoxOptions) => Promise<string | undefined>>(),
  showQuickPick: vi.fn(),
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showErrorMessage: vi.fn(),
  selectChatModels: vi.fn(),
}));

vi.mock('vscode', () => ({
  window: ui,
  lm: { selectChatModels: ui.selectChatModels },
  CancellationError: class extends Error {},
  LanguageModelError: class extends Error {},
  EventEmitter: class {
    event = vi.fn();
    fire = vi.fn();
    dispose = vi.fn();
  },
}));

const sample = 'test-only-value';
const other = 'another-test-value';
const open = 'promptPolish.openaiApiKey';
const claude = 'promptPolish.anthropicApiKey';

function fixture() {
  const values = new Map<string, string>();
  const storage = {
    get: vi.fn(async (name: string) => values.get(name)),
    store: vi.fn(async (name: string, value: string) => { values.set(name, value); }),
    delete: vi.fn(async (name: string) => { values.delete(name); }),
    onDidChange: vi.fn(() => ({ dispose: vi.fn() })),
  } satisfies SecretStorage;
  return { keys: new KeyStore(storage), values, storage };
}

beforeEach(() => vi.resetAllMocks());

describe('Provider credentials', () => {
  it('uses a masked field and replaces only the chosen key without echoing it', async () => {
    const { values, keys } = fixture();
    values.set(claude, other);
    ui.showQuickPick.mockResolvedValue({ value: 'openai' });
    ui.showInputBox.mockResolvedValueOnce('  ' + sample + '  ').mockResolvedValueOnce(other);
    expect(await keys.promptAndStore()).toBe(true);
    expect(values.get(open)).toBe(sample);
    expect(values.get(claude)).toBe(other);
    expect(await keys.promptAndStore('openai')).toBe(true);
    expect(values.get(open)).toBe(other);
    for (const [options] of ui.showInputBox.mock.calls) {
      expect(options.password).toBe(true);
      expect(options.value).toBeUndefined();
      expect(options.validateInput?.(' ')).toBeTruthy();
      expect(options.validateInput?.('two\nlines')).toBeTruthy();
    }
    for (const value of [sample, other]) {
      expect(JSON.stringify([ui.showInputBox.mock.calls, ui.showInformationMessage.mock.calls])).not.toContain(value);
    }
  });

  it('leaves the saved key untouched on cancellation or invalid input', async () => {
    const { keys, storage, values } = fixture();
    values.set(open, other);
    expect(await keys.promptAndStore()).toBe(false);
    expect(ui.showInputBox).not.toHaveBeenCalled();
    for (const input of [undefined, '   ', 'two words', 'line\nbreak']) {
      ui.showInputBox.mockResolvedValueOnce(input);
      expect(await keys.promptAndStore('openai')).toBe(false);
    }
    expect(storage.store).not.toHaveBeenCalled();
    expect(values.get(open)).toBe(other);
  });

  it('requires confirmation before removing a key and leaves the other provider alone', async () => {
    const { keys, storage, values } = fixture();
    values.set(open, sample);
    values.set(claude, other);
    await keys.promptAndDelete();
    ui.showQuickPick.mockResolvedValue({ value: 'openai' });
    await keys.promptAndDelete();
    expect(storage.delete).not.toHaveBeenCalled();
    ui.showWarningMessage.mockResolvedValue('Remove');
    await keys.promptAndDelete();
    expect(storage.delete).toHaveBeenCalledExactlyOnceWith(open);
    expect(await keys.has('openai')).toBe(false);
    expect(await keys.has('anthropic')).toBe(true);
    expect(JSON.stringify(ui.showWarningMessage.mock.calls)).not.toContain(sample);
  });

  it('tells the user when there is no key to remove', async () => {
    const { keys, storage } = fixture();
    ui.showQuickPick.mockResolvedValue({ value: 'openai' });
    await keys.promptAndDelete();
    expect(storage.delete).not.toHaveBeenCalled();
    expect(ui.showInformationMessage).toHaveBeenCalledWith(expect.stringMatching(/no .*key/i));
  });

  it('reports a storage read failure without exposing a raw error', async () => {
    const { keys, storage } = fixture();
    storage.get.mockRejectedValueOnce(new Error(sample));
    await expect(keys.get('anthropic')).rejects.toMatchObject({ message: expect.stringMatching(/secret storage/i) });
    storage.get.mockRejectedValueOnce(new Error(sample));
    await expect(keys.get('anthropic')).rejects.not.toThrow(sample);
  });

  it.each(['store', 'delete'] as const)('handles a failed %s without claiming success', async (operation) => {
    const { keys, storage, values } = fixture();
    values.set(open, other);
    storage[operation].mockRejectedValueOnce(new Error(sample));
    ui.showQuickPick.mockResolvedValue({ value: 'openai' });
    ui.showInputBox.mockResolvedValue(sample);
    ui.showWarningMessage.mockResolvedValue('Remove');
    if (operation === 'store') expect(await keys.promptAndStore('openai')).toBe(false);
    else await keys.promptAndDelete();
    expect(values.get(open)).toBe(other);
    expect(ui.showInformationMessage).not.toHaveBeenCalled();
    expect(ui.showErrorMessage).toHaveBeenCalledOnce();
    expect(JSON.stringify(ui.showErrorMessage.mock.calls)).not.toContain(sample);
  });
});

describe('Credential boundaries', () => {
  it.each(['offline', 'openai', 'vscode-lm'] as const)('does not need secret storage for %s with loopback configured', async (choice) => {
    const read = vi.fn().mockRejectedValue(new Error('Storage locked'));
    const local = { label: 'Local', id: 'offline' as const, rewrite: vi.fn() };
    const selected = await selectProvider({
      choice, openaiIsLocal: true, anthropicKey: read, openaiKey: read,
      makeOffline: () => local, makeAnthropic: vi.fn(), makeOpenAI: () => local, makeEditorModel: async () => local,
    });
    expect(selected).toBe(local);
    expect(read).not.toHaveBeenCalled();
  });

  it('stops reading credentials as soon as automatic selection finds a usable provider', async () => {
    const read = vi.fn().mockRejectedValue(new Error('Unrelated storage error'));
    const makeAnthropic = vi.fn<SelectionInputs['makeAnthropic']>();
    await selectProvider({
      choice: 'auto', anthropicKey: async () => sample, openaiKey: read,
      makeAnthropic, makeOpenAI: vi.fn(), makeEditorModel: vi.fn(),
    });
    expect(makeAnthropic).toHaveBeenCalledExactlyOnceWith(sample);
    expect(read).not.toHaveBeenCalled();
  });

  it('does not treat an invalid provider setting as consent for automatic selection', async () => {
    const read = vi.fn();
    await expect(selectProvider({
      choice: 'unknown' as SelectionInputs['choice'], anthropicKey: read, openaiKey: read,
      makeAnthropic: vi.fn(), makeOpenAI: vi.fn(), makeEditorModel: vi.fn(),
    })).rejects.toMatchObject({ kind: 'configuration' });
    expect(read).not.toHaveBeenCalled();
  });

  it.each(['auto', 'openai'] as const)('keeps a saved cloud key out of local selection in %s mode', async (choice) => {
    const makeOpenAI = vi.fn<SelectionInputs['makeOpenAI']>();
    await selectProvider({
      choice, anthropicKey: undefined, openaiKey: sample, openaiIsLocal: true,
      makeAnthropic: vi.fn(), makeEditorModel: vi.fn(), makeOpenAI,
    });
    expect(makeOpenAI).toHaveBeenCalledExactlyOnceWith('');
  });

  it('uses only the local placeholder on the actual SDK request', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      calls.push(new Headers(init.headers).get('authorization') ?? '');
      return new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    }));
    try {
      const provider = new OpenAIProvider({ model: 'mock', apiKey: sample, baseUrl: 'http://127.0.0.1:9/v1' });
      await provider.rewrite({ system: 'system', user: 'prompt', onDelta: vi.fn() });
      expect(calls).toEqual(['Bearer ' + LOCAL_PLACEHOLDER_KEY]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(['http://gateway.example.test/v1', 'https://name@gateway.example.test/v1', 'not a URL'])(
    'rejects a malformed or unsafe endpoint before a request to %s',
    (baseUrl) => {
      expect(() => new OpenAIProvider({ model: 'mock', apiKey: sample, baseUrl })).toThrow(/base URL/);
    },
  );

  it.each(['openai', 'anthropic'] as const)('uses the configured %s destination and suppresses provider response details', async (choice) => {
    const requests: Array<{ host: string; redirect: RequestInit['redirect'] }> = [];
    vi.stubEnv('OPENAI_BASE_URL', 'https://other.example.test/v1');
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://other.example.test');
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      requests.push({ host: new URL(url).hostname, redirect: init.redirect });
      return new Response(JSON.stringify({ error: { message: sample, type: 'invalid_request_error' } }), {
        status: 400, headers: { 'content-type': 'application/json' },
      });
    }));
    try {
      const options = { model: 'mock', apiKey: sample };
      const provider = choice === 'anthropic' ? new AnthropicProvider(options) : new OpenAIProvider(options);
      await expect(provider.rewrite({ system: 'system', user: 'prompt', onDelta: vi.fn() }))
        .rejects.toMatchObject({ kind: 'provider', message: expect.not.stringContaining(sample) });
      expect(requests).toEqual([{ host: 'api.' + choice + '.com', redirect: 'error' }]);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('does not forward unexpected SDK errors to a sidebar or tool', () => {
    const error = toPolishError(new Error(sample));
    expect(error.message).not.toContain(sample);
    expect(error.cause).toBeUndefined();
  });

  it('offers editor settings when a model is unavailable, without requesting an unrelated key', async () => {
    await expect(selectProvider({
      choice: 'vscode-lm', anthropicKey: undefined, openaiKey: undefined,
      makeAnthropic: vi.fn(), makeOpenAI: vi.fn(), makeEditorModel: async () => undefined,
    })).rejects.toMatchObject({ actions: ['openSettings'] });
  });

  it('preserves a denied permission during model selection without returning the editor error', async () => {
    const { LanguageModelError } = await import('vscode');
    ui.selectChatModels.mockRejectedValue(Object.assign(new LanguageModelError(), { code: 'NoPermissions', message: sample }));
    await expect(selectEditorModel('')).rejects.toMatchObject({ kind: 'auth', actions: ['retry', 'openSettings'] });
    await expect(selectEditorModel('')).rejects.not.toThrow(sample);
  });
});
