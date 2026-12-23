import * as vscode from 'vscode';

/** Exactly what was selected when the user asked for a rewrite. */
export interface SelectionSnapshot {
  uri: vscode.Uri;
  version: number;
  range: vscode.Range;
  text: string;
}

export type CaptureResult =
  | { kind: 'ok'; snapshot: SelectionSnapshot }
  | { kind: 'none' } // no editor, or nothing selected
  | { kind: 'multiple' };

/** Captures the single non-empty selection of the active editor. Reads nothing else from the document. */
export function captureSelection(editor: vscode.TextEditor | undefined): CaptureResult {
  if (!editor) return { kind: 'none' };
  const selections = editor.selections.filter((selection) => !selection.isEmpty);
  if (selections.length === 0) return { kind: 'none' };
  if (selections.length > 1) return { kind: 'multiple' };
  const range = new vscode.Range(selections[0].start, selections[0].end);
  const text = editor.document.getText(range);
  if (!text.trim()) return { kind: 'none' };
  return {
    kind: 'ok',
    snapshot: { uri: editor.document.uri, version: editor.document.version, range, text },
  };
}

export type ReplaceResult =
  | { kind: 'replaced'; snapshot: SelectionSnapshot }
  | { kind: 'no_snapshot' | 'closed' | 'changed' | 'failed' };

/**
 * Puts the improved prompt back where the original came from, as one
 * undoable edit. It only ever writes to the captured document and range, and
 * only while that range still holds the captured text. If the document was
 * edited there, nothing is replaced and the user is asked to select again.
 */
export async function replaceSnapshot(snapshot: SelectionSnapshot | undefined, replacement: string): Promise<ReplaceResult> {
  if (!snapshot) return { kind: 'no_snapshot' };

  const document = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === snapshot.uri.toString());
  if (!document || document.isClosed) return { kind: 'closed' };

  const unchanged =
    document.validateRange(snapshot.range).isEqual(snapshot.range) && document.getText(snapshot.range) === snapshot.text;
  if (!unchanged) return { kind: 'changed' };

  const edit = new vscode.WorkspaceEdit();
  edit.replace(snapshot.uri, snapshot.range, replacement);
  if (!(await vscode.workspace.applyEdit(edit))) return { kind: 'failed' };

  // Track the new text so a further edit of the result can be applied again.
  const start = snapshot.range.start;
  const end = document.positionAt(document.offsetAt(start) + replacement.length);
  const range = new vscode.Range(start, end);
  return {
    kind: 'replaced',
    snapshot: { uri: snapshot.uri, version: document.version, range, text: document.getText(range) },
  };
}

export const REPLACE_MESSAGES: Record<Exclude<ReplaceResult['kind'], 'replaced'>, string> = {
  no_snapshot:
    'Replace selection puts the result back over text you selected in an editor. This prompt was typed in the panel, so there is nothing to replace. Use Copy instead, or select text and run Improve Prompt.',
  closed: 'The file the prompt came from is closed. Nothing was replaced. Reopen it, select the text, and run Improve Prompt again, or use Copy.',
  changed:
    'The text you selected has changed since you ran Improve Prompt, so nothing was replaced. Select it again and run Improve Prompt, or use Copy.',
  failed: 'The editor refused the edit (the file may be read-only). Nothing was replaced. The improved prompt is still in the panel.',
};
