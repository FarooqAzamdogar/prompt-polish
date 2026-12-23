import * as vscode from 'vscode';
import { planTerminalTransfer } from './terminalGuard';

/**
 * Hands the prompt to a terminal the user picks and confirms. Nothing is
 * ever submitted: a single-line prompt is typed without Enter, and anything
 * else is copied to the clipboard for a manual paste.
 */
export async function sendToTerminal(prompt: string): Promise<void> {
  const terminals = vscode.window.terminals;
  if (terminals.length === 0) {
    void vscode.window.showWarningMessage(
      'PromptPolish: no terminal is open. Start Claude Code or Codex in the integrated terminal, then choose Send to terminal again. Your improved prompt is still in the panel.',
    );
    return;
  }

  const active = vscode.window.activeTerminal;
  const picked = await vscode.window.showQuickPick(
    terminals.map((terminal) => ({
      label: terminal.name,
      description: terminal === active ? 'active' : undefined,
      terminal,
    })),
    {
      title: 'PromptPolish: Send to terminal',
      placeHolder: 'Choose the terminal where Claude Code or Codex is waiting for input',
    },
  );
  if (!picked) return;
  const terminal = picked.terminal;
  if (terminal.exitStatus !== undefined || !vscode.window.terminals.includes(terminal)) {
    void vscode.window.showWarningMessage('PromptPolish: that terminal has closed. Nothing was sent.');
    return;
  }

  const plan = planTerminalTransfer(prompt);
  if (plan.kind === 'manualPaste') {
    if (plan.reason === 'empty') return;
    await vscode.env.clipboard.writeText(prompt);
    terminal.show();
    const why =
      plan.reason === 'multiline'
        ? 'This prompt has several lines, and a terminal treats each line break as Enter'
        : 'This prompt contains control characters';
    void vscode.window.showInformationMessage(
      `PromptPolish: ${why}, so it was copied to your clipboard instead of being typed. Paste it into "${terminal.name}" yourself.`,
    );
    return;
  }

  const confirm = await vscode.window.showWarningMessage(
    `Type the improved prompt into "${terminal.name}"?`,
    {
      modal: true,
      detail:
        'The text is inserted at the terminal\'s cursor and Enter is not pressed. Only do this when Claude Code or Codex is waiting for input there; in a plain shell the text would land on the command line.',
    },
    'Insert',
  );
  if (confirm !== 'Insert') return;
  if (terminal.exitStatus !== undefined || !vscode.window.terminals.includes(terminal)) {
    void vscode.window.showWarningMessage('PromptPolish: that terminal has closed. Nothing was sent.');
    return;
  }
  terminal.show();
  terminal.sendText(plan.text, false);
}
