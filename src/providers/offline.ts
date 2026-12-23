import { PolishError } from '../core/errors';
import type { Provider, ProviderRequest, ProviderResponse } from '../core/types';
import { polishOffline } from '../offline/engine';
import { Speller } from '../offline/speller';

export const OFFLINE_LABEL = 'Built-in rules · no AI, nothing sent';

/**
 * The built-in engine behind the common provider interface. It makes no
 * network request and needs no key: the prompt never leaves this computer.
 * The word list is loaded the first time it is needed.
 */
export class OfflineProvider implements Provider {
  readonly id = 'offline' as const;
  readonly label = OFFLINE_LABEL;
  readonly local = true;
  private speller: Speller | undefined;

  /** `loadWords` returns English words ordered from most to least common. */
  constructor(private readonly loadWords: () => readonly string[]) {}

  rewrite(request: ProviderRequest): Promise<ProviderResponse> {
    try {
      const input = JSON.parse(request.user) as { roughPrompt?: unknown };
      if (typeof input.roughPrompt !== 'string') throw new Error('The request holds no prompt.');
      this.speller ??= new Speller(this.loadWords());
      const result = polishOffline(
        input.roughPrompt,
        request.task?.mode ?? 'improve',
        this.speller,
        request.task?.refinement,
        request.task?.format,
      );
      const text = JSON.stringify(result);
      request.onDelta(text);
      return Promise.resolve({ text, status: 'complete' });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return Promise.reject(new PolishError('provider', `The built-in engine could not process this prompt: ${detail} Your text is unchanged.`));
    }
  }
}

/** Turns the bundled word-list file into the list the engine needs. */
export function parseWordList(content: string): string[] {
  return content.split(/\r?\n/).filter(Boolean);
}
