// Runs the built-in engine itself at build time, so the "How the engine
// works" pictures show what the code in src/ really returns today. Nothing
// here is written by hand: each stage calls the same function the extension
// calls, and the pages draw whatever comes back.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { protect, restore } from '../../src/core/protect';
import { rewritePrompt } from '../../src/core/rewrite';
import { fixGrammar } from '../../src/offline/grammar';
import type { Explanation, Verdict } from '../../src/offline/speller';
import { MAX_DEEP_COST, Speller } from '../../src/offline/speller';
import type { Role } from '../../src/offline/structure';
import { tagSentences } from '../../src/offline/structure';
import { OfflineProvider, parseWordList } from '../../src/providers/offline';

export type { Explanation, Role, Verdict };

/**
 * The prompt the lock and sort stages follow. It was written for this page to
 * hold four kinds of technical text (an identifier, a path, inline code and a
 * quoted error) and sentences of every kind the sorter knows, in a jumbled
 * order so that sorting has something to do.
 */
export const LAB_PROMPT =
  'dont change the public api. the getUsrName funtion in src/componets/UserCard.tsx returns undefined wen `user.profile` is null. ' +
  'it should show the name insted. the page shows "TypeError: Cannot read properties of undefined". pls fix the funtion';

/**
 * Words put to the spelling corrector, chosen to show the range of answers.
 * The page reports whatever verdict each one really gets.
 */
export const LAB_WORDS: readonly string[] = ['buton', 'funtion', 'respone', 'sudo', 'reindex', 'retryable'];

/** Pairs of sentences: one where a wrong-word rule should fire, and a look-alike where it must not. */
export const LAB_SENTENCES: ReadonlyArray<readonly [fires: string, lookAlike: string]> = [
  ['its not working', 'the column and its not null constraint must stay'],
  ['there are more then 5 retries', 'make it smaller then commit'],
];

export interface LockedPiece {
  token: string;
  text: string;
}

export interface LockStage {
  prompt: string;
  /** The prompt as the corrector sees it: every locked piece replaced by its token. */
  protectedText: string;
  pieces: LockedPiece[];
  /** What the engine returns in Fix only mode: the words around the locked pieces corrected. */
  fixed: string;
}

export interface SpellCase extends Explanation {
  /** The word exactly as it was put to the corrector. */
  typed: string;
}

export interface GrammarCase {
  typed: string;
  result: string;
  /** Each fix as [typed, corrected]. Empty when no rule fired. */
  fixes: Array<[string, string]>;
}

export interface SortStage {
  /** The corrected prompt, sentence by sentence, each with the part the sorter filed it under. */
  sentences: Array<{ text: string; role: Role }>;
  /** What the engine returns in Improve mode. */
  output: string;
  changes: string[];
}

export interface LabData {
  wordCount: number;
  /** The most a correction may cost. Used to scale the "how close" bars. */
  maxCost: number;
  lock: LockStage;
  spelling: SpellCase[];
  grammar: Array<{ fires: GrammarCase; lookAlike: GrammarCase }>;
  sort: SortStage;
}

export interface Engine {
  wordCount: number;
  speller: Speller;
  provider: OfflineProvider;
}

export function loadEngine(root: string): Engine {
  const words = parseWordList(readFileSync(join(root, 'data', 'words-en.txt'), 'utf8'));
  return { wordCount: words.length, speller: new Speller(words), provider: new OfflineProvider(() => words) };
}

/** A repeatable stand-in for Math.random, so two builds give the same token names. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** What the built-in engine returns for a prompt in a mode, through the same call the extension makes. */
export async function polish(engine: Engine, text: string, mode: 'fix' | 'improve' | 'detailed'): Promise<{ text: string; changes: string[] }> {
  const outcome = await rewritePrompt({ text, mode, provider: engine.provider });
  return { text: outcome.improvedPrompt, changes: outcome.changes };
}

function grammarCase(engine: Engine, typed: string): GrammarCase {
  const { text, fixes } = fixGrammar(typed, engine.speller);
  return { typed, result: text, fixes };
}

export async function buildLabData(engine: Engine): Promise<LabData> {
  const protection = protect(LAB_PROMPT, seeded(20261224));
  if (restore(protection.text, protection) !== LAB_PROMPT) {
    throw new Error('Swapping the tokens back did not give the lab prompt again');
  }
  const fixed = await polish(engine, LAB_PROMPT, 'fix');
  const improved = await polish(engine, LAB_PROMPT, 'improve');
  return {
    wordCount: engine.wordCount,
    maxCost: MAX_DEEP_COST,
    lock: {
      prompt: LAB_PROMPT,
      protectedText: protection.text,
      pieces: [...protection.literals].map(([token, text]) => ({ token, text })),
      fixed: fixed.text,
    },
    spelling: LAB_WORDS.map((typed) => ({ typed, ...engine.speller.explain(typed) })),
    grammar: LAB_SENTENCES.map(([fires, lookAlike]) => ({ fires: grammarCase(engine, fires), lookAlike: grammarCase(engine, lookAlike) })),
    sort: { sentences: tagSentences(fixed.text), output: improved.text, changes: improved.changes },
  };
}
