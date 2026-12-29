import { mapProse } from '../core/prose';

/**
 * Wordy phrases and the shorter phrase that means the same. Used only when
 * the author asks for a shorter prompt.
 *
 * The entries are the ones that also appear in the Microsoft style for Vale
 * (Wordiness.yml, MIT) or in retext-simplify (MIT), minus every entry that is
 * not a safe blind swap: one that needs the next word changed ("for the
 * purpose of testing"), that also matches a longer phrase ("in addition" in
 * "in addition to"), or that is a technical term in a prompt ("function",
 * "parameters", "implement").
 */
const PHRASES: ReadonlyArray<[string, string]> = [
  ['in order to', 'to'],
  ['as a means to', 'to'],
  ['in an effort to', 'to'],
  ['due to the fact that', 'because'],
  ['because of the fact that', 'because'],
  ['based on the fact that', 'because'],
  ['in light of the fact that', 'because'],
  ['owing to the fact that', 'because'],
  ['in view of the fact that', 'because'],
  ['despite the fact that', 'although'],
  ['in spite of the fact that', 'although'],
  ['in the event that', 'if'],
  ['until such time as', 'until'],
  ['during the time that', 'while'],
  ['at this point in time', 'now'],
  ['at the present time', 'now'],
  ['at a later date', 'later'],
  ['in the near future', 'soon'],
  ['in many cases', 'often'],
  ['in most cases', 'usually'],
  ['in some cases', 'sometimes'],
  ['in some instances', 'sometimes'],
  ['prior to', 'before'],
  ['subsequent to', 'after'],
  ['with the exception of', 'except for'],
  ['in lieu of', 'instead of'],
  ['with regard to', 'regarding'],
  ['a majority of', 'most'],
  ['has the ability to', 'can'],
  ['have the ability to', 'can'],
  ['has the capacity to', 'can'],
  ['make use of', 'use'],
  ['makes use of', 'uses'],
  ['making use of', 'using'],
  ['take into account', 'consider'],
  ['each and every', 'each'],
  ['first and foremost', 'first'],
  ['any and all', 'all'],
  ['as of yet', 'yet'],
  ['various different', 'different'],
  ['already existing', 'existing'],
  ['but however', 'but'],
  ['as for example', 'for example'],
  ['absolutely essential', 'essential'],
  ['absolutely necessary', 'necessary'],
  ['completely separate', 'separate'],
  ['all of the', 'all the'],
  ['utilize', 'use'],
  ['utilise', 'use'],
  ['utilizes', 'uses'],
  ['utilises', 'uses'],
  ['utilizing', 'using'],
  ['utilising', 'using'],
  ['utilized', 'used'],
  ['utilised', 'used'],
];

// Longest first, so "in spite of the fact that" wins over a shorter entry inside it.
const SORTED = [...PHRASES].sort((a, b) => b[0].length - a[0].length);
const LOOKUP = new Map(SORTED);
const PATTERN = new RegExp(`(?<![\\w'/-])(?:${SORTED.map(([wordy]) => wordy.replace(/ /g, '[ \\t]+')).join('|')})(?![\\w'/-])`, 'gi');

export interface TightenResult {
  text: string;
  replaced: number;
}

/** Replaces wordy phrases in the prose of a prompt. Placeholder tokens are never touched. */
export function tighten(protectedText: string): TightenResult {
  let replaced = 0;
  const text = mapProse(protectedText, (prose) =>
    prose.replace(PATTERN, (wordy) => {
      const shorter = LOOKUP.get(wordy.toLowerCase().replace(/\s+/g, ' '));
      if (!shorter) return wordy;
      replaced++;
      return /^\p{Lu}/u.test(wordy) ? shorter[0].toUpperCase() + shorter.slice(1) : shorter;
    }),
  );
  return { text, replaced };
}
