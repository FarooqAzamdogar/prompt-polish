import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { PolishError, type ErrorKind } from '../../src/core/errors';
import type { Provider } from '../../src/core/types';
import { AnthropicProvider, mapAnthropicError } from '../../src/providers/anthropic';
import { mapOpenAIError, OpenAIProvider } from '../../src/providers/openai';
import { selectProvider, type SelectionInputs } from '../../src/providers/select';

const headers = new Headers();

function kindOf(err: unknown): ErrorKind {
  expect(err).toBeInstanceOf(PolishError);
  return (err as PolishError).kind;
}

// ---------- Anthropic ----------

interface FakeAnthropicCall {
  params: Record<string, unknown>;
  options: { signal?: AbortSignal };
}

function fakeAnthropic(result: { deltas?: string[]; stop_reason?: string; error?: unknown }) {
  const calls: FakeAnthropicCall[] = [];
  const client = {
    messages: {
      stream(params: Record<string, unknown>, options: { signal?: AbortSignal }) {
        calls.push({ params, options });
        let listener: (delta: string) => void = () => undefined;
        const stream = {
          on(_event: string, fn: (delta: string) => void) {
            listener = fn;
            return stream;
          },
          async finalMessage() {
            if (result.error) throw result.error;
            const deltas = result.deltas ?? [];
            for (const delta of deltas) listener(delta);
            return {
              stop_reason: result.stop_reason ?? 'end_turn',
              content: [
                { type: 'thinking', thinking: '' },
                { type: 'text', text: deltas.join('') },
              ],
            };
          },
        };
        return stream;
      },
    },
  };
  return { client: client as unknown as Anthropic, calls };
}

describe('AnthropicProvider', () => {
  it('streams text deltas and returns the full text', async () => {
    const { client, calls } = fakeAnthropic({ deltas: ['{"improved', 'Prompt":"x","changes":[]}'] });
    const provider = new AnthropicProvider({ apiKey: 'k', model: 'claude-opus-5-5', client });
    const seen: string[] = [];
    const signal = new AbortController().signal;

    const response = await provider.rewrite({ system: 'SYS', user: 'USER', onDelta: (d) => seen.push(d), signal });

    expect(seen).toEqual(['{"improved', 'Prompt":"x","changes":[]}']);
    expect(response).toEqual({ text: '{"improvedPrompt":"x","changes":[]}', status: 'complete' });
    expect(provider.label).toBe('Anthropic · claude-opus-5-5');

    const { params, options } = calls[0];
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.system).toBe('SYS');
    expect(params.messages).toEqual([{ role: 'user', content: 'USER' }]);
    expect(params.output_config).toMatchObject({ effort: 'low', format: { type: 'json_schema' } });
    expect(options.signal).toBe(signal);
    // No fallback model and no extra features are requested.
    expect(Object.keys(params).sort()).toEqual(['max_tokens', 'messages', 'model', 'output_config', 'system']);
  });

  it('omits effort when set to default', async () => {
    const { client, calls } = fakeAnthropic({ deltas: ['{}'] });
    await new AnthropicProvider({ apiKey: 'k', model: 'm', effort: 'default', client }).rewrite({
      system: 's',
      user: 'u',
      onDelta: () => undefined,
    });
    expect(calls[0].params.output_config).not.toHaveProperty('effort');
  });

  it.each([
    ['refusal', 'refused'],
    ['max_tokens', 'truncated'],
    ['end_turn', 'complete'],
  ])('maps stop_reason %s to status %s', async (stop_reason, status) => {
    const { client } = fakeAnthropic({ deltas: ['x'], stop_reason });
    const response = await new AnthropicProvider({ apiKey: 'k', model: 'm', client }).rewrite({
      system: 's',
      user: 'u',
      onDelta: () => undefined,
    });
    expect(response.status).toBe(status);
  });

  it('throws mapped errors from the stream', async () => {
    const error = Anthropic.APIError.generate(401, { type: 'error', error: { type: 'authentication_error' } }, 'bad key', headers);
    const { client } = fakeAnthropic({ error });
    const provider = new AnthropicProvider({ apiKey: 'k', model: 'm', client });
    await expect(provider.rewrite({ system: 's', user: 'u', onDelta: () => undefined })).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('mapAnthropicError', () => {
  const gen = (status: number, type: string) =>
    Anthropic.APIError.generate(status, { type: 'error', error: { type, message: 'm' } }, 'm', headers);

  it.each<[string, unknown, ErrorKind]>([
    ['401', gen(401, 'authentication_error'), 'auth'],
    ['403', gen(403, 'permission_error'), 'provider'],
    ['404', gen(404, 'not_found_error'), 'model_unavailable'],
    ['429', gen(429, 'rate_limit_error'), 'rate_limit'],
    ['402', gen(402, 'billing_error'), 'quota'],
    ['400', gen(400, 'invalid_request_error'), 'provider'],
    ['500', gen(500, 'api_error'), 'provider'],
    ['529', gen(529, 'overloaded_error'), 'provider'],
    ['connection failure', new Anthropic.APIConnectionError({ message: 'offline' }), 'network'],
    ['connection timeout', new Anthropic.APIConnectionTimeoutError(), 'timeout'],
    ['user abort', new Anthropic.APIUserAbortError(), 'cancelled'],
    [
      'rate limit raised inside a stream',
      new Anthropic.APIError(undefined, { type: 'error', error: { type: 'rate_limit_error' } }, 'm', headers),
      'rate_limit',
    ],
    [
      'overload raised inside a stream',
      new Anthropic.APIError(undefined, { type: 'error', error: { type: 'overloaded_error' } }, 'm', headers),
      'provider',
    ],
  ])('maps %s', (_name, err, kind) => {
    expect(kindOf(mapAnthropicError(err, 'claude-x'))).toBe(kind);
  });

  it('offers the right follow-up actions', () => {
    expect((mapAnthropicError(gen(401, 'authentication_error'), 'm') as PolishError).actions).toEqual(['setAnthropicKey']);
    expect((mapAnthropicError(gen(429, 'rate_limit_error'), 'm') as PolishError).actions).toEqual(['retry']);
    expect((mapAnthropicError(gen(404, 'not_found_error'), 'm') as PolishError).actions).toEqual(['openSettings']);
  });

  it('never includes the API key in a message', () => {
    const err = Anthropic.APIError.generate(401, { type: 'error', error: { type: 'authentication_error' } }, 'invalid x-api-key', headers);
    const provider = new AnthropicProvider({ apiKey: 'sk-ant-SECRET', model: 'm' });
    expect(provider.label).not.toContain('SECRET');
    expect((mapAnthropicError(err, 'm') as PolishError).message).not.toContain('SECRET');
  });

  it('leaves PolishError and unknown errors untouched', () => {
    const own = new PolishError('refused', 'no');
    expect(mapAnthropicError(own, 'm')).toBe(own);
    const other = new Error('weird');
    expect(mapAnthropicError(other, 'm')).toBe(other);
  });
});

// ---------- OpenAI ----------

interface Chunk {
  choices: Array<{ delta?: { content?: string; refusal?: string }; finish_reason?: string | null }>;
}

function fakeOpenAI(result: { chunks?: Chunk[]; error?: unknown }) {
  const calls: Array<{ params: Record<string, unknown>; options: { signal?: AbortSignal } }> = [];
  const client = {
    chat: {
      completions: {
        async create(params: Record<string, unknown>, options: { signal?: AbortSignal }) {
          calls.push({ params, options });
          if (result.error) throw result.error;
          return (async function* () {
            for (const chunk of result.chunks ?? []) yield chunk;
          })();
        },
      },
    },
  };
  return { client: client as unknown as OpenAI, calls };
}

const content = (text: string): Chunk => ({ choices: [{ delta: { content: text } }] });
const finish = (reason: string): Chunk => ({ choices: [{ delta: {}, finish_reason: reason }] });

describe('OpenAIProvider', () => {
  it('streams text deltas and returns the full text', async () => {
    const { client, calls } = fakeOpenAI({
      chunks: [content('{"improvedPrompt":'), { choices: [] }, content('"x","changes":[]}'), finish('stop')],
    });
    const provider = new OpenAIProvider({ apiKey: 'k', model: 'gpt-x', client });
    const seen: string[] = [];

    const response = await provider.rewrite({ system: 'SYS', user: 'USER', onDelta: (d) => seen.push(d) });

    expect(seen).toEqual(['{"improvedPrompt":', '"x","changes":[]}']);
    expect(response).toEqual({ text: '{"improvedPrompt":"x","changes":[]}', status: 'complete' });
    const { params } = calls[0];
    expect(params.model).toBe('gpt-x');
    expect(params.stream).toBe(true);
    expect(params.messages).toEqual([
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'USER' },
    ]);
    expect(params.response_format).toMatchObject({ type: 'json_schema', json_schema: { strict: true } });
  });

  it.each([
    [[content('x'), finish('length')], 'truncated'],
    [[content('x'), finish('content_filter')], 'refused'],
    [[{ choices: [{ delta: { refusal: 'no' } }] }, finish('stop')], 'refused'],
  ])('maps the finish to a status', async (chunks, status) => {
    const { client } = fakeOpenAI({ chunks: chunks });
    const response = await new OpenAIProvider({ apiKey: 'k', model: 'm', client }).rewrite({
      system: 's',
      user: 'u',
      onDelta: () => undefined,
    });
    expect(response.status).toBe(status);
  });

  it('throws mapped errors', async () => {
    const { client } = fakeOpenAI({ error: OpenAI.APIError.generate(401, { message: 'bad' }, 'bad', headers) });
    const provider = new OpenAIProvider({ apiKey: 'k', model: 'm', client });
    await expect(provider.rewrite({ system: 's', user: 'u', onDelta: () => undefined })).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('mapOpenAIError', () => {
  const gen = (status: number, code?: string) => OpenAI.APIError.generate(status, { error: { message: 'm', code } }, 'm', headers);

  it.each<[string, unknown, ErrorKind]>([
    ['401', gen(401), 'auth'],
    ['403', gen(403), 'provider'],
    ['404', gen(404), 'model_unavailable'],
    ['429', gen(429), 'rate_limit'],
    ['429 insufficient_quota', gen(429, 'insufficient_quota'), 'quota'],
    ['400', gen(400), 'provider'],
    ['500', gen(500), 'provider'],
    ['connection failure', new OpenAI.APIConnectionError({ message: 'offline' }), 'network'],
    ['connection timeout', new OpenAI.APIConnectionTimeoutError(), 'timeout'],
    ['user abort', new OpenAI.APIUserAbortError(), 'cancelled'],
  ])('maps %s', (_name, err, kind) => {
    expect(kindOf(mapOpenAIError(err, 'gpt-x'))).toBe(kind);
  });
});

// ---------- selection ----------

describe('selectProvider', () => {
  const provider = (id: Provider['id']): Provider => ({ id, label: id, rewrite: async () => ({ text: '', status: 'complete' }) });

  function inputs(overrides: Partial<SelectionInputs>): SelectionInputs {
    return {
      choice: 'auto',
      anthropicKey: undefined,
      openaiKey: undefined,
      makeAnthropic: () => provider('anthropic'),
      makeOpenAI: () => provider('openai'),
      makeEditorModel: async () => undefined,
      ...overrides,
    };
  }

  it('auto prefers Anthropic, then OpenAI, then the editor model', async () => {
    expect((await selectProvider(inputs({ anthropicKey: 'a', openaiKey: 'o' }))).id).toBe('anthropic');
    expect((await selectProvider(inputs({ openaiKey: 'o' }))).id).toBe('openai');
    expect((await selectProvider(inputs({ makeEditorModel: async () => provider('vscode-lm') }))).id).toBe('vscode-lm');
  });

  it('auto with nothing configured asks for a key', async () => {
    await expect(selectProvider(inputs({}))).rejects.toMatchObject({
      kind: 'configuration',
      actions: ['setAnthropicKey', 'setOpenAIKey', 'openSettings'],
    });
  });

  it('an explicit choice never switches to another provider', async () => {
    await expect(selectProvider(inputs({ choice: 'anthropic', openaiKey: 'o' }))).rejects.toMatchObject({
      kind: 'configuration',
      actions: ['setAnthropicKey'],
    });
    await expect(selectProvider(inputs({ choice: 'openai', anthropicKey: 'a' }))).rejects.toMatchObject({
      kind: 'configuration',
      actions: ['setOpenAIKey'],
    });
    await expect(selectProvider(inputs({ choice: 'vscode-lm', anthropicKey: 'a' }))).rejects.toMatchObject({
      kind: 'configuration',
    });
  });

  it('treats a blank key as missing', async () => {
    await expect(selectProvider(inputs({ choice: 'anthropic', anthropicKey: '   ' }))).rejects.toMatchObject({
      kind: 'configuration',
    });
  });
});
