/** Dispatch a local download while the submit gesture is still active. */
function downloadFile(content: string): void {
  const link = document.createElement('a');
  link.download = 'promptpolish.json';
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
  try {
    link.href = url;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    // Give the browser time to start reading the file before releasing its URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Reset the dialog and its instructions whenever the playground replaces or clears the result. */
export function initPromptDownload(root: HTMLElement, readResult: () => string): () => void {
  const save = root.querySelector<HTMLButtonElement>('#try-save');
  const note = root.querySelector<HTMLElement>('#try-save-note');
  const dialog = root.querySelector<HTMLDialogElement>('#try-save-dialog');
  const form = dialog?.querySelector('form');
  const name = root.querySelector<HTMLInputElement>('#try-name');
  const error = root.querySelector<HTMLElement>('#try-save-error');
  const cancel = root.querySelector<HTMLButtonElement>('#try-cancel');
  if (!save || !dialog || !form || !name || !note || !error || !cancel) return () => {};

  const supported =
    typeof dialog.showModal === 'function' &&
    'download' in document.createElement('a') &&
    typeof Blob === 'function' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof URL.revokeObjectURL === 'function';
  const limit = Number(save.dataset.limit);
  const unavailable = 'Downloads are unavailable in this browser. Use Copy instead.';
  save.addEventListener('click', () => {
    if (save.disabled || !readResult()) return;
    note.textContent = '';
    name.value = 'Playground prompt';
    dialog.showModal();
    name.select();
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    name.value = '';
    error.textContent = '';
  });
  name.addEventListener('input', () => {
    error.textContent = '';
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = readResult();
    if (!dialog.open || save.disabled || !text) return;
    const engine = window.PromptPolishEngine;
    if (!engine?.preparePromptFile) {
      error.textContent = unavailable;
      return;
    }
    const file = engine.preparePromptFile(name.value, text, Date.now());
    if (!file.ok) {
      error.textContent = file.message;
      return;
    }
    try {
      downloadFile(file.content);
    } catch {
      error.textContent = 'Couldn’t start the download. Try again or use Copy.';
      return;
    }
    dialog.close();
    // Browsers do not tell the page whether the user accepted or cancelled the download.
    note.textContent = 'Download requested. In the VS Code Command Palette, run “PromptPolish: Import Saved Prompts from a File” and select the JSON file.';
  });

  return () => {
    if (dialog.open) dialog.close();
    const result = readResult();
    const available = supported && typeof window.PromptPolishEngine?.preparePromptFile === 'function';
    save.disabled = !result || !available || result.length > limit;
    note.textContent = '';
    if (result && !available) note.textContent = unavailable;
    else if (result.length > limit) note.textContent = `To save for VS Code, shorten the result to ${limit.toLocaleString('en-US')} characters or fewer.`;
  };
}
