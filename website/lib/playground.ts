// The "Try it here" box: the markup only. What the visitor types is handled
// by website/src/playground.ts, with the engine itself in assets/engine.js.
// The sample prompts are cases from the project's evaluation corpus.
import { CORPUS } from '../../evals/corpus';
import { MAX_SAVED_CHARS, MAX_SAVED_NAME } from '../../src/core/library';
import type { Engine } from './engine';
import { polish } from './engine';
import { escapeHtml } from './render';
import type { TryMode } from '../src/types';

/** Corpus cases offered as starting points, with the name each gets on its button. */
const SAMPLES: ReadonlyArray<readonly [id: string, label: string]> = [
  ['short-fix', 'Typos'],
  ['paths-identifiers', 'File paths'],
  ['exact-error', 'Error message'],
  ['long-rambling', 'Long request'],
];

const MODES: ReadonlyArray<readonly [value: TryMode, label: string]> = [
  ['fix', 'Fix only'],
  ['improve', 'Improve'],
  ['detailed', 'Detailed'],
];

export async function renderModes(engine: Engine, prompt: string): Promise<string> {
  const descriptions = {
    fix: 'Correct English and keep the original layout.',
    improve: 'Group a longer request by topic. This is the default.',
    detailed: 'Turn expected results into a checklist.',
  };
  const results = await Promise.all(MODES.map(async ([mode, label]) => {
    const result = await polish(engine, prompt, mode);
    return `<article>
        <h2 id="${mode}-title">${label}</h2>
        <p>${descriptions[mode]}</p>
        <div class="prompt">${escapeHtml(result.text)}</div>
      </article>`;
  }));
  return `<div class="prompt">${escapeHtml(prompt)}</div>
    <div class="mode-results">${results.join('')}</div>`;
}

const FORMATS: ReadonlyArray<readonly [value: string, label: string]> = [
  ['plain', 'Plain text'],
  ['markdown', 'Markdown'],
  ['xml', 'XML'],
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
      <p class="try-fallback note">Enable JavaScript to try the editor or <a href="examples.html">browse saved examples</a>.</p>
      <div class="try-form" hidden>
        <div class="try-start">
          <div class="try-samples" role="group" aria-label="Start from a sample prompt">
            <span>Samples</span>
            <button type="button" data-mode="fix" data-text="as a senior english editor please explain why the tests is failing. can you checks the spelling too">Grammar</button>
            <button type="button" data-mode="improve" data-text="review src/app.ts for errors, then add tests and then run the build">Steps</button>
            ${samples}
          </div>
          <button type="button" id="try-restore-draft" hidden>Restore draft</button>
        </div>
        <div class="try-panes">
          <div class="try-pane">
            <div class="try-toolbar">
              <label for="try-input" id="try-label">Your draft</label>
              <button type="button" id="try-edit" hidden>Edit draft</button>
              <button type="button" id="try-clear" disabled>Clear</button>
            </div>
            <textarea id="try-input" rows="6" placeholder="Paste a rough prompt or pick a sample above…" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="try-privacy"></textarea>
            <div class="prompt is-diff" id="try-original" role="region" aria-labelledby="try-label" tabindex="0" hidden></div>
            <div class="try-controls">
              <label><a href="modes.html">Mode</a> <select id="try-mode">${options(MODES, 'improve')}</select></label>
              <label>Format <select id="try-format">${options(FORMATS, 'plain')}</select></label>
              <button type="button" id="try-run" class="button-solid" aria-keyshortcuts="Control+Enter Meta+Enter">Polish prompt <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></button>
            </div>
            <p class="try-status" id="try-status" role="status"></p>
          </div>
          <div class="try-pane try-result">
            <div class="try-toolbar">
              <span id="try-output-label">Polished prompt</span>
              <button type="button" id="try-copy" disabled><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 5V4q0-1-1-1H4Q3 3 3 4v11q0 1 1 1h1"/></svg>Copy</button>
            </div>
            <div class="prompt is-empty" id="try-output" role="region" tabindex="0" aria-labelledby="try-output-label">Your edited prompt will appear here.</div>
            <div class="try-result-row">
              <span class="try-badge" id="try-badge" role="status"></span>
              <button type="button" id="try-diff" aria-controls="try-choices" aria-expanded="false" hidden>Review edits</button>
              <button type="button" id="try-save" aria-haspopup="dialog" aria-describedby="try-save-note" data-limit="${MAX_SAVED_CHARS}" disabled>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>Save for VS Code
              </button>
            </div>
            <p id="try-save-note" class="try-status" role="status"></p>
            <dialog id="try-save-dialog" aria-labelledby="try-save-title" aria-describedby="try-save-info">
              <form method="dialog" autocomplete="off">
                <h3 id="try-save-title">Save for VS Code</h3>
                <p id="try-save-info">The JSON file contains your polished prompt in plain text. Anyone with the file can read it.</p>
                <label for="try-name">Prompt name</label>
                <input type="text" id="try-name" maxlength="${MAX_SAVED_NAME}" autocomplete="off" spellcheck="false" required>
                <p id="try-save-error" class="try-status is-error" role="alert"></p>
                <div class="try-save-actions">
                  <button type="button" id="try-cancel">Cancel</button>
                  <button type="submit" class="button-solid">Download JSON</button>
                </div>
              </form>
            </dialog>
            <div id="try-warnings-box" hidden>
              <p class="pane-label">Review before sending</p>
              <ul class="changes warnings" id="try-warnings"></ul>
            </div>
          </div>
          <div id="try-choices" hidden>
            <div class="try-step">
              <button type="button" id="try-previous" aria-label="Previous edit"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg></button>
              <span id="try-position" role="status"></span>
              <button type="button" id="try-next" aria-label="Next edit"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></button>
            </div>
            <button type="button" id="try-reset" disabled>Reset edits</button>
            <fieldset class="try-wording">
              <legend class="visually-hidden">Choose the wording to copy or save</legend>
              <label><input type="radio" name="wording" id="try-keep"><span>Original <bdi id="try-from"></bdi></span></label>
              <label><input type="radio" name="wording" id="try-accept"><span>Suggestion <bdi id="try-to"></bdi></span></label>
            </fieldset>
          </div>
        </div>
        <div class="try-notes">
          <p id="try-privacy"><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></svg>Edited in your browser. No uploads.</p>
          <p class="try-hint">Run with Ctrl + Enter or ⌘ + Enter</p>
        </div>
        <div class="try-review">
          <details id="try-changes-box" hidden>
            <summary>What changed</summary>
            <ul class="changes" id="try-changes"></ul>
          </details>
          <details id="try-tips-box" hidden>
            <summary>Writing tips</summary>
            <ul class="changes" id="try-tips"></ul>
          </details>
          <details id="try-brief" hidden>
            <summary>Checklist · <span id="try-task"></span></summary>
            <ul class="try-checklist" id="try-items"></ul>
            <p class="try-legend" id="try-score"></p>
          </details>
        </div>
      </div>
    </div>`;
}
