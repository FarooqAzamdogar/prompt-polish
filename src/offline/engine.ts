import { stripBlankLabels } from '../core/brief';
import type { Refinement } from '../core/policy';
import type { Mode, OutputFormat } from '../core/types';
import { tighten } from './concise';
import { fixMechanics, mapProse } from './mechanics';
import type { Speller } from './speller';
import { layoutDetailed, layoutImprove, type Layout } from './structure';

/**
 * The built-in rewriting engine. It uses no LLM and no network: a spelling
 * corrector, mechanical rules, and a sentence sorter. It takes the prompt
 * with its technical parts already replaced by placeholder tokens, and its
 * result goes through the same checks as a model's reply.
 *
 * What it does not do: understand the prompt. It will not repair a sentence
 * that makes no sense, split a long run-on, ask about an ambiguity, or notice
 * a wrong word that is spelled correctly.
 */

export interface OfflineResult {
  improvedPrompt: string;
  changes: string[];
}

/** Words that add length and no meaning. Hedges such as "maybe" and "I think" are kept on purpose. */
const FILLER =
  /\b(?:basically|actually|literally|honestly|obviously|kind of|sort of|kinda|sorta|you know|i mean|to be honest|tbh|so yeah|um+|uh+)\b,?[ \t]*/gi;
const GREETING = /^(?:hi|hey|hello|yo)(?:[ \t]+(?:there|guys|bro|team|claude|codex|copilot|cursor))?[,!.]*[ \t]+/i;

function removeFiller(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = mapProse(text, (prose, start) => {
    let result = prose.replace(FILLER, () => {
      removed++;
      return '';
    });
    if (start === 0) {
      result = result.replace(GREETING, () => {
        removed++;
        return '';
      });
    }
    return result;
  });
  // Removing a word at the start of a sentence leaves a lowercase letter behind.
  return { text: out.replace(/(^|[.!?][ \t]+|\n[ \t]*)(\p{Ll})(?=\p{L}*[ \t,])/gu, (_, lead: string, letter: string) => lead + letter.toUpperCase()), removed };
}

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
  const fixed = fixMechanics(filledIn, speller);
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
      changes.push(`Grouped your sentences under ${layout.parts.join(', ')}, without rewording them`);
    }
  }

  return { improvedPrompt: text, changes: changes.slice(0, 5) };
}
