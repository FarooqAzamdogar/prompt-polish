import OpenAI from 'openai';
import { CANCELLED_MESSAGE, isAbortError, PolishError } from '../core/errors';
import { RESPONSE_SCHEMA } from '../core/policy';
import type { Provider, ProviderRequest, ProviderResponse, TokenUsage } from '../core/types';
import { LOCAL_PLACEHOLDER_KEY, localEndpoint } from './local';

/** Only a loopback server may use HTTP. Put credentials in secret storage. */
function providerUrl(baseUrl: string | undefined): string {
  const value = baseUrl?.trim() || 'https://api.openai.com/v1';
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || url.username || url.password || (url.protocol !== 'https:' && !localEndpoint(value))) {
    throw new PolishError(
      'configuration',
      'Check the OpenAI base URL. Use HTTPS for a remote server and leave credentials out of the address.',
      ['openSettings'],
    );
  }
  return value;
}

export interface OpenAIProviderOptions {
  /** May be empty when `baseUrl` points at a model server on this machine. */
  apiKey: string;
  model: string;
  baseUrl?: string;
  /** Injected in tests. */
  client?: OpenAI;
}

export class OpenAIProvider implements Provider {
  readonly id = 'openai' as const;
  readonly label: string;
  readonly model: string;
  /** True when the base URL points at this machine. */
  readonly local: boolean;
  /** How error messages name the service: "OpenAI", or the local server's address. */
  private readonly service: string;
  private readonly client: OpenAI;

  constructor(options: OpenAIProviderOptions) {
    this.model = options.model;
    const baseURL = providerUrl(options.baseUrl);
    const endpoint = localEndpoint(baseURL);
    this.local = endpoint !== undefined;
    this.service = endpoint ? `the local model server at ${endpoint}` : 'OpenAI';
    this.label = endpoint ? `Local · ${options.model} (${endpoint})` : `OpenAI · ${options.model}`;
    this.client =
      options.client ?? new OpenAI({
        // A user can switch to a loopback server while a cloud key is still saved.
        apiKey: this.local ? LOCAL_PLACEHOLDER_KEY : options.apiKey.trim(),
        baseURL,
        fetchOptions: { redirect: 'error' },
        // The SDK retries connection errors, 429 and 5xx up to maxRetries times and honors Retry-After.
        maxRetries: 2,
        timeout: 90_000,
      });
  }

  async rewrite(request: ProviderRequest): Promise<ProviderResponse> {
    try {
      const stream = await this.client.chat.completions.create(
        {
          model: this.model,
          stream: true,
          // Ask for token counts in the final chunk.
          stream_options: { include_usage: true },
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.user },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'polished_prompt', strict: true, schema: RESPONSE_SCHEMA },
          },
        },
        { signal: request.signal },
      );

      let text = '';
      let refused = false;
      let finishReason: string | null | undefined;
      let usage: TokenUsage | undefined;
      for await (const chunk of stream) {
        if (chunk.usage && typeof chunk.usage.prompt_tokens === 'number' && typeof chunk.usage.completion_tokens === 'number') {
          usage = { inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens };
        }
        const choice = chunk.choices?.[0];
        if (!choice) continue;
        if (choice.delta?.refusal) refused = true;
        const delta = choice.delta?.content;
        if (delta) {
          text += delta;
          request.onDelta(delta);
        }
        if (choice.finish_reason) finishReason = choice.finish_reason;
      }

      const status =
        refused || finishReason === 'content_filter' ? 'refused' : finishReason === 'length' ? 'truncated' : 'complete';
      return { text, status, usage };
    } catch (err) {
      throw mapOpenAIError(err, this.model, this.local ? this.service : undefined);
    }
  }
}

/** `localService` names a model server on this machine; its failures need different advice. */
export function mapOpenAIError(err: unknown, model: string, localService?: string): unknown {
  if (err instanceof PolishError) {
    return err;
  }
  if (localService) return mapLocalError(err, model, localService);
  if (err instanceof OpenAI.APIUserAbortError || isAbortError(err)) {
    return new PolishError('cancelled', CANCELLED_MESSAGE);
  }
  if (err instanceof OpenAI.AuthenticationError) {
    return new PolishError(
      'auth',
      'OpenAI rejected the API key. Check that it is correct and still active, then set it again.',
      ['setOpenAIKey'],
    );
  }
  if (err instanceof OpenAI.PermissionDeniedError) {
    return new PolishError(
      'provider',
      `Your OpenAI API key is not allowed to use "${model}". Choose another model in settings or check the key's project.`,
      ['openSettings', 'setOpenAIKey'],
    );
  }
  if (err instanceof OpenAI.NotFoundError) {
    return new PolishError(
      'model_unavailable',
      `OpenAI does not recognize the model "${model}", or your account cannot use it. Check promptPolish.openai.model in settings.`,
      ['openSettings'],
    );
  }
  if (err instanceof OpenAI.RateLimitError) {
    if (err.code === 'insufficient_quota') {
      return new PolishError(
        'quota',
        'Your OpenAI account is out of quota. Check your plan and billing details on the OpenAI platform.',
      );
    }
    return new PolishError('rate_limit', 'OpenAI rate limit reached. Your text is unchanged. Wait a moment and try again.', [
      'retry',
    ]);
  }
  if (err instanceof OpenAI.APIConnectionTimeoutError) {
    return new PolishError('timeout', 'OpenAI took too long to respond. Your text is unchanged. You can try again.', ['retry']);
  }
  if (err instanceof OpenAI.APIConnectionError) {
    return new PolishError(
      'network',
      'Could not reach OpenAI. Check your internet connection or proxy, then try again. Your text is unchanged.',
      ['retry'],
    );
  }
  if (err instanceof OpenAI.APIError) {
    if (typeof err.status === 'number' && err.status >= 500) {
      return new PolishError('provider', 'OpenAI is temporarily unavailable. Your text is unchanged. Try again shortly.', [
        'retry',
      ]);
    }
    if (err.status === 400) {
      return new PolishError(
        'provider',
        'OpenAI rejected the request. Choose a model that supports structured output in settings.',
        ['openSettings'],
      );
    }
    return new PolishError('provider', 'OpenAI could not complete the request. Check your model settings.', ['retry', 'openSettings']);
  }
  return new PolishError('provider', 'The OpenAI request failed. Check your provider settings.', ['openSettings']);
}

function mapLocalError(err: unknown, model: string, service: string): unknown {
  const capitalized = service.charAt(0).toUpperCase() + service.slice(1);
  if (err instanceof OpenAI.APIUserAbortError || isAbortError(err)) {
    return new PolishError('cancelled', CANCELLED_MESSAGE);
  }
  if (err instanceof OpenAI.APIConnectionTimeoutError) {
    return new PolishError(
      'timeout',
      `${capitalized} took too long to respond. Local models can be slow on the first request while they load. Your text is unchanged.`,
      ['retry'],
    );
  }
  if (err instanceof OpenAI.APIConnectionError) {
    return new PolishError(
      'network',
      `Could not reach ${service}. Check that it is running and that promptPolish.openai.baseUrl is correct. Your text is unchanged.`,
      ['retry', 'openSettings'],
    );
  }
  if (err instanceof OpenAI.NotFoundError) {
    return new PolishError(
      'model_unavailable',
      `${capitalized} does not have the model "${model}". Download it there, or set promptPolish.openai.model to one it has.`,
      ['openSettings'],
    );
  }
  if (err instanceof OpenAI.APIError) {
    if (err.status === 400) {
      return new PolishError(
        'provider',
        `${capitalized} rejected the request. Choose a model that supports structured output (JSON schema).`,
        ['openSettings'],
      );
    }
    return new PolishError('provider', `${capitalized} could not complete the request. Check its settings.`, ['retry', 'openSettings']);
  }
  return new PolishError('provider', `Could not use ${service}. Check your model settings.`, ['openSettings']);
}
