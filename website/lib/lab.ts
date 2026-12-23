// Draws the four stages of the built-in engine from what the engine returned
// at build time (see engine.ts). Every stage is finished, readable HTML; the
// browser script only replays its arrival.
import { parseOutput } from './align';
import type { GrammarCase, LabData, Role, SpellCase, Verdict } from './engine';
import { escapeHtml } from './render';
import { diffWords, splitWords } from '../src/diff';

export type StageName = 'lock' | 'spelling' | 'rules' | 'sort';

const TOKEN = /(\[\[PP_[a-z0-9]+_\d+\]\])/;

const ROLE_NAMES: Readonly<Record<Role, string>> = {
  request: 'Goal',
  context: 'Context',
  constraint: 'Constraints',
  expected: 'Expected result',
};

/** The label the engine writes above each part, as it appears in a rewrite. */
const LABEL_ROLES: Readonly<Record<string, Role>> = {
  'Goal:': 'request',
  'Context:': 'context',
  'Constraints:': 'constraint',
  'Expected result:': 'expected',
};

// Small line drawings for the stage headings. They are decoration: the heading next to each says the same.
const ICONS: Readonly<Record<StageName, string>> = {
  lock: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  spelling: '<path d="M3.5 18 8 6l4.5 12M5.2 14h5.6"/><path d="m14.5 14.5 2.3 2.3 4-5"/>',
  rules: '<path d="M4.5 9h15M4.5 15h15M15.5 4.5l-7 15"/>',
  sort: '<path d="M4 6.5h16M4 12h11M4 17.5h6"/>',
};

function icon(name: StageName): string {
  return `<span class="feature-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg></span>`;
}

function count(n: number): string {
  return n.toLocaleString('en-US');
}

interface StageCopy {
  number: number;
  frame: string;
  title: string;
  text: string;
  points: string[];
}

export interface StageOptions {
  /** Put the picture on the left and the text on the right. */
  flipped: boolean;
  /** The heading level the stage title gets on this page. */
  heading: 2 | 3;
}

function stage(name: StageName, copy: StageCopy, mock: string, options: StageOptions): string {
  return `<article class="feature lab-stage${options.flipped ? ' is-flipped' : ''}" id="lab-${name}">
      <div class="feature-text">
        ${icon(name)}
        <p class="eyebrow">Stage ${copy.number} of 4</p>
        <h${options.heading}>${escapeHtml(copy.title)}</h${options.heading}>
        <p>${copy.text}</p>
        <ul class="ruled">
          ${copy.points.map((point) => `<li>${point}</li>`).join('\n          ')}
        </ul>
        <button type="button" class="lab-replay button-quiet" hidden>Replay this stage</button>
      </div>
      <div class="frame ${copy.frame}">
        <div class="frame-card">
          ${mock}
        </div>
      </div>
    </article>`;
}

// ---------------------------------------------------------------------------
// Stage 1: locking.

/** The protected prompt with each token drawn either as the text it stands for or as the token itself. */
function withTokens(protectedText: string, pieces: LabData['lock']['pieces'], show: 'text' | 'token'): string {
  const textOf = new Map(pieces.map((piece) => [piece.token, piece.text]));
  return protectedText
    .split(TOKEN)
    .map((part) => {
      const text = textOf.get(part);
      if (text === undefined) return escapeHtml(part);
      return show === 'text' ? `<span class="lock">${escapeHtml(text)}</span>` : `<span class="token">${escapeHtml(part)}</span>`;
    })
    .join('');
}

/** Marks every locked piece inside a finished text. Throws if one is not there, character for character. */
function withLocked(text: string, pieces: LabData['lock']['pieces']): string {
  let html = '';
  let rest = text;
  const pending = [...pieces];
  while (pending.length > 0) {
    let first = -1;
    let which = -1;
    pending.forEach((piece, index) => {
      const at = rest.indexOf(piece.text);
      if (at >= 0 && (first < 0 || at < first)) {
        first = at;
        which = index;
      }
    });
    if (which < 0) throw new Error('A locked piece of the lab prompt is missing from the engine result');
    const [piece] = pending.splice(which, 1);
    html += `${escapeHtml(rest.slice(0, first))}<span class="lock">${escapeHtml(piece.text)}</span>`;
    rest = rest.slice(first + piece.text.length);
  }
  return html + escapeHtml(rest);
}

function lockMock(data: LabData): string {
  const { lock } = data;
  const rows = lock.pieces
    .map((piece) => `<tr class="st"><th scope="row"><span class="token">${escapeHtml(piece.token)}</span></th><td><span class="lock">${escapeHtml(piece.text)}</span></td></tr>`)
    .join('\n              ');
  return `<p class="pane-label st">What you typed</p>
          <p class="code-box st">${withTokens(lock.protectedText, lock.pieces, 'text')}</p>
          <p class="pane-label st">What the corrector is given</p>
          <p class="code-box st">${withTokens(lock.protectedText, lock.pieces, 'token')}</p>
          <table class="lab-table">
            <caption class="pane-label st">What each token stands for</caption>
            <tbody>
              ${rows}
            </tbody>
          </table>
          <p class="pane-label st">What comes back in Fix only mode, tokens swapped for your text again</p>
          <p class="code-box st">${withLocked(lock.fixed, lock.pieces)}</p>`;
}

// ---------------------------------------------------------------------------
// Stage 2: spelling.

/** A bar from 0 to 100, drawn as SVG so that its length needs no inline style. */
function bar(value: number): string {
  const width = Math.max(0, Math.min(100, Math.round(value)));
  return `<svg class="bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="bar-track" width="100" height="6"/><rect class="bar-fill" width="${width}" height="6"/></svg>`;
}

const VERDICT_REASONS: Readonly<Record<Exclude<Verdict, 'corrected'>, string>> = {
  known: 'The corrector knows this word, so there is nothing to fix. Besides everyday English, its list holds programming words and the names of tools.',
  'not-checked': 'It is too short, too long or not made of plain letters, so the corrector does not look at it.',
  'nothing-close': 'No known word is one or two typing slips away, so it is left alone.',
  'too-short': 'A word this short has too many near neighbours to pick one safely.',
  coined: 'It is built from parts the corrector knows, such as a common prefix on a known word, so it is treated as a word you made on purpose.',
  unlikely: 'The nearest known word is too far away or too rare to be what you meant.',
  'two-fit': 'Two known words fit about equally well, and the corrector does not guess between them.',
};

function verdict(item: SpellCase): string {
  if (item.verdict === 'corrected' && item.correction !== undefined) {
    return `<p class="verdict is-fixed st"><strong>Corrected to <code>${escapeHtml(item.correction)}</code>.</strong> One known word clearly beats the rest. <span class="verdict-code">Engine verdict: ${item.verdict}</span></p>`;
  }
  const reason = item.verdict === 'corrected' ? '' : VERDICT_REASONS[item.verdict];
  return `<p class="verdict is-kept st"><strong>Left as typed.</strong> ${escapeHtml(reason)} <span class="verdict-code">Engine verdict: ${item.verdict}</span></p>`;
}

function spellCase(item: SpellCase, data: LabData): string {
  const candidates = item.candidates
    .map((candidate, index) => {
      // Closer to the typo and more common both mean a longer bar.
      const closeness = 100 * (1 - candidate.cost / data.maxCost);
      const commonness = 100 * (1 - Math.log(candidate.rank + 1) / Math.log(data.wordCount));
      const wins = candidate.word === item.correction;
      const tied = item.verdict === 'two-fit' && index < 2;
      const badge = wins ? '<span class="badge is-win">wins</span>' : tied ? '<span class="badge">too close to call</span>' : '';
      return `<li class="candidate st${wins ? ' is-winner' : ''}">
                <span class="candidate-word"><code>${escapeHtml(candidate.word)}</code> ${badge}</span>
                <span class="meter"><span class="meter-label">How close</span>${bar(closeness)}<span class="num">cost ${candidate.cost.toFixed(2)}</span></span>
                <span class="meter"><span class="meter-label">How common</span>${bar(commonness)}<span class="num">no. ${count(candidate.rank + 1)}</span></span>
                <span class="score"><span class="meter-label">Score</span><span class="num">${candidate.score.toFixed(2)}</span></span>
              </li>`;
    })
    .join('\n              ');
  const list =
    item.candidates.length > 0
      ? `<p class="pane-label st">Known words nearby, best score first</p>
            <ol class="candidates">
              ${candidates}
            </ol>`
      : '';
  return `<div class="spell-case" data-group data-word="${escapeHtml(item.typed)}">
            <p class="spell-typed st">You typed <code>${escapeHtml(item.typed)}</code></p>
            ${list}
            ${verdict(item)}
          </div>`;
}

function spellingMock(data: LabData): string {
  return `<div class="spell">
          <div class="spell-tabs" role="group" aria-label="Choose a word to follow" hidden></div>
          ${data.spelling.map((item) => spellCase(item, data)).join('\n          ')}
          <p class="mock-note">Cost counts typing slips, and a common slip costs less. “no. 1” is the most common of the ${count(data.wordCount)} words in the list. The score combines the two, and the lowest score wins.</p>
        </div>`;
}

// ---------------------------------------------------------------------------
// Stage 3: wrong words.

function changedWords(item: GrammarCase): string {
  return diffWords(splitWords(item.typed), splitWords(item.result))
    .map((part) => (part.kind === 'same' ? escapeHtml(part.text) : `<${part.kind}>${escapeHtml(part.text)}</${part.kind}>`))
    .join('');
}

function ruleCase(item: GrammarCase, watch: readonly string[]): string {
  const fired = item.fixes.length > 0;
  // In a sentence no rule touched, point at the word that makes it look like the other one.
  const text = fired
    ? changedWords(item)
    : splitWords(item.typed)
        .map((word) => (watch.includes(word) ? `<span class="kept">${escapeHtml(word)}</span>` : escapeHtml(word)))
        .join('');
  const note = fired
    ? `${item.fixes.length === 1 ? '1 fix' : `${item.fixes.length} fixes`}: ${item.fixes.map(([typed, corrected]) => `${escapeHtml(typed)} → ${escapeHtml(corrected)}`).join(', ')}`
    : 'No fix. Returned exactly as typed.';
  return `<div class="rule-case st ${fired ? 'is-fired' : 'is-held'}">
              <p class="pane-label">${fired ? 'A pattern fires' : 'The look-alike is left alone'}</p>
              <p class="code-box">${text}</p>
              <p class="rule-note">${note}</p>
            </div>`;
}

function rulesMock(data: LabData): string {
  const pairs = data.grammar
    .map(({ fires, lookAlike }) => {
      const removed = diffWords(splitWords(fires.typed), splitWords(fires.result))
        .filter((part) => part.kind === 'del')
        .map((part) => part.text);
      return `<div class="rule-pair">
            ${ruleCase(fires, [])}
            ${ruleCase(lookAlike, removed)}
          </div>`;
    })
    .join('\n          ');
  return `<div class="rules">
          ${pairs}
        </div>`;
}

// ---------------------------------------------------------------------------
// Stage 4: sorting.

function sortMock(data: LabData): string {
  const { sentences, output } = data.sort;
  // Each line of the result with the part it belongs to. Lines above the first label are the goal.
  let role: Role = 'request';
  const lines = parseOutput(output).flatMap((line) => {
    if (line.kind === 'blank') return [];
    if (line.kind === 'label') {
      const labelled = LABEL_ROLES[line.raw];
      if (!labelled) throw new Error(`The engine wrote a label the lab does not know: ${line.raw}`);
      role = labelled;
    }
    return [{ ...line, role, order: -1 }];
  });

  // A sentence and the line it went to arrive one after the other.
  sentences.forEach((sentence, index) => {
    const home = lines.find((line) => line.kind === 'body' && line.role === sentence.role && line.text.includes(sentence.text));
    if (!home) throw new Error(`The sorter filed "${sentence.text}" under ${sentence.role}, but the engine result does not have it there`);
    if (home.order < 0) home.order = index * 2 + 1;
  });
  lines.forEach((line, index) => {
    if (line.kind === 'label') line.order = lines[index + 1]?.order ?? -1;
  });
  if (lines.some((line) => line.order < 0)) throw new Error('A line of the engine result comes from no sentence of the prompt');

  const source = sentences
    .map(
      (sentence, index) =>
        `<li class="st role-${sentence.role}" data-order="${index * 2}"><span class="role-chip">${escapeHtml(ROLE_NAMES[sentence.role])}</span> ${escapeHtml(sentence.text)}</li>`,
    )
    .join('\n              ');
  const result = lines
    .map((line, index) => {
      const classes = ['flow-line', 'st', `role-${line.role}`, line.kind === 'label' ? 'is-label' : '', index > 0 && (line.kind === 'label' || lines[index - 1].role !== line.role) ? 'has-gap' : '']
        .filter(Boolean)
        .join(' ');
      return `<span class="${classes}" data-order="${line.order}">${escapeHtml(line.raw)}</span>`;
    })
    .join('\n              ');
  return `<div class="sort">
          <div>
            <p class="pane-label">The corrected prompt, one sentence at a time, with the part each was filed under</p>
            <ol class="sort-list">
              ${source}
            </ol>
          </div>
          <div>
            <p class="pane-label">What Improve mode returns</p>
            <p class="code-box sort-result">
              ${result}
            </p>
          </div>
        </div>`;
}

// ---------------------------------------------------------------------------

export function renderStage(name: StageName, data: LabData, options: StageOptions): string {
  switch (name) {
    case 'lock':
      return stage(
        name,
        {
          number: 1,
          frame: 'is-sun',
          title: 'First, your code is put out of reach',
          text: 'Before any word is corrected, PromptPolish looks for text that must not change: code in backticks, file paths, identifiers, URLs and quoted error messages. Each piece is swapped for a numbered token, and the corrector only ever sees the tokens.',
          points: [
            'A name that looks misspelled, like <code>src/componets</code>, may be the real name in your project. It is never "fixed".',
            'Afterwards every token is swapped back. If one is missing, changed or repeated, the whole result is thrown away.',
            'Detection works by patterns, so it can miss things, such as an error message with no quotes around it.',
          ],
        },
        lockMock(data),
        options,
      );
    case 'spelling':
      return stage(
        name,
        {
          number: 2,
          frame: 'is-sea',
          title: 'Then every unknown word is weighed',
          text: `The spelling corrector holds a list of ${count(data.wordCount)} words, ordered from most to least common. For a word it does not know, it gathers the known words one or two typing slips away and gives each a score.`,
          points: [
            '<strong>How close.</strong> A slip people make often, such as two swapped letters, a doubled letter or the key next door, costs less than an unlikely one.',
            '<strong>How common.</strong> An everyday word is a better guess than a rare one.',
            '<strong>A clear winner, or nothing.</strong> The best score is used only when it clearly beats the runner-up. Otherwise the word stays exactly as you typed it.',
          ],
        },
        spellingMock(data),
        options,
      );
    case 'rules':
      return stage(
        name,
        {
          number: 3,
          frame: 'is-dusk',
          title: 'Wrong words are caught by fixed patterns',
          text: 'A spelling corrector cannot see a wrong word that is spelled correctly, like "its" where "it\'s" was meant. For those there is a fixed list of patterns, and each one fires only where the other reading is practically never meant.',
          points: [
            'There is no grammar model. A wrong word outside the list stays as typed.',
            'Text inside double quotes is never changed.',
            'Both sentences in each pair were run through the same rules. What you see is what came back.',
          ],
        },
        rulesMock(data),
        options,
      );
    case 'sort':
      return stage(
        name,
        {
          number: 4,
          frame: 'is-mint',
          title: 'Last, whole sentences are sorted',
          text: 'In Improve and Detailed mode each sentence is filed by its cue words. An instruction is the goal. "Don\'t" and "never" mark a constraint. "It should" marks the expected result. A description of what happens now is context.',
          points: [
            'Sentences are moved whole and the words inside stay yours. Only a joining word at the very start, such as "also", may be dropped.',
            'It reads cue words, not meaning, so it can file a sentence in the wrong place. You see the result before anything is sent.',
            'A prompt you already ordered yourself, with headings or a list, keeps your order. Fix only mode skips this stage.',
          ],
        },
        sortMock(data),
        options,
      );
  }
}
