import { PolishError } from '../core/errors';
import type { Provider } from '../core/types';

export type ProviderChoice = 'offline' | 'auto' | 'anthropic' | 'openai' | 'vscode-lm';

type KeySource = string | undefined | (() => Promise<string | undefined>);

async function readKey(source: KeySource): Promise<string | undefined> {
  const value = typeof source === 'function' ? await source() : source;
  return value?.trim();
}

/**
 * Everything provider selection needs, passed in as plain values and
 * factories so the rules can be unit tested without VS Code.
 */
export interface SelectionInputs {
  choice: ProviderChoice;
  /** Delay secret storage access until the selected provider actually needs it. */
  anthropicKey: KeySource;
  openaiKey: KeySource;
  /** True when the OpenAI base URL points at a model server on this machine, which needs no key. */
  openaiIsLocal?: boolean;
  makeAnthropic: (apiKey: string) => Provider;
  makeOpenAI: (apiKey: string) => Provider;
  /** Resolves to undefined when the editor has no language model to offer. */
  makeEditorModel: () => Promise<Provider | undefined>;
  /** The built-in engine, which needs no key and no network. */
  makeOffline?: () => Provider;
}

export async function selectProvider(inputs: SelectionInputs): Promise<Provider> {
  switch (inputs.choice) {
    case 'offline':
      if (!inputs.makeOffline) throw new PolishError('configuration', 'The built-in engine is not available in this build.', ['openSettings']);
      return inputs.makeOffline();

    case 'anthropic': {
      const anthropicKey = await readKey(inputs.anthropicKey);
      if (!anthropicKey) {
        throw new PolishError('configuration', 'No Anthropic API key is set. Add your key to start improving prompts.', [
          'setAnthropicKey',
        ]);
      }
      return inputs.makeAnthropic(anthropicKey);
    }

    case 'openai': {
      if (inputs.openaiIsLocal) return inputs.makeOpenAI('');
      const openaiKey = await readKey(inputs.openaiKey);
      if (!openaiKey) {
        throw new PolishError('configuration', 'No OpenAI API key is set. Add your key to start improving prompts.', [
          'setOpenAIKey',
        ]);
      }
      return inputs.makeOpenAI(openaiKey);
    }

    case 'vscode-lm': {
      const provider = await inputs.makeEditorModel();
      if (!provider) {
        throw new PolishError(
          'configuration',
          'No editor model is available. Check the account and model in your editor, or choose Built-in to work offline.',
          ['openSettings'],
        );
      }
      return provider;
    }

    case 'auto': {
      const anthropicKey = await readKey(inputs.anthropicKey);
      if (anthropicKey) return inputs.makeAnthropic(anthropicKey);
      if (inputs.openaiIsLocal) return inputs.makeOpenAI('');
      const openaiKey = await readKey(inputs.openaiKey);
      if (openaiKey) return inputs.makeOpenAI(openaiKey);
      const provider = await inputs.makeEditorModel();
      if (provider) return provider;
      // Nothing else is set up: the built-in engine always works.
      if (inputs.makeOffline) return inputs.makeOffline();
      throw new PolishError(
        'configuration',
        'PromptPolish needs an LLM to rewrite prompts. Add an Anthropic or OpenAI API key, or point promptPolish.openai.baseUrl at a local model server.',
        ['setAnthropicKey', 'setOpenAIKey', 'openSettings'],
      );
    }
    default:
      throw new PolishError('configuration', 'Choose a valid PromptPolish provider in settings.', ['openSettings']);
  }
}
