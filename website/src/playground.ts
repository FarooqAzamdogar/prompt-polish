// "Try it here": a box on the home page where a visitor types a rough prompt
// and the extension's built-in engine improves it, in this browser.
//
// What this file must never do: send the text anywhere, or keep it. It makes
// no request with the text in it, writes nothing to storage, puts nothing in
// the address bar and logs nothing. The only things fetched are two scripts
// from this site, assets/engine.js and assets/words.js, asked for by name the
// first time the box is used.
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

  /** The improved prompt now showing, for Copy. Held in memory only. */
  let result = '';
  let engineLoad: Promise<PlaygroundEngine> | null = null;
  let wordsLoad: Promise<PlaygroundEngine> | null = null;
  let typingTimer = 0;
  let running = false;

  const say = (message: string, isError = false): void => {
    status.textContent = message;
    status.classList.toggle('is-error', isError);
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
        if (!running) say('Ready. The engine is running in this page.');
        void review();
      },
      () => {
        // A failed download may be tried again on the next use.
        engineLoad = null;
        wordsLoad = null;
        say('The engine could not be loaded. Check your connection and try again. Your text is still in the box.', true);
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
      score.textContent = `${brief.score}% of this list is in your prompt.`;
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
      say('There is no prompt to improve yet. Type or paste one in the box, or pick a sample.', true);
      return;
    }
    running = true;
    run.disabled = true;
    const text = input.value;
    const selectedMode = mode.value;
    const selectedFormat = format.value;
    try {
      if (!wordsLoad) say('Loading the word list…');
      const engine = await loadWords();
      if (!isMode(selectedMode) || !isFormat(selectedFormat)) return;
      const outcome = await engine.improve(text, selectedMode, selectedFormat);
      if (!outcome.ok) {
        // The engine's own message. The text in the box and the last result stay as they are.
        say(outcome.message, true);
        return;
      }
      result = outcome.improved;
      output.textContent = outcome.improved;
      output.classList.remove('is-empty');
      badge.textContent = outcome.label;
      fillList(changes, outcome.changes);
      changesBox.hidden = outcome.changes.length === 0;
      fillList(warnings, outcome.warnings);
      warningsBox.hidden = outcome.warnings.length === 0;
      copy.disabled = false;
      say(outcome.improved === text ? 'Done. The engine found nothing to change.' : 'Done. Read the result before you use it.');
    } catch {
      engineLoad = null;
      wordsLoad = null;
      say('The engine could not be loaded. Check your connection and try again. Your text is still in the box.', true);
    } finally {
      running = false;
      run.disabled = false;
    }
  };

  input.addEventListener('focus', warmUp);
  input.addEventListener('input', () => {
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

  for (const sample of samples) {
    sample.addEventListener('click', () => {
      input.value = sample.dataset.text ?? '';
      if (isMode(sample.dataset.mode)) mode.value = sample.dataset.mode;
      warmUp();
      void review();
      input.focus();
    });
  }

  copy.addEventListener('click', () => {
    if (!result) return;
    const refused = (): void => say('Copying is not allowed here. Select the result and copy it yourself.', true);
    // The clipboard is only offered on pages served securely.
    if (!('clipboard' in navigator)) {
      refused();
      return;
    }
    navigator.clipboard.writeText(result).then(() => say('Copied to your clipboard.'), refused);
  });

  fallback.hidden = true;
  form.hidden = false;
}
