/**
 * A rough test for "is this prompt written in English?", used to decide
 * whether English-only checks apply. It reads no meaning: it counts everyday
 * English words. A terse English prompt ("fix login redirect loop") has few
 * articles, so common prompt verbs and question words count as well.
 */

const COMMON_ENGLISH = new Set(
  (
    'the a an to is are was were and or of in it i you we for on at be do if not no so my me this that with as but can ' +
    'from by into out up when after before then than there here they them their our your its has have had does did done ' +
    'will would should could must may might how what why where which who all any some each every only also just still ' +
    'again never always new old same other more less most very too now please need want make use add fix get set run ' +
    'show check change update remove create write find keep stop start try help look work works working ' +
    "don't doesn't can't isn't won't it's i'm about over under without while because since until"
  ).split(' '),
);

/** Share of the words that are everyday English words. */
export function englishWordShare(words: readonly string[]): number {
  if (words.length === 0) return 0;
  return words.filter((word) => COMMON_ENGLISH.has(word)).length / words.length;
}

/**
 * Everyday words of other languages people mix into prompts. Many short
 * foreign words ("de", "la", "es") are also in the English list, so counting
 * known words alone would take Spanish or Roman Urdu for English.
 */
export const FOREIGN_MARKERS = new Set(
  (
    // Roman Urdu and Hindi
    'hai hain nahi nahin kya ko ka ki mein se karo kardo karna karta karte kar raha rahi rahe hun hoon aur lekin magar bhai yar yaar ' +
    'kuch kaam abhi theek thik jab ye yeh wo woh isko usko bhi tha thi hota hoti wala wali sab acha accha kaise kyun kyu batao dekho ' +
    // Spanish and Portuguese
    'el los las una unos que por favor con del esta está este esto pero como más muy también nao não uma você isso para ao ' +
    // French
    'le les des est une et pour dans ne pas il elle je vous nous faut avec sur ce cette mais très aussi au aux ' +
    // German
    'der das und ist nicht ein eine mit auf bitte für von zu dem ich wir sie auch aber oder wenn'
  ).split(' '),
);

/**
 * How many of the words are everyday words of another language. A word typed
 * in capitals is an acronym (MIT, DES, EST), not a foreign word. `words` are
 * as typed, not lowercased.
 */
export function foreignMarkerCount(words: readonly string[]): number {
  return words.filter((word) => !(word.length > 1 && word === word.toUpperCase()) && FOREIGN_MARKERS.has(word.toLowerCase())).length;
}

/**
 * True when a prompt is too unlike English for English-only checks: several
 * everyday words of another language, or six or more words of which hardly
 * any is an everyday English word. `words` are lowercased.
 */
export function looksNotEnglish(words: readonly string[]): boolean {
  const markers = foreignMarkerCount(words);
  if (markers >= 2 && markers / words.length >= 0.12) return true;
  return words.length >= 6 && englishWordShare(words) < 0.15;
}
