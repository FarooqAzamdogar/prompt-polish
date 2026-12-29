import { stripBlankLabels } from '../core/brief';
import type { Refinement } from '../core/policy';
import { mapProse, shieldQuotations } from '../core/prose';
import type { Mode, OutputFormat } from '../core/types';
import { shieldCodeLines } from './codeLines';
import { tighten } from './concise';
import { fixMechanics } from './mechanics';
import type { Speller } from './speller';
import { layoutDetailed, layoutImprove, type Layout } from './structure';

/**
 * The built-in rewriting engine. It uses no LLM and no network: a spelling
 * corrector, mechanical rules, and a sentence sorter. It takes the prompt
 * with its technical parts already replaced by placeholder tokens, and its
 * result goes through the same checks as a model's reply.
 *
 * What it does not do: understand the prompt. It will not repair a sentence
 * that makes no sense, resolve an ambiguity, or infer a missing requirement.
 */

export interface OfflineResult {
  improvedPrompt: string;
  changes: string[];
}

/** Words that add length and no meaning wherever they stand. Hedges such as "maybe" and "I think" are kept on purpose. */
const FILLER = /\b(?:basically|actually|literally|honestly|obviously|kinda|sorta|to be honest|tbh|so yeah|um+|uh+)\b,?[ \t]*/gi;
/** "kind of" and "sort of" are filler after these words ("it kind of works") and content elsewhere ("the sort of the table"). */
const SOFTENER = /\b(it|is|was|are|were|i|we|that|this|just|really|it's|that's|feels?|seems?|looks?)([ \t]+)(?:kind|sort) of[ \t]+/gi;
/** "you know" and "I mean" are filler only when set off by commas: "do you know why" is a question. */
const ASIDE = /(^|[,.;!?][ \t]*)(?:you know|i mean)[ \t]*,[ \t]*|,[ \t]*(?:you know|i mean)(?=[ \t]*(?:[.!?]|$))/gim;
/**
 * A greeting is dropped when punctuation ends it ("hey, ...") or when it names an assistant and a
 * request follows. "hey cursor position jumps" and "hello world example" are not greetings.
 */
const GREETING =
  /^(?:hi|hey|hello|yo)(?:[ \t]+(?:there|guys|bro|team|claude|codex|copilot|cursor))?(?:[,!.]+[ \t]+|[ \t]+(?=(?:please|pls|can|could|would|i|we|fix|add|make|help|check|write|create|update|explain|review)\b))/i;

/** Marks the start of a sentence whose first word was removed, so the next word can take its capital. */
const GAP = '\u0001';
const SENTENCE_START = /(?:^|[.!?][ \t]+|\n[ \t]*)$/;

function removeFiller(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = mapProse(text, (prose, start) => {
    const drop = (whole: string, offset: number, source: string, keep = ''): string => {
      removed++;
      const atStart = (start === 0 || offset > 0) && SENTENCE_START.test(source.slice(0, offset));
      return keep + (atStart && whole.length > 0 ? GAP : '');
    };
    let result = prose.replace(FILLER, (whole: string, offset: number, source: string) => drop(whole, offset, source));
    result = result.replace(SOFTENER, (_whole: string, lead: string, gap: string) => {
      removed++;
      return lead + gap;
    });
    result = result.replace(ASIDE, (whole: string, lead: string | undefined, offset: number, source: string) =>
      lead === undefined ? drop('', offset, source) : drop(whole, offset + lead.length, source, lead),
    );
    if (start === 0) result = result.replace(GREETING, (whole: string, offset: number, source: string) => drop(whole, offset, source));
    return result;
  });
  // Only a sentence that lost its first word gets a new capital; nothing else is touched.
  const capitalised = out.replace(new RegExp(`${GAP}+(\\p{Ll})(?=(\\p{L}*))`, 'gu'), (_whole, letter: string, rest: string) =>
    KEEPS_LOWERCASE.has(letter + rest) ? letter : letter.toUpperCase(),
  );
  return { text: capitalised.replaceAll(GAP, ''), removed };
}

/** Tool names that are written in lowercase even at the start of a sentence. */
const KEEPS_LOWERCASE = new Set(
  'npm npx pnpm yarn git docker kubectl pip pip3 curl wget cd ls node deno bun eslint vite webpack esbuild sudo ssh python python3 pytest cargo bash zsh grep sed awk'.split(' '),
);

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Rewrites one prompt. `protectedText` is the prompt with placeholder tokens
 * in place of code, paths and other literal text; tokens come back untouched.
 */
export function polishOffline(
  protectedText: string,
  mode: Mode,
  speller: Speller,
  refinement?: Refinement,
  format: OutputFormat = 'plain',
): OfflineResult {
  const changes: string[] = [];
  // Checklist lines the author added and never filled in carry no content.
  const filledIn = stripBlankLabels(protectedText);
  if (filledIn !== protectedText) changes.push('Left out the checklist lines you did not fill in');
  // Lines of code typed without backticks are set aside whole, and put back untouched at the end.
  const shield = shieldCodeLines(filledIn);
  const quoted = shieldQuotations(shield.text);
  const fixed = fixMechanics(quoted.text, speller);
  let text = fixed.text;

  if (fixed.spelling.length > 0) {
    const unique = [...new Map(fixed.spelling.map(([typed, corrected]) => [`${typed.toLowerCase()}→${corrected.toLowerCase()}`, `${typed} → ${corrected}`])).values()];
    const shown = unique.slice(0, 6).join(', ');
    changes.push(`Corrected ${plural(fixed.spelling.length, 'spelling')}: ${shown}${unique.length > 6 ? ', …' : ''}`);
  }
  if (fixed.grammar.length > 0) {
    const unique = [...new Set(fixed.grammar.map(([typed, corrected]) => `${typed} → ${corrected}`))];
    changes.push(`Fixed ${plural(fixed.grammar.length, 'wrong word')}: ${unique.slice(0, 4).join(', ')}${unique.length > 4 ? ', …' : ''}`);
  }
  if (fixed.expanded > 0) {
    changes.push(fixed.expanded === 1 ? 'Wrote out 1 contraction or shorthand word' : `Wrote out ${fixed.expanded} contractions and shorthand words`);
  }
  if (fixed.capitalised + fixed.punctuation > 0) changes.push('Fixed capital letters, spacing and end punctuation');
  if (!fixed.english) changes.push('Left the wording as typed: the built-in engine only corrects English');

  if (refinement === 'shorter' && fixed.english) {
    const trimmed = removeFiller(text);
    if (trimmed.removed > 0) {
      text = trimmed.text;
      changes.push(`Removed ${plural(trimmed.removed, 'filler word')}`);
    }
    const tight = tighten(text);
    if (tight.replaced > 0) {
      text = tight.text;
      changes.push(`Shortened ${plural(tight.replaced, 'wordy phrase')}`);
    }
  }

  // Labels are English, so only English prompts are laid out under them.
  if (mode !== 'fix' && fixed.english) {
    const layout: Layout = mode === 'detailed' || refinement === 'detail' ? layoutDetailed(text, format) : layoutImprove(text, format);
    if (layout.parts.length > 0) {
      text = layout.text;
      changes.push(layout.parts.length === 1 && layout.parts[0] === 'steps'
        ? 'Numbered the actions in the order you gave them'
        : `Grouped your sentences under ${layout.parts.join(', ')}, without rewording them`);
    }
  }

  if (shield.lines > 0) changes.push(shield.lines === 1 ? 'Left 1 line that looks like code exactly as typed' : `Left ${shield.lines} lines that look like code exactly as typed`);
  return { improvedPrompt: shield.restore(quoted.restore(text)), changes: changes.slice(0, 6) };
}
