// The "Try it here" box: the markup only. What the visitor types is handled
// by website/src/playground.ts, with the engine itself in assets/engine.js.
// The sample prompts are cases from the project's evaluation corpus.
import { CORPUS } from '../../evals/corpus';
import { escapeHtml } from './render';

/** Corpus cases offered as starting points, with the name each gets on its button. */
const SAMPLES: ReadonlyArray<readonly [id: string, label: string]> = [
  ['short-fix', 'Short and sloppy'],
  ['paths-identifiers', 'Paths and odd names'],
  ['exact-error', 'An exact error message'],
  ['long-rambling', 'Long and rambling'],
];

const MODES: ReadonlyArray<readonly [value: string, label: string]> = [
  ['fix', 'Fix only'],
  ['improve', 'Improve'],
  ['detailed', 'Detailed'],
];

const FORMATS: ReadonlyArray<readonly [value: string, label: string]> = [
  ['plain', 'Plain labels'],
  ['markdown', 'Markdown headings'],
  ['xml', 'XML tags'],
];

function options(choices: ReadonlyArray<readonly [string, string]>, selected: string): string {
  return choices.map(([value, label]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

export function renderPlayground(): string {
  const samples = SAMPLES.map(([id, label]) => {
    const sample = CORPUS.find((item) => item.id === id);
    if (!sample) throw new Error(`The evaluation corpus has no case "${id}" for the Try it here box`);
    return `<button type="button" data-mode="${sample.mode}" data-text="${escapeHtml(sample.text)}">${escapeHtml(label)}</button>`;
  }).join('\n          ');

  return `<div class="try" id="try">
      <p class="try-fallback note">This box runs the engine in your browser, so it needs scripts. With scripts off, the <a href="examples.html">before-and-after examples</a> show saved results from the same engine.</p>
      <div class="try-form" hidden>
        <div class="try-samples" role="group" aria-label="Start from a sample prompt">
          <span class="pane-label">Try this one</span>
          ${samples}
        </div>
        <div class="frame is-sun">
        <div class="try-panes frame-card">
          <div class="try-pane">
            <label class="pane-label" for="try-input">Your prompt</label>
            <textarea id="try-input" rows="9" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="try-privacy"></textarea>
            <p class="try-privacy" id="try-privacy"><strong>Nothing you type leaves this page.</strong> The engine runs in your browser. Your text is not sent, not stored and not logged.</p>
            <div class="try-controls">
              <label>Mode <select id="try-mode">${options(MODES, 'improve')}</select></label>
              <label>Layout <select id="try-format">${options(FORMATS, 'plain')}</select></label>
              <button type="button" id="try-run" class="button-solid" aria-keyshortcuts="Control+Enter Meta+Enter">Improve prompt</button>
            </div>
            <p class="try-hint">Or press Ctrl+Enter (Cmd+Enter on a Mac) in the box.</p>
            <p class="try-status" id="try-status" role="status"></p>
            <div id="try-tips-box" hidden>
              <p class="pane-label">Tips before you send</p>
              <ul class="changes" id="try-tips"></ul>
            </div>
            <div id="try-brief" hidden>
              <p class="pane-label">Prompt checklist: <span id="try-task"></span></p>
              <ul class="try-checklist" id="try-items"></ul>
              <p class="try-legend"><span id="try-score"></span> A guess from cue words, made in this page. It can be wrong, and a full checklist does not prove the prompt is good.</p>
            </div>
          </div>
          <div class="try-pane">
            <p class="pane-label" id="try-output-label">Improved</p>
            <div class="prompt is-empty" id="try-output" role="region" aria-live="polite" aria-labelledby="try-output-label">The improved prompt appears here.</div>
            <div class="try-result-row">
              <button type="button" id="try-copy" disabled>Copy</button>
              <span class="try-badge" id="try-badge"></span>
            </div>
            <div id="try-changes-box" hidden>
              <p class="pane-label">What changed</p>
              <ul class="changes" id="try-changes"></ul>
            </div>
            <div id="try-warnings-box" hidden>
              <p class="pane-label">Review before sending</p>
              <ul class="changes warnings" id="try-warnings"></ul>
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>`;
}
