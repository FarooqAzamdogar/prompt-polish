/**
 * Word-coverage checks: did the rewrite leave out something the prompt said,
 * or say something the prompt did not? Both compare content words with
 * tolerance for corrected typos, so "buton" still matches "button".
 *
 * These are heuristics. They cannot tell a harmless rephrasing from a changed
 * meaning; they point the reader at places worth checking.
 */

// Function words and filler that a rewrite may freely add or drop.
const STOP = new Set(
  (
    'that this these those with from have having will would should could when what which where there their them then than ' +
    'into onto also about some same such each only just very your yours mine been being does done make makes made sure ' +
    'please still here they were must need needs want wants like after before while because since though although however ' +
    'thing things stuff basically actually really maybe kind sort okay yeah well much many more most less least other another ' +
    'every both either neither whether again already always never ever currently following above below using used uses ' +
    'able without within between through during over under until upon right dont doesnt didnt cant wont isnt arent ' +
    // Common Roman Urdu and Hindi filler and function words.
    'bhai yaar yar hain nahi nahin karo kardo karna hota hoti aur lekin magar isko usko mein abhi'
  ).split(' '),
);

/** Lowercase letters only, accents removed: "validación" and "validacion" compare equal. */
function normalize(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\p{M}'’]/gu, '');
}

function allWords(text: string): string[] {
  return (text.match(/\p{L}[\p{L}\p{M}'’]*/gu) ?? []).map(normalize).filter(Boolean);
}

function isContent(word: string): boolean {
  if (word.length < 4 || STOP.has(word)) return false;
  // A misspelled function word ("shuold", "basicaly") is still a function word.
  if (word.length >= 6) {
    for (const stop of STOP) {
      if (stop.length >= 6 && editDistance(word, stop, 1) <= 1) return false;
    }
  }
  return true;
}

const COMMON_ENGLISH = new Set(
  'the a an to is are was and or of in it i you we for on at be do if not no so my me this that with as but can'.split(' '),
);

/** The added-text check relies on an English word list, so it only runs on mostly English prompts. */
function looksEnglish(words: readonly string[]): boolean {
  if (words.length === 0) return false;
  return words.filter((word) => COMMON_ENGLISH.has(word)).length / words.length >= 0.15;
}

// A short heading that introduces the open questions, after which new wording is expected.
const QUESTIONS_HEADING = /^[\s#*_-]*(?:open\s+)?questions?\b[^.?!]{0,30}$/i;

/** Edit distance where swapping two neighbouring letters counts as one edit; gives up above `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous2: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, previous2[j - 2] + 1);
      }
      current.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    previous2 = previous;
    previous = current;
  }
  return previous[b.length];
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/** Same word, a corrected typo, an inflection, or an abbreviation of it ("deps", "dependencies"). */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 3) return false;
  const prefix = commonPrefix(a, b);
  if (prefix >= 3 && prefix >= shorter - 1) return true;
  // Two edits only for long words: at six letters "button" and "bottom" are two edits apart.
  const allowed = shorter >= 8 ? 2 : 1;
  return editDistance(a, b, allowed) <= allowed;
}

function hasMatch(word: string, pool: readonly string[]): boolean {
  return pool.some((candidate) => sameWord(word, candidate));
}

/** Content words of `original` that have no counterpart anywhere in `rewrite`. */
export function droppedWords(original: string, rewrite: string): string[] {
  const pool = [...new Set(allWords(rewrite))];
  const dropped: string[] = [];
  for (const word of new Set(allWords(original).filter(isContent))) {
    if (!hasMatch(word, pool)) dropped.push(word);
  }
  return dropped;
}

function preview(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 90 ? `${oneLine.slice(0, 87)}...` : oneLine;
}

/**
 * Clauses of `rewrite` made mostly of content words that `original` never
 * used. Questions are skipped: asking about a gap is what a rewrite should do.
 */
export function addedClauses(original: string, rewrite: string): string[] {
  const originalWords = allWords(original);
  if (!looksEnglish(originalWords)) return [];
  const pool = [...new Set(originalWords)];
  const added: string[] = [];
  for (const line of rewrite.split('\n')) {
    if (QUESTIONS_HEADING.test(line.trim())) break;
    // Sentences first, so a question mark is still attached when we look at it.
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      if (sentence.trim().endsWith('?')) continue;
      for (const clause of sentence.split(/[,;:]|\s+but\s+/)) {
        const content = [...new Set(allWords(clause).filter(isContent))];
        if (content.length < 3) continue;
        const fresh = content.filter((word) => !hasMatch(word, pool));
        if (fresh.length >= 2 && fresh.length / content.length >= 0.6) added.push(preview(clause));
      }
    }
  }
  return added;
}
