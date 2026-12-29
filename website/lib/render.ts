// Static examples and the five-step walk-through, drawn from saved results.
import type { Token } from './align';
import { parseOutput, tokensInPromptOrder } from './align';
import type { EvalRow } from './data';
import { modeLabel } from './data';
import type { DemoData, DemoExample, EngineId, Rewrite } from '../src/types';

/** The line the panel shows next to a result of the built-in engine. */
const BUILTIN_BADGE = 'Built-in editor · Offline';

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function countOccurrences(text: string, part: string): number {
  return part === '' ? 0 : text.split(part).length - 1;
}

/** Escapes a word and wraps the locked text inside it, if any. */
function markLocked(word: string, locked: readonly string[], className: string): string {
  for (const literal of locked) {
    const at = word.indexOf(literal);
    if (at >= 0) {
      return `${escapeHtml(word.slice(0, at))}<span class="${className}">${escapeHtml(literal)}</span>${escapeHtml(word.slice(at + literal.length))}`;
    }
  }
  return escapeHtml(word);
}

/** The locked text must be marked exactly as often as it occurs, or the picture would be wrong. */
function assertAllLocked(html: string, text: string, locked: readonly string[], what: string): void {
  const expected = locked.reduce((sum, literal) => sum + countOccurrences(text, literal), 0);
  const marked = countOccurrences(html, '<span class="lock');
  if (marked !== expected) {
    throw new Error(`${what}: ${expected} locked pieces of text expected, ${marked} marked. A locked piece may span several words.`);
  }
}

function list(items: readonly string[], className: string, itemClass = ''): string {
  const attribute = itemClass ? ` class="${itemClass}"` : '';
  return `<ul class="${className}">${items.map((item) => `<li${attribute}>${escapeHtml(item)}</li>`).join('')}</ul>`;
}

// ---------------------------------------------------------------------------
// Walk-through: one long prompt followed through the five stages.

/** The colour of the frame around each step's picture, in turn. */
const FLOW_FRAMES = ['is-sun', 'is-dusk', 'is-sea', 'is-mint', 'is-sun'] as const;

interface FlowStep {
  short: string;
  title: string;
  text: string;
  label: string;
  visual: string;
  caption: string;
}

function typedView(tokens: readonly Token[]): string {
  return tokens.flatMap((token) => (token.from === null ? [] : [`<span class="st">${escapeHtml(token.from)}</span>`])).join(' ');
}

function lockedView(tokens: readonly Token[], locked: readonly string[]): string {
  return tokens.flatMap((token) => (token.from === null ? [] : [markLocked(token.from, locked, 'lock st')])).join(' ');
}

function fixedView(tokens: readonly Token[], locked: readonly string[]): string {
  return tokens
    .map((token) => {
      const from = escapeHtml(token.from ?? '');
      const to = escapeHtml(token.to ?? '');
      switch (token.kind) {
        case 'same':
          return markLocked(token.to ?? '', locked, 'lock');
        case 'minor':
          return `<ins class="minor st">${to}</ins>`;
        case 'word':
          return `<span class="fix st"><del>${from}</del> <ins>${to}</ins></span>`;
        case 'dropped':
          return `<span class="fix st"><del>${from}</del></span>`;
        case 'added':
          return `<ins class="st">${to}</ins>`;
      }
    })
    .join(' ');
}

function groupedView(output: string): string {
  let gap = false;
  const lines: string[] = [];
  for (const line of parseOutput(output)) {
    if (line.kind === 'blank') {
      gap = true;
      continue;
    }
    const classes = ['flow-line', 'st', line.kind === 'label' ? 'is-label' : '', gap ? 'has-gap' : ''].filter(Boolean).join(' ');
    lines.push(`<span class="${classes}">${escapeHtml(line.raw)}</span>`);
    gap = false;
  }
  return lines.join('\n            ');
}

export function renderFlow(row: EvalRow, locked: readonly string[]): string {
  const tokens = tokensInPromptOrder(row.original, row.improvedPrompt);
  const mode = modeLabel(row.mode);
  const grouping = row.changes.filter((change) => change.startsWith('Grouped '));
  const corrections = row.changes.filter((change) => !change.startsWith('Grouped '));
  if (grouping.length === 0 || corrections.length === 0) {
    throw new Error('The walk-through example must have both corrections and grouped sentences');
  }
  const lockedHtml = lockedView(tokens, locked);
  assertAllLocked(lockedHtml, row.original, locked, 'Walk-through example');
  if (locked.length === 0) throw new Error('The walk-through example must contain locked text');
  const lockedList = locked.map((literal) => `<code>${escapeHtml(literal)}</code>`).join(', ');

  const steps: FlowStep[] = [
    {
      short: 'Type',
      title: 'Start with a draft',
      text: 'Paste your prompt in the sidebar or select it in a file and press <code>Ctrl+Alt+P</code>.',
      label: 'Your prompt',
      visual: `<p class="flow-box flow-typed">${typedView(tokens)}</p>`,
      caption: 'This saved example uses the built-in editor.',
    },
    {
      short: 'Lock',
      title: 'Protect the file names',
      text: 'PromptPolish temporarily replaces detected code and paths with placeholders so the spelling rules skip them.',
      label: 'Your prompt · locked text marked',
      visual: `<p class="flow-box flow-locked">${lockedHtml}</p>`,
      caption: `Protected text includes ${lockedList}.`,
    },
    {
      short: 'Fix',
      title: 'Correct the English',
      text: 'The editor checks spelling, shorthand and punctuation. Underlined words replace the crossed-out text.',
      label: 'Corrections',
      visual: `<p class="flow-box flow-fixed">${fixedView(tokens, locked)}</p>`,
      caption: `${list(corrections, 'flow-report')}`,
    },
    {
      short: 'Group',
      title: 'Group the instructions',
      text: 'The editor separates the goal, context and constraints so the request is easier to follow.',
      label: `Improved · ${escapeHtml(mode)} mode`,
      visual: `<p class="flow-box flow-grouped">
            ${groupedView(row.improvedPrompt)}
          </p>`,
      caption: `${list(grouping, 'flow-report')}`,
    },
    {
      short: 'Review',
      title: 'Review the result',
      text: 'Compare the versions and edit anything that changes your meaning. Then choose how to use the prompt.',
      label: 'Review',
      visual: `<div class="flow-review">
            <p class="flow-badge st">${escapeHtml(BUILTIN_BADGE)}</p>
            <p class="pane-label st">What changed</p>
            ${list(row.changes, 'flow-changes', 'st')}
            <p class="pane-label st">Then you choose</p>
            <ul class="flow-actions"><li class="st">Copy</li><li class="st">Replace selection</li><li class="st">Send to terminal</li></ul>
          </div>`,
      caption: 'You decide when to send. PromptPolish never presses Enter.',
    },
  ];

  const nav = steps
    .map((step, index) => `<button type="button" data-step="${index}">${index + 1}. ${escapeHtml(step.short)}</button>`)
    .join('\n        ');
  const items = steps
    .map(
      (step, index) => `<li class="flow-step" data-step="${index}">
        <div class="flow-text">
          <h3><span class="flow-num">${index + 1}.</span> ${escapeHtml(step.title)}</h3>
          <p>${step.text}</p>
        </div>
        <figure class="flow-visual">
          <div class="frame ${FLOW_FRAMES[index % FLOW_FRAMES.length]}">
            <div class="panel-mock frame-card">
              <p class="pane-label">${step.label}</p>
              ${step.visual}
            </div>
          </div>
          <figcaption>${step.caption}</figcaption>
        </figure>
      </li>`,
    )
    .join('\n      ');

  return `<div class="flow" id="flow">
      <div class="flow-controls" hidden>
        <button type="button" class="flow-toggle button-solid">Play</button>
        <div class="flow-nav" role="group" aria-label="Walk-through steps">
        ${nav}
        </div>
      </div>
      <div class="flow-progress" hidden><div class="flow-progress-bar"></div></div>
      <p class="flow-status visually-hidden" role="status"></p>
      <ol class="flow-steps" role="list">
      ${items}
      </ol>
    </div>`;
}

// ---------------------------------------------------------------------------
// Before/after demo.

function resultPane(example: DemoExample, engine: EngineId, data: DemoData): string {
  const rewrite: Rewrite = example.results[engine];
  const lang = example.lang ? ` lang="${example.lang}"` : '';
  const changes = rewrite.changes.length > 0 ? `\n          <p class="pane-label">What changed</p>\n          ${list(rewrite.changes, 'changes')}` : '';
  const warnings =
    rewrite.warnings.length > 0 ? `\n          <p class="pane-label">Review before sending</p>\n          ${list(rewrite.warnings, 'changes warnings')}` : '';
  return `<div>
          <p class="pane-label">Improved · ${escapeHtml(rewrite.mode)} · ${escapeHtml(data.engines[engine])}</p>
          <div class="prompt"${lang}>${escapeHtml(rewrite.after)}</div>${changes}${warnings}
        </div>`;
}

function staticExample(example: DemoExample, data: DemoData): string {
  const lang = example.lang ? ` lang="${example.lang}"` : '';
  return `<article class="demo-item">
      <h3>${escapeHtml(example.title)}</h3>
      <div class="demo-panes">
        <div>
          <p class="pane-label">Your prompt</p>
          <div class="prompt"${lang}>${escapeHtml(example.before)}</div>
        </div>
        ${resultPane(example, 'builtin', data)}
        ${resultPane(example, 'llm', data)}
      </div>
    </article>`;
}

/** Keep the examples available as plain HTML when scripting is off. */
export function renderDemo(data: DemoData): string {
  const examples = data.examples;
  return `<div class="demo" id="demo">
    <div class="demo-ui" hidden>
      <div class="demo-tabs" role="group" aria-label="Choose an example"></div>
      <div class="demo-engines" role="group" aria-label="Choose what rewrites the prompt">
        <button type="button" data-engine="builtin" aria-pressed="true">Built-in editor</button>
        <button type="button" data-engine="llm" aria-pressed="false">Claude Opus</button>
      </div>
      <div class="demo-panes">
        <div>
          <p class="pane-label">Your prompt</p>
          <div class="prompt" id="demo-before"></div>
        </div>
        <div>
          <p class="pane-label">Improved · <span id="demo-mode"></span> · <span id="demo-engine"></span></p>
          <div class="prompt" id="demo-after" aria-live="polite"></div>
        </div>
      </div>
      <div class="demo-meta">
        <button type="button" id="demo-diff" aria-pressed="false">Highlight edits</button>
        <div>
          <p class="pane-label">What changed</p>
          <ul class="changes" id="demo-changes"></ul>
        </div>
        <div id="demo-warnings-box" hidden>
          <p class="pane-label">Review before sending</p>
          <ul class="changes warnings" id="demo-warnings"></ul>
        </div>
      </div>
    </div>
    <div class="demo-static">
    ${examples.map((example) => staticExample(example, data)).join('\n    ')}
    </div>
  </div>`;
}
