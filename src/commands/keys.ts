import * as vscode from 'vscode';
import { PolishError } from '../core/errors';

export type KeyProvider = 'anthropic' | 'openai';

const SECRET_NAMES: Record<KeyProvider, string> = {
  anthropic: 'promptPolish.anthropicApiKey',
  openai: 'promptPolish.openaiApiKey',
};

const LABELS: Record<KeyProvider, string> = { anthropic: 'Anthropic', openai: 'OpenAI' };

function validateKey(input: string): string | undefined {
  const value = input.trim();
  if (!value) return 'Enter an API key.';
  if (/\s/u.test(value)) return 'Paste just the key, without spaces or line breaks.';
  return undefined;
}

/**
 * API keys live only in the editor's SecretStorage. They are never written
 * to settings, logs, or the webview.
 */
export class KeyStore {
  private readonly changed = new vscode.EventEmitter<KeyProvider>();
  private readonly listener: vscode.Disposable;
  /** Includes changes made in another editor window. Never exposes the value. */
  readonly onDidChange = this.changed.event;

  constructor(private readonly secrets: vscode.SecretStorage) {
    this.listener = secrets.onDidChange(({ key }) => {
      if (key === SECRET_NAMES.anthropic) this.changed.fire('anthropic');
      if (key === SECRET_NAMES.openai) this.changed.fire('openai');
    });
  }

  async get(provider: KeyProvider): Promise<string | undefined> {
    try {
      return await this.secrets.get(SECRET_NAMES[provider]);
    } catch {
      throw new PolishError('configuration', 'Cannot read the editor’s secret storage. Unlock it and try again or choose Built-in in settings.', ['openSettings']);
    }
  }

  async has(provider: KeyProvider): Promise<boolean> {
    return Boolean((await this.get(provider))?.trim());
  }

  /** Prompts for a key with masked input and stores it, replacing any existing one. */
  async promptAndStore(provider?: KeyProvider): Promise<boolean> {
    const target = provider ?? (await pickProvider('Which API key do you want to set?'));
    if (!target) return false;

    const value = await vscode.window.showInputBox({
      title: `PromptPolish: ${LABELS[target]} API key`,
      prompt: `Paste your ${LABELS[target]} API key. This replaces any saved key for this provider. Your editor keeps it in secret storage.`,
      password: true,
      ignoreFocusOut: true,
      validateInput: validateKey,
    });
    if (value === undefined || validateKey(value)) return false;

    try {
      await this.secrets.store(SECRET_NAMES[target], value.trim());
    } catch {
      void vscode.window.showErrorMessage('PromptPolish could not save the key. Check your editor’s secret storage and try again.');
      return false;
    }
    void vscode.window.showInformationMessage(`PromptPolish: ${LABELS[target]} API key saved. The provider will check it on your next request.`);
    return true;
  }

  async promptAndDelete(): Promise<void> {
    const target = await pickProvider('Which API key do you want to remove?');
    if (!target) return;
    const label = LABELS[target];
    try {
      if (!(await this.has(target))) {
        void vscode.window.showInformationMessage(`PromptPolish: No ${label} API key is saved in this editor.`);
        return;
      }
      const answer = await vscode.window.showWarningMessage(
        `Remove the saved ${label} API key from PromptPolish?`,
        { modal: true, detail: 'The key stays active with the provider. To disable it everywhere, revoke it in your provider account.' },
        'Remove',
      );
      if (answer !== 'Remove') return;
      await this.secrets.delete(SECRET_NAMES[target]);
    } catch {
      void vscode.window.showErrorMessage('PromptPolish could not remove the key. Check your editor’s secret storage and try again.');
      return;
    }
    void vscode.window.showInformationMessage(`PromptPolish: ${label} API key removed from this editor.`);
  }

  dispose(): void {
    this.listener.dispose();
    this.changed.dispose();
  }
}

async function pickProvider(title: string): Promise<KeyProvider | undefined> {
  const picked = await vscode.window.showQuickPick(
    [
      { label: 'Anthropic', value: 'anthropic' as const },
      { label: 'OpenAI', value: 'openai' as const },
    ],
    { title: `PromptPolish: ${title}` },
  );
  return picked?.value;
}
