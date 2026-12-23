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

const COMMON_ENGLISH = new Set(
  'the a an to is are was and or of in it i you we for on at be do if not no so my me this that with as but can'.split(' '),
);

const BROKEN =
  /\b(?:not working|doesn'?t work|does not work|isn'?t working|is broken|it'?s broken|broke|fails?|failing|crash(?:es|ing|ed)?|bug(?:gy)?|error|wrong|weird)\b/i;
const OBSERVED = /\b(?:shows?|says?|returns?|throws?|prints?|displays?|instead|expected|should|but|when i|after i|message|status|blank|empty|nothing happens)\b/i;
const EARLIER =
  /\b(?:like (?:before|last time|we discussed|i said)|as (?:before|discussed|i said|we discussed|mentioned)|same as (?:before|last time|yesterday)|the (?:previous|earlier|last) (?:chat|conversation|session)|you (?:already )?(?:know|remember)|remember (?:when|what))\b/i;
const VAGUE = /\b(?:something|somehow|stuff|whatever|and so on|etc\.?|things?)\b/gi;
const VAGUE_GOAL = /\b(?:make it (?:better|nice|nicer|good|work|pretty|clean)|improve (?:it|this|everything)|clean (?:it|this) up|fix (?:it|this|everything))\b/i;
/** Words typed in capitals for emphasis. Acronyms such as API or JSON are not on this list. */
const SHOUTED = /\b(?:IMPORTANT|CRITICAL|MUST|NEVER|ALWAYS|DO NOT|DON'T|NOT|ONLY|URGENT|ASAP|VERY|REALLY|EXACTLY|ANY|ALL|EVERY|NOW|STOP)\b/g;
const JOINERS = /\b(?:and also|also|and then|another thing|one more thing|plus|additionally|oh and|btw)\b/gi;

/** A template blank left as it was: {{file}}, <your name here>, [TODO], FILL_THIS_IN. */
const PLACEHOLDER = /\{\{[ \t]*[A-Za-z][\w .-]{0,39}[ \t]*\}\}|<(?:your|insert|add|enter|placeholder|todo|fill)[^<>\n]{0,40}>|\[(?:todo|tbd|insert[^\]\n]{0,30}|your [^\]\n]{1,30}|placeholder)\]|\bFILL[ _](?:THIS[ _])?IN\b|\bTODO:|\bTBD\b/i;

/** True when one sentence of at least four words is written twice. */
function hasRepeatedSentence(prose: string): boolean {
  const seen = new Set<string>();
  for (const sentence of prose.split(/[.!?\n]+/)) {
    const key = sentence.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (key.split(' ').length < 4) continue;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function words(text: string): string[] {
  return (text.match(/\p{L}[\p{L}\p{M}'’]*/gu) ?? []).map((word) => word.toLowerCase());
}

/** Up to three tips for the author. Empty for prompts that are not mostly English. */
export function checkPrompt(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > MAX_CHECKED_CHARS) return [];
  const all = words(trimmed);
  if (all.length === 0) return [];

  const protection = protect(trimmed);
  const prose = protection.text.replace(/\[\[PP_[a-z0-9]+_\d+\]\]/g, ' ');
  const proseWords = words(prose);
  const hasLiteral = protection.literals.size > 0;

  // A blank left in a template is a blank in any language, so this tip comes before the English check.
  const blank = PLACEHOLDER.exec(trimmed);
  const tips: string[] = blank ? [`"${blank[0].slice(0, 40)}" looks like a blank that was never filled in.`] : [];

  if (proseWords.length >= 6 && proseWords.filter((word) => COMMON_ENGLISH.has(word)).length / proseWords.length < 0.15) {
    return tips;
  }

  if (proseWords.length < 4 && !hasLiteral) {
    tips.push('Very short. Say what you want changed, and where.');
  }
  if (EARLIER.test(prose)) {
    tips.push('This refers to an earlier conversation. The agent may not have it: say what you mean here.');
  }
  if (BROKEN.test(prose) && !hasLiteral && !OBSERVED.test(prose)) {
    tips.push('This says something is wrong but not what happens. Add the error message, or what you see and what you expected.');
  }
  if (VAGUE_GOAL.test(prose) && proseWords.length < 12 && !hasLiteral) {
    tips.push('The goal is open-ended. Say what the result should do or look like.');
  }
  if (proseWords.length >= 8 && !hasLiteral && tips.length === (blank ? 1 : 0)) {
    tips.push('No file, function or error message is named. Naming one helps the agent find the right place.');
  }
  const vague = new Set((prose.match(VAGUE) ?? []).map((word) => word.toLowerCase().replace(/\.$/, '')));
  if (vague.size >= 2) {
    tips.push(`Vague words (${[...vague].slice(0, 4).join(', ')}): the agent will guess what they stand for.`);
  }
  if (hasRepeatedSentence(prose)) {
    tips.push('The same sentence appears twice. Saying it once is enough.');
  }
  if ((prose.match(SHOUTED) ?? []).length >= 3 || /!{3,}/.test(prose)) {
    tips.push('Lots of capitals or exclamation marks for emphasis. Agents tend to over-apply a shouted rule: say it once, plainly, with the reason.');
  }
  if ((prose.match(JOINERS) ?? []).length >= 3) {
    tips.push('Several tasks in one prompt. An agent handles them more reliably one at a time, or as a numbered list.');
  }

  return tips.slice(0, MAX_TIPS);
}
