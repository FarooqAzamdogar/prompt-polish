// Builds the HTML for the parts of a page that show saved results: the hero
// example, the "How it works" walk-through and the before/after demo. All of
// it is complete, readable HTML. The browser scripts only add motion and
// controls on top.
import type { Token } from './align';
import { alignWords, parseOutput, tokensInPromptOrder } from './align';
import type { EvalRow } from './data';
import { modeLabel } from './data';
import type { DemoData, DemoExample, EngineId, Rewrite } from '../src/types';

/** The line the panel shows next to a result of the built-in engine. */
const BUILTIN_BADGE = 'Built-in rules · no AI, nothing sent';

export const PROVENANCE =
  'These are saved results, not a live service. The built-in engine results are the actual output of ' +
  "PromptPolish's built-in engine, a spelling corrector and sentence rules with no AI and no network request, " +
  'saved on 23 December 2026. The model results are the actual output of a Claude Opus model given ' +
  "PromptPolish's instructions on 22 December 2026, accepted by the extension's validation. They were produced " +
  'in a test harness, not through a production API key. Nothing you do on this page is sent anywhere.';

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
// Hero: one short prompt and what the built-in engine returned for it.

export function renderHero(row: EvalRow, locked: readonly string[]): string {
  if (row.original.includes('\n') || row.improvedPrompt.includes('\n')) throw new Error('The hero example must be one line');
  const tokens = alignWords(row.original.split(' '), row.improvedPrompt.split(' '));
  const after = tokens
    .flatMap((token) => {
      if (token.to === null) return [];
      return [token.kind === 'same' ? markLocked(token.to, locked, 'lock') : `<ins>${escapeHtml(token.to)}</ins>`];
    })
    .join(' ');
  assertAllLocked(after, row.improvedPrompt, locked, 'Hero example');
  return `<figure class="hero-demo" id="hero-demo">
      <div class="frame is-sun">
        <div class="hero-panes">
          <div class="hero-box frame-card">
            <p class="pane-label">You type</p>
            <p class="prompt hero-before">${escapeHtml(row.original)}</p>
          </div>
          <div class="hero-box hero-result frame-card">
            <p class="pane-label">PromptPolish returns · ${escapeHtml(modeLabel(row.mode))} mode</p>
            <p class="prompt hero-after">${after}</p>
          </div>
        </div>
      </div>
      <figcaption class="provenance">A saved result of the built-in engine, which uses no AI and sends nothing. <span class="lock">Highlighted</span> text was locked and kept character for character: the misspelled-looking path and function name are left alone, because they may be the real names in your project. <ins>Underlined</ins> words were corrected.</figcaption>
    </figure>`;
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
      title: 'You type a rough prompt',
      text: 'Type or paste it into the PromptPolish sidebar panel, or select it in a file and run <strong>PromptPolish: Improve Prompt</strong> (<code>Ctrl+Alt+P</code>). This one is from the project\'s test set, typos and all.',
      label: 'Your prompt',
      visual: `<p class="flow-box flow-typed">${typedView(tokens)}</p>`,
      caption: 'The prompt exactly as typed. Nothing has left your computer.',
    },
    {
      short: 'Lock',
      title: 'Code, paths and error text are locked',
      text: 'Before a word is changed, detected code, URLs, paths, file names, identifiers and quoted error messages are swapped for placeholders. A result that alters one of them is rejected, so a name that only looks misspelled stays as you wrote it.',
      label: 'Your prompt · locked text marked',
      visual: `<p class="flow-box flow-locked">${lockedHtml}</p>`,
      caption: `Locked in this prompt: ${lockedList}.`,
    },
    {
      short: 'Fix',
      title: 'Spelling and wrong words are fixed',
      text: 'The built-in engine corrects English spelling, common wrong words such as "its" for "it\'s", shorthand such as "u" and "pls", capital letters and punctuation. It is a spelling corrector and a set of rules, not AI: it changes a word only when one correction clearly beats the others.',
      label: 'Corrections · old word struck through, new word underlined',
      visual: `<p class="flow-box flow-fixed">${fixedView(tokens, locked)}</p>`,
      caption: `What the engine reported: ${list(corrections, 'flow-report')}`,
    },
    {
      short: 'Group',
      title: 'Sentences are grouped under labels',
      text: 'In Improve and Detailed mode your sentences are sorted under goal, context, requirements or steps, constraints and expected result. The built-in engine moves whole sentences and does not reword them, and it leaves out any label your prompt gives it nothing for.',
      label: `Improved · ${escapeHtml(mode)} mode`,
      visual: `<p class="flow-box flow-grouped">
            ${groupedView(row.improvedPrompt)}
          </p>`,
      caption: `What the engine reported: ${list(grouping, 'flow-report')}`,
    },
    {
      short: 'Review',
      title: 'You review it, then send it yourself',
      text: 'The panel shows the result next to your prompt, with what changed and a word diff. Edit it if you like, then choose <strong>Copy</strong>, <strong>Replace selection</strong> (when the prompt came from a selection) or <strong>Send to terminal</strong>. Nothing is sent for you: PromptPolish never submits a prompt.',
      label: 'Review',
      visual: `<div class="flow-review">
            <p class="flow-badge st">${escapeHtml(BUILTIN_BADGE)}</p>
            <p class="pane-label st">What changed</p>
            ${list(row.changes, 'flow-changes', 'st')}
            <p class="pane-label st">Then you choose</p>
            <ul class="flow-actions"><li class="st">Copy</li><li class="st">Replace selection</li><li class="st">Send to terminal</li></ul>
          </div>`,
      caption: 'The list is the engine\'s own report for this prompt. The three actions are among those the panel offers. This picture is an illustration, not a screenshot.',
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
          <p class="pane-label">Improved · ${escapeHtml(rewrite.mode)} mode · ${escapeHtml(data.engines[engine])}</p>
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

/**
 * The demo. `shown` examples are written into the page as plain HTML, so the
 * page reads the same with scripts off; the interactive controls start hidden
 * and the script swaps the two.
 */
export function renderDemo(data: DemoData, shown: number): string {
  const examples = data.examples.slice(0, shown);
  return `<div class="demo" id="demo">
    <div class="demo-ui" hidden>
      <div class="demo-tabs" role="group" aria-label="Choose an example"></div>
      <div class="demo-engines" role="group" aria-label="Choose what rewrites the prompt">
        <button type="button" data-engine="builtin" aria-pressed="true">Built-in engine (default, no AI)</button>
        <button type="button" data-engine="llm" aria-pressed="false">Claude Opus model (optional LLM provider)</button>
      </div>
      <div class="demo-panes">
        <div>
          <p class="pane-label">Your prompt</p>
          <div class="prompt" id="demo-before"></div>
        </div>
        <div>
          <p class="pane-label">Improved · <span id="demo-mode"></span> mode · <span id="demo-engine"></span></p>
          <div class="prompt" id="demo-after" aria-live="polite"></div>
        </div>
      </div>
      <div class="demo-meta">
        <button type="button" id="demo-diff" aria-pressed="false">Show word diff</button>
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
    <p class="provenance">${escapeHtml(PROVENANCE)}</p>
  </div>`;
}
