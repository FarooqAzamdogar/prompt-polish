import * as vscode from 'vscode';

export type KeyProvider = 'anthropic' | 'openai';

const SECRET_NAMES: Record<KeyProvider, string> = {
  anthropic: 'promptPolish.anthropicApiKey',
  openai: 'promptPolish.openaiApiKey',
};

const LABELS: Record<KeyProvider, string> = { anthropic: 'Anthropic', openai: 'OpenAI' };

/**
 * API keys live only in the editor's SecretStorage. They are never written
 * to settings, logs, or the webview.
 */
export class KeyStore {
  private readonly changed = new vscode.EventEmitter<void>();
  /** Fires after a key is stored or deleted. */
  readonly onDidChange = this.changed.event;

  constructor(private readonly secrets: vscode.SecretStorage) {}

  async get(provider: KeyProvider): Promise<string | undefined> {
    return this.secrets.get(SECRET_NAMES[provider]);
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
      prompt: `Paste your ${LABELS[target]} API key. It is kept in your editor's secret storage, not in settings. ${LABELS[target]} bills you for usage.`,
      password: true,
      ignoreFocusOut: true,
      validateInput: (input) => (input.trim() ? undefined : 'Enter an API key.'),
    });
    if (!value?.trim()) return false;

    await this.secrets.store(SECRET_NAMES[target], value.trim());
    this.changed.fire();
    void vscode.window.showInformationMessage(`PromptPolish: ${LABELS[target]} API key saved.`);
    return true;
  }

  async promptAndDelete(): Promise<void> {
    const target = await pickProvider('Which API key do you want to remove?');
    if (!target) return;
    await this.secrets.delete(SECRET_NAMES[target]);
    this.changed.fire();
    void vscode.window.showInformationMessage(`PromptPolish: ${LABELS[target]} API key removed.`);
  }

  dispose(): void {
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
