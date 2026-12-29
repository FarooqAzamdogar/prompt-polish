import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtensionContext } from 'vscode';
import { serializeLibrary } from '../../src/core/library';
import { activate } from '../../src/extension';

// Exercise the actual import command with a local file picker, consent prompts
// and storage failures that can't be triggered in a headless editor session.
const editor = vi.hoisted(() => ({
  commands: new Map<string, () => Promise<string>>(),
  pick: vi.fn<() => Promise<unknown[] | undefined>>(),
  confirm: vi.fn<() => Promise<string | undefined>>(),
  notify: vi.fn(),
  read: vi.fn<() => Promise<Uint8Array>>(),
  store: vi.fn<() => Promise<void>>(),
}));

vi.mock('vscode', () => ({
  ExtensionMode: { Test: 3 },
  EventEmitter: class { event = vi.fn(); },
  Uri: { from: vi.fn() },
  Disposable: { from: vi.fn() },
  lm: undefined,
  commands: { registerCommand: (id: string, run: () => Promise<string>) => editor.commands.set(id, run) },
  workspace: {
    getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
    fs: { stat: () => ({ size: 200 }), readFile: editor.read },
    registerTextDocumentContentProvider: vi.fn(),
    onDidChangeConfiguration: vi.fn(),
    onDidChangeWorkspaceFolders: vi.fn(),
  },
  window: {
    registerWebviewViewProvider: vi.fn(),
    onDidChangeActiveTextEditor: vi.fn(),
    showOpenDialog: editor.pick,
    showWarningMessage: editor.confirm,
    showInformationMessage: editor.notify,
    setStatusBarMessage: vi.fn(),
  },
}));

function start() {
  const context = { extensionMode: 3, subscriptions: [], secrets: { onDidChange: vi.fn() }, globalState: { get: () => [], update: editor.store } };
  const api = activate(context as unknown as ExtensionContext);
  const run = editor.commands.get('promptPolish.importLibrary');
  if (!run || !api) throw new Error('The import command did not register.');
  return { run, api };
}

function backup(text: string): Uint8Array {
  return new TextEncoder().encode(serializeLibrary([{ id: 'one', name: 'Review', text, saved: 1 }]));
}

describe('import confirmation and recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    editor.commands.clear();
    editor.pick.mockResolvedValue([{}]);
    editor.read.mockResolvedValue(backup('Review the changes.'));
    editor.store.mockResolvedValue(undefined);
  });

  it('leaves storage alone if the file picker closes or read access is lost', async () => {
    const { run } = start();
    editor.pick.mockResolvedValueOnce(undefined);
    expect(await run()).toBe('cancelled');
    expect(editor.read).not.toHaveBeenCalled();
    editor.read.mockRejectedValueOnce(new Error('Access denied'));
    expect(await run()).toBe('unreadable');
    expect(editor.store).not.toHaveBeenCalled();
    expect(await run()).toContain('added 1');
  });

  it('asks once before storing a flagged entry, without repeating a credential in the UI', async () => {
    const { run } = start();
    const value = 'synthetic' + '789123';
    editor.read.mockResolvedValue(backup(`password=${value}`));
    editor.confirm.mockResolvedValueOnce(undefined).mockResolvedValueOnce('Import anyway');
    expect(await run()).toBe('cancelled');
    expect(editor.store).not.toHaveBeenCalled();
    expect(await run()).toContain('added 1');
    expect(await run()).toContain('same 1');
    expect(editor.store).toHaveBeenCalledTimes(1);
    expect(editor.confirm).toHaveBeenCalledTimes(2);
    expect(JSON.stringify([editor.confirm.mock.calls, editor.notify.mock.calls])).not.toContain(value);
  });

  it('protects a save made while the user considers the warning', async () => {
    const { run, api } = start();
    editor.read.mockResolvedValue(backup('password=' + 'synthetic789123'));
    editor.confirm.mockImplementationOnce(async () => {
      await api.savePrompt('Keep this one', 'Newer');
      return 'Import anyway';
    });
    expect(await run()).toBe('changed');
    expect(api.panelState().saved.map((item) => item.name)).toEqual(['Newer']);
    expect(editor.store).toHaveBeenCalledTimes(1);
  });

  it('allows a real retry after a storage failure without a phantom duplicate', async () => {
    const { run, api } = start();
    editor.store.mockRejectedValueOnce(new Error('Storage quota exceeded'));
    expect(await run()).toBe('storageError');
    expect(api.panelState().saved).toEqual([]);
    expect(await run()).toContain('added 1');
    expect(editor.store).toHaveBeenCalledTimes(2);
    expect(api.panelState().saved.map((item) => item.name)).toEqual(['Review']);
  });
});
