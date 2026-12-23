// The before/after demo. It shows saved results only: the page already lists
// them as plain HTML, and this swaps that list for a picker with a word diff.
import { diffWords, splitWords } from './diff';
import { restartAnimation } from './motion';
import type { DemoData, DemoExample, EngineId } from './types';

const DIFF_TAGS = { same: 'span', del: 'del', ins: 'ins' } as const;

interface Parts {
  ui: HTMLElement;
  fallback: HTMLElement;
  tabs: HTMLElement;
  before: HTMLElement;
  after: HTMLElement;
  mode: HTMLElement;
  engine: HTMLElement;
  changes: HTMLElement;
  warningsBox: HTMLElement;
  warnings: HTMLElement;
  diffToggle: HTMLButtonElement;
  engineButtons: HTMLButtonElement[];
}

function findParts(root: HTMLElement): Parts | null {
  const ui = root.querySelector<HTMLElement>('.demo-ui');
  const fallback = root.querySelector<HTMLElement>('.demo-static');
  const tabs = root.querySelector<HTMLElement>('.demo-tabs');
  const before = root.querySelector<HTMLElement>('#demo-before');
  const after = root.querySelector<HTMLElement>('#demo-after');
  const mode = root.querySelector<HTMLElement>('#demo-mode');
  const engine = root.querySelector<HTMLElement>('#demo-engine');
  const changes = root.querySelector<HTMLElement>('#demo-changes');
  const warningsBox = root.querySelector<HTMLElement>('#demo-warnings-box');
  const warnings = root.querySelector<HTMLElement>('#demo-warnings');
  const diffToggle = root.querySelector<HTMLButtonElement>('#demo-diff');
  const engineButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('.demo-engines button'));
  if (!ui || !fallback || !tabs || !before || !after || !mode || !engine || !changes || !warningsBox || !warnings || !diffToggle) {
    return null;
  }
  return { ui, fallback, tabs, before, after, mode, engine, changes, warningsBox, warnings, diffToggle, engineButtons };
}

function isEngineId(value: string | undefined): value is EngineId {
  return value === 'builtin' || value === 'llm';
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

function setLang(element: HTMLElement, lang: string | null): void {
  if (lang) element.lang = lang;
  else element.removeAttribute('lang');
}

export function initDemo(data: DemoData): void {
  const root = document.getElementById('demo');
  const first = data.examples.length > 0 ? data.examples[0] : null;
  if (!root || !first) return;
  const parts = findParts(root);
  if (!parts) return;
  const { ui, fallback, tabs, before, after, mode, engine, changes, warningsBox, warnings, diffToggle, engineButtons } = parts;

  let current: DemoExample = first;
  let engineId: EngineId = 'builtin';
  let showDiff = false;
  const tabButtons = new Map<string, HTMLButtonElement>();

  function render(promptChanged: boolean): void {
    const rewrite = current.results[engineId];
    before.textContent = current.before;
    mode.textContent = rewrite.mode;
    engine.textContent = data.engines[engineId];
    setLang(before, current.lang);
    setLang(after, current.lang);

    if (showDiff) {
      after.replaceChildren(
        ...diffWords(splitWords(current.before), splitWords(rewrite.after)).map((part) => {
          const node = document.createElement(DIFF_TAGS[part.kind]);
          node.textContent = part.text;
          return node;
        }),
      );
    } else {
      after.textContent = rewrite.after;
    }
    after.classList.toggle('is-diff', showDiff);

    fillList(changes, rewrite.changes);
    fillList(warnings, rewrite.warnings);
    warningsBox.hidden = rewrite.warnings.length === 0;

    for (const [id, button] of tabButtons) button.setAttribute('aria-pressed', String(id === current.id));
    for (const button of engineButtons) button.setAttribute('aria-pressed', String(button.dataset.engine === engineId));
    diffToggle.setAttribute('aria-pressed', String(showDiff));

    // A short fade marks what was replaced. The stylesheet drops it under reduced motion.
    if (promptChanged) restartAnimation(before, 'is-swapping');
    restartAnimation(after, 'is-swapping');
  }

  for (const example of data.examples) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = example.title;
    button.addEventListener('click', () => {
      current = example;
      render(true);
    });
    tabButtons.set(example.id, button);
    tabs.appendChild(button);
  }

  for (const button of engineButtons) {
    button.addEventListener('click', () => {
      const id = button.dataset.engine;
      if (!isEngineId(id)) return;
      engineId = id;
      render(false);
    });
  }

  diffToggle.addEventListener('click', () => {
    showDiff = !showDiff;
    render(false);
  });

  render(false);
  after.classList.remove('is-swapping');
  fallback.hidden = true;
  ui.hidden = false;
}
