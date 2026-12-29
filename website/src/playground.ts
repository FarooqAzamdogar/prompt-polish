// "Try it here": a box on the home page where a visitor types a rough prompt
// and the extension's built-in engine improves it, in this browser.
//
// Copy and Save for VS Code are explicit user actions. Never include text in
// requests, browser storage, the address bar or logs. On first use the editor
// requests only assets/engine.js and assets/words.js from this site.
import { canShowDiff } from './diff';
import { initPromptDownload } from './download';
import { restartAnimation } from './motion';
import { initReview } from './review';
import type { PlaygroundEngine, TryFormat, TryMode } from './types';

const ENGINE_SCRIPT = 'assets/engine.js';
const WORDS_SCRIPT = 'assets/words.js';
/** How long typing must pause before the checklist and tips are worked out again. */
const TYPING_PAUSE = 250;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.addEventListener('load', () => resolve());
    script.addEventListener('error', () => reject(new Error(`${src} did not load`)));
    document.head.appendChild(script);
  });
}

function isMode(value: string | undefined): value is TryMode {
  return value === 'fix' || value === 'improve' || value === 'detailed';
}

function isFormat(value: string): value is TryFormat {
  return value === 'plain' || value === 'markdown' || value === 'xml';
}

function fillList(list: HTMLElement, items: readonly string[]): void {
  list.replaceChildren(
    ...items.map((item) => {
      const entry = document.createElement('li');
      entry.textContent = item;
      return entry;
    }),
  );
}

interface Parts {
  fallback: HTMLElement;
  form: HTMLElement;
  input: HTMLTextAreaElement;
  original: HTMLElement;
  edit: HTMLButtonElement;
  mode: HTMLSelectElement;
  format: HTMLSelectElement;
  run: HTMLButtonElement;
  status: HTMLElement;
  briefBox: HTMLElement;
  task: HTMLElement;
  score: HTMLElement;
  items: HTMLElement;
  tipsBox: HTMLElement;
  tips: HTMLElement;
  output: HTMLElement;
  copy: HTMLButtonElement;
  clear: HTMLButtonElement;
  restore: HTMLButtonElement;
  diff: HTMLButtonElement;
  badge: HTMLElement;
  changesBox: HTMLElement;
  changes: HTMLElement;
  warningsBox: HTMLElement;
  warnings: HTMLElement;
  samples: HTMLButtonElement[];
}

function findParts(root: HTMLElement): Parts | null {
  const one = <T extends HTMLElement>(selector: string): T | null => root.querySelector<T>(selector);
  const parts = {
    fallback: one('.try-fallback'),
    form: one('.try-form'),
    input: one<HTMLTextAreaElement>('#try-input'),
    original: one('#try-original'),
    edit: one<HTMLButtonElement>('#try-edit'),
    mode: one<HTMLSelectElement>('#try-mode'),
    format: one<HTMLSelectElement>('#try-format'),
    run: one<HTMLButtonElement>('#try-run'),
    status: one('#try-status'),
    briefBox: one('#try-brief'),
    task: one('#try-task'),
    score: one('#try-score'),
    items: one('#try-items'),
    tipsBox: one('#try-tips-box'),
    tips: one('#try-tips'),
    output: one('#try-output'),
    copy: one<HTMLButtonElement>('#try-copy'),
    clear: one<HTMLButtonElement>('#try-clear'),
    restore: one<HTMLButtonElement>('#try-restore-draft'),
    diff: one<HTMLButtonElement>('#try-diff'),
    badge: one('#try-badge'),
    changesBox: one('#try-changes-box'),
    changes: one('#try-changes'),
    warningsBox: one('#try-warnings-box'),
    warnings: one('#try-warnings'),
  };
  for (const part of Object.values(parts)) if (!part) return null;
  return { ...(parts as { [K in keyof typeof parts]: NonNullable<(typeof parts)[K]> }), samples: Array.from(root.querySelectorAll<HTMLButtonElement>('.try-samples button')) };
}

export function initPlayground(): void {
  const root = document.getElementById('try');
  if (!root) return;
  const parts = findParts(root);
  if (!parts) return;
  const { fallback, form, input, mode, format, run, status, briefBox, task, score, items, tipsBox, tips, output, copy, badge, changesBox, changes, warningsBox, warnings, samples } = parts;
  const { clear, diff, edit, original, restore } = parts;
  let savedDraft: { text: string; mode: string; format: string; start: number; end: number } | undefined;

  /** Both actions use the polished text, including while the diff is showing. */
  let result = '';
  const refreshDownload = initPromptDownload(root, () => result);
  let engineLoad: Promise<PlaygroundEngine> | null = null;
  let wordsLoad: Promise<PlaygroundEngine> | null = null;
  let typingTimer = 0;
  let running = false;
  let revision = 0;
  const emptyOutput = output.textContent;
  const loadError = 'Couldn’t load the editor. Check your connection and try again. Your draft is safe.';

  const say = (message: string, isError = false): void => {
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  };

  const choices = initReview(original, output, (text, kept, grouped) => {
    revision++;
    result = text;
    refreshDownload();
    say('');
    changesBox.hidden = kept > 0 || !changes.childElementCount;
    badge.textContent = !kept ? 'All edits applied' : grouped ? 'Using your draft' : `${kept} word${kept === 1 ? '' : 's'} restored`;
  });

  const compare = (show: boolean): void => {
    diff.setAttribute('aria-expanded', String(show));
    diff.textContent = show ? 'Close review' : 'Review edits';
    input.hidden = show;
    original.hidden = edit.hidden = !show;
    output.classList.toggle('is-diff', show);
    if (show) {
      choices.show(input.value, result);
      restartAnimation(original, 'is-swapping');
    } else {
      choices.hide();
      original.replaceChildren();
      output.textContent = result || emptyOutput;
    }
  };

  // Clear both actions on a previous example or an out-of-date rewrite.
  const invalidate = (): void => {
    revision++;
    clear.disabled = !input.value && !savedDraft;
    for (const sample of samples) {
      sample.setAttribute('aria-pressed', String(input.value === sample.dataset.text));
    }
    format.disabled = mode.value === 'fix';
    copy.disabled = true;
    diff.hidden = true;
    result = '';
    choices.clear();
    refreshDownload();
    compare(false);
    output.classList.add('is-empty');
    output.classList.remove('is-swapping');
    badge.textContent = '';
    changesBox.hidden = warningsBox.hidden = true;
    changes.replaceChildren();
    warnings.replaceChildren();
    say('');
  };

  /** The checklist and tips need the engine's code but not its word list, so they come first. */
  const loadEngine = (): Promise<PlaygroundEngine> => {
    engineLoad ??= loadScript(ENGINE_SCRIPT).then(() => {
      const engine = window.PromptPolishEngine;
      if (!engine) throw new Error(`${ENGINE_SCRIPT} loaded without the engine in it`);
      return engine;
    });
    return engineLoad;
  };

  const loadWords = (): Promise<PlaygroundEngine> => {
    wordsLoad ??= Promise.all([loadEngine(), loadScript(WORDS_SCRIPT)]).then(([engine]) => {
      const words = window.PromptPolishWords;
      if (!words) throw new Error(`${WORDS_SCRIPT} loaded without the word list in it`);
      engine.prepare(words);
      return engine;
    });
    return wordsLoad;
  };

  /** Starts both downloads the first time the box is used, and says so while they run. */
  const warmUp = (): void => {
    if (wordsLoad) return;
    say('Loading the word list…');
    loadWords().then(
      () => {
        if (!running && !result && !status.classList.contains('is-error')) say('');
        void review();
      },
      () => {
        // A failed download may be tried again on the next use.
        engineLoad = null;
        wordsLoad = null;
        say(loadError, true);
      },
    );
  };

  const review = async (): Promise<void> => {
    let engine: PlaygroundEngine;
    try {
      engine = await loadEngine();
    } catch {
      return;
    }
    const text = input.value;
    const brief = engine.review(text);
    briefBox.hidden = brief === null;
    if (brief) {
      task.textContent = brief.taskLabel;
      const count = brief.items.filter((item) => item.present).length;
      score.textContent = `${count} of ${brief.items.length} items found · ${brief.score}/100`;
      // "Has" and "Missing" in words, so the list does not rely on a tick or a colour.
      fillList(items, brief.items.map((item) => `${item.present ? '✓ Has' : '✗ Missing'}: ${item.label}`));
    }
    const advice = engine.tips(text);
    tipsBox.hidden = advice.length === 0;
    fillList(tips, advice);
  };

  const improve = async (): Promise<void> => {
    if (running) return;
    // The engine's own message for an empty prompt speaks of the editor's panel, so this one case is worded for the page.
    if (!input.value.trim()) {
      say('Type a prompt or choose a sample first.', true);
      return;
    }
    const returnFocus = document.activeElement === run;
    running = true;
    run.disabled = true;
    const text = input.value;
    const selectedMode = mode.value;
    const selectedFormat = format.value;
    const startedAt = revision;
    try {
      if (!wordsLoad) say('Loading the word list…');
      const engine = await loadWords();
      if (revision !== startedAt || !isMode(selectedMode) || !isFormat(selectedFormat)) return;
      const outcome = await engine.improve(text, selectedMode, selectedFormat);
      if (revision !== startedAt) return;
      if (!outcome.ok) {
        // The engine's own message. The text in the box and the last result stay as they are.
        say(outcome.message, true);
        return;
      }
      revision++;
      result = outcome.improved;
      choices.clear();
      refreshDownload();
      compare(false);
      output.classList.remove('is-empty');
      restartAnimation(output, 'is-swapping');
      diff.hidden = text === result || !canShowDiff(text, result);
      badge.textContent = text === result ? 'No edits found' : diff.hidden ? 'Ready to copy' : 'Ready to review';
      fillList(changes, outcome.changes);
      changesBox.hidden = outcome.changes.length === 0;
      fillList(warnings, outcome.warnings);
      warningsBox.hidden = outcome.warnings.length === 0;
      copy.disabled = false;
      say('');
    } catch {
      engineLoad = null;
      wordsLoad = null;
      say(loadError, true);
    } finally {
      running = false;
      run.disabled = false;
      if (returnFocus && document.activeElement === document.body) run.focus({ preventScroll: true });
    }
  };

  input.addEventListener('focus', warmUp);
  mode.addEventListener('change', invalidate);
  format.addEventListener('change', invalidate);
  input.addEventListener('input', () => {
    invalidate();
    tipsBox.hidden = briefBox.hidden = true;
    warmUp();
    window.clearTimeout(typingTimer);
    typingTimer = window.setTimeout(() => void review(), TYPING_PAUSE);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void improve();
    }
  });
  run.addEventListener('click', () => void improve());

  clear.addEventListener('click', () => {
    savedDraft = undefined;
    restore.hidden = true;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  });

  diff.addEventListener('click', () => {
    if (!result || diff.hidden) return;
    compare(diff.getAttribute('aria-expanded') !== 'true');
    restartAnimation(output, 'is-swapping');
  });

  edit.addEventListener('click', () => {
    compare(false);
    input.focus();
  });

  for (const sample of samples) {
    sample.addEventListener('click', () => {
      const isSample = samples.some((entry) => entry.dataset.text === input.value);
      if (!savedDraft && input.value && !isSample) {
        savedDraft = { text: input.value, mode: mode.value, format: format.value, start: input.selectionStart, end: input.selectionEnd };
        restore.hidden = false;
      }
      input.value = sample.dataset.text ?? '';
      if (isMode(sample.dataset.mode)) mode.value = sample.dataset.mode;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
  }

  restore.addEventListener('click', () => {
    if (!savedDraft) return;
    const { text, mode: savedMode, format: savedFormat, start, end } = savedDraft;
    savedDraft = undefined;
    restore.hidden = true;
    input.value = text;
    mode.value = savedMode;
    format.value = savedFormat;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.setSelectionRange(start, end);
    input.focus();
    say('Draft restored.');
  });

  copy.addEventListener('click', () => {
    if (!result) return;
    const copiedRevision = revision;
    const refused = (): void => {
      if (copiedRevision === revision) say('Select the result and copy it manually.', true);
    };
    // The clipboard is only offered on pages served securely.
    if (!navigator.clipboard?.writeText) {
      refused();
      return;
    }
    try {
      navigator.clipboard.writeText(result).then(() => {
        if (copiedRevision === revision) say('Copied.');
      }, refused);
    } catch {
      refused();
    }
  });

  invalidate();
  fallback.hidden = true;
  form.hidden = false;
}
