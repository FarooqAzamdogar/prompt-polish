export type ErrorKind =
  | 'empty_input'
  | 'too_long'
  | 'configuration' // no provider or key set up, or a setting is wrong
  | 'auth' // key rejected, or consent for the editor's models not given
  | 'model_unavailable'
  | 'rate_limit'
  | 'quota'
  | 'network'
  | 'timeout'
  | 'cancelled'
  | 'invalid_output' // malformed, truncated, or failed the protected-literal check
  | 'refused'
  | 'provider';

/** A follow-up the UI can offer next to the error message. */
export type ErrorAction = 'setAnthropicKey' | 'setOpenAIKey' | 'openSettings' | 'retry';

export const ERROR_ACTIONS: readonly ErrorAction[] = ['setAnthropicKey', 'setOpenAIKey', 'openSettings', 'retry'];

/**
 * Every failure the user can see is a PolishError. `message` is written for
 * the user and never contains an API key or the prompt text.
 */
export class PolishError extends Error {
  readonly kind: ErrorKind;
  readonly actions: ErrorAction[];

  constructor(kind: ErrorKind, message: string, actions: ErrorAction[] = []) {
    super(message);
    this.name = 'PolishError';
    this.kind = kind;
    this.actions = actions;
  }
}

export function toPolishError(err: unknown): PolishError {
  if (err instanceof PolishError) {
    return err;
  }
  // Unknown failures can contain request headers or the provider's response body.
  return new PolishError('provider', 'Something went wrong while improving the prompt. Check your provider settings and try again.', ['retry']);
}

/** True for abort errors raised by fetch, the SDKs, or an AbortSignal. */
export function isAbortError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  return err.name === 'AbortError' || err.name === 'APIUserAbortError';
}

export const CANCELLED_MESSAGE = 'Cancelled. Your text is unchanged.';
