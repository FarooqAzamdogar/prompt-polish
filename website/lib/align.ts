// Lines a saved rewrite up with the prompt it came from, word by word, so the
// walk-through can show which words were corrected and where each sentence
// went. Nothing here invents text: every word comes from one of the two inputs.

export type TokenKind =
  /** Unchanged. */
  | 'same'
  /** Only capital letters or the punctuation at its edges changed. */
  | 'minor'
  /** Replaced by another word. */
  | 'word'
  /** In the prompt, not in the rewrite. */
  | 'dropped'
  /** In the rewrite, not in the prompt. */
  | 'added';

export interface Token {
  kind: TokenKind;
  from: string | null;
  to: string | null;
}

export interface OutputLine {
  kind: 'label' | 'body' | 'blank';
  /** The whole line, exactly as in the rewrite. */
  raw: string;
  /** A list marker such as "1." or "-", or an empty string. */
  marker: string;
  /** The line without its marker. */
  text: string;
}

const EPSILON = 1e-9;

function letters(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function trimEdges(word: string): string {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** 0 for the same word, near 0 for a respelling, 1 for unrelated words. */
function substitutionCost(a: string, b: string): number {
  if (a === b) return 0;
  const x = letters(a);
  const y = letters(b);
  if (x === y) return 0.1;
  const longest = Math.max(x.length, y.length);
  if (longest === 0) return 1;
  return 1 - 0.6 * (1 - editDistance(x, y) / longest);
}

/**
 * Edit-distance table. Rows walk the rewrite's words, columns the prompt's.
 * With `anywhere`, the rewrite's words may start at any prompt word for free.
 */
function costTable(source: readonly string[], target: readonly string[], anywhere: boolean): Float64Array {
  const cols = source.length + 1;
  const table = new Float64Array((target.length + 1) * cols);
  for (let j = 1; j < cols; j++) table[j] = anywhere ? 0 : j;
  for (let i = 1; i <= target.length; i++) {
    table[i * cols] = i;
    for (let j = 1; j < cols; j++) {
      table[i * cols + j] = Math.min(
        table[(i - 1) * cols + j - 1] + substitutionCost(source[j - 1], target[i - 1]),
        table[(i - 1) * cols + j] + 1,
        table[i * cols + j - 1] + 1,
      );
    }
  }
  return table;
}

function classify(from: string | null, to: string | null): Token {
  if (from === null) return { kind: 'added', from, to };
  if (to === null) return { kind: 'dropped', from, to };
  if (from === to) return { kind: 'same', from, to };
  return { kind: trimEdges(from) === trimEdges(to) ? 'minor' : 'word', from, to };
}

interface Walk {
  tokens: Token[];
  /** Index of the first prompt word the walk used. */
  start: number;
}

function walkBack(
  source: readonly string[],
  target: readonly string[],
  table: Float64Array,
  end: number,
  anywhere: boolean,
): Walk {
  const cols = source.length + 1;
  const tokens: Token[] = [];
  let i = target.length;
  let j = end;
  while (i > 0 || (!anywhere && j > 0)) {
    const here = table[i * cols + j];
    if (i > 0 && j > 0 && Math.abs(here - (table[(i - 1) * cols + j - 1] + substitutionCost(source[j - 1], target[i - 1]))) < EPSILON) {
      tokens.push(classify(source[j - 1], target[i - 1]));
      i--;
      j--;
    } else if (i > 0 && Math.abs(here - (table[(i - 1) * cols + j] + 1)) < EPSILON) {
      tokens.push(classify(null, target[i - 1]));
      i--;
    } else {
      tokens.push(classify(source[j - 1], null));
      j--;
    }
  }
  return { tokens: tokens.reverse(), start: j };
}

/** Pairs every word of the prompt with the word it became. */
export function alignWords(source: readonly string[], target: readonly string[]): Token[] {
  return walkBack(source, target, costTable(source, target, false), source.length, false).tokens;
}

/** Finds the stretch of the prompt that a run of rewritten words came from. */
function locate(source: readonly string[], target: readonly string[]): { start: number; end: number } {
  const cols = source.length + 1;
  const table = costTable(source, target, true);
  let end = 0;
  for (let j = 1; j < cols; j++) {
    if (table[target.length * cols + j] < table[target.length * cols + end] - EPSILON) end = j;
  }
  return { start: walkBack(source, target, table, end, true).start, end };
}

/** Splits a rewrite into section labels ("Context:"), body lines and blank lines. */
export function parseOutput(output: string): OutputLine[] {
  return output.split('\n').map((raw): OutputLine => {
    if (raw.trim() === '') return { kind: 'blank', raw, marker: '', text: '' };
    if (/^[A-Z][A-Za-z ]*:$/.test(raw)) return { kind: 'label', raw, marker: '', text: raw };
    const marker = /^(\d+\.|-) /.exec(raw);
    return marker ? { kind: 'body', raw, marker: marker[1], text: raw.slice(marker[0].length) } : { kind: 'body', raw, marker: '', text: raw };
  });
}

function singleSpacedWords(text: string, what: string): string[] {
  const words = text.split(' ');
  if (words.some((word) => word === '' || /\s/.test(word))) {
    throw new Error(`${what} must be one line with single spaces for the walk-through to show it exactly`);
  }
  return words;
}

/**
 * The prompt's words in their original order, each paired with what the
 * rewrite made of it. The rewrite may have moved whole sentences under
 * labels; each body line is traced back to the stretch of the prompt it came
 * from. Throws if the two texts cannot be lined up without losing a word.
 */
export function tokensInPromptOrder(original: string, output: string): Token[] {
  const source = singleSpacedWords(original, 'The prompt');
  const bodies = parseOutput(output)
    .filter((line) => line.kind === 'body')
    .map((line) => singleSpacedWords(line.text, 'Each line of the rewrite'));

  const placed = bodies.map((words) => ({ words, ...locate(source, words) })).sort((a, b) => a.start - b.start);
  const tokens: Token[] = [];
  let cursor = 0;
  placed.forEach((chunk, index) => {
    if (chunk.start < cursor) throw new Error('Two lines of the rewrite trace back to the same words of the prompt');
    // Prompt words between two stretches were dropped by the rewrite; they
    // stay visible as removed words at the front of the stretch that follows.
    const end = index === placed.length - 1 ? source.length : chunk.end;
    tokens.push(...alignWords(source.slice(cursor, end), chunk.words));
    cursor = end;
  });

  const promptAgain = tokens.flatMap((token) => (token.from === null ? [] : [token.from])).join(' ');
  if (promptAgain !== original) throw new Error('The walk-through lost words of the prompt while lining it up with the rewrite');
  const rewriteWords = tokens.flatMap((token) => (token.to === null ? [] : [token.to])).sort();
  const expectedWords = bodies.flat().sort();
  if (rewriteWords.join(' ') !== expectedWords.join(' ')) {
    throw new Error('The walk-through lost words of the rewrite while lining it up with the prompt');
  }
  return tokens;
}
