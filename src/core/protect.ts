/**
 * Protected spans. Before a prompt goes to the model, technical literals
 * (code, paths, URLs, identifiers, quoted errors) are swapped for placeholder
 * tokens. The model sees what each token stands for but must write the token,
 * so the literal text cannot be altered. After the reply, the tokens are
 * validated and swapped back.
 *
 * Detection is conservative pattern matching. It cannot recognise every
 * identifier in every language, so the policy text still asks the model to
 * leave technical text alone, and the fidelity checks flag anything new.
 */

export interface Protection {
  /** The prompt with each literal replaced by a token. */
  text: string;
  /** token -> exact literal text. */
  literals: Map<string, string>;
  /** How many times each token occurs in `text`. */
  counts: Map<string, number>;
  nonce: string;
}

const WORD_CHAR = /[A-Za-z0-9_$]/;

const SEGMENT = String.raw`[\w@-](?:[\w.@-]*[\w@-])?`;

// Path: either anchored (C:\, ./, ../, /) or containing at least one separator.
// Segments cannot end in a dot, so a sentence's full stop is not swallowed.
const PATH = new RegExp(
  String.raw`(?:[A-Za-z]:\\|\.{1,2}[\\/]|[\\/])${SEGMENT}(?:[\\/]${SEGMENT})*|${SEGMENT}(?:[\\/]${SEGMENT})+`,
  'y',
);
// Member access: user.profile.name
const MEMBER = /\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/y;

// Spans that are taken whole before anything else, including the user's own
// protected terms: a term inside a code block stays part of the block.
const BLOCK_PATTERNS: RegExp[] = [
  // Fenced code block, fences included. A fence starts a line; three backticks in the middle of one do not.
  /(?<=^[ \t]{0,120})(```|~~~)[^\n]*\n[\s\S]*?\n[ \t]*\1/my,
  // A fence that is never closed: everything after it is taken as code, as an editor would show it.
  /(?<=^[ \t]{0,120})(?:```|~~~)[^\n]*\n[\s\S]*$/my,
  // Inline code, backticks included.
  /`[^`\n]+`/y,
  // URL.
  /\bhttps?:\/\/[^\s<>"'`)\]]*[^\s<>"'`)\].,;:!?]/y,
  // The message line of a pasted stack trace: "TypeError: ..." directly above a stack frame.
  /(?<=^[ \t]{0,120})[A-Za-z_$][\w$.]{0,200}(?:Error|Exception|Warning)\b[^\n]*(?=\n[ \t]+(?:at |File "))/my,
  // JavaScript-style stack frame: "at render (src/App.tsx:17:5)".
  /(?<=^[ \t]{0,120})at [^\n]*:\d+(?::\d+)?\)?(?=[ \t]*$)/my,
  // Python-style stack frame: File "app.py", line 3, in main
  /(?<=^[ \t]{0,120})File "[^"\n]+", line \d+(?:, in [^\s,]+)?/my,
];

const FILE_NAME = /\b[\w-]+\.(?:tsx?|jsx?|mjs|cjs|json|py|rb|go|rs|java|kt|cs|cpp|hpp|php|swift|vue|svelte|html|s?css|md|ya?ml|toml|sh|sql|env|lock|txt)\b/y;

// Order matters: at any position the first pattern listed wins, so larger
// spans are taken before the smaller ones they contain.
const PATTERNS: RegExp[] = [
  // Double-quoted text that looks technical (an error message, a UI string with symbols).
  /(?<!\\)"(?=[^"\n]{3,200}(?<!\\)")(?=[^"\n]*(?:[:_{}()<>=\\/#]|\d|[a-z][A-Z]|\b(?:[Ee]rror|[Ee]xception|undefined|null|[Cc]annot|[Ff]ailed|[Ii]nvalid|[Uu]nexpected)\b))[^"\n]+"/y,
  // A Copilot-style file mention, kept whole: #file:src/app.ts
  /(?<![\w#])#file:[^\s,;)"'`]*[^\s,;)"'`.!?:]/y,
  // Call: foo(), res.json()
  /\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\(\)/y,
  PATH,
  // Bare file name with a source extension.
  FILE_NAME,
  // Dotfile: .env.staging, .gitignore, .eslintrc.json
  /(?<![\w.\\/])\.[A-Za-z][\w-]*(?:\.[\w-]+)*/y,
  // CLI flag, with its value when written as --flag=value.
  /(?<![\w-])--[a-zA-Z][\w-]*(?:=[^\s"'`,;)]*[^\s"'`,;).!?:])?/y,
  MEMBER,
  // snake_case and CONSTANT_CASE.
  /\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/y,
  // camelCase and PascalCase with an inner capital.
  /\b[a-z]+[0-9]*[A-Z][A-Za-z0-9]*\b|\b[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*\b/y,
  // Error codes such as TS2339 or E404.
  /\b[A-Z]{1,6}\d{2,}\b/y,
  // Number with a unit: 2.5MB, 30s, 200ms, 99.9%, 10k
  /\b\d+(?:\.\d+)?(?:%|(?:ms|s|sec|min|h|hr|d|[KkMGT]i?[Bb]|kbps|mbps|px|rem|em|vh|vw|fps|[kKMG]?Hz|k|K|x)\b)/y,
  // Version numbers such as v1.2.3 or 18.2.0.
  /\bv?\d+\.\d+(?:\.\d+)*(?:-[\w.]+)?\b/y,
];

/** "and/or" is prose; "src/app" and "./run.sh" are paths. */
function looksLikePath(token: string, afterWord: boolean): boolean {
  // "/or" in "and/or" starts with a separator but follows a word.
  if (/^[\\/]/.test(token) && afterWord) return false;
  return /[.\\_\d-]/.test(token) || token.split('/').length > 2 || /^[./\\]/.test(token);
}

/** "page.it" in a sentence missing a space is prose; "user.profile.name" is code. */
function looksLikeMember(token: string): boolean {
  return token.split('.').length > 2 || /[_$\d]|[a-z][A-Z]/.test(token);
}

/** The longest of the user's protected terms that starts at `index` as a whole word. */
function termAt(text: string, index: number, terms: readonly string[], afterWord: boolean): string | undefined {
  for (const term of terms) {
    if (!text.startsWith(term, index)) continue;
    if (WORD_CHAR.test(term[0]) && afterWord) continue;
    const next = text[index + term.length];
    if (WORD_CHAR.test(term[term.length - 1]) && next !== undefined && WORD_CHAR.test(next)) continue;
    return term;
  }
  return undefined;
}

export const MAX_PROTECTED_TERMS = 200;
const MAX_TERM_LENGTH = 200;

/** Cleans a user-supplied list of protected terms: strings only, trimmed, unique, longest first. */
export function normalizeTerms(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const terms = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const term = item.trim();
    if (term && term.length <= MAX_TERM_LENGTH && !term.includes('\n')) terms.add(term);
    if (terms.size >= MAX_PROTECTED_TERMS) break;
  }
  return [...terms].sort((a, b) => b.length - a.length);
}

/**
 * What one scan has already ruled out, so the same stretch of text is not
 * searched again from every position in it. Without this, a long run with no
 * path separator, or many unclosed code fences, takes time that grows with the
 * square of the length.
 */
interface ScanState {
  /** No path can start before this index (the run up to it has no separator after it). */
  pathDeadUntil: number;
  /** No file name can start before this index. */
  fileDeadUntil: number;
  /** Start of the last line that could close a code fence; a fence cannot open at or after it. */
  lastFenceClose: number;
}

const FENCE = BLOCK_PATTERNS[0];

function newScanState(text: string): ScanState {
  let lastFenceClose = -1;
  for (const match of text.matchAll(/\n[ \t]*(?:```|~~~)/g)) lastFenceClose = match.index;
  return { pathDeadUntil: 0, fileDeadUntil: 0, lastFenceClose };
}

/** The end of the run of characters from `set` that starts at `index`. */
function runEnd(text: string, index: number, set: RegExp): number {
  let end = index;
  while (end < text.length && set.test(text[end])) end++;
  return end;
}

/** False when a path cannot start at `index`; remembers the stretch it ruled out. */
function pathPossible(text: string, index: number, state: ScanState): boolean {
  const first = text[index];
  if (first === '.' || first === '/' || first === '\\') return true;
  if (text[index + 1] === ':' && text[index + 2] === '\\') return true;
  if (index < state.pathDeadUntil) return false;
  const end = runEnd(text, index, /[\w.@-]/);
  if (text[end] === '/' || text[end] === '\\') return true;
  state.pathDeadUntil = end;
  return false;
}

function fileNamePossible(text: string, index: number, state: ScanState): boolean {
  if (index < state.fileDeadUntil) return false;
  const end = runEnd(text, index, /[\w-]/);
  if (text[end] === '.') return true;
  state.fileDeadUntil = end;
  return false;
}

function matchAt(
  text: string,
  index: number,
  afterWord: boolean,
  startsWord: boolean,
  terms: readonly string[],
  state: ScanState,
): string | undefined {
  for (const pattern of BLOCK_PATTERNS) {
    if (pattern === FENCE && index >= state.lastFenceClose) continue;
    pattern.lastIndex = index;
    const match = pattern.exec(text);
    if (match && match[0].length > 0 && !(startsWord && afterWord)) return match[0];
  }
  const term = termAt(text, index, terms, afterWord);
  if (term) return term;
  // Identifier-like patterns must start at a word boundary; symbols can start anywhere.
  if (startsWord && afterWord) return undefined;
  for (const pattern of PATTERNS) {
    if (pattern === PATH && !pathPossible(text, index, state)) continue;
    if (pattern === FILE_NAME && !fileNamePossible(text, index, state)) continue;
    pattern.lastIndex = index;
    const match = pattern.exec(text);
    if (!match || match[0].length === 0) continue;
    if (pattern === PATH && !looksLikePath(match[0], afterWord)) continue;
    if (pattern === MEMBER && !looksLikeMember(match[0])) continue;
    return match[0];
  }
  return undefined;
}

const NONCE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function makeNonce(random: () => number = Math.random): string {
  let nonce = '';
  for (let i = 0; i < 4; i++) {
    nonce += NONCE_ALPHABET[Math.floor(random() * NONCE_ALPHABET.length)];
  }
  return nonce;
}

function tokenFor(nonce: string, n: number): string {
  return `[[PP_${nonce}_${n}]]`;
}

/**
 * Replaces every detected literal with a token. The same literal always gets
 * the same token. The nonce is re-drawn if the prompt already happens to
 * contain text that looks like one of our tokens. `terms` are extra literals
 * the user wants kept exactly (see `normalizeTerms`).
 */
export function protect(text: string, random: () => number = Math.random, terms: readonly string[] = []): Protection {
  let nonce = makeNonce(random);
  for (let attempt = 0; attempt < 50 && text.includes(`PP_${nonce}_`); attempt++) {
    nonce = makeNonce(random);
  }
  if (text.includes(`PP_${nonce}_`)) {
    // Pathological input: fall back to a long nonce that cannot plausibly collide.
    nonce = `${nonce}${Date.now().toString(36)}`;
  }

  const literals = new Map<string, string>();
  const tokenOf = new Map<string, string>();
  const counts = new Map<string, number>();
  let out = '';
  let i = 0;
  let wordBoundary = true;
  const state = newScanState(text);

  while (i < text.length) {
    const literal = matchAt(text, i, !wordBoundary, WORD_CHAR.test(text[i]), terms, state);
    if (literal) {
      let token = tokenOf.get(literal);
      if (!token) {
        token = tokenFor(nonce, literals.size + 1);
        tokenOf.set(literal, token);
        literals.set(token, literal);
      }
      counts.set(token, (counts.get(token) ?? 0) + 1);
      out += token;
      i += literal.length;
      wordBoundary = true;
      continue;
    }
    out += text[i];
    wordBoundary = !WORD_CHAR.test(text[i]);
    i++;
  }

  return { text: out, literals, counts, nonce };
}

function tokenPattern(nonce: string): RegExp {
  return new RegExp(`\\[\\[PP_${nonce}_(\\d+)\\]\\]`, 'g');
}

/**
 * Checks the model's output before any token is restored. Every token must
 * appear exactly as often as in the protected prompt, and nothing that looks
 * like a token may be unknown or malformed. Returns the problems found.
 */
export function validateTokens(output: string, protection: Protection): string[] {
  const problems: string[] = [];
  const seen = new Map<string, number>();
  for (const match of output.matchAll(tokenPattern(protection.nonce))) {
    seen.set(match[0], (seen.get(match[0]) ?? 0) + 1);
  }

  for (const [token, expected] of protection.counts) {
    const actual = seen.get(token) ?? 0;
    if (actual === 0) problems.push(`missing ${token}`);
    else if (actual !== expected) problems.push(`${token} appears ${actual} times instead of ${expected}`);
  }
  for (const token of seen.keys()) {
    if (!protection.literals.has(token)) problems.push(`unknown ${token}`);
  }

  // A token whose brackets were dropped or altered would otherwise leak into the result.
  const wellFormed = [...seen.values()].reduce((sum, n) => sum + n, 0);
  const mentions = output.split(`PP_${protection.nonce}_`).length - 1;
  if (mentions !== wellFormed) problems.push('a placeholder token was altered');

  return problems;
}

/** Swaps tokens back for their literals. Call only after `validateTokens` passes. */
export function restore(output: string, protection: Protection): string {
  return output.replace(tokenPattern(protection.nonce), (token) => protection.literals.get(token) ?? token);
}

/**
 * Like `restore`, for text that is still streaming: a token that has only
 * partly arrived at the end of the text is held back instead of shown raw.
 */
export function restorePartial(output: string, protection: Protection): string {
  const prefix = `[[PP_${protection.nonce}_`;
  let safe = output;
  const lastOpen = output.lastIndexOf('[');
  if (lastOpen !== -1) {
    // Step back over a doubled bracket so "[[" is treated as one opener.
    const start = lastOpen > 0 && output[lastOpen - 1] === '[' ? lastOpen - 1 : lastOpen;
    const tail = output.slice(start);
    const isPartialToken = tail.length < prefix.length ? prefix.startsWith(tail) : tail.startsWith(prefix) && !tail.includes(']]');
    if (isPartialToken) safe = output.slice(0, start);
  }
  return restore(safe, protection);
}

/** Protected literals from `original` that `edited` no longer contains often enough. */
export function findRemovedLiterals(original: string, edited: string, terms: readonly string[] = []): string[] {
  const protection = protect(original, Math.random, terms);
  const removed: string[] = [];
  for (const [token, literal] of protection.literals) {
    const expected = protection.counts.get(token) ?? 1;
    const actual = edited.split(literal).length - 1;
    if (actual < expected) removed.push(literal);
  }
  return removed;
}
