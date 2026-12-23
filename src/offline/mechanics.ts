import { fixGrammar } from './grammar';
import type { Speller } from './speller';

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
  }),
);

/** Small words that are sometimes typed twice in a row by accident. */
/** "it it" and "that that" are left out on purpose: they are often correct. */
const DOUBLED = /\b(the|a|an|to|of|and|for|with)[ \t]+\1\b/gi;

const QUESTION_START =
  /^(?:can|could|would|will) (?:you|i|we|it|this|someone)\b|^(?:is|are) (?:it|there|this|that)\b|^(?:do|does|did|should) (?:i|we|you|it|this|that)\b|^(?:why|how come)\b|^how (?:do|can|does|should|would|could) /i;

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

/**
 * Everyday words of other languages people mix into prompts. Many short
 * foreign words ("de", "la", "es") are also in the English list, so counting
 * known words alone would take Spanish or Roman Urdu for English.
 */
const FOREIGN_MARKERS = new Set(
  (
    // Roman Urdu and Hindi
    'hai hain nahi nahin kya ko ka ki mein se karo kardo karna karta karte kar raha rahi rahe hun hoon aur lekin magar bhai yar yaar ' +
    'kuch kaam abhi theek thik jab ye yeh wo woh isko usko bhi tha thi hota hoti wala wali sab acha accha kaise kyun kyu batao dekho ' +
    // Spanish and Portuguese
    'el los las una unos que por favor con del esta está este esto pero como más muy también nao não uma você isso para em ao ' +
    // French
    'le les des est une et pour dans ne pas il elle je vous nous faut avec sur ce cette mais très aussi au aux ' +
    // German
    'der das und ist nicht ein eine mit auf bitte für von zu dem ich wir sie auch aber oder wenn'
  ).split(' '),
);

/** True when enough of the words are everyday words of another language. */
export function looksForeign(text: string): boolean {
  const all = (text.replace(TOKEN, ' ').match(/\p{L}+/gu) ?? []).map((word) => word.toLowerCase());
  const markers = all.filter((word) => FOREIGN_MARKERS.has(word)).length;
  return markers >= 3 && markers / all.length >= 0.15;
}

/** Share of the prose words that are known English words, shorthand included. */
export function englishShare(text: string, speller: Speller): number {
  const words = text.replace(TOKEN, ' ').match(/[A-Za-z]+(?:'[A-Za-z]+)*/g) ?? [];
  if (words.length === 0) return 0;
  const known = words.filter((word) => speller.has(word) || REPLACEMENTS.has(word.toLowerCase())).length;
  // Non-Latin letters count against it: Urdu or Arabic script is not English.
  const otherScript = (text.match(/[^\p{Script=Latin}\P{L}]/gu) ?? []).length;
  return known / (words.length + otherScript / 4);
}

const LOWERCASE_NAMES = new Set(
  'npm npx pnpm yarn git docker kubectl pip pip3 curl wget cd ls node deno bun eslint vite webpack esbuild sudo ssh python python3 pytest cargo bash zsh grep sed awk'.split(' '),
);

const WORD = /[A-Za-z]+(?:'[A-Za-z]+)*/g;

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

  return mapProse(text, (prose, start) =>
    prose.replace(WORD, (word, offset: number) => {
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
        if (lower === 'u' && word === 'U') return word;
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

      let suggestion = speller.suggest(lower, false);
      if (!suggestion && deepSearches > 0) {
        deepSearches--;
        suggestion = speller.suggest(lower);
      }
      if (!suggestion) return word;
      // Typed the same way twice: a name, unless the correction is an everyday word.
      if ((counts.get(lower) ?? 0) >= 2 && suggestion.rank >= 5_000) return word;
      const fixed = matchCase(word, suggestion.word);
      result.spelling.push([word, fixed]);
      return fixed;
    }),
  );
}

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
    count(/(\p{L})[ \t]+([,;!?])(?=\s|$)/gu, '$1$2'); // "word ," -> "word,"
    count(/(\p{L})[ \t]+(\.)(?=\s|$)/gu, '$1$2');
    count(/(\p{L}),(\p{L})/gu, '$1, $2'); // "a,b" -> "a, b"
    count(/(\p{L}{2})([!?])\2{1,}/gu, '$1$2'); // "what???" -> "what?"
    count(/(\S)[ \t]{2,}(?=\S)/g, '$1 '); // runs of spaces inside a line
    out = out.replace(DOUBLED, (_, word: string) => {
      result.punctuation++;
      return word;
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
    // An ellipsis trails off; it does not end the sentence.
    if (/\.\.[ \t]*$/.test(lead) || (lead.startsWith('.') && text.slice(Math.max(0, offset - 2), offset) === '..')) return match;
    // Only an ordinary word gets a capital: a one-letter or unknown word may be a variable or a name.
    const whole = letter + rest;
    if (whole.length === 1 ? whole !== 'a' && whole !== 'i' : !speller.has(whole)) return match;
    // Tool names and words such as "iOS" keep their lowercase first letter.
    if (LOWERCASE_NAMES.has(letter + rest) || /[A-Z]/.test(rest)) return match;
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
      const sentence = trimmed.slice(Math.max(trimmed.search(/[^.!?]*$/), 0)).trim();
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
    english: englishShare(protectedText, speller) >= 0.6 && !looksForeign(protectedText),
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
