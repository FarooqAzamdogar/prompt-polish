import Anthropic from '@anthropic-ai/sdk';
import { CANCELLED_MESSAGE, isAbortError, PolishError } from '../core/errors';
import { RESPONSE_SCHEMA } from '../core/policy';
import type { Provider, ProviderRequest, ProviderResponse } from '../core/types';

export type AnthropicEffort = 'low' | 'medium' | 'high' | 'default';

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  effort?: AnthropicEffort;
  /** Injected in tests. */
  client?: Anthropic;
}

export class AnthropicProvider implements Provider {
  readonly id = 'anthropic' as const;
  readonly label: string;
  readonly model: string;
  private readonly client: Anthropic;
  private readonly effort: AnthropicEffort;

  constructor(options: AnthropicProviderOptions) {
    this.model = options.model;
    this.effort = options.effort ?? 'low';
    this.label = `Anthropic · ${options.model}`;
    // The SDK retries connection errors, 429 and 5xx up to maxRetries times and honors Retry-After.
    this.client = options.client ?? new Anthropic({
      apiKey: options.apiKey,
      baseURL: 'https://api.anthropic.com',
      fetchOptions: { redirect: 'error' },
      maxRetries: 2,
      timeout: 90_000,
    });
  }

  async rewrite(request: ProviderRequest): Promise<ProviderResponse> {
    try {
      const message = await this.client.messages
        .stream(
          {
            model: this.model,
            max_tokens: 32000,
            system: request.system,
            messages: [{ role: 'user', content: request.user }],
            output_config: {
              ...(this.effort === 'default' ? {} : { effort: this.effort }),
              format: { type: 'json_schema', schema: RESPONSE_SCHEMA },
            },
          },
          { signal: request.signal },
        )
        .on('text', (delta) => request.onDelta(delta))
        .finalMessage();

      let text = '';
      for (const block of message.content) {
        if (block.type === 'text') text += block.text;
      }
      const status =
        message.stop_reason === 'refusal' ? 'refused' : message.stop_reason === 'max_tokens' ? 'truncated' : 'complete';
      // Fakes in tests and some gateways omit usage; the real API always sends it.
      const usage = message.usage as { input_tokens?: number; output_tokens?: number } | undefined;
      return {
        text,
        status,
        usage:
          typeof usage?.input_tokens === 'number' && typeof usage.output_tokens === 'number'
            ? { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens }
            : undefined,
      };
    } catch (err) {
      throw mapAnthropicError(err, this.model);
    }
  }
}

/** Error events inside a stream arrive as a bare APIError; read the API's own error type. */
function apiErrorType(err: { error?: unknown }): string | undefined {
  const body = err.error as { type?: unknown; error?: { type?: unknown } } | undefined;
  const type = body?.error?.type ?? body?.type;
  return typeof type === 'string' ? type : undefined;
}

export function mapAnthropicError(err: unknown, model: string): unknown {
  if (err instanceof PolishError) {
    return err;
  }
  if (err instanceof Anthropic.APIUserAbortError || isAbortError(err)) {
    return new PolishError('cancelled', CANCELLED_MESSAGE);
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return new PolishError(
      'auth',
      'Anthropic rejected the API key. Check that it is correct and still active, then set it again.',
      ['setAnthropicKey'],
    );
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new PolishError(
      'provider',
      `Your Anthropic API key is not allowed to use "${model}". Choose another model in settings or check the key's workspace.`,
      ['openSettings', 'setAnthropicKey'],
    );
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new PolishError(
      'model_unavailable',
      `Anthropic does not recognize the model "${model}", or your account cannot use it. Check promptPolish.anthropic.model in settings.`,
      ['openSettings'],
    );
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new PolishError(
      'rate_limit',
      'Anthropic rate limit reached. Your text is unchanged. Wait a moment and try again.',
      ['retry'],
    );
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new PolishError('timeout', 'Anthropic took too long to respond. Your text is unchanged. You can try again.', ['retry']);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new PolishError(
      'network',
      'Could not reach Anthropic. Check your internet connection or proxy, then try again. Your text is unchanged.',
      ['retry'],
    );
  }
  if (err instanceof Anthropic.APIError) {
    const type = apiErrorType(err);
    if (type === 'rate_limit_error') {
      return new PolishError(
        'rate_limit',
        'Anthropic rate limit reached. Your text is unchanged. Wait a moment and try again.',
        ['retry'],
      );
    }
    if (type === 'overloaded_error' || (typeof err.status === 'number' && err.status >= 500)) {
      return new PolishError(
        'provider',
        'Anthropic is temporarily overloaded or unavailable. Your text is unchanged. Try again shortly.',
        ['retry'],
      );
    }
    if (type === 'billing_error' || err.status === 402) {
      return new PolishError(
        'quota',
        'Anthropic reported a billing problem with this account. Check your plan and credit balance in the Claude Console.',
      );
    }
    if (err.status === 400) {
      return new PolishError(
        'provider',
        'Anthropic rejected the request. If you use an older model, set promptPolish.anthropic.effort to "default".',
        ['openSettings'],
      );
    }
    return new PolishError('provider', 'Anthropic could not complete the request. Check your model settings.', ['retry', 'openSettings']);
  }
  return err;
}
