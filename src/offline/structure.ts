import type { OutputFormat } from '../core/types';
import { TOKEN } from './mechanics';

/**
 * Sorts the sentences of a prompt into the parts an agent needs (what to do,
 * the situation, what to leave alone, what done looks like) and lays them out
 * under labels. Sentences are moved, never reworded, so nothing can be added
 * and nothing can be lost.
 *
 * The sorting is done with cue phrases, in the spirit of rule-based
 * rhetorical-role tagging. It reads no meaning: a sentence with no cue stays
 * where the surrounding text suggests, and a prompt it cannot split into
 * sentences is returned as it is.
 */

export type Role = 'request' | 'context' | 'constraint' | 'expected';

export interface Sentence {
  text: string;
  role: Role;
}

const IMPERATIVES =
  'fix add make create build write update change remove delete refactor implement rename move check find use show convert improve ' +
  'clean set test debug look help replace handle optimise optimize ensure support investigate explain review generate give tell run ' +
  'install configure migrate merge split extract verify validate put get call return send save load open close hide display render ' +
  'sort filter group format parse read store keep stop start try wrap upgrade downgrade bump revert redo undo rewrite simplify ' +
  'document log print disable enable allow block connect deploy list describe summarize summarise compare analyze analyse apply';

const IMPERATIVE_START = new RegExp(`^(?:(?:and|also|then|next|plus|so|now|first|second|finally|lastly)[, ]+)*(?:please[, ]+)?(?:${IMPERATIVES.split(' ').join('|')})\\b`, 'i');

const POLITE_REQUEST =
  /\b(?:i|we) (?:want|need|would like|wanna|'d like)\b|\bi'd like\b|\bplease\b|\b(?:can|could|would|will) you\b|\b(?:need|needs|have|has|want) to\b|\bwould be (?:nice|good|great|cool|better)\b|\blet'?s\b/i;

/**
 * A constraint is an instruction not to do something. "I can't log in" and "it never loads" also
 * contain a negation, but they describe the problem, so a negation only counts when it is said to
 * the reader: at the start, after a connector, or after "you".
 */
const NEGATIVE_ORDER =
  /(?:^|[,;:]\s*|\b(?:and|but|also|so|then|please|just|plus|you|to)\s+)(?:please\s+)?(?:don'?t|do not|never|avoid)\b|\byou (?:must not|mustn'?t|should not|shouldn'?t|can'?t|cannot|may not)\b|\b(?:must not|mustn'?t) (?:be|change|touch|break|remove|add|use|modify|edit|delete)\b/i;

const CONSTRAINT =
  /\b(?:without (?:changing|touching|breaking|adding|removing|using|modifying)|no need to|not (?:touch|change|modify|break|remove|add|use|edit|delete)|leave .{1,40}(?:alone|as (?:it )?is|untouched)|keep .{1,40}(?:the same|as (?:it )?is|unchanged|intact|working)|only (?:use|change|touch|edit|modify)|make sure (?:not|you don'?t|it doesn'?t|nothing)|must (?:stay|remain|not|never)|no (?:new|more|other|extra|additional) )\b|^no /i;

const EXPECTED =
  /\b(?:(?:it|this|that|they|the \w+(?: \w+)?) should\b|should (?:show|return|display|work|be|look|open|load|redirect|go|stay|appear|print|give|end|pass|still)\b|expected|expecting|so that\b|the result|at the end|when (?:it'?s |it is )?done|done when|success (?:is|means|looks))/i;

const CONTEXT =
  /\b(?:(?:i|we|it|they|he|she|users?|customers?|people|the \w+(?: \w+)?) (?:can'?t|cannot|never|do not|don'?t|doesn'?t|does not|won'?t|didn'?t)\b|currently|right now|at the moment|for now|so far|already|yesterday|earlier|before|used to|i (?:tried|have tried|was|am|noticed|think|guess|saw|see|get|got|keep|use|have)|i'm (?:getting|seeing|using|trying|working)|when(?:ever)? (?:i|we|you|the|a user|users?)|it (?:shows|says|gives|throws|returns|crashes|fails|keeps|just|only|still|does)|is (?:broken|failing|slow|wrong|not working)|(?:doesn'?t|does not|didn'?t|isn'?t|not) work|we (?:use|have|are using|were)|there (?:is|are|was|were)|the (?:app|page|site|code|project|api|server|build|test|tests|function|component) (?:is|uses|has|was|keeps|does)|error|issue is|problem is|because|since|fyi|for context|background)\b/i;

const CONNECTOR = /^(?:(?:and also|and then|and|also|then|next|plus|oh and|btw|additionally|finally|lastly)[,]?[ \t]+)+/i;

/** Decides what part of the prompt one sentence is. `seenRequest` is whether a request came before it. */
export function classify(sentence: string, seenRequest: boolean): Role {
  const text = sentence.replace(TOKEN, 'X').trim();
  if (NEGATIVE_ORDER.test(text) || CONSTRAINT.test(text)) return 'constraint';
  if (IMPERATIVE_START.test(text)) return 'request';
  if (EXPECTED.test(text) && !/\byou should\b/i.test(text)) return 'expected';
  if (POLITE_REQUEST.test(text)) return 'request';
  if (CONTEXT.test(text)) return 'context';
  if (/\?\s*$/.test(text)) return 'request';
  // With no cue, text before the first request sets the scene, and text after it adds to the request.
  return seenRequest ? 'request' : 'context';
}

const ABBREVIATION = /(?:\b[a-z]\.[a-z]\.|\betc\.|\bvs\.|\bapprox\.|\bno\.)$/i;
const ONLY_TOKENS = /^(?:\s*\[\[PP_[a-z0-9]+_\d+\]\]\s*)+$/;

const ORDINAL = /(?:^|[.!?]\s+|\n\s*)(?:first(?:ly)?|second(?:ly)?|third(?:ly)?|fourth|1st|2nd|3rd|(?:number|step|task) (?:one|two|three|\d))\b/gi;

/**
 * True when the author already ordered the prompt themselves: with headings
 * or lists, or by counting tasks off ("first ... second ... third"). Sorting
 * such a prompt by kind would break the order they chose.
 */
export function alreadyStructured(text: string): boolean {
  if ((text.match(/^[ \t]*(?:#{1,6}[ \t]|[-*•][ \t]|\d+[.)][ \t])/gm) ?? []).length >= 2) return true;
  // Sections wrapped in tags of their own, such as <context> ... </context>.
  if ((text.match(/^[ \t]*<[a-z][\w-]{0,30}>[ \t]*$/gim) ?? []).length >= 2) return true;
  return (text.match(ORDINAL) ?? []).length >= 2;
}

/** Splits prose into sentences. A line holding only code stays attached to the sentence above it. */
export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  for (const line of text.split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (ONLY_TOKENS.test(trimmed) && sentences.length > 0) {
      sentences[sentences.length - 1] += `\n${trimmed}`;
      continue;
    }
    let current = '';
    for (const piece of trimmed.split(/(?<=[.!?]["')\]]?)[ \t]+(?=[\p{Lu}[“"(])/u)) {
      current = current ? `${current} ${piece}` : piece;
      if (ABBREVIATION.test(current)) continue;
      sentences.push(current);
      current = '';
    }
    if (current) sentences.push(current);
  }
  return sentences;
}

export function tagSentences(text: string): Sentence[] {
  let seenRequest = false;
  return splitSentences(text).map((sentence) => {
    const role = classify(sentence, seenRequest);
    if (role === 'request') seenRequest = true;
    return { text: sentence, role };
  });
}

/** A sentence as a list item: without a leading "and also", and starting with a capital. */
function item(text: string): string {
  const bare = text.replace(CONNECTOR, '');
  return bare.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

function pick(sentences: readonly Sentence[], role: Role): string[] {
  return sentences.filter((sentence) => sentence.role === role).map((sentence) => sentence.text);
}

function section(label: string, lines: readonly string[], format: OutputFormat): string {
  const body = lines.join('\n');
  if (format === 'markdown') return `## ${label}\n${body}`;
  if (format === 'xml') {
    const tag = label.toLowerCase().replace(/\s+/g, '_');
    return `<${tag}>\n${body}\n</${tag}>`;
  }
  return `${label}:\n${body}`;
}

const POINTS_BACK = /\b(?:it|its|this|that|them|they|these|those|there|here)\b/i;

/** True when the goal sentence leans on an earlier sentence ("Fix it", "Make this faster"). */
function refersBack(goal: string, sentences: readonly Sentence[]): boolean {
  const first = sentences[0]?.text;
  return first !== goal && POINTS_BACK.test(goal.replace(TOKEN, 'X'));
}

export interface Layout {
  text: string;
  /** The labels that were used, for the change list. Empty when the text was left as it was. */
  parts: string[];
}

/**
 * Improve: the goal first, then the situation, the remaining requests, what to
 * leave alone and the expected result. Used only when there is enough to sort.
 */
export function layoutImprove(text: string, format: OutputFormat = 'plain'): Layout {
  const unchanged = { text, parts: [] };
  if (alreadyStructured(text)) return unchanged;
  const sentences = tagSentences(text);
  const requests = pick(sentences, 'request');
  const roles = new Set(sentences.map((sentence) => sentence.role));
  // Proportional: a short prompt, or one that is all of one kind, stays plain sentences.
  if (sentences.length < 3 || requests.length === 0 || roles.size < 2) return unchanged;

  const [goal, ...more] = requests;
  const context = pick(sentences, 'context');
  const constraints = pick(sentences, 'constraint');
  const expected = pick(sentences, 'expected');

  const blocks: string[] = [];
  const parts = ['goal'];
  const contextBlock = context.length > 0 ? section('Context', [context.map(item).join(' ')], format) : undefined;
  if (contextBlock && refersBack(goal, sentences)) {
    // "Make it faster" only makes sense after the sentence that says what "it" is.
    blocks.push(contextBlock, section('Goal', [item(goal)], format));
    parts.unshift('context');
  } else {
    // Plain text keeps the goal as an opening sentence; the tagged formats label every part.
    blocks.push(format === 'plain' ? item(goal) : section('Goal', [item(goal)], format));
    if (contextBlock) {
      blocks.push(contextBlock);
      parts.push('context');
    }
  }
  if (more.length > 0) {
    blocks.push(section('Requirements', more.map((line) => `- ${item(line)}`), format));
    parts.push('requirements');
  }
  if (constraints.length > 0) {
    blocks.push(section('Constraints', constraints.map((line) => `- ${item(line)}`), format));
    parts.push('constraints');
  }
  if (expected.length > 0) {
    blocks.push(section('Expected result', expected.map((line) => `- ${item(line)}`), format));
    parts.push('expected result');
  }
  return { text: blocks.join('\n\n'), parts };
}

/**
 * Detailed: a labelled brief with numbered steps. Acceptance criteria are
 * listed only when the author stated what the result should be; none are
 * made up.
 */
export function layoutDetailed(text: string, format: OutputFormat = 'plain'): Layout {
  const unchanged = { text, parts: [] };
  if (alreadyStructured(text)) return unchanged;
  const sentences = tagSentences(text);
  const requests = pick(sentences, 'request');
  if (sentences.length < 2 || requests.length === 0) return unchanged;

  const [goal, ...steps] = requests;
  const context = pick(sentences, 'context');
  const constraints = pick(sentences, 'constraint');
  const expected = pick(sentences, 'expected');

  const goalBlock = section('Goal', [item(goal)], format);
  const contextBlock = context.length > 0 ? section('Context', [context.map(item).join(' ')], format) : undefined;
  const blocks: string[] = [];
  const parts: string[] = [];
  if (contextBlock && refersBack(goal, sentences)) {
    blocks.push(contextBlock, goalBlock);
    parts.push('context', 'goal');
  } else {
    blocks.push(goalBlock);
    parts.push('goal');
    if (contextBlock) {
      blocks.push(contextBlock);
      parts.push('context');
    }
  }
  if (steps.length > 0) {
    blocks.push(section('Steps', steps.map((line, i) => `${i + 1}. ${item(line)}`), format));
    parts.push('steps');
  }
  if (constraints.length > 0) {
    blocks.push(section('Constraints', constraints.map((line) => `- ${item(line)}`), format));
    parts.push('constraints');
  }
  if (expected.length > 0) {
    blocks.push(section('Acceptance criteria', expected.map((line) => `- [ ] ${item(line)}`), format));
    parts.push('acceptance criteria');
  }
  return { text: blocks.join('\n\n'), parts };
}
