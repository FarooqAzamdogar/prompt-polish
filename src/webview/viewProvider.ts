import * as vscode from 'vscode';
import type { ErrorAction } from '../core/errors';
import type { Mode, OutputFormat } from '../core/types';
import type { Refinement } from '../core/policy';
import { parseWebviewMessage, type PanelState, type SecretDecision } from './protocol';

export const VIEW_ID = 'promptPolish.panel';

export interface PanelHandlers {
  improve(text: string, mode: Mode): void;
  cancel(): void;
  clear(): void;
  copy(text: string): void;
  replaceSelection(text: string): void;
  sendToTerminal(text: string): void;
  compare(text: string): void;
  errorAction(action: ErrorAction): void;
  modeChanged(mode: Mode): void;
  /** Undo one change of the diff, given the improved prompt as shown. */
  revertChange(index: number, text: string): void;
  /** Put the accepted rewrite back after edits. */
  restoreRewrite(): void;
  openHistory(id: number): void;
  clearHistory(): void;
  /** What to do with a prompt that looks like it holds a secret. */
  secretDecision(decision: SecretDecision): void;
  /** Rewrite again with the user's answers to the open questions. */
  answerQuestions(answers: string[]): void;
  refine(kind: Refinement): void;
  setContext(enabled: boolean): void;
  formatChanged(format: OutputFormat): void;
  /** Keep this text in the saved prompts. */
  savePrompt(text: string): void;
  openSaved(id: string): void;
  deleteSaved(id: string): void;
  pinSaved(id: string): void;
  exportLibrary(): void;
  importLibrary(): void;
  /** Write this text as a reusable command file. */
  exportPrompt(text: string): void;
  useTemplate(text: string): void;
  addInstructions(text: string): void;
  addSelection(text: string): void;
  addFiles(text: string): void;
  addChanges(text: string): void;
  /** Add to the prompt, given its text as currently typed. */
  addBlanks(text: string): void;
  addFile(text: string): void;
  addProblems(text: string): void;
  /** The user typed in one of the boxes. */
  edited(field: 'original' | 'improved', text: string): void;
  /** The view became visible; a good moment to refresh setup status. */
  shown(): void;
}

export function initialPanelState(mode: Mode): PanelState {
  return {
    mode,
    phase: 'idle',
    original: '',
    improved: '',
    originalRev: 0,
    improvedRev: 0,
    verified: false,
    edited: false,
    changes: [],
    warnings: [],
    diff: null,
    diffSummary: '',
    providerLabel: '',
    usage: '',
    history: [],
    error: null,
    needsSetup: false,
    canReplace: false,
    secretWarning: null,
    questions: [],
    hints: [],
    contextEnabled: false,
    contextLabel: '',
    refinements: [],
    brief: null,
    format: 'plain',
    saved: [],
    pathTips: [],
  };
}

/** The sidebar view. Holds the panel state and mirrors it into the webview. */
export class PolishViewProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | undefined;
  private state: PanelState;

  constructor(
    private readonly extensionUri: vscode.Uri,
    initialMode: Mode,
    private readonly handlers: PanelHandlers,
  ) {
    this.state = initialPanelState(initialMode);
  }

  get current(): Readonly<PanelState> {
    return this.state;
  }

  /** Merges a change into the state and re-renders the panel if it is visible. */
  update(patch: Partial<PanelState>): void {
    this.state = { ...this.state, ...patch };
    this.push();
  }

  /** Records text the user typed, without echoing it back to the webview. */
  recordEdit(field: 'original' | 'improved', text: string): void {
    this.state = { ...this.state, [field]: text };
  }

  setOriginal(text: string): void {
    this.update({ original: text, originalRev: this.state.originalRev + 1 });
  }

  setImproved(text: string, patch: Partial<PanelState> = {}): void {
    this.update({ ...patch, improved: text, improvedRev: this.state.improvedRev + 1 });
  }

  /** Opens the sidebar view. */
  async reveal(): Promise<void> {
    await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const mediaRoot = vscode.Uri.joinPath(this.extensionUri, 'media');
    view.webview.options = { enableScripts: true, localResourceRoots: [mediaRoot] };
    view.webview.html = this.html(view.webview, mediaRoot);

    view.webview.onDidReceiveMessage((raw: unknown) => this.receive(raw));
    // Messages cannot reach a hidden webview, so resend the state when it comes back.
    view.onDidChangeVisibility(() => {
      if (view.visible) this.handlers.shown();
      this.push();
    });
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
    });
  }

  private push(): void {
    if (this.view?.visible) {
      void this.view.webview.postMessage({ type: 'state', state: this.state });
    }
  }

  private receive(raw: unknown): void {
    const message = parseWebviewMessage(raw);
    if (!message) return; // not on the allowlist

    switch (message.type) {
      case 'ready':
        this.handlers.shown();
        this.push();
        break;
      case 'improve':
        this.recordEdit('original', message.text);
        this.handlers.improve(message.text, message.mode);
        break;
      case 'cancel':
        this.handlers.cancel();
        break;
      case 'clear':
        this.handlers.clear();
        break;
      case 'copy':
        this.handlers.copy(message.text);
        break;
      case 'replace':
        this.handlers.replaceSelection(message.text);
        break;
      case 'terminal':
        this.handlers.sendToTerminal(message.text);
        break;
      case 'compare':
        this.handlers.compare(message.text);
        break;
      case 'action':
        this.handlers.errorAction(message.action);
        break;
      case 'mode':
        this.state = { ...this.state, mode: message.mode };
        this.handlers.modeChanged(message.mode);
        break;
      case 'edited':
        this.handlers.edited(message.field, message.text);
        break;
      case 'revert':
        this.handlers.revertChange(message.index, message.text);
        break;
      case 'restoreRewrite':
        this.handlers.restoreRewrite();
        break;
      case 'history':
        this.handlers.openHistory(message.id);
        break;
      case 'clearHistory':
        this.handlers.clearHistory();
        break;
      case 'secrets':
        this.handlers.secretDecision(message.decision);
        break;
      case 'answers':
        this.handlers.answerQuestions(message.answers);
        break;
      case 'refine':
        this.handlers.refine(message.kind);
        break;
      case 'context':
        this.handlers.setContext(message.enabled);
        break;
      case 'format':
        this.state = { ...this.state, format: message.format };
        this.handlers.formatChanged(message.format);
        break;
      case 'save':
        this.handlers.savePrompt(message.text);
        break;
      case 'openSaved':
        this.handlers.openSaved(message.id);
        break;
      case 'deleteSaved':
        this.handlers.deleteSaved(message.id);
        break;
      case 'pinSaved':
        this.handlers.pinSaved(message.id);
        break;
      case 'exportLibrary':
        this.handlers.exportLibrary();
        break;
      case 'importLibrary':
        this.handlers.importLibrary();
        break;
      case 'exportPrompt':
        this.handlers.exportPrompt(message.text);
        break;
      case 'template':
        this.recordEdit('original', message.text);
        this.handlers.useTemplate(message.text);
        break;
      case 'addInstructions':
        this.recordEdit('original', message.text);
        this.handlers.addInstructions(message.text);
        break;
      case 'addSelection':
        this.recordEdit('original', message.text);
        this.handlers.addSelection(message.text);
        break;
      case 'addFiles':
        this.recordEdit('original', message.text);
        this.handlers.addFiles(message.text);
        break;
      case 'addChanges':
        this.recordEdit('original', message.text);
        this.handlers.addChanges(message.text);
        break;
      case 'addBlanks':
        this.recordEdit('original', message.text);
        this.handlers.addBlanks(message.text);
        break;
      case 'addFile':
        this.recordEdit('original', message.text);
        this.handlers.addFile(message.text);
        break;
      case 'addProblems':
        this.recordEdit('original', message.text);
        this.handlers.addProblems(message.text);
        break;
    }
  }

  private html(webview: vscode.Webview, mediaRoot: vscode.Uri): string {
    const nonce = makeScriptNonce();
    const script = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'panel.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'panel.css'));
    // Local stylesheet and one nonced local script only: no inline code, remote content, or network access.
    const csp = ["default-src 'none'", `style-src ${webview.cspSource}`, `script-src 'nonce-${nonce}'`].join('; ');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${style.toString()}">
  <title>PromptPolish</title>
</head>
<body>
  <section id="setup" class="card" aria-labelledby="setup-title" hidden>
    <h2 id="setup-title">The provider you chose needs a key</h2>
    <p>You chose an LLM provider in the settings, and it has no API key yet. With a key, the prompt you choose to improve is sent to that provider only, and the provider bills you for usage.</p>
    <p>To work with no key and send nothing, set the provider back to <strong>Built-in (no AI)</strong> in the settings. A model running on this computer (Ollama, LM Studio) also needs no key: set the OpenAI base URL to its local address.</p>
    <div class="actions">
      <button id="setup-anthropic">Add Anthropic key</button>
      <button id="setup-openai">Add OpenAI key</button>
      <button id="setup-settings" class="secondary">Provider settings</button>
    </div>
  </section>

  <div class="toolbar">
    <label for="mode">Mode</label>
    <select id="mode">
      <option value="fix">Fix only</option>
      <option value="improve">Improve</option>
      <option value="detailed">Detailed</option>
    </select>
    <label for="format">Layout</label>
    <select id="format" title="How section labels are written in Improve and Detailed mode">
      <option value="plain">Plain labels</option>
      <option value="markdown">Markdown headings</option>
      <option value="xml">XML tags</option>
    </select>
    <button id="improve">Improve prompt</button>
    <button id="cancel" class="secondary" hidden>Stop</button>
    <button id="clear" class="secondary">Clear</button>
  </div>

  <div id="secrets" class="notice warning" role="alert" hidden>
    <h2>This prompt may contain a secret</h2>
    <p>Nothing has been sent. These look like passwords, keys or tokens:</p>
    <ul id="secret-list"></ul>
    <div class="actions">
      <button id="secret-redact">Remove them and send</button>
      <button id="secret-send" class="secondary">Send anyway</button>
      <button id="secret-cancel" class="secondary">Cancel</button>
    </div>
  </div>

  <div id="error" class="notice error" role="alert" hidden>
    <p id="error-message"></p>
    <div id="error-actions" class="actions"></div>
  </div>

  <div class="columns">
    <section>
      <h2><label for="original">Your prompt</label></h2>
      <textarea id="original" spellcheck="false" placeholder="Type or paste a rough prompt, then choose Improve prompt (Ctrl/Cmd+Enter)."></textarea>
    </section>
    <section>
      <h2><label for="improved">Improved</label></h2>
      <textarea id="improved" spellcheck="false" placeholder="The improved prompt appears here. You can edit it before using it."></textarea>
    </section>
  </div>

  <div id="hints" class="notice tip" hidden>
    <h2>Tips before you send</h2>
    <ul id="hint-list"></ul>
    <p class="legend">Checked on this computer. Nothing was sent.</p>
  </div>

  <section id="brief" class="notice tip" hidden>
    <h2>Prompt checklist: <span id="brief-task"></span></h2>
    <p><span id="brief-score"></span></p>
    <ul id="brief-list" class="checklist"></ul>
    <div class="actions">
      <button id="brief-blanks" class="secondary" title="Adds a labelled line to your prompt for each missing item, for you to fill in">Add blanks for what is missing</button>
    </div>
    <p class="legend">A guess from cue words, made on this computer. It can be wrong, and a full checklist does not prove the prompt is good.</p>
  </section>

  <div class="actions" id="editor-facts">
    <span class="legend">Add to your prompt:</span>
    <button id="add-template" class="secondary" title="Starts the prompt from labelled lines for one kind of task, for you to fill in">Template…</button>
    <button id="add-file" class="secondary" title="Adds the path of the file open in the editor">Open file's path</button>
    <button id="add-problems" class="secondary" title="Adds the errors and warnings the editor shows for the open file">Its errors</button>
    <button id="add-selection" class="secondary" title="Adds the code you selected in the editor, as a code block">Selected code</button>
    <button id="add-files" class="secondary" title="Adds the paths of files you pick. Their contents are not read">Files…</button>
    <button id="add-changes" class="secondary" title="Adds the Git branch and the names of files with uncommitted changes. Names only, no contents">Git changes</button>
    <button id="add-instructions" class="secondary" title="Adds standing instructions you choose, such as: make a plan first">Instruction…</button>
  </div>

  <label class="check" for="context-toggle">
    <input type="checkbox" id="context-toggle">
    <span id="context-text">Send the open file's name and language with the prompt</span>
  </label>

  <p id="status" class="status" role="status" aria-live="polite"></p>

  <div class="actions">
    <button id="copy" disabled>Copy</button>
    <button id="replace" class="secondary" disabled>Replace selection</button>
    <button id="terminal" class="secondary" disabled>Send to terminal</button>
    <button id="compare" class="secondary" disabled>Open comparison</button>
    <button id="save" class="secondary" disabled title="Keeps this prompt on this computer until you delete it">Save</button>
    <button id="export" class="secondary" disabled title="Writes this prompt as a reusable command file for Claude Code, Copilot, Codex or Gemini CLI, or as plain Markdown">Export as file…</button>
    <button id="restore" class="secondary" hidden>Restore rewrite</button>
  </div>

  <div id="refine" class="actions" hidden>
    <span class="legend">Rewrite again:</span>
    <button id="refine-shorter" class="secondary" data-kind="shorter">Shorter</button>
    <button id="refine-detail" class="secondary" data-kind="detail">More detail</button>
    <button id="refine-plainer" class="secondary" data-kind="plainer">Plainer</button>
  </div>

  <section id="questions" class="card" hidden>
    <h2>Open questions</h2>
    <p class="legend">Answer any of these and the prompt is rewritten with your answers added to it.</p>
    <div id="question-list"></div>
    <div class="actions">
      <button id="answers-apply">Rewrite with my answers</button>
    </div>
  </section>

  <div id="warnings" class="notice warning" hidden>
    <h2>Review before sending</h2>
    <ul id="warning-list"></ul>
  </div>

  <section id="changes" hidden>
    <h2>What changed</h2>
    <ul id="change-list"></ul>
  </section>

  <details id="diff" hidden>
    <summary>Word diff <span id="diff-summary"></span></summary>
    <p class="legend"><del>removed</del> <ins>added</ins> · Choose <strong>Undo</strong> after a change to put your original wording back.</p>
    <div id="diff-body" class="diff"></div>
  </details>

  <details id="history" hidden>
    <summary>History <span id="history-count"></span></summary>
    <p class="legend">Rewrites from this session. Kept in memory only and cleared when the window closes.</p>
    <ul id="history-list" class="history"></ul>
    <button id="history-clear" class="secondary">Clear history</button>
  </details>

  <details id="saved">
    <summary>Saved prompts <span id="saved-count"></span></summary>
    <p class="legend">Kept on this computer until you delete them. Choose one to load it into Your prompt. A blank such as {{file}} is asked for when you load it.</p>
    <label for="saved-filter" id="saved-filter-label" class="legend" hidden>Find a saved prompt</label>
    <input type="text" id="saved-filter" class="answer" maxlength="80" hidden>
    <ul id="saved-list" class="history"></ul>
    <p id="saved-empty" class="legend">Nothing saved yet. Choose Save to keep a prompt.</p>
    <div class="actions">
      <button id="saved-export" class="secondary" title="Writes all saved prompts to a file you choose, as a backup or to move them to another computer">Back up to a file…</button>
      <button id="saved-import" class="secondary" title="Adds the prompts of a backup file. Nothing already saved is changed">Import from a file…</button>
    </div>
  </details>

  <script nonce="${nonce}" src="${script.toString()}"></script>
</body>
</html>`;
  }
}

function makeScriptNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}
