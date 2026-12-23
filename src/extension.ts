import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { registerPolishTool } from './chat/tool';
import { KeyStore } from './commands/keys';
import { reviewPrompt, withBlanks } from './core/brief';
import { diffStats, diffWords, revertChange } from './core/diff';
import { toPolishError, type ErrorAction } from './core/errors';
import { SessionHistory } from './core/history';
import {
  addSaved,
  cleanName,
  defaultName,
  fillVariables,
  findVariables,
  makeSavedId,
  parseLibrary,
  removeSaved,
  SAVE_MESSAGES,
  savedItems,
  type SavedPrompt,
} from './core/library';
import { normalizeContext, normalizeInstructions, type FileContext, type Refinement } from './core/policy';
import { appendBlock, formatFileLine, formatProblems, type Problem } from './core/problems';
import { checkPrompt } from './core/promptCheck';
import { findRemovedLiterals, normalizeTerms } from './core/protect';
import { extractOpenQuestions, withAnswers } from './core/questions';
import { rewritePrompt } from './core/rewrite';
import { describeSecrets, findSecrets, redactSecrets } from './core/secrets';
import { isMode, isOutputFormat, type Mode, type OutputFormat, type Provider, type RewriteOutcome } from './core/types';
import { customPrice, describeUsage, priceFor } from './core/usage';
import { ComparisonView } from './editor/comparison';
import { captureSelection, REPLACE_MESSAGES, replaceSnapshot, type SelectionSnapshot } from './editor/selection';
import { sendToTerminal } from './editor/terminal';
import { AnthropicProvider, type AnthropicEffort } from './providers/anthropic';
import { localEndpoint } from './providers/local';
import { modelForMode } from './providers/models';
import { OfflineProvider, parseWordList } from './providers/offline';
import { OpenAIProvider } from './providers/openai';
import { selectProvider, type ProviderChoice } from './providers/select';
import { selectEditorModel, VsCodeLmProvider } from './providers/vscodeLm';
import type { PanelState, SecretDecision } from './webview/protocol';
import { initialPanelState, PolishViewProvider, VIEW_ID } from './webview/viewProvider';

const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/** Returned from activate() only when running under the extension test host. */
export interface TestApi {
  panelState(): Readonly<PanelState>;
  setProvider(provider: Provider | undefined): void;
  improve(text: string, mode: Mode): Promise<void>;
  secretDecision(decision: SecretDecision): Promise<void>;
  answerQuestions(answers: string[]): Promise<void>;
  refine(kind: Refinement): Promise<void>;
  setContext(enabled: boolean): Promise<void>;
  edited(field: 'original' | 'improved', text: string): void;
  resolveProvider(mode: Mode): Promise<Provider>;
  replaceSelection(text: string): Promise<void>;
  revertChange(index: number): void;
  restoreRewrite(): void;
  openHistory(id: number): void;
  refreshSetup(): Promise<void>;
  setFormat(format: OutputFormat): Promise<void>;
  /** Saves under the given name without asking. Returns what happened. */
  savePrompt(text: string, name: string): Promise<string>;
  /** Loads a saved prompt, filling its blanks from `values` without asking. */
  openSaved(id: string, values?: Record<string, string>): Promise<void>;
  deleteSaved(id: string): Promise<void>;
  addBlanks(): void;
  addFile(): void;
  addProblems(): void;
}

function config(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('promptPolish');
}

function configuredMode(): Mode {
  const mode = config().get<string>('mode');
  return isMode(mode) ? mode : 'improve';
}

/** The user's own list of text that must never be altered. */
function protectedTerms(): string[] {
  return normalizeTerms(config().get<unknown>('protectedTerms'));
}

/** How section labels are written in a structured rewrite. */
function outputFormat(): OutputFormat {
  const format = config().get<unknown>('outputFormat');
  return isOutputFormat(format) ? format : 'plain';
}

/** Where saved prompts are kept in the editor's storage for this extension. */
const LIBRARY_KEY = 'library.v1';

function historyEnabled(): boolean {
  return config().get<boolean>('history.enabled', true);
}

function contextEnabled(): boolean {
  return config().get<boolean>('context.activeFile', false);
}

/** The open file's name and language, when the user turned that on. Never its contents or folder. */
function fileContext(): FileContext | undefined {
  if (!contextEnabled()) return undefined;
  const document = vscode.window.activeTextEditor?.document;
  if (!document || document.uri.scheme !== 'file') return undefined;
  return normalizeContext(path.basename(document.uri.fsPath), document.languageId);
}

function contextLabel(): string {
  const context = fileContext();
  if (!context) return '';
  return context.language ? `${context.fileName} (${context.language})` : context.fileName;
}

/** Which follow-up adjustments make sense for an accepted rewrite. */
function refinementsFor(outcome: RewriteOutcome): Refinement[] {
  if (outcome.mode === 'fix') return [];
  // The built-in engine cannot reword, so it has no "plainer".
  return outcome.providerId === 'offline' ? ['shorter', 'detail'] : ['shorter', 'detail', 'plainer'];
}

/** Token counts for the panel, with a cost estimate when a price is known. */
function usageLabel(outcome: RewriteOutcome): string {
  if (outcome.providerId === 'offline') return 'free';
  const cfg = config();
  const custom = customPrice(cfg.get<unknown>('pricing.inputPerMillion'), cfg.get<unknown>('pricing.outputPerMillion'));
  const price = priceFor({ id: outcome.providerId, model: outcome.model, local: outcome.local }, custom);
  return describeUsage(outcome.usage, price, outcome.local);
}

function describeDiff(original: string, improved: string): Pick<PanelState, 'diff' | 'diffSummary'> {
  const diff = diffWords(original, improved);
  if (!diff) return { diff: null, diffSummary: '' };
  const { removed, added } = diffStats(diff);
  return { diff, diffSummary: `${removed} words removed, ${added} added` };
}

export function activate(context: vscode.ExtensionContext): TestApi | undefined {
  const keys = new KeyStore(context.secrets);
  const comparison = new ComparisonView();

  /** The editor selection the current prompt came from, if any. */
  let selection: SelectionSnapshot | undefined;
  /** The last rewrite that passed validation, with the prompt it was made from. */
  let accepted: { original: string; outcome: RewriteOutcome } | undefined;
  let running: AbortController | undefined;
  let providerOverride: Provider | undefined;
  /** Recent rewrites, in memory only. Never written to disk. */
  const history = new SessionHistory();
  /** A prompt held back because it looks like it contains a secret. Nothing was sent. */
  let heldForSecrets: { text: string; mode: Mode; options: ImproveOptions } | undefined;
  /** The exact text the user chose to send although it looks like it holds a secret. */
  let approvedWithSecrets: string | undefined;

  /** Prompts the user chose to keep. Written to the editor's storage only when they save or delete one. */
  let library: SavedPrompt[] = parseLibrary(context.globalState.get<unknown>(LIBRARY_KEY));

  interface ImproveOptions {
    refinement?: Refinement;
    /** Keep the editor selection although the text sent is no longer exactly what was selected. */
    keepSelection?: boolean;
  }

  /** The built-in engine. Its word list is read from the extension's own folder on first use. */
  const offline = new OfflineProvider(() =>
    parseWordList(readFileSync(path.join(context.extensionPath, 'data', 'words-en.txt'), 'utf8')),
  );

  async function resolveProvider(mode: Mode = configuredMode()): Promise<Provider> {
    if (providerOverride) return providerOverride;
    const cfg = config();
    return selectProvider({
      choice: cfg.get<ProviderChoice>('provider', 'offline'),
      makeOffline: () => offline,
      anthropicKey: await keys.get('anthropic'),
      openaiKey: await keys.get('openai'),
      openaiIsLocal: localEndpoint(cfg.get<string>('openai.baseUrl', '')) !== undefined,
      makeAnthropic: (apiKey) =>
        new AnthropicProvider({
          apiKey,
          model: modelForMode(
            cfg.get<string>('anthropic.model', '').trim() || DEFAULT_ANTHROPIC_MODEL,
            cfg.get<unknown>('anthropic.modelByMode'),
            mode,
          ),
          effort: cfg.get<AnthropicEffort>('anthropic.effort', 'low'),
        }),
      makeOpenAI: (apiKey) => {
        const model = modelForMode(cfg.get<string>('openai.model', '').trim(), cfg.get<unknown>('openai.modelByMode'), mode);
        if (!model) {
          throw toPolishError(new Error('Set promptPolish.openai.model to the OpenAI model you want to use.'));
        }
        return new OpenAIProvider({ apiKey, model, baseUrl: cfg.get<string>('openai.baseUrl', '') });
      },
      makeEditorModel: async () => {
        const model = await selectEditorModel(cfg.get<string>('vscodeLm.family', ''));
        return model ? new VsCodeLmProvider(model) : undefined;
      },
    });
  }

  /** Whether to show the setup card: true when the chosen provider clearly cannot work yet. */
  async function refreshSetup(): Promise<void> {
    if (providerOverride) return;
    const choice = config().get<ProviderChoice>('provider', 'offline');
    const [anthropic, openai] = await Promise.all([keys.has('anthropic'), keys.has('openai')]);
    // A model server on this machine needs no key.
    const local = localEndpoint(config().get<string>('openai.baseUrl', '')) !== undefined;
    let needsSetup = false;
    if (choice === 'anthropic') needsSetup = !anthropic;
    else if (choice === 'openai') needsSetup = !openai && !local;
    // "offline" and "auto" always work: the built-in engine needs nothing.
    if (needsSetup !== panel.current.needsSetup) panel.update({ needsSetup });
  }

  /**
   * Runs one rewrite. The original text is never touched. A previously
   * accepted result stays in place if this attempt fails or is cancelled.
   */
  async function improve(text: string, mode: Mode, options: ImproveOptions = {}): Promise<void> {
    running?.abort();
    const controller = new AbortController();
    running = controller;
    const isCurrent = () => running === controller;

    if (selection && selection.text !== text && !options.keepSelection) selection = undefined;
    heldForSecrets = undefined;
    const before = panel.current;
    const prior = {
      improved: before.improved,
      verified: before.verified,
      edited: before.edited,
      changes: before.changes,
      warnings: before.warnings,
      diff: before.diff,
      diffSummary: before.diffSummary,
      providerLabel: before.providerLabel,
      usage: before.usage,
      questions: before.questions,
      refinements: before.refinements,
    };

    panel.update({ phase: 'working', error: null, mode, canReplace: Boolean(selection), secretWarning: null, ...checksFor(text) });
    try {
      const provider = await resolveProvider(mode);
      // The built-in engine and a model on this computer send nothing out, so they get no
      // secret check and none of the optional extras that only an LLM can use.
      const offMachine = !provider.local;
      if (offMachine && secretCheckEnabled() && text !== approvedWithSecrets) {
        const secrets = findSecrets(text);
        if (secrets.length > 0) {
          if (!isCurrent()) return;
          heldForSecrets = { text, mode, options };
          panel.update({ phase: 'idle', secretWarning: describeSecrets(secrets) });
          return;
        }
      }
      const usesLlm = provider.id !== 'offline';
      const outcome = await rewritePrompt({
        text,
        mode,
        provider,
        protectedTerms: protectedTerms(),
        refinement: options.refinement,
        format: outputFormat(),
        instructions: usesLlm ? normalizeInstructions(config().get<unknown>('customInstructions')) : undefined,
        context: usesLlm ? fileContext() : undefined,
        signal: controller.signal,
        onPreview: (preview) => {
          // Events from a superseded request are ignored.
          if (isCurrent()) panel.setImproved(preview, { phase: 'preview', verified: false });
        },
      });
      if (!isCurrent()) return;
      accepted = { original: text, outcome };
      if (historyEnabled()) history.add(text, outcome);
      panel.setImproved(outcome.improvedPrompt, { ...acceptedView(text, outcome), needsSetup: false });
    } catch (err) {
      if (!isCurrent()) return;
      const error = toPolishError(err);
      panel.setImproved(prior.improved, {
        ...prior,
        phase: 'idle',
        error: error.kind === 'cancelled' ? null : { message: error.message, actions: error.actions },
        needsSetup: error.kind === 'configuration' ? true : panel.current.needsSetup,
      });
    } finally {
      if (isCurrent()) running = undefined;
    }
  }

  function secretCheckEnabled(): boolean {
    return config().get<boolean>('secretCheck.enabled', true);
  }

  /** The tips and the checklist for a prompt as typed. Both are worked out here; nothing is sent. */
  function checksFor(text: string): Pick<PanelState, 'hints' | 'brief'> {
    if (!config().get<boolean>('promptCheck.enabled', true)) return { hints: [], brief: null };
    const brief = reviewPrompt(text);
    return {
      hints: checkPrompt(text),
      brief: brief ? { taskLabel: brief.taskLabel, score: brief.score, items: brief.items, canAddBlanks: Boolean(brief.blanks) } : null,
    };
  }

  /** Puts text the host built into the Your prompt box and refreshes what is shown about it. */
  function setPrompt(text: string): void {
    panel.setOriginal(text);
    panel.update(checksFor(text));
  }

  function notice(message: string): void {
    void vscode.window.showInformationMessage(`PromptPolish: ${message}`);
  }

  async function storeLibrary(list: SavedPrompt[]): Promise<void> {
    library = list;
    await context.globalState.update(LIBRARY_KEY, list);
    panel.update({ saved: savedItems(list) });
  }

  /**
   * Keeps a prompt until the user deletes it. With no `givenName` the user is asked for one.
   * A prompt that looks like it holds a secret is not saved without the user saying so,
   * because saved prompts are stored as plain text.
   */
  async function savePrompt(text: string, givenName?: string): Promise<string> {
    if (!text.trim()) {
      notice(SAVE_MESSAGES.empty);
      return 'empty';
    }
    if (findSecrets(text).length > 0) {
      const message =
        'PromptPolish: this prompt looks like it contains a password, key or token. Saved prompts are stored as plain text on this computer. Remove it before saving.';
      if (givenName !== undefined) return 'secret';
      const choice = await vscode.window.showWarningMessage(message, { modal: true }, 'Save anyway');
      if (choice !== 'Save anyway') return 'secret';
    }
    const name =
      givenName ??
      (await vscode.window.showInputBox({
        title: 'PromptPolish: save prompt',
        prompt: 'A name for this saved prompt. Saving under a name you already used replaces that one.',
        value: defaultName(text),
        validateInput: (value) => (cleanName(value) ? undefined : 'Enter a name.'),
      }));
    if (name === undefined) return 'cancelled';
    const result = addSaved(library, name, text, Date.now(), makeSavedId());
    if (result.kind !== 'saved') {
      notice(SAVE_MESSAGES[result.kind]);
      return result.kind;
    }
    await storeLibrary(result.list);
    vscode.window.setStatusBarMessage(`PromptPolish: saved as "${cleanName(name)}"`, 3000);
    return result.replaced ? 'replaced' : 'saved';
  }

  /** Loads a saved prompt into the Your prompt box. Blanks such as {{file}} are asked for first. */
  async function openSaved(id: string, values?: Record<string, string>): Promise<void> {
    const entry = library.find((saved) => saved.id === id);
    if (!entry || panel.current.phase !== 'idle') return;
    const filled = new Map<string, string>(values ? Object.entries(values) : []);
    if (!values) {
      for (const name of findVariables(entry.text)) {
        const value = await vscode.window.showInputBox({
          title: `PromptPolish: ${entry.name}`,
          prompt: `What goes in {{${name}}}? Leave it empty to keep the blank.`,
        });
        if (value === undefined) return; // Escape: load nothing
        filled.set(name, value);
      }
    }
    if (panel.current.phase !== 'idle') return;
    selection = undefined;
    panel.update({ canReplace: false });
    setPrompt(fillVariables(entry.text, filled));
  }

  async function deleteSaved(id: string, ask = true): Promise<void> {
    const entry = library.find((saved) => saved.id === id);
    if (!entry) return;
    if (ask) {
      const choice = await vscode.window.showWarningMessage(`Delete the saved prompt "${entry.name}"?`, { modal: true }, 'Delete');
      if (choice !== 'Delete') return;
    }
    await storeLibrary(removeSaved(library, id));
  }

  /** Adds a labelled blank line to the prompt for each checklist item it lacks. */
  function addBlanks(text: string): void {
    if (panel.current.phase !== 'idle') return;
    const brief = reviewPrompt(text);
    if (brief?.blanks) setPrompt(withBlanks(text, brief));
  }

  /** The document the user is working in. Only looked at when they press one of the Add buttons. */
  function openDocument(): vscode.TextDocument | undefined {
    const document = vscode.window.activeTextEditor?.document;
    return document && (document.uri.scheme === 'file' || document.uri.scheme === 'untitled') ? document : undefined;
  }

  /** Adds the open file's path to the prompt: relative to the project, or the bare name outside one. */
  function addFile(text: string): void {
    if (panel.current.phase !== 'idle') return;
    const document = openDocument();
    if (!document) {
      notice('open a file in the editor first.');
      return;
    }
    const inProject = document.uri.scheme === 'file' && vscode.workspace.getWorkspaceFolder(document.uri) !== undefined;
    const name = inProject ? vscode.workspace.asRelativePath(document.uri, false) : path.basename(document.uri.path);
    const line = formatFileLine(name);
    if (line) setPrompt(appendBlock(text, line));
  }

  /** Adds the errors and warnings the editor already shows for the open file. The file itself is not read. */
  function addProblems(text: string): void {
    if (panel.current.phase !== 'idle') return;
    const document = openDocument();
    if (!document) {
      notice('open a file in the editor first.');
      return;
    }
    const problems: Problem[] = [];
    for (const diagnostic of vscode.languages.getDiagnostics(document.uri)) {
      const severity =
        diagnostic.severity === vscode.DiagnosticSeverity.Error
          ? 'error'
          : diagnostic.severity === vscode.DiagnosticSeverity.Warning
            ? 'warning'
            : undefined;
      if (!severity) continue;
      const code = typeof diagnostic.code === 'object' ? diagnostic.code.value : diagnostic.code;
      problems.push({
        line: diagnostic.range.start.line + 1,
        message: diagnostic.message,
        severity,
        source: [diagnostic.source, code].filter((part) => part !== undefined && part !== '').join(' '),
      });
    }
    const name = path.basename(document.uri.path);
    const block = formatProblems(name, problems);
    if (!block) {
      notice(`the editor shows no errors or warnings for ${name}.`);
      return;
    }
    setPrompt(appendBlock(text, block));
  }

  /** The user's answer to "this prompt may contain a secret". */
  async function secretDecision(decision: SecretDecision): Promise<void> {
    const held = heldForSecrets;
    heldForSecrets = undefined;
    panel.update({ secretWarning: null });
    if (!held || decision === 'cancel') return;
    if (decision === 'send') {
      approvedWithSecrets = held.text;
      await improve(held.text, held.mode, held.options);
      return;
    }
    const clean = redactSecrets(held.text);
    panel.setOriginal(clean);
    await improve(clean, held.mode, { ...held.options, keepSelection: true });
  }

  /** Adds the user's answers to their prompt and rewrites it again. */
  async function answerQuestions(answers: string[]): Promise<void> {
    if (!accepted || panel.current.phase !== 'idle') return;
    const text = withAnswers(accepted.original, panel.current.questions, answers);
    if (text === undefined) return;
    panel.setOriginal(text);
    await improve(text, accepted.outcome.mode, { keepSelection: true });
  }

  /** Rewrites the same prompt again with one adjustment. Always starts from the original, so changes do not pile up. */
  async function refine(kind: Refinement): Promise<void> {
    if (!accepted || panel.current.phase !== 'idle' || !panel.current.refinements.includes(kind)) return;
    await improve(accepted.original, accepted.outcome.mode, { refinement: kind, keepSelection: true });
  }

  async function setFormat(format: OutputFormat): Promise<void> {
    await config().update('outputFormat', format, vscode.ConfigurationTarget.Global);
    if (panel.current.format !== format) panel.update({ format });
  }

  async function setContext(enabled: boolean): Promise<void> {
    await config().update('context.activeFile', enabled, vscode.ConfigurationTarget.Global);
    refreshContext();
  }

  function refreshContext(): void {
    const enabled = contextEnabled();
    const label = contextLabel();
    if (enabled !== panel.current.contextEnabled || label !== panel.current.contextLabel) {
      panel.update({ contextEnabled: enabled, contextLabel: label });
    }
  }

  /** Panel fields that show an accepted rewrite exactly as the model returned it. */
  function acceptedView(original: string, outcome: RewriteOutcome): Partial<PanelState> {
    return {
      phase: 'idle',
      verified: true,
      edited: false,
      error: null,
      changes: outcome.changes,
      warnings: outcome.warnings,
      providerLabel: outcome.providerLabel,
      usage: usageLabel(outcome),
      history: history.items(),
      questions: outcome.mode === 'fix' ? [] : extractOpenQuestions(outcome.improvedPrompt),
      refinements: refinementsFor(outcome),
      ...describeDiff(original, outcome.improvedPrompt),
    };
  }

  /** Undoes one change of the diff: the original wording goes back, every other change stays. */
  function revertOneChange(index: number, text: string): void {
    if (!accepted || !panel.current.verified || panel.current.phase !== 'idle') return;
    const diff = diffWords(accepted.original, text);
    const reverted = diff ? revertChange(diff, index) : undefined;
    if (reverted === undefined) return;
    panel.setImproved(reverted);
    onEdited('improved', reverted);
  }

  function restoreRewrite(): void {
    if (!accepted || panel.current.phase !== 'idle') return;
    panel.setImproved(accepted.outcome.improvedPrompt, acceptedView(accepted.original, accepted.outcome));
  }

  /** Shows an earlier rewrite of this session again. Nothing is sent anywhere. */
  function openHistory(id: number): void {
    const entry = history.get(id);
    if (!entry) return;
    running?.abort();
    running = undefined;
    // The editor selection this entry came from may be long gone: do not offer to replace it.
    selection = undefined;
    accepted = { original: entry.original, outcome: entry.outcome };
    heldForSecrets = undefined;
    panel.setOriginal(entry.original);
    panel.setImproved(entry.outcome.improvedPrompt, {
      secretWarning: null,
      ...checksFor(entry.original),
      ...acceptedView(entry.original, entry.outcome),
      mode: entry.outcome.mode,
      canReplace: false,
    });
  }

  function clearHistory(): void {
    history.clear();
    panel.update({ history: [] });
  }

  /** The user typed in a box: keep the host copy, the diff and the warnings current. */
  function onEdited(field: 'original' | 'improved', text: string): void {
    panel.recordEdit(field, text);
    if (field === 'original') {
      const checks = checksFor(text);
      if (JSON.stringify(checks) !== JSON.stringify({ hints: panel.current.hints, brief: panel.current.brief })) panel.update(checks);
      return;
    }
    if (field !== 'improved' || !accepted || !panel.current.verified || panel.current.phase !== 'idle') return;
    if (text === accepted.outcome.improvedPrompt && !panel.current.edited) return;

    const removed = findRemovedLiterals(accepted.original, text, protectedTerms()).map(
      (literal) => `Your edit removed or changed protected text from the original: ${literal.replace(/\s+/g, ' ').slice(0, 80)}`,
    );
    panel.update({
      edited: text !== accepted.outcome.improvedPrompt,
      warnings: [...accepted.outcome.warnings, ...removed.slice(0, 5)],
      ...describeDiff(accepted.original, text),
    });
  }

  function clear(): void {
    running?.abort();
    running = undefined;
    selection = undefined;
    accepted = undefined;
    heldForSecrets = undefined;
    approvedWithSecrets = undefined;
    const fresh = initialPanelState(panel.current.mode);
    panel.update({
      ...fresh,
      needsSetup: panel.current.needsSetup,
      contextEnabled: panel.current.contextEnabled,
      contextLabel: panel.current.contextLabel,
      format: panel.current.format,
      saved: panel.current.saved,
      history: history.items(),
      originalRev: panel.current.originalRev + 1,
      improvedRev: panel.current.improvedRev + 1,
    });
  }

  async function replaceSelection(text: string): Promise<void> {
    const result = await replaceSnapshot(selection, text);
    if (result.kind === 'replaced') {
      selection = result.snapshot;
      vscode.window.setStatusBarMessage('PromptPolish: selection replaced (Undo restores it)', 3000);
      return;
    }
    if (result.kind === 'closed' || result.kind === 'changed') {
      selection = undefined;
      panel.update({ canReplace: false });
    }
    void vscode.window.showWarningMessage(`PromptPolish: ${REPLACE_MESSAGES[result.kind]}`);
  }

  async function copyText(text: string): Promise<void> {
    await vscode.env.clipboard.writeText(text);
    vscode.window.setStatusBarMessage('PromptPolish: copied to clipboard', 2500);
  }

  async function runErrorAction(action: ErrorAction): Promise<void> {
    switch (action) {
      case 'setAnthropicKey':
        await keys.promptAndStore('anthropic');
        break;
      case 'setOpenAIKey':
        await keys.promptAndStore('openai');
        break;
      case 'openSettings':
        await vscode.commands.executeCommand('workbench.action.openSettings', 'promptPolish');
        break;
      case 'retry':
        void improve(panel.current.original, panel.current.mode);
        break;
    }
  }

  const panel = new PolishViewProvider(context.extensionUri, configuredMode(), {
    improve: (text, mode) => void improve(text, mode),
    cancel: () => running?.abort(),
    clear,
    copy: (text) => void copyText(text),
    replaceSelection: (text) => void replaceSelection(text),
    sendToTerminal: (text) => void sendToTerminal(text),
    compare: (text) => void comparison.open(accepted?.original ?? panel.current.original, text),
    errorAction: (action) => void runErrorAction(action),
    modeChanged: (mode) => void config().update('mode', mode, vscode.ConfigurationTarget.Global),
    edited: onEdited,
    revertChange: revertOneChange,
    restoreRewrite,
    openHistory,
    clearHistory,
    secretDecision: (decision) => void secretDecision(decision),
    answerQuestions: (answers) => void answerQuestions(answers),
    refine: (kind) => void refine(kind),
    setContext: (enabled) => void setContext(enabled),
    formatChanged: (format) => void setFormat(format),
    savePrompt: (text) => void savePrompt(text),
    openSaved: (id) => void openSaved(id),
    deleteSaved: (id) => void deleteSaved(id),
    addBlanks,
    addFile,
    addProblems,
    shown: () => {
      void refreshSetup();
      refreshContext();
    },
  });

  context.subscriptions.push(
    keys,
    comparison.register(),
    vscode.window.registerWebviewViewProvider(VIEW_ID, panel, {
      webviewOptions: { retainContextWhenHidden: true },
    }),

    vscode.commands.registerCommand('promptPolish.improve', async () => {
      const captured = captureSelection(vscode.window.activeTextEditor);
      await panel.reveal();
      if (captured.kind === 'multiple') {
        void vscode.window.showInformationMessage(
          'PromptPolish works on one selection at a time. Select a single block of text and run Improve Prompt again.',
        );
        return;
      }
      if (captured.kind === 'none') {
        // Nothing selected: the panel is open for typing. The file is not read.
        return;
      }
      selection = captured.snapshot;
      refreshContext();
      panel.setOriginal(captured.snapshot.text);
      await improve(captured.snapshot.text, configuredMode());
    }),

    vscode.commands.registerCommand('promptPolish.setApiKey', () => keys.promptAndStore()),
    vscode.commands.registerCommand('promptPolish.clearApiKey', () => keys.promptAndDelete()),

    keys.onDidChange(() => {
      panel.update({ error: null });
      void refreshSetup();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('promptPolish.mode')) panel.update({ mode: configuredMode() });
      if (event.affectsConfiguration('promptPolish.provider') || event.affectsConfiguration('promptPolish.openai.baseUrl')) {
        void refreshSetup();
      }
      if (event.affectsConfiguration('promptPolish.history.enabled') && !historyEnabled()) clearHistory();
      if (event.affectsConfiguration('promptPolish.context.activeFile')) refreshContext();
      if (event.affectsConfiguration('promptPolish.promptCheck.enabled')) panel.update(checksFor(panel.current.original));
      if (event.affectsConfiguration('promptPolish.outputFormat') && panel.current.format !== outputFormat()) {
        panel.update({ format: outputFormat() });
      }
    }),
    vscode.window.onDidChangeActiveTextEditor(() => {
      if (contextEnabled()) refreshContext();
    }),
  );

  // Optional chat integration. Absent APIs are skipped without affecting the core workflow.
  const tool = registerPolishTool(resolveProvider, configuredMode, protectedTerms, outputFormat);
  refreshContext();
  panel.update({ format: outputFormat(), saved: savedItems(library) });
  if (tool) context.subscriptions.push(tool);

  if (context.extensionMode === vscode.ExtensionMode.Test) {
    return {
      panelState: () => panel.current,
      setProvider: (provider) => {
        providerOverride = provider;
      },
      improve,
      secretDecision,
      answerQuestions,
      refine,
      setContext,
      edited: onEdited,
      resolveProvider,
      replaceSelection,
      revertChange: (index) => revertOneChange(index, panel.current.improved),
      restoreRewrite,
      openHistory,
      refreshSetup,
      setFormat,
      savePrompt,
      openSaved,
      deleteSaved: (id) => deleteSaved(id, false),
      addBlanks: () => addBlanks(panel.current.original),
      addFile: () => addFile(panel.current.original),
      addProblems: () => addProblems(panel.current.original),
    };
  }
  return undefined;
}

export function deactivate(): void {
  // Nothing to clean up: subscriptions are disposed by the editor.
}
