import { StreamAccumulator } from '../validation/stream';
import { parseRewritePayload } from '../validation/schema';
import { CANCELLED_MESSAGE, isAbortError, PolishError, toPolishError } from './errors';
import { stripBlankLabels } from './brief';
import { checkFidelity } from './fidelity';
import {
  buildSystemPrompt,
  buildUserMessage,
  DEFAULT_POLICY,
  type FileContext,
  type PolicyVersion,
  type Refinement,
} from './policy';
import { protect, restore, restorePartial, validateTokens } from './protect';
import type { Mode, OutputFormat, Provider, RewriteOutcome } from './types';

/** Above this the request is refused instead of being silently cut short. */
export const MAX_INPUT_CHARS = 60_000;
/** Total time allowed for one rewrite, including the provider's own retries. */
export const REQUEST_TIMEOUT_MS = 120_000;

export interface RewriteOptions {
  text: string;
  mode: Mode;
  provider: Provider;
  policy?: PolicyVersion;
  /** Receives the unverified improved prompt as far as it has streamed in. */
  onPreview?: (improvedSoFar: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Extra literals the user wants kept exactly, already cleaned with `normalizeTerms`. */
  protectedTerms?: readonly string[];
  /** A change the author asked for after seeing an earlier rewrite of the same text. */
  refinement?: Refinement;
  /** The author's standing instructions from settings, already cleaned. */
  instructions?: string;
  /** The open file's name and language. Present only when the author turned that on. */
  context?: FileContext;
  /** How section labels are written. Defaults to plain "Label:" lines. */
  format?: OutputFormat;
  /** Injected in tests to make token nonces predictable. */
  random?: () => number;
}

/** Size limits for the reply, scaled to the input so a runaway response is stopped. */
function outputBudget(inputChars: number): { prompt: number; stream: number } {
  const prompt = Math.max(6_000, inputChars * 8);
  return { prompt, stream: prompt * 2 + 4_000 };
}

/**
 * The whole rewrite, independent of the editor: validate the input, protect
 * literals, call the provider, stream an unverified preview, then accept the
 * reply only if it passes the schema and every protected token is intact.
 * Throws PolishError; the caller's original text is never modified.
 */
export async function rewritePrompt(options: RewriteOptions): Promise<RewriteOutcome> {
  const { text, mode, provider, onPreview } = options;
  const policy = options.policy ?? DEFAULT_POLICY;

  if (!text.trim()) {
    throw new PolishError('empty_input', 'There is no prompt to improve. Type one in the panel, or select text in the editor first.');
  }
  if (!stripBlankLabels(text).trim()) {
    throw new PolishError('empty_input', 'The prompt holds only empty labels. Fill in at least one line, then improve it again.');
  }
  if (text.length > MAX_INPUT_CHARS) {
    throw new PolishError(
      'too_long',
      `This text is ${text.length.toLocaleString('en-US')} characters, over the ${MAX_INPUT_CHARS.toLocaleString('en-US')} limit for one prompt. Nothing was sent. Select a smaller part and try again.`,
    );
  }

  const protection = protect(text, options.random, options.protectedTerms);
  const budget = outputBudget(text.length);
  const accumulator = new StreamAccumulator(budget.stream);

  const timeout = AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  let lastPreview = '';
  let streamFailure: unknown;
  const abortOnOverflow = new AbortController();

  let response;
  try {
    response = await provider.rewrite({
      system: buildSystemPrompt(mode, policy, {
        refinement: options.refinement,
        instructions: options.instructions,
        context: options.context,
        format: options.format,
      }),
      user: buildUserMessage(protection, options.context),
      task: { mode, refinement: options.refinement, format: options.format },
      signal: AbortSignal.any([signal, abortOnOverflow.signal]),
      onDelta: (delta) => {
        if (streamFailure) return;
        try {
          accumulator.push(delta);
        } catch (err) {
          streamFailure = err;
          abortOnOverflow.abort();
          return;
        }
        if (!onPreview) return;
        const preview = restorePartial(accumulator.preview().text, protection);
        if (preview !== lastPreview) {
          lastPreview = preview;
          onPreview(preview);
        }
      },
    });
  } catch (err) {
    if (streamFailure) throw toPolishError(streamFailure);
    if (options.signal?.aborted) throw new PolishError('cancelled', CANCELLED_MESSAGE);
    if (timeout.aborted) {
      throw new PolishError(
        'timeout',
        `${provider.label} did not finish within ${Math.round((options.timeoutMs ?? REQUEST_TIMEOUT_MS) / 1000)} seconds. Your text is unchanged. You can try again.`,
        ['retry'],
      );
    }
    if (isAbortError(err)) throw new PolishError('cancelled', CANCELLED_MESSAGE);
    throw toPolishError(err);
  }

  if (streamFailure) throw toPolishError(streamFailure);
  if (response.status === 'refused') {
    throw new PolishError(
      'refused',
      'The model declined to rewrite this prompt. Your text is unchanged. You can choose a different model or provider in settings.',
      ['openSettings'],
    );
  }
  if (response.status === 'truncated') {
    throw new PolishError(
      'invalid_output',
      "The model's reply was cut off before it finished, so nothing was changed. Your text is intact. Try again, or use a shorter selection.",
      ['retry'],
    );
  }

  const payload = parseRewritePayload(response.text || accumulator.text, budget.prompt);

  const problems = validateTokens(payload.improvedPrompt, protection);
  if (problems.length > 0) {
    throw new PolishError(
      'invalid_output',
      'The model altered or dropped code, paths or other protected text, so its rewrite was rejected. Your text is intact. You can try again.',
      ['retry'],
    );
  }

  const improvedPrompt = restore(payload.improvedPrompt, protection);
  return {
    improvedPrompt,
    changes: payload.changes,
    warnings: checkFidelity({
      original: text,
      protectedOutput: payload.improvedPrompt,
      restoredOutput: improvedPrompt,
      protection,
      mode,
      allowed: options.context ? [options.context.fileName] : [],
      format: options.format,
    }),
    providerLabel: provider.label,
    usage: response.usage,
    local: provider.local === true,
    providerId: provider.id,
    model: provider.model,
    mode,
    policyVersion: policy,
    refinement: options.refinement,
    format: options.format ?? 'plain',
    usedInstructions: Boolean(options.instructions),
    context: options.context,
  };
}
