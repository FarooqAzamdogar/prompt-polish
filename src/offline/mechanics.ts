import { foreignMarkerCount, FOREIGN_MARKERS } from '../core/language';
import { editDistance } from '../core/paths';
import { fixGrammar } from './grammar';
import type { Speller } from './speller';
import { TOOL_NAMES } from './techWords';

const TOOL_NAME_SET = new Set(TOOL_NAMES);

/**
 * Rule-based fixes for the mechanics of a prompt: spelling, contractions,
 * chat shorthand, spacing, capitals and end punctuation. Every rule works on
 * prose only. Placeholder tokens (code, paths, identifiers) are never touched.
 */

export const TOKEN = /\[\[PP_[a-z0-9]+_\d+\]\]/g;
const TOKEN_AT_START = /^\[\[PP_[a-z0-9]+_\d+\]\]/;

/** Typed without the apostrophe, or as chat shorthand. Only unambiguous ones are listed. */
const REPLACEMENTS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    dont: "don't",
    doesnt: "doesn't",
    didnt: "didn't",
    cant: "can't",
    wont: "won't",
    isnt: "isn't",
    arent: "aren't",
    wasnt: "wasn't",
    werent: "weren't",
    shouldnt: "shouldn't",
    couldnt: "couldn't",
    wouldnt: "wouldn't",
    havent: "haven't",
    hasnt: "hasn't",
    hadnt: "hadn't",
    // The same words with a letter missing or swapped as well as the apostrophe. Left to the
    // corrector, "dosnt" becomes the old word "dost".
    dosnt: "doesn't",
    dosent: "doesn't",
    doesent: "doesn't",
    dosn: "doesn't",
    didint: "didn't",
    coudnt: "couldn't",
    cudnt: "couldn't",
    shoudnt: "shouldn't",
    woudnt: "wouldn't",
    wudnt: "wouldn't",
    havnt: "haven't",
    hasent: "hasn't",
    isint: "isn't",
    wasent: "wasn't",
    thats: "that's",
    whats: "what's",
    theres: "there's",
    heres: "here's",
    youre: "you're",
    theyre: "they're",
    weve: "we've",
    youve: "you've",
    im: "I'm",
    ive: "I've",
    i: 'I',
    u: 'you',
    ur: 'your',
    pls: 'please',
    plz: 'please',
    bcz: 'because',
    bcoz: 'because',
    becuz: 'because',
    cuz: 'because',
    thx: 'thanks',
    tho: 'though',
    thru: 'through',
    alot: 'a lot',
    atleast: 'at least',
    incase: 'in case',
    aswell: 'as well',
    infront: 'in front',
    eachother: 'each other',
    everytime: 'every time',
    infact: 'in fact',
    noone: 'no one',
    ofcourse: 'of course',
    abit: 'a bit',
    inorder: 'in order',
    eventhough: 'even though',
    ect: 'etc',
    // Short slips with too little evidence for the corrector to choose between candidates.
    wen: 'when',
    wat: 'what',
    wich: 'which',
    whch: 'which',
    teh: 'the',
    adn: 'and',
    taht: 'that',
    thier: 'their',
    recieve: 'receive',
    untill: 'until',
    clik: 'click',
    // The apostrophe in the wrong place, or a letter missing as well.
    "dosen't": "doesn't",
    "dosn't": "doesn't",
    "does'nt": "doesn't",
    "did'nt": "didn't",
    "do'nt": "don't",
    "is'nt": "isn't",
    "was'nt": "wasn't",
    "ca'nt": "can't",
    "wo'nt": "won't",
    "have'nt": "haven't",
    "has'nt": "hasn't",
    "could'nt": "couldn't",
    "would'nt": "wouldn't",
    "should'nt": "shouldn't",
    eror: 'error',
    erorr: 'error',
    fle: 'file',
    fiel: 'file',
    donot: 'do not',
    musnt: "mustn't",
    mustnt: "mustn't",
    arnt: "aren't",
    wernt: "weren't",
    cannt: "can't",
    neednt: "needn't",
  }),
);

/** Small words that are sometimes typed twice in a row by accident. */
/** "it it" and "that that" are left out on purpose: they are often correct. So is "a a": "wrap it in a a tag". */
const DOUBLED = /\b([Tt]he|[Aa]n|[Tt]o|[Oo]f|[Aa]nd|[Ff]or|[Ww]ith)[ \t]+(the|an|to|of|and|for|with)\b(?![-/'])/g;

const QUESTION_START =
  /^(?:can|could|would|will) (?:you|i|we|it|this|someone)\b|^(?:is|are) (?:it|there|this|that)\b|^(?:do|does|did|should) (?:i|we|you|it|this|that)\b|^(?:why|how come)\b|^how (?:do|can|does|should|would|could) |^(?:what|where|which|who) (?:is|are|was|were|does|do|did|should|would|can|could|will)\b|^when (?:is|are|does|do|did|should|will) /i;

export interface MechanicsResult {
  text: string;
  /** Spelling corrections as [typed, corrected], in the order they were made. */
  spelling: Array<[string, string]>;
  /** Wrong-word fixes ("your a" -> "you're a") as [typed, corrected]. */
  grammar: Array<[string, string]>;
  expanded: number;
  capitalised: number;
  punctuation: number;
  /** False when the prose is not mostly English, so spelling was left alone. */
  english: boolean;
}

/** Applies `fn` to the prose between placeholder tokens and leaves the tokens as they are. */
export function mapProse(text: string, fn: (prose: string, index: number) => string): string {
  let out = '';
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    out += fn(text.slice(last, match.index), last) + match[0];
    last = match.index + match[0].length;
  }
  return out + fn(text.slice(last), last);
}

function matchCase(typed: string, replacement: string): string {
  if (/^[A-Z]/.test(replacement)) return replacement; // "I'm" and "I" carry their own capital
  if (typed.length > 1 && typed === typed.toUpperCase()) return replacement.toUpperCase();
  if (/^[A-Z]/.test(typed)) return replacement[0].toUpperCase() + replacement.slice(1);
  return replacement;
}

/** True when enough of the words are everyday words of another language. */
export function looksForeign(text: string): boolean {
  const all = text.replace(TOKEN, ' ').match(/\p{L}+/gu) ?? [];
  const markers = foreignMarkerCount(all);
  return markers >= 3 && markers / all.length >= 0.15;
}

/**
 * True when the prose reads as English. Most words must be known English
 * words. A prompt full of typos has few of those, so words that are one slip
 * away from an English word count too, as long as a fair share is spelled
 * right: that keeps other languages, whose words are also "near" English
 * ones by accident, out.
 */
export function isEnglish(text: string, speller: Speller): boolean {
  if (looksForeign(text)) return false;
  const words = (text.replace(TOKEN, ' ').match(WORD) ?? []).map(straight);
  if (words.length === 0) return false;
  const otherScript = (text.match(/[^\p{Script=Latin}\P{L}]/gu) ?? []).length;
  const total = words.length + otherScript / 4;
  let known = 0;
  let near = 0;
  for (const word of words) {
    const lower = word.toLowerCase();
    if (speller.has(word) || REPLACEMENTS.has(lower)) known++;
    else if (contractionFor(lower) || speller.suggest(lower, false)) near++;
  }
  if (known / total >= 0.6) return true;
  return known / total >= 0.4 && (known + near) / total >= 0.8;
}

/** Share of the prose words that are known English words, shorthand included. */
export function englishShare(text: string, speller: Speller): number {
  const words = (text.replace(TOKEN, ' ').match(WORD) ?? []).map(straight);
  if (words.length === 0) return 0;
  const known = words.filter((word) => speller.has(word) || REPLACEMENTS.has(word.toLowerCase())).length;
  // Non-Latin letters count against it: Urdu or Arabic script is not English.
  const otherScript = (text.match(/[^\p{Script=Latin}\P{L}]/gu) ?? []).length;
  return known / (words.length + otherScript / 4);
}

const LOWERCASE_NAMES = new Set(
  'npm npx pnpm yarn git docker kubectl pip pip3 curl wget cd ls node deno bun eslint vite webpack esbuild sudo ssh python python3 pytest cargo bash zsh grep sed awk'.split(' '),
);

/** A word, with its apostrophes: the typewriter one and the curly one a phone or word processor types. */
const WORD = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

/** The same word with a plain apostrophe, for looking it up. */
function straight(word: string): string {
  return word.replace(/’/g, "'");
}

const CONTRACTION_STEMS = ['does', 'did', 'do', 'ca', 'wo', 'is', 'are', 'was', 'were', 'should', 'could', 'would', 'have', 'has', 'had', 'must', 'need', 'might'];
const CONTRACTION_OF: Record<string, string> = { ca: "can't", wo: "won't" };

/**
 * For an unknown word that ends in "nt": the contraction it is a slip for
 * ("musnt" -> "mustn't", "coudnt" -> "couldn't"), or null when it looks like
 * one but two fit equally. Undefined when it does not look like one at all.
 * Such a word must never go to the spelling corrector, which would drop the
 * "n't" and reverse the meaning ("musnt" -> "must").
 */
export function contractionFor(lower: string): string | null | undefined {
  const stem = /^([a-z]{2,7}?)e?nt$/.exec(lower)?.[1];
  if (!stem) return undefined;
  let best: string | undefined;
  let bestDistance = 2;
  let tie = false;
  for (const base of CONTRACTION_STEMS) {
    // Two letters are too few to allow a slip: "arnt" is the one exception worth having.
    const limit = stem.length <= 2 ? 0 : 1;
    const distance = stem === 'ar' && base === 'are' ? 1 : editDistance(stem, base, limit);
    if (distance > limit && !(stem === 'ar' && base === 'are')) continue;
    if (distance < bestDistance) {
      best = base;
      bestDistance = distance;
      tie = false;
    } else if (distance === bestDistance && base !== best) {
      tie = true;
    }
  }
  if (!best) return undefined;
  return tie ? null : (CONTRACTION_OF[best] ?? `${best}n't`);
}

/** Words before a lone "i" or "u" that make it a variable, a key or a command argument, not "I" or "you". */
const LETTER_CONTEXT = new Set(
  'for const let var int char index variable var counter loop key press letter flag option param parameter npm pnpm arg argument named called name column field id'.split(' '),
);
/** Shorthand that is also a real name when typed in capitals: IM, UR, U. */
const ALSO_ACRONYMS = new Set(['im', 'ur', 'u', 'wat', 'ect', 'adn', 'tho', 'thru']);
/** "wat" is "what", except where it names WebAssembly text: "the wat file", "compile it to wat". */
const WAT_FORMAT_AFTER = /^[ \t]+(?:files?|format|modules?|text|syntax|code|source|output|binary|compiler|parser|spec)\b/i;
const WAT_FORMAT_BEFORE = /\b(?:to|into|as|from|in|of|a|compile|emit|generate|wasm|and|or)[ \t]+$/i;
const SPELLING_WORD = /\b(?:typos?|misspell\w*|mis-?spelt|spell(?:ed|ing|t))\b/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, (char) => `\\${char}`);
}

/**
 * True when the sentence is about the misspelling itself, so it must stay:
 * "rename recieve to receive", "teh should be the", "it says receive, not
 * recieve", or a sentence that talks about a typo and also holds the right
 * spelling.
 */
function aboutSpelling(prose: string, offset: number, typed: string, corrected: string): boolean {
  const right = escapeRegExp(corrected);
  const after = prose.slice(offset + typed.length, offset + typed.length + 40);
  if (new RegExp(`^["'”’]?[ \\t]*(?:to|with|->|→|=>|should be|into|instead of)[ \\t]+["'“‘]?${right}\\b`, 'i').test(after)) return true;
  const before = prose.slice(Math.max(0, offset - 50), offset);
  if (new RegExp(`\\b${right}["'”’]?,?[ \\t]*(?:not|and not|instead of|rather than)[ \\t]+["'“‘]?$`, 'i').test(before)) return true;
  const clause = clauseAround(prose, offset);
  return corrected.length >= 4 && SPELLING_WORD.test(clause) && new RegExp(`\\b${right}\\b`, 'i').test(clause);
}

/** Marks every character that sits inside double quotes on one line, straight or curly. */
function quotedMask(text: string): Uint8Array {
  const mask = new Uint8Array(text.length);
  let open = -1;
  let closer = '';
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\n') open = -1;
    else if (open === -1 && (char === '"' || char === '“')) {
      open = i;
      closer = char === '"' ? '"' : '”';
    } else if (open !== -1 && char === closer) {
      mask.fill(1, open, i + 1);
      open = -1;
    }
  }
  return mask;
}

/** The most two-edit searches one prompt may cost. Past it, only one-edit typos are corrected. */
export const MAX_DEEP_SEARCHES = 400;

function fixWords(text: string, speller: Speller, result: MechanicsResult): string {
  // A word typed the same wrong way more than once may be a real name in the author's project.
  const counts = new Map<string, number>();
  for (const word of text.replace(TOKEN, ' ').match(WORD) ?? []) {
    counts.set(word.toLowerCase(), (counts.get(word.toLowerCase()) ?? 0) + 1);
  }

  if (!result.english) return text;

  // Searching for a correction two edits away is the costly step, so it is rationed per prompt.
  let deepSearches = MAX_DEEP_SEARCHES;
  // Quoted text is what something else says (a label, an error, a message): it is not the author's wording to fix.
  const quoted = quotedMask(text);

  return mapProse(text, (prose, start) =>
    prose.replace(WORD, (typed: string, offset: number) => {
      if (quoted[start + offset]) return typed;
      // Looked up with a plain apostrophe; what comes back keeps the author's own.
      const word = straight(typed);
      if (word !== typed) return typed; // "doesn’t" is a whole, correct word: nothing to do
      // Glued to a placeholder token: part of something technical.
      if (offset === 0 && start > 0) return word;
      if (offset + word.length === prose.length && start + prose.length < text.length) return word;
      const before = prose[offset - 1] ?? '';
      const after = prose[offset + word.length] ?? '';
      const afterNext = prose[offset + word.length + 1] ?? '';
      // Part of a word with accents or other non-English letters: "café", "naïve", "señor".
      if (/[\p{L}\p{M}\p{N}]/u.test(before) || /[\p{L}\p{M}\p{N}]/u.test(after)) return word;
      // An everyday word of another language is never "corrected" into an English one.
      if (FOREIGN_MARKERS.has(word.toLowerCase())) return word;
      // Part of something technical: foo-bar, a/b, name@host, v2, file.ext, #tag.
      if (/[\w\-/\\@#$%&=+~]/.test(before)) return word;
      if (/[\w\-/\\@#$%&=+~]/.test(after)) return word;
      if ((after === '.' || after === ':') && /[\w/\\]/.test(afterNext)) return word;
      if (before === '.' && offset >= 2 && /\w/.test(prose[offset - 2])) return word;

      const lower = word.toLowerCase();
      const replacement = REPLACEMENTS.get(lower);
      if (replacement) {
        // "I" inside code-like text and single letters used as names are left alone.
        if (word.length === 1 && lower !== 'i' && lower !== 'u') return word;
        if (word === replacement) return word;
        if (ALSO_ACRONYMS.has(lower) && word.length > 1 && word === word.toUpperCase()) return word;
        if (lower === 'u' && word === 'U') return word;
        if (lower === 'i' || lower === 'u') {
          // "for i in range", "const u of users", "npm i", "u = 1": a variable or an argument.
          const previous = /([A-Za-z]+)[ \t(]+$/.exec(prose.slice(Math.max(0, offset - 24), offset))?.[1].toLowerCase();
          if (previous && LETTER_CONTEXT.has(previous)) return word;
          if (/^[ \t]*(?:[=<>+*/%[^|&]|-[-=]|of\b|in range\b)/.test(prose.slice(offset + 1, offset + 12))) return word;
          if (/[=+*/<>[(,][ \t]*$/.test(prose.slice(Math.max(0, offset - 3), offset)) && lower === 'u') return word;
        }
        if (lower === 'wat' && (WAT_FORMAT_AFTER.test(prose.slice(offset + 3, offset + 16)) || WAT_FORMAT_BEFORE.test(prose.slice(Math.max(0, offset - 12), offset)))) {
          // "a bug or wat, ..." is the everyday word: a comma or a question follows.
          if (!/^[ \t]*[,?!]/.test(prose.slice(offset + 3, offset + 6))) return word;
        }
        // "rename recieve to receive": the misspelling is what the sentence is about.
        if (counts.has(replacement.toLowerCase()) && aboutSpelling(prose, offset, word, replacement)) return word;
        result.expanded++;
        return matchCase(word, replacement);
      }

      // Mixed case inside a word, or all capitals, marks an identifier or an acronym.
      if (/[A-Z]/.test(word.slice(1))) return word;
      if (word.includes("'")) return word;
      // A capital in the middle of a sentence marks a name.
      // Looked up only for a capitalised word, and only a short way back, so a long line stays cheap.
      if (/^[A-Z]/.test(word) && offset > 0 && !/(?:[.!?]\s+|\n\s*)$/.test(prose.slice(Math.max(0, offset - 40), offset))) return word;

      // An unknown word that is a known word plus "s": a plural or verb form the list lacks.
      const stem = lower.endsWith('s') && lower.length >= 4 ? lower.slice(0, -1) : '';
      if (stem && speller.has(stem) && !speller.has(lower)) {
        let plural = '';
        if (/(?:sh|ch|x|ss|z)$/.test(stem)) plural = `${stem}es`;
        else if (/[^aeiou]y$/.test(stem)) plural = `${stem.slice(0, -1)}ies`;
        if (!plural || !speller.has(plural)) return word;
        const fixedPlural = matchCase(word, plural);
        result.spelling.push([word, fixedPlural]);
        return fixedPlural;
      }

      // A contraction typed without its apostrophe and with a slip in it. Never left to the corrector.
      if (!speller.has(lower)) {
        const contraction = contractionFor(lower);
        if (contraction === null) return word;
        if (contraction) {
          result.expanded++;
          return matchCase(word, contraction);
        }
      }

      let suggestion = speller.suggest(lower, false);
      if (!suggestion && deepSearches > 0) {
        deepSearches--;
        suggestion = speller.suggest(lower);
      }
      if (!suggestion) return word;
      // Typed the same way twice: a name, unless the correction is an everyday word.
      if ((counts.get(lower) ?? 0) >= 2 && suggestion.rank >= 5_000) return word;
      // "rename recieve to receive": the correct spelling is already there, and the typo is the subject.
      if (counts.has(suggestion.word) && aboutSpelling(prose, offset, word, suggestion.word)) return word;
      const fixed = matchCase(word, suggestion.word);
      result.spelling.push([word, fixed]);
      return fixed;
    }),
  );
}

/** The clause a word sits in: back to the last sentence mark and forward to the next, within a short window. */
function clauseAround(prose: string, offset: number): string {
  const from = Math.max(0, offset - 80);
  const before = prose.slice(from, offset);
  const start = Math.max(before.lastIndexOf('.'), before.lastIndexOf('!'), before.lastIndexOf('?'), before.lastIndexOf('\n')) + 1;
  const after = prose.slice(offset, offset + 80);
  const end = after.search(/[.!?\n]/);
  return before.slice(start) + (end === -1 ? after : after.slice(0, end));
}

/** Words after which a lone comma or full stop is the thing being talked about: "split on ,", "git add .". */
const PUNCTUATION_AS_OBJECT =
  /\b(?:on|by|with|at|of|the|a|an|and|or|to|use|using|char|character|delimiter|separator|symbol|sign|mark|is|as|add|cp|mv|ls|cd|find|grep|open|tree|COPY|ADD|install|build|run|test|commit)$/;

function fixSpacing(text: string, result: MechanicsResult): string {
  return mapProse(text, (prose) => {
    let out = prose;
    const count = (pattern: RegExp, replacement: string): void => {
      out = out.replace(pattern, (...args: unknown[]) => {
        result.punctuation++;
        const groups = args.slice(1, -2) as string[];
        return replacement.replace(/\$(\d)/g, (_, n: string) => groups[Number(n) - 1] ?? '');
      });
    };
    // "word ," -> "word,", but not where the mark itself is meant: "split the line on , and trim", "git add . and commit".
    // One letter is matched and the word before it is read from a short window: matching the whole
    // word here would rescan a very long word from each of its letters.
    out = out.replace(/(\p{L})[ \t]+([,;!?.])(?=\s|$)/gu, (whole, letter: string, mark: string, at: number, source: string) => {
      if (PUNCTUATION_AS_OBJECT.test(source.slice(Math.max(0, at - 12), at + 1))) return whole;
      // A full stop in the middle of a line, before a lowercase word, is more likely an argument than a sentence end.
      if (mark === '.' && /^[ \t]+[\p{Ll}.]/u.test(source.slice(at + whole.length, at + whole.length + 3))) return whole;
      result.punctuation++;
      return letter + mark;
    });
    // "however,the" -> "however, the". A run such as "id,name,email" is data, not a sentence, and stays.
    out = out.replace(/(?<![\p{L},])(\p{L}{3,}),(\p{L}{3,})(?![\p{L},])/gu, (_whole, left: string, right: string) => {
      result.punctuation++;
      return `${left}, ${right}`;
    });
    count(/(\p{L}{2})([!?])\2{1,}/gu, '$1$2'); // "what???" -> "what?"
    count(/(\S)[ \t]{2,}(?=\S)/g, '$1 '); // runs of spaces inside a line
    out = out.replace(DOUBLED, (whole: string, first: string, second: string) => {
      // "Plan A a lot faster" and "a A/B test": a capital letter is a name, not a repeat.
      if (first.toLowerCase() !== second) return whole;
      result.punctuation++;
      return first;
    });
    return out;
  });
}

function capitalise(text: string, result: MechanicsResult, speller: Speller): string {
  // The first letter of the text, of each paragraph, and after sentence-ending punctuation.
  return text.replace(/(^|[.!?]["')\]]?[ \t]+|[.!?]["')]?\r?\n[ \t]*|\]\]\r?\n[ \t]*|\n[ \t\r]*\n[ \t]*|\n[ \t]*(?:[-*•]|\d+[.)])[ \t]+)(\p{Ll})(?=(\p{L}*))/gu, (match, lead: string, letter: string, rest: string, offset: number) => {
    // "e.g. something" and "i.e. something" do not start a sentence.
    if (/(?:\b[a-z]\.[a-z]\.|\betc\.|\bvs\.)[ \t]+$/i.test(text.slice(Math.max(0, offset - 6), offset) + lead)) return match;
    // A lowercase word glued to more technical text is probably a name.
    const end = offset + lead.length + 1 + rest.length;
    if (/[\w\-/\\@.(=:]/.test(text[end] ?? '') && !/[.:]/.test(text[end] ?? '')) return match;
    if (/[.:]/.test(text[end] ?? '') && /\w/.test(text[end + 1] ?? '')) return match;
    // A full stop standing by itself ("git add . and commit") is an argument, not the end of a sentence.
    if (lead.startsWith('.') && /\s/.test(text[offset - 1] ?? '')) return match;
    // An ellipsis trails off; it does not end the sentence.
    if (/\.\.[ \t]*$/.test(lead) || (lead.startsWith('.') && text.slice(Math.max(0, offset - 2), offset) === '..')) return match;
    // At the start of a line, "name: bob" and "users:" may be keys of some data, and a capital would make a different key.
    if (text[end] === ':' && (offset === 0 || lead.includes('\n'))) return match;
    // Only an ordinary word gets a capital: a one-letter or unknown word may be a variable or a name.
    const whole = letter + rest;
    if (whole.length === 1 ? whole !== 'a' && whole !== 'i' : !speller.has(whole)) return match;
    // Tool names and words such as "iOS" keep their lowercase first letter.
    if (LOWERCASE_NAMES.has(whole) || /[A-Z]/.test(rest)) return match;
    if (TOOL_NAME_SET.has(whole) && speller.isTechnicalOnly(whole)) return match;
    result.capitalised++;
    return lead + letter.toUpperCase();
  });
}

/** Adds the missing full stop or question mark at the end of each line of prose. */
function endPunctuation(text: string, result: MechanicsResult): string {
  const lines = text.split('\n');
  return lines
    .map((line, i) => {
      const trimmed = line.replace(/\s+$/, '');
      if (!/[\p{L}\p{N})]$/u.test(trimmed)) return line; // already punctuated, blank, or ends with a token
      // Headings and labels ("Context", "Steps") take no full stop.
      if ((trimmed.replace(TOKEN, ' ').match(/\p{L}+/gu) ?? []).length < 4) return line;
      // A following line that starts in lowercase continues this sentence.
      const next = (lines[i + 1] ?? '').trim();
      if (/^\p{Ll}/u.test(next)) return line;
      // lastIndexOf, not a regex: a regex here rescans the line from every position.
      const lastMark = Math.max(trimmed.lastIndexOf('.'), trimmed.lastIndexOf('!'), trimmed.lastIndexOf('?'));
      const sentence = trimmed.slice(lastMark + 1).trim();
      result.punctuation++;
      return trimmed + (QUESTION_START.test(sentence) ? '?' : '.') + line.slice(trimmed.length);
    })
    .join('\n');
}

/** Runs every mechanical fix on text whose technical parts are already placeholder tokens. */
export function fixMechanics(protectedText: string, speller: Speller): MechanicsResult {
  const result: MechanicsResult = {
    text: protectedText,
    spelling: [],
    grammar: [],
    expanded: 0,
    capitalised: 0,
    punctuation: 0,
    english: isEnglish(protectedText, speller),
  };
  let text = fixWords(protectedText, speller, result);
  if (result.english) {
    // After spelling, so "dont" is already "don't" and the patterns see real words.
    const grammar = fixGrammar(text, speller);
    text = grammar.text;
    result.grammar = grammar.fixes;
  }
  text = fixSpacing(text, result);
  if (result.english) {
    text = endPunctuation(text, result);
    text = capitalise(text, result, speller);
  }
  result.text = text;
  return result;
}

export function startsWithToken(text: string): boolean {
  return TOKEN_AT_START.test(text);
}
