import { readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { registerPolishTool } from './chat/tool';
import { KeyStore } from './commands/keys';
import { formatChangedFiles, formatFileRefs, formatSelection, isFileRefStyle, SELECTION_MESSAGES, type FileRefStyle } from './core/attach';
import { isTemplateKind, reviewPrompt, TASK_LABELS, TEMPLATE_KINDS, withBlanks, withTemplate } from './core/brief';
import { diffStats, diffWords, revertChange, wordEdits } from './core/diff';
import { PolishError, toPolishError, type ErrorAction } from './core/errors';
import { buildExport, EXPORT_MESSAGES, EXPORT_TARGETS, isExportKind, type ExportKind } from './core/exportFile';
import { SessionHistory } from './core/history';
import {
  addSaved,
  cleanName,
  defaultName,
  fillVariables,
  findVariables,
  hasSavedSecret,
  IMPORT_MESSAGES,
  importLibrary,
  makeSavedId,
  MAX_LIBRARY_FILE_CHARS,
  parseLibrary,
  removeSaved,
  SAVE_MESSAGES,
  savedItems,
  serializeLibrary,
  togglePinned,
  type SavedPrompt,
} from './core/library';
import { normalizeContext, normalizeInstructions, type FileContext, type Refinement } from './core/policy';
import { checkNamedPaths, describeMissingPaths, findNamedPaths, type FolderReader } from './core/paths';
import { appendBlock, formatProblems, type Problem } from './core/problems';
import { checkPrompt } from './core/promptCheck';
import { findRemovedLiterals, normalizeTerms } from './core/protect';
import { extractOpenQuestions, withAnswers } from './core/questions';
import { rewritePrompt } from './core/rewrite';
import { describeSecrets, findSecrets, redactSecrets } from './core/secrets';
import { addStandardLines, isStandardLineId, STANDARD_LINES } from './core/standardLines';
import { isMode, isOutputFormat, type Mode, type OutputFormat, type Provider, type RewriteOutcome } from './core/types';
import { customPrice, describeUsage, priceFor } from './core/usage';
import { ComparisonView } from './editor/comparison';
import { captureSelection, REPLACE_MESSAGES, replaceSnapshot, type SelectionSnapshot } from './editor/selection';
import { sendToTerminal } from './editor/terminal';
import { isMcpClient, MCP_CLIENTS, mcpSetup, type McpClient } from './mcp/config';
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
  useTemplate(kind: string): Promise<void>;
  addInstructions(ids: string[]): Promise<void>;
  addSelection(): void;
  /** Adds these files' paths without opening the file picker. */
  addFiles(uris: vscode.Uri[]): Promise<void>;
  /** Returns what happened: 'added', 'nothing', or 'none' when no Git repository is known. */
  addChanges(): Promise<string>;
  /** Resolves once the named-path check for the current prompt has finished. */
  pathsChecked(): Promise<void>;
  pinSaved(id: string): Promise<void>;
  /** Writes the saved prompts to this file, without asking where. */
  exportLibrary(target: vscode.Uri): Promise<string>;
  importLibrary(source: vscode.Uri): Promise<string>;
  /** Writes the prompt as a command file under this folder, without asking. Returns what happened, or the file's path. */
  exportPrompt(text: string, kind: string, name: string, folder: vscode.Uri, replace?: boolean): Promise<string>;
  mcpSetup(client: string): string;
}

/** The parts of the built-in Git extension's API that are used here. */
interface GitChange {
  uri: vscode.Uri;
}
interface GitRepository {
  rootUri: vscode.Uri;
  state: {
    HEAD?: { name?: string };
    workingTreeChanges: GitChange[];
    indexChanges: GitChange[];
    mergeChanges?: GitChange[];
    untrackedChanges?: GitChange[];
  };
}
interface GitApi {
  repositories: GitRepository[];
  getRepository(uri: vscode.Uri): GitRepository | null;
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

/** How a file is written when it is added to a prompt. */
function fileRefStyle(): FileRefStyle {
  const style = config().get<unknown>('fileReference');
  return isFileRefStyle(style) ? style : 'plain';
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

function describeDiff(original: string, improved: string): Pick<PanelState, 'diff' | 'diffGrouped' | 'diffSummary'> {
  const diff = diffWords(original, improved);
  if (!diff) return { diff: null, diffGrouped: false, diffSummary: '' };
  const { removed, added } = diffStats(diff);
  return { diff, diffGrouped: wordEdits(diff) === null, diffSummary: `${removed} words removed, ${added} added` };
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

  /** Prompts the user has saved or imported. */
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
      anthropicKey: () => keys.get('anthropic'),
      openaiKey: () => keys.get('openai'),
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
          throw new PolishError('configuration', 'Set promptPolish.openai.model to the model you want to use.', ['openSettings']);
        }
        return new OpenAIProvider({ apiKey, model, baseUrl: cfg.get<string>('openai.baseUrl', '') });
      },
      makeEditorModel: async () => {
        const model = await selectEditorModel(cfg.get<string>('vscodeLm.family', ''));
        return model ? new VsCodeLmProvider(model) : undefined;
      },
    });
  }

  let setupRun = 0;
  /** A slow read for an earlier provider must not replace the current setup card. */
  async function refreshSetup(): Promise<void> {
    const run = ++setupRun;
    if (providerOverride) return;
    const cfg = config();
    const choice = cfg.get<ProviderChoice>('provider', 'offline');
    let setupProvider: PanelState['setupProvider'] = null;
    if (choice === 'anthropic' || (choice === 'openai' && !localEndpoint(cfg.get<string>('openai.baseUrl', '')))) {
      try {
        if (!(await keys.has(choice))) setupProvider = choice;
      } catch {
        setupProvider = 'storage';
      }
    }
    if (run === setupRun && setupProvider !== panel.current.setupProvider) panel.update({ setupProvider });
  }

  function providerChanged(): void {
    running?.abort();
    approvedWithSecrets = undefined;
    heldForSecrets = undefined;
    panel.update({ error: null, secretWarning: null, setupProvider: null });
    void refreshSetup();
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
      diffGrouped: before.diffGrouped,
      diffSummary: before.diffSummary,
      providerLabel: before.providerLabel,
      usage: before.usage,
      questions: before.questions,
      refinements: before.refinements,
    };

    panel.update({ phase: 'working', error: null, mode, canReplace: Boolean(selection), secretWarning: null, ...checksFor(text) });
    refreshPaths(text);
    try {
      const provider = await resolveProvider(mode);
      if (!isCurrent() || controller.signal.aborted) throw new PolishError('cancelled', 'Cancelled.');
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
      panel.setImproved(outcome.improvedPrompt, { ...acceptedView(text, outcome), setupProvider: null });
    } catch (err) {
      if (!isCurrent()) return;
      const error = toPolishError(err);
      panel.setImproved(prior.improved, {
        ...prior,
        phase: 'idle',
        error: error.kind === 'cancelled' ? null : { message: error.message, actions: error.actions },
      });
      if (error.kind === 'configuration') await refreshSetup();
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

  /** Counts the named-path checks, so a slow one that has been overtaken is dropped. */
  let pathRun = 0;
  let pathWork: Promise<void> = Promise.resolve();

  /**
   * Looks up the file paths the prompt names in the open project and lists the ones that are
   * not there. Only paths the author typed are looked at, and only whether they exist.
   */
  function refreshPaths(text: string): void {
    const run = ++pathRun;
    const folders = vscode.workspace.workspaceFolders ?? [];
    const cfg = config();
    const wanted = folders.length > 0 && cfg.get<boolean>('promptCheck.enabled', true) && cfg.get<boolean>('promptCheck.paths', true);
    const named = wanted ? findNamedPaths(text) : [];
    const show = (tips: string[]) => {
      if (run === pathRun && JSON.stringify(tips) !== JSON.stringify(panel.current.pathTips)) panel.update({ pathTips: tips });
    };
    if (named.length === 0) {
      show([]);
      pathWork = Promise.resolve();
      return;
    }
    const listings = new Map<string, Promise<string[]>>();
    const reader: FolderReader = {
      async exists(relativePath) {
        for (const folder of folders) {
          try {
            await vscode.workspace.fs.stat(vscode.Uri.joinPath(folder.uri, ...relativePath.split('/')));
            return true;
          } catch {
            // not in this folder
          }
        }
        return false;
      },
      list(relativeFolder) {
        let listing = listings.get(relativeFolder);
        if (!listing) {
          listing = (async () => {
            const names: string[] = [];
            for (const folder of folders) {
              try {
                const uri = relativeFolder ? vscode.Uri.joinPath(folder.uri, ...relativeFolder.split('/')) : folder.uri;
                for (const [name] of await vscode.workspace.fs.readDirectory(uri)) names.push(name);
              } catch {
                // not a folder here
              }
            }
            return names;
          })();
          listings.set(relativeFolder, listing);
        }
        return listing;
      },
    };
    pathWork = checkNamedPaths(named, reader).then(
      (findings) => show(describeMissingPaths(findings)),
      () => show([]),
    );
  }

  /** Puts text the host built into the Your prompt box and refreshes what is shown about it. */
  function setPrompt(text: string): void {
    panel.setOriginal(text);
    panel.update(checksFor(text));
    refreshPaths(text);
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
    const line = formatFileRefs([name], fileRefStyle());
    if (line) setPrompt(appendBlock(text, line));
  }

  /** A file's path as it is written into a prompt: relative to the project, or the bare name outside one. */
  function promptPath(uri: vscode.Uri): string {
    const inProject = uri.scheme === 'file' && vscode.workspace.getWorkspaceFolder(uri) !== undefined;
    return inProject ? vscode.workspace.asRelativePath(uri, false) : path.basename(uri.path);
  }

  /** Adds the paths of files the user picks. The files are not opened or read. */
  async function addFiles(text: string, given?: vscode.Uri[]): Promise<void> {
    if (panel.current.phase !== 'idle') return;
    const picked =
      given ??
      (await vscode.window.showOpenDialog({
        canSelectMany: true,
        canSelectFiles: true,
        canSelectFolders: false,
        defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
        openLabel: 'Add to prompt',
        title: 'PromptPolish: files to name in the prompt',
      }));
    if (!picked || picked.length === 0 || panel.current.phase !== 'idle') return;
    const line = formatFileRefs(picked.map(promptPath), fileRefStyle());
    // The box may have been typed in while the picker was open: add to what it holds now.
    if (line) setPrompt(appendBlock(given ? text : panel.current.original, line));
  }

  /** Adds the code selected in the editor as a code block, with its file and line range. */
  function addSelection(text: string): void {
    if (panel.current.phase !== 'idle') return;
    const editor = vscode.window.activeTextEditor;
    const document = openDocument();
    if (!editor || !document || editor.document !== document) {
      notice(SELECTION_MESSAGES.empty);
      return;
    }
    if (editor.selections.length > 1) {
      notice('there are several selections. Select one block of code.');
      return;
    }
    const range = editor.selection;
    // A selection that ends at the start of a line does not include that line.
    const lastLine = range.end.character === 0 && range.end.line > range.start.line ? range.end.line : range.end.line + 1;
    const block = formatSelection(promptPath(document.uri), range.start.line + 1, lastLine, document.getText(range), document.languageId);
    if (block.kind !== 'block') {
      notice(SELECTION_MESSAGES[block.kind]);
      return;
    }
    setPrompt(appendBlock(text, block.text));
  }

  /** The Git repository of the open file, or the only one there is. */
  async function gitRepository(): Promise<GitRepository | undefined> {
    try {
      const extension = vscode.extensions.getExtension<{ enabled?: boolean; getAPI(version: 1): GitApi }>('vscode.git');
      if (!extension) return undefined;
      const exports = extension.isActive ? extension.exports : await extension.activate();
      if (exports.enabled === false) return undefined;
      const api = exports.getAPI(1);
      const document = openDocument();
      const fromFile = document?.uri.scheme === 'file' ? api.getRepository(document.uri) : null;
      if (fromFile) return fromFile;
      const folder = vscode.workspace.workspaceFolders?.[0];
      return (folder && api.getRepository(folder.uri)) ?? (api.repositories.length === 1 ? api.repositories[0] : undefined);
    } catch {
      return undefined; // no Git extension in this editor, or Git is not installed
    }
  }

  /** Adds the branch name and the names of files with uncommitted changes. No file contents and no diff. */
  async function addChanges(text: string): Promise<string> {
    if (panel.current.phase !== 'idle') return 'busy';
    const repository = await gitRepository();
    if (!repository) {
      notice('no Git repository was found for the open file or folder.');
      return 'none';
    }
    const { state } = repository;
    const changes = [...state.indexChanges, ...state.workingTreeChanges, ...(state.mergeChanges ?? []), ...(state.untrackedChanges ?? [])];
    const root = repository.rootUri.fsPath;
    const names = changes.map((change) => path.relative(root, change.uri.fsPath)).filter((name) => name && !name.startsWith('..'));
    const block = formatChangedFiles(state.HEAD?.name, names);
    if (!block || panel.current.phase !== 'idle') {
      notice('Git reports no branch and no uncommitted changes.');
      return 'nothing';
    }
    setPrompt(appendBlock(text, block));
    return 'added';
  }

  /** Starts the prompt from the labelled lines for one kind of task. With no `given` kind the user picks one. */
  async function useTemplate(text: string, given?: string): Promise<void> {
    if (panel.current.phase !== 'idle') return;
    let kind: string | undefined = given;
    if (kind === undefined) {
      const picked = await vscode.window.showQuickPick(
        TEMPLATE_KINDS.map((id) => ({ label: TASK_LABELS[id], id })),
        { title: 'PromptPolish: start from a template', placeHolder: 'What kind of task is this prompt for?' },
      );
      kind = picked?.id;
    }
    if (!isTemplateKind(kind) || panel.current.phase !== 'idle') return;
    selection = undefined;
    panel.update({ canReplace: false });
    setPrompt(withTemplate(given === undefined ? panel.current.original : text, kind));
  }

  /** Adds standing instructions the user chooses, such as "make a plan first", as ordinary sentences. */
  async function addInstructions(text: string, given?: string[]): Promise<void> {
    if (panel.current.phase !== 'idle') return;
    let ids = given;
    if (!ids) {
      const picked = await vscode.window.showQuickPick(
        STANDARD_LINES.map((line) => ({ label: line.label, detail: line.text, id: line.id })),
        { canPickMany: true, title: 'PromptPolish: add standing instructions', placeHolder: 'Tick the instructions to add to your prompt' },
      );
      ids = picked?.map((item) => item.id);
    }
    if (!ids || panel.current.phase !== 'idle') return;
    const result = addStandardLines(given ? text : panel.current.original, ids.filter(isStandardLineId));
    if (result.added > 0) setPrompt(result.text);
  }

  async function pinSaved(id: string): Promise<void> {
    if (library.some((saved) => saved.id === id)) await storeLibrary(togglePinned(library, id));
  }

  /** Writes every saved prompt to a file the user chooses, as a backup or to move them to another computer. */
  async function exportLibrary(given?: vscode.Uri): Promise<string> {
    if (library.length === 0) {
      notice('there are no saved prompts to back up.');
      return 'empty';
    }
    const target =
      given ??
      (await vscode.window.showSaveDialog({
        title: 'PromptPolish: back up saved prompts',
        defaultUri: vscode.Uri.joinPath(vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(os.homedir()), 'promptpolish-saved-prompts.json'),
        filters: { JSON: ['json'] },
      }));
    if (!target) return 'cancelled';
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(serializeLibrary(library)));
    vscode.window.setStatusBarMessage(`PromptPolish: ${library.length} saved prompts written to ${path.basename(target.fsPath)}`, 4000);
    return 'written';
  }

  /** Adds the prompts of a backup file to the saved prompts. Nothing already saved is changed. */
  async function importLibraryFile(given?: vscode.Uri): Promise<string> {
    const source =
      given ??
      (
        await vscode.window.showOpenDialog({
          title: 'PromptPolish: import saved prompts',
          canSelectMany: false,
          filters: { JSON: ['json'] },
          openLabel: 'Import',
        })
      )?.[0];
    if (!source) return 'cancelled';
    let content: string;
    try {
      const { size } = await vscode.workspace.fs.stat(source);
      if (size > MAX_LIBRARY_FILE_CHARS * 4) {
        notice(IMPORT_MESSAGES.tooLarge);
        return 'tooLarge';
      }
      const bytes = await vscode.workspace.fs.readFile(source);
      if (bytes.byteLength > MAX_LIBRARY_FILE_CHARS * 4) {
        notice(IMPORT_MESSAGES.tooLarge);
        return 'tooLarge';
      }
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      notice('that file could not be read. Nothing was imported.');
      return 'unreadable';
    }
    const previous = library;
    const result = importLibrary(previous, content);
    if (result.kind !== 'imported') {
      notice(IMPORT_MESSAGES[result.kind]);
      return result.kind;
    }
    if (result.list.slice(previous.length).some(hasSavedSecret)) {
      if (given) return 'secret';
      const choice = await vscode.window.showWarningMessage(
        'PromptPolish: a name or prompt may contain a password, key or token. Imported prompts are stored in plain text.',
        { modal: true },
        'Import anyway',
      );
      if (choice !== 'Import anyway') return 'cancelled';
      if (library !== previous) {
        notice('the list of saved prompts changed. Import the file again.');
        return 'changed';
      }
    }
    if (result.added > 0) {
      try {
        await storeLibrary(result.list);
      } catch {
        if (library === result.list) library = previous;
        notice('could not store the imported prompts. Check your editor storage and try again.');
        return 'storageError';
      }
    }
    const parts = [`${result.added} added`];
    if (result.renamed > 0) parts.push(`${result.renamed} of them under a new name because the name was taken`);
    if (result.same > 0) parts.push(`${result.same} already saved`);
    if (result.skipped > 0) parts.push(`${result.skipped} skipped (unusable, or the list is full)`);
    notice(`import finished: ${parts.join(', ')}.`);
    return `added ${result.added}, same ${result.same}, renamed ${result.renamed}, skipped ${result.skipped}`;
  }

  /**
   * Writes a prompt as a reusable command file for a coding agent. The user chooses the kind and
   * the name and confirms the file before anything is written; an existing file is only replaced
   * when they say so.
   */
  async function exportPrompt(text: string, given?: { kind: string; name: string; folder: vscode.Uri; replace?: boolean }): Promise<string> {
    if (!text.trim()) {
      notice(EXPORT_MESSAGES.empty);
      return 'empty';
    }
    if (findSecrets(text).length > 0) {
      if (given) return 'secret';
      const choice = await vscode.window.showWarningMessage(
        'PromptPolish: this prompt looks like it contains a password, key or token. A command file is plain text, and is usually committed with the project. Remove it before exporting.',
        { modal: true },
        'Export anyway',
      );
      if (choice !== 'Export anyway') return 'secret';
    }
    let kind: ExportKind | undefined;
    if (given) {
      kind = isExportKind(given.kind) ? given.kind : undefined;
    } else {
      const picked = await vscode.window.showQuickPick(
        EXPORT_TARGETS.map((target) => ({ label: target.label, detail: target.detail, target: target.kind })),
        { title: 'PromptPolish: export as a file', placeHolder: 'Which kind of file?' },
      );
      kind = picked?.target;
    }
    if (!kind) return 'cancelled';
    const name =
      given?.name ??
      (await vscode.window.showInputBox({
        title: 'PromptPolish: name of the command',
        prompt: 'A short name. It becomes the file name, in lowercase with hyphens.',
        value: defaultName(text),
        validateInput: (value) => (buildExport('markdown', value, 'x').kind === 'file' ? undefined : 'Use at least one letter or digit.'),
      }));
    if (name === undefined) return 'cancelled';
    const built = buildExport(kind, name, text);
    if (built.kind !== 'file') {
      notice(EXPORT_MESSAGES[built.kind]);
      return built.kind;
    }

    const folders = vscode.workspace.workspaceFolders ?? [];
    let target: vscode.Uri | undefined;
    let confirmed = false;
    if (given) {
      target = vscode.Uri.joinPath(given.folder, ...built.relativePath.split('/'));
    } else if (kind === 'markdown' || folders.length === 0) {
      // No project to put it in, or a plain file: the save box asks where, and about replacing.
      target = await vscode.window.showSaveDialog({
        title: 'PromptPolish: export as a file',
        defaultUri: vscode.Uri.joinPath(folders[0]?.uri ?? vscode.Uri.file(os.homedir()), path.posix.basename(built.relativePath)),
      });
      confirmed = true;
    } else {
      const folder = folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick({ placeHolder: 'Which project gets the file?' });
      if (folder) target = vscode.Uri.joinPath(folder.uri, ...built.relativePath.split('/'));
    }
    if (!target) return 'cancelled';

    let exists = true;
    try {
      await vscode.workspace.fs.stat(target);
    } catch {
      exists = false;
    }
    if (given) {
      if (exists && !given.replace) return 'exists';
    } else if (!confirmed) {
      const action = exists ? 'Replace' : 'Write file';
      const question = exists
        ? `${built.relativePath} already exists in this project. Replace it?`
        : `Write ${built.relativePath} in this project?`;
      if ((await vscode.window.showWarningMessage(question, { modal: true }, action)) !== action) return 'cancelled';
    }
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(target, '..'));
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(built.content));
    if (!given) {
      void vscode.window.showInformationMessage(`PromptPolish: wrote ${built.relativePath}.`, 'Open file').then((choice) => {
        if (choice === 'Open file' && target) void vscode.window.showTextDocument(target);
      });
    }
    return target.fsPath;
  }

  /** The text that connects an MCP client to the built-in engine, for the user to paste. */
  function mcpSetupText(client: McpClient): string {
    return mcpSetup(client, path.join(context.extensionPath, 'dist', 'mcp.js'));
  }

  async function copyMcpSetup(): Promise<void> {
    const picked = await vscode.window.showQuickPick(
      MCP_CLIENTS.map((client) => ({ label: client.label, detail: client.detail, id: client.id })),
      { title: 'PromptPolish: MCP server setup', placeHolder: 'Which tool should be able to call PromptPolish?' },
    );
    if (!picked) return;
    await vscode.env.clipboard.writeText(mcpSetupText(picked.id));
    void vscode.window.showInformationMessage(
      `PromptPolish: the setup for ${picked.label} is on the clipboard (${picked.detail}). The server needs Node.js on your PATH, uses the built-in engine only, and sends nothing anywhere. Copy it again after you update PromptPolish, because the folder name changes.`,
    );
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
    if (text !== panel.current.improved) return;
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
    refreshPaths(entry.original);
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
      refreshPaths(text);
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
    pathRun++;
    const fresh = initialPanelState(panel.current.mode);
    panel.update({
      ...fresh,
      setupProvider: panel.current.setupProvider,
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
    pinSaved: (id) => void pinSaved(id),
    exportLibrary: () => void exportLibrary(),
    importLibrary: () => void importLibraryFile(),
    exportPrompt: (text) => void exportPrompt(text),
    useTemplate: (text) => void useTemplate(text),
    addInstructions: (text) => void addInstructions(text),
    addSelection,
    addFiles: (text) => void addFiles(text),
    addChanges: (text) => void addChanges(text),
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

    vscode.commands.registerCommand('promptPolish.useTemplate', async () => {
      await panel.reveal();
      await useTemplate(panel.current.original);
    }),
    vscode.commands.registerCommand('promptPolish.exportLibrary', () => exportLibrary()),
    vscode.commands.registerCommand('promptPolish.importLibrary', () => importLibraryFile()),
    vscode.commands.registerCommand('promptPolish.copyMcpSetup', () => copyMcpSetup()),
    vscode.commands.registerCommand('promptPolish.setApiKey', () => keys.promptAndStore()),
    vscode.commands.registerCommand('promptPolish.clearApiKey', () => keys.promptAndDelete()),

    keys.onDidChange((provider) => {
      const choice = config().get<ProviderChoice>('provider', 'offline');
      if (choice === provider || choice === 'auto') providerChanged();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('promptPolish.mode')) panel.update({ mode: configuredMode() });
      if (event.affectsConfiguration('promptPolish.provider') || event.affectsConfiguration('promptPolish.openai.baseUrl')) {
        providerChanged();
      }
      if (event.affectsConfiguration('promptPolish.history.enabled') && !historyEnabled()) clearHistory();
      if (event.affectsConfiguration('promptPolish.context.activeFile')) refreshContext();
      if (event.affectsConfiguration('promptPolish.promptCheck')) {
        panel.update(checksFor(panel.current.original));
        refreshPaths(panel.current.original);
      }
      if (event.affectsConfiguration('promptPolish.outputFormat') && panel.current.format !== outputFormat()) {
        panel.update({ format: outputFormat() });
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => refreshPaths(panel.current.original)),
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
      useTemplate: (kind) => useTemplate(panel.current.original, kind),
      addInstructions: (ids) => addInstructions(panel.current.original, ids),
      addSelection: () => addSelection(panel.current.original),
      addFiles: (uris) => addFiles(panel.current.original, uris),
      addChanges: () => addChanges(panel.current.original),
      pathsChecked: () => pathWork,
      pinSaved,
      exportLibrary,
      importLibrary: importLibraryFile,
      exportPrompt: (text, kind, name, folder, replace) => exportPrompt(text, { kind, name, folder, replace }),
      mcpSetup: (client) => (isMcpClient(client) ? mcpSetupText(client) : ''),
    };
  }
  return undefined;
}

export function deactivate(): void {
  // Nothing to clean up: subscriptions are disposed by the editor.
}
