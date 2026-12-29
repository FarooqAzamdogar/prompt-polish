import { looksNotEnglish } from './language';
import { shieldQuotations, TOKEN } from './prose';
import { protect } from './protect';

/**
 * Tips about a rough prompt, worked out on this computer before anything is
 * sent. They cost nothing and need no provider.
 *
 * They are heuristics for English prompts: each one points at something that
 * commonly makes an agent guess. A prompt with no tips is not proven good, and
 * a tip can be wrong.
 */

export const MAX_TIPS = 3;
/** Tips are for prompts someone typed. A huge paste is not checked on every keystroke. */
export const MAX_CHECKED_CHARS = 20_000;

const BROKEN =
  /\b(?:not working|doesn'?t work|does not work|isn'?t working|is broken|it'?s broken|broke|fails?|failing|crash(?:es|ing|ed)?|bug(?:gy)?|error|wrong|weird)\b/i;
const OBSERVED = /\b(?:shows?|says?|returns?|throws?|prints?|displays?|instead|expected|should|but|when i|after i|message|status|blank|empty|nothing happens)\b/i;
const EARLIER =
  /\b(?:like (?:before|last time|we discussed|i said)|as (?:before|discussed|i said|we discussed|mentioned)|same as (?:before|last time|yesterday)|the (?:previous|earlier|last) (?:chat|conversation|session)|you (?:already )?(?:know|remember)|remember (?:when|what))\b/i;
const VAGUE = /\b(?:something|somehow|stuff|whatever|and so on|etc\.?|things?)\b/gi;
const VAGUE_GOAL = /\b(?:make it (?:better|nice|nicer|good|work|pretty|clean)|improve (?:it|this|everything)|clean (?:it|this) up|fix (?:it|this|everything))\b/i;
/** Words typed in capitals for emphasis. Acronyms such as API or JSON are not on this list. */
/** Words that are also SQL or code keywords (NOT, ALL, ANY, ONLY) are left out, or "NOT NULL" would count as shouting. */
const SHOUTED = /\b(?:IMPORTANT|CRITICAL|MUST|NEVER|ALWAYS|DO NOT|DON'T|URGENT|ASAP|VERY|REALLY|EXACTLY|EVERY|RIGHT NOW|STOP)\b/g;
const JOINERS = /\b(?:and also|also|and then|another thing|one more thing|plus|additionally|oh and|btw)\b/gi;

/** A template blank left as it was: {{file}}, <your name here>, [TODO], FILL_THIS_IN. */
const PLACEHOLDER = /\{\{[ \t]*[A-Za-z][\w .-]{0,39}[ \t]*\}\}|<(?:your|insert|add|enter|placeholder|todo|fill)[^<>\n]{0,40}>|\[(?:todo|tbd|insert[^\]\n]{0,30}|your [^\]\n]{1,30}|placeholder)\]/i;
/** The same in capitals only: "fill in the form" and "a todo list" are ordinary words. */
const PLACEHOLDER_CAPS = /\bFILL[ _](?:THIS[ _])?IN\b|\bTBD\b|\bXXX\b/;

/** Phrases where "error" or "bug" names a thing to build or use, not a fault being reported. */
const NOT_A_FAULT =
  /\berror (?:handling|handlers?|pages?|boundar(?:y|ies)|codes?|logging|reporting|states?|types?|class(?:es)?)\b|\bbug (?:tracker|reports?|reporting|bounty)\b|\bif (?:it|they|this|that|(?:the )?(?:build|tests?|request|validation)) fails?\b/gi;

/** Words that leave it open whether something is wanted. */
const HEDGES = /\b(?:maybe|perhaps|i guess|i think|not sure|if possible|if you can|or something|or whatever|might want to|probably)\b/gi;

/** Pairs of wishes that pull against each other. Each side is matched in the prose as typed. */
const CONTRADICTIONS: ReadonlyArray<[RegExp, RegExp, string]> = [
  [
    /\b(?:keep it |be |make it |as )?(?:short|brief|concise|minimal|one[- ]liner)\b/i,
    /\b(?:in (?:great |full )?detail|detailed|thorough(?:ly)?|comprehensive|exhaustive|cover everything|as much detail)\b/i,
    'This asks to be both short and detailed. Say which matters more, or which part should be detailed.',
  ],
  [
    /\b(?:do not|don'?t|no|without) (?:add(?:ing)? |install(?:ing)? |us(?:e|ing) )?(?:any )?(?:new |extra |more |external |third[- ]party )?(?:libraries|library|dependencies|dependency|packages)\b/i,
    /\b(?:add|install|bring in|pull in) (?:a |the |an )?(?:new )?(?:library|package|dependency)\b|\bnpm (?:install|i) \S|\bpip install \S|\byarn add \S|\bpnpm add \S/i,
    'This says no new libraries and also asks to add one. Say which one is allowed.',
  ],
  [
    /\b(?:do not|don'?t|no need to|without) (?:add(?:ing)? |writ(?:e|ing) |touch(?:ing)? |chang(?:e|ing) )?(?:any |the )?tests\b/i,
    /(?:^|[.!?\n,;]\s*|\b(?:and|also|then|please) )(?:add|write|update|create) (?:some |the |more |unit |new )*tests\b/im,
    'This says to leave the tests alone and also to write tests. Say which tests you mean.',
  ],
];

const NEGATIVE_SENTENCE = /^(?:and |also |but |please )*(?:do not|don'?t|never|avoid|no |stop )\b|\b(?:must not|mustn'?t|should not|shouldn'?t)\b/i;

/** True when most of the sentences say what not to do. */
function mostlyNegative(prose: string): boolean {
  const sentences = prose.split(/[.!?\n]+/).map((sentence) => sentence.trim()).filter((sentence) => sentence.split(/\s+/).length >= 2);
  const negative = sentences.filter((sentence) => NEGATIVE_SENTENCE.test(sentence)).length;
  return negative >= 3 && negative / sentences.length >= 0.6;
}

/** True when a code block is opened with a fence and never closed. */
function hasUnclosedFence(text: string): boolean {
  let open: string | undefined;
  for (const line of text.split('\n')) {
    const fence = /^[ \t]*(```|~~~)/.exec(line)?.[1];
    if (!fence) continue;
    if (!open) open = fence;
    else if (fence === open) open = undefined;
  }
  return open !== undefined;
}

/** True when one sentence of at least four words is written twice. */
function hasRepeatedSentence(prose: string): boolean {
  const seen = new Set<string>();
  for (const sentence of prose.split(/[.!?\n]+/)) {
    if (words(sentence.replace(TOKEN, ' ')).length < 4) continue;
    const key = sentence.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function words(text: string): string[] {
  return (text.match(/\p{L}[\p{L}\p{M}'’]*/gu) ?? []).map((word) => word.toLowerCase());
}

/** Suggest an edit when a mechanical rewrite would have to guess the author's intent. */
function writingTips(prose: string, hasLiteral: boolean): string[] {
  const suggestions: string[] = [];
  const pronoun = /^(?:(?:can|could|would) you )?(?:please )?(?:fix|improve|rewrite|edit|change|replace|delete|remove|update|review|explain|check|move|restore|implement) (it|them|this|that|these|those)(?=[,.!?]|$| (?:and|but|for|in|on|to|with|without|before|after|again|first|now|so|as|from|like|by)\b)/i.exec(prose);
  if (pronoun && !hasLiteral) {
    suggestions.push(`What does “${pronoun[1]}” refer to? Name the file, feature or passage in the first sentence.`);
  }
  const longest = prose.split(/[.!?\n]+/).reduce((max, sentence) => Math.max(max, words(sentence).length), 0);
  if (longest >= 35) {
    suggestions.push(`One sentence contains ${longest} words. State the goal first, then give each step or constraint its own line.`);
  }
  const phrase = /\b(due to|because of|in spite of) the fact that\b/i.exec(prose);
  if (phrase) {
    const replacement = /^in spite/i.test(phrase[1]) ? 'although' : 'because';
    suggestions.push(`For a shorter sentence, consider “${replacement}” in place of “${phrase[0]}”.`);
  }
  return suggestions;
}

/** Up to three tips for the author. Empty for prompts that are not mostly English. */
export function checkPrompt(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > MAX_CHECKED_CHARS) return [];
  const all = words(trimmed);
  if (all.length === 0) return [];

  const protection = protect(trimmed);
  const quoted = shieldQuotations(protection.text);
  const prose = quoted.text.replace(TOKEN, ' ');
  const proseWords = words(prose);
  const hasLiteral = protection.literals.size > 0 || quoted.quotes.length > 0;

  // A blank left in a template is a blank in any language, so this tip comes before the English check.
  const blank = PLACEHOLDER.exec(trimmed) ?? PLACEHOLDER_CAPS.exec(trimmed);
  const tips: string[] = blank ? [`"${blank[0].slice(0, 40)}" looks like a blank that was never filled in.`] : [];
  // So is a code block that never ends: everything after it reads as code.
  if (hasUnclosedFence(trimmed)) {
    tips.push('A code block is opened with ``` and never closed. Close it, or everything after it is treated as code.');
  }
  const languageFree = tips.length;

  if (proseWords.length === 0 || looksNotEnglish(proseWords)) return tips;

  if (proseWords.length < 4 && !hasLiteral) {
    tips.push('Very short. Say what you want changed, and where.');
  }
  if (EARLIER.test(prose)) {
    tips.push('This refers to an earlier conversation. The agent may not have it: say what you mean here.');
  }
  if (BROKEN.test(prose.replace(NOT_A_FAULT, ' ')) && !hasLiteral && !OBSERVED.test(prose)) {
    tips.push('This says something is wrong but not what happens. Add the error message, or what you see and what you expected.');
  }
  if (VAGUE_GOAL.test(prose) && proseWords.length < 12 && !hasLiteral) {
    tips.push('The goal is open-ended. Say what the result should do or look like.');
  }
  const clash = CONTRADICTIONS.find(([one, other]) => one.test(prose) && other.test(prose));
  if (clash) tips.push(clash[2]);
  tips.push(...writingTips(prose, hasLiteral));
  const vague = new Set((prose.match(VAGUE) ?? []).map((word) => word.toLowerCase().replace(/\.$/, '')));
  if (vague.size >= 2) {
    tips.push(`Vague words (${[...vague].slice(0, 4).join(', ')}): the agent will guess what they stand for.`);
  }
  if (hasRepeatedSentence(quoted.text)) {
    tips.push('The same sentence appears twice. Saying it once is enough.');
  }
  if ((prose.match(SHOUTED) ?? []).length >= 3 || /!{3,}/.test(prose)) {
    tips.push('Lots of capitals or exclamation marks for emphasis. Agents tend to over-apply a shouted rule: say it once, plainly, with the reason.');
  }
  if ((prose.match(JOINERS) ?? []).length >= 3) {
    tips.push('Several tasks in one prompt. An agent handles them more reliably one at a time, or as a numbered list.');
  }
  if (mostlyNegative(prose)) {
    tips.push('Mostly says what not to do. Agents follow "do this" more reliably than "do not do that": say what you want instead.');
  }
  const hedges = new Set((prose.match(HEDGES) ?? []).map((word) => word.toLowerCase()));
  if (hedges.size >= 2) {
    tips.push(`Unsure wording (${[...hedges].slice(0, 3).join(', ')}): the agent cannot tell whether this is wanted. Say it is, or leave it out.`);
  }

  if (proseWords.length >= 8 && !hasLiteral && tips.length === languageFree) {
    tips.push(/\b(?:grammar|proofread|writing|english|paragraph|essay|wording|sentence|prose)\b/i.test(prose)
      ? 'For an English review, include the passage and say who will read it.'
      : 'No file, function or error message is named. Naming one helps the agent find the right place.');
  }
  return tips.slice(0, MAX_TIPS);
}
