/**
 * Decides how a prompt may be handed to a terminal. Pure logic, no editor
 * imports, so the safety rules are unit tested.
 *
 * Only a single line of plain text is typed into the terminal, and it is
 * never submitted. A newline acts as Enter in most shells and terminal UIs,
 * and control characters can drive the terminal, so anything containing
 * either is copied to the clipboard for the user to paste themselves. The
 * prompt is never flattened or altered to make it fit.
 */

export type TerminalPlan =
  | { kind: 'insert'; text: string }
  | { kind: 'manualPaste'; reason: 'multiline' | 'control' | 'empty' };

// C0 controls (including ESC, CR, LF, TAB), DEL, and C1 controls.
// eslint-disable-next-line no-control-regex -- matching control characters is the point of this guard
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export function planTerminalTransfer(prompt: string): TerminalPlan {
  if (!prompt.trim()) {
    return { kind: 'manualPaste', reason: 'empty' };
  }
  if (/[\r\n\u2028\u2029]/.test(prompt)) {
    return { kind: 'manualPaste', reason: 'multiline' };
  }
  if (CONTROL.test(prompt)) {
    return { kind: 'manualPaste', reason: 'control' };
  }
  return { kind: 'insert', text: prompt };
}
