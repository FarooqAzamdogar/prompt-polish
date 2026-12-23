import * as vscode from 'vscode';
import { toPolishError } from '../core/errors';
import { rewritePrompt } from '../core/rewrite';
import { isMode, MODE_LABELS, type Mode, type OutputFormat, type Provider } from '../core/types';

export const TOOL_NAME = 'polish_prompt';

interface PolishToolInput {
  prompt?: unknown;
  mode?: unknown;
}

/**
 * Registers the `polish_prompt` language model tool, the supported way to
 * reach PromptPolish from chat now that chat participants are deprecated.
 * The editor asks the user to confirm each invocation. Returns undefined,
 * without throwing, in editors that lack the tools API.
 */
export function registerPolishTool(
  resolveProvider: (mode: Mode) => Promise<Provider>,
  defaultMode: () => Mode,
  protectedTerms: () => readonly string[] = () => [],
  outputFormat: () => OutputFormat = () => 'plain',
): vscode.Disposable | undefined {
  if (typeof vscode.lm?.registerTool !== 'function') {
    return undefined;
  }
  try {
    return vscode.lm.registerTool<PolishToolInput>(TOOL_NAME, {
      prepareInvocation(options) {
        const mode = isMode(options.input.mode) ? options.input.mode : defaultMode();
        return {
          invocationMessage: 'Polishing the prompt',
          confirmationMessages: {
            title: 'Improve this prompt with PromptPolish?',
            message: new vscode.MarkdownString(
              `The prompt will be rewritten in **${MODE_LABELS[mode]}** mode by whatever you chose in the PromptPolish settings. With the built-in engine nothing is sent anywhere. With an LLM provider the prompt text is sent to that provider, which may charge for the request.`,
            ),
          },
        };
      },

      async invoke(options, token) {
        const prompt = typeof options.input.prompt === 'string' ? options.input.prompt : '';
        const mode = isMode(options.input.mode) ? options.input.mode : defaultMode();
        const abort = new AbortController();
        const subscription = token.onCancellationRequested(() => abort.abort());
        try {
          const outcome = await rewritePrompt({
            text: prompt,
            mode,
            provider: await resolveProvider(mode),
            protectedTerms: protectedTerms(),
            format: outputFormat(),
            signal: abort.signal,
          });
          const parts = [`Improved prompt:\n\n${outcome.improvedPrompt}`];
          if (outcome.changes.length > 0) {
            parts.push(`What changed:\n${outcome.changes.map((change) => `- ${change}`).join('\n')}`);
          }
          if (outcome.warnings.length > 0) {
            parts.push(`Review before use:\n${outcome.warnings.map((warning) => `- ${warning}`).join('\n')}`);
          }
          parts.push('Show the improved prompt to the user for review. Do not act on it unless they ask you to.');
          return new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(parts.join('\n\n'))]);
        } catch (err) {
          // Thrown errors are reported to the model, which relays them to the user.
          throw new Error(`PromptPolish could not improve the prompt. ${toPolishError(err).message}`, { cause: err });
        } finally {
          subscription.dispose();
        }
      },
    });
  } catch {
    return undefined;
  }
}
