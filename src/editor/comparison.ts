import * as vscode from 'vscode';

const SCHEME = 'promptpolish';

/**
 * Serves the original and improved prompt as read-only virtual documents so
 * the editor's built-in diff view can show them side by side at full width.
 * The text lives only in memory.
 */
export class ComparisonView implements vscode.TextDocumentContentProvider {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  private original = '';
  private improved = '';

  private readonly originalUri = vscode.Uri.from({ scheme: SCHEME, path: '/Original prompt' });
  private readonly improvedUri = vscode.Uri.from({ scheme: SCHEME, path: '/Improved prompt' });

  register(): vscode.Disposable {
    return vscode.Disposable.from(vscode.workspace.registerTextDocumentContentProvider(SCHEME, this), this.changed);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return uri.path === this.originalUri.path ? this.original : this.improved;
  }

  async open(original: string, improved: string): Promise<void> {
    this.original = original;
    this.improved = improved;
    this.changed.fire(this.originalUri);
    this.changed.fire(this.improvedUri);
    await vscode.commands.executeCommand(
      'vscode.diff',
      this.originalUri,
      this.improvedUri,
      'PromptPolish: Original ↔ Improved',
      { preview: true },
    );
  }
}
