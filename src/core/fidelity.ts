import { stripBlankLabels } from './brief';
import { addedClauses, droppedWords } from './coverage';
import { protect, type Protection } from './protect';
import type { Mode, OutputFormat } from './types';

/**
 * Local checks that flag a rewrite which may have changed the meaning. They
 * are heuristics for the user to review, not proof either way: a clean result
 * here does not guarantee the meaning survived.
 */

const NEGATIONS =
  /\b(?:not|no|never|none|nothing|without|neither|nor|cannot|don['’]?t|doesn['’]?t|didn['’]?t|won['’]?t|wouldn['’]?t|shouldn['’]?t|couldn['’]?t|can['’]?t|isn['’]?t|aren['’]?t|wasn['’]?t|weren['’]?t|mustn['’]?t|hasn['’]?t|haven['’]?t|hadn['’]?t|needn['’]?t|nahi|nahin|mat)\b/gi;

type Script = 'Latin' | 'Arabic' | 'Cyrillic' | 'Devanagari' | 'Han' | 'Hiragana' | 'Katakana' | 'Hangul' | 'Hebrew' | 'Greek' | 'Thai';

const SCRIPTS: Script[] = ['Latin', 'Arabic', 'Cyrillic', 'Devanagari', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Hebrew', 'Greek', 'Thai'];

function dominantScript(text: string): Script | undefined {
  let best: Script | undefined;
  let bestCount = 0;
  for (const script of SCRIPTS) {
    const count = (text.match(new RegExp(`\\p{Script=${script}}`, 'gu')) ?? []).length;
    if (count > bestCount) {
      best = script;
      bestCount = count;
    }
  }
  return best;
}

/** CJK scripts are routinely mixed, so treat them as one family. */
function scriptFamily(script: Script | undefined): string | undefined {
  return script === 'Han' || script === 'Hiragana' || script === 'Katakana' ? 'CJK' : script;
}

function stripTokens(text: string, nonce: string): string {
  return text.replace(new RegExp(`\\[\\[PP_${nonce}_\\d+\\]\\]`, 'g'), ' ');
}

/** Standalone numbers, ignoring list markers such as "1." at the start of a line. */
function numbers(text: string): string[] {
  const withoutListMarkers = text.replace(/^[ \t]*\d+[.)](?=\s)/gm, ' ');
  const found = withoutListMarkers.match(/(?<![\w.])\d+(?:[.,]\d+)*(?![\w])/g) ?? [];
  // "20,000" and "20000" are the same number: drop thousands separators before comparing.
  return found.map((n) => (/^\d{1,3}(?:,\d{3})+$/.test(n) ? n.replace(/,/g, '') : n));
}

function preview(literal: string): string {
  const oneLine = literal.replace(/\s+/g, ' ').trim();
  return oneLine.length > 80 ? `${oneLine.slice(0, 77)}...` : oneLine;
}

export interface FidelityInput {
  original: string;
  /** The model's output before tokens were restored. */
  protectedOutput: string;
  /** The output after tokens were restored. */
  restoredOutput: string;
  protection: Protection;
  mode: Mode;
  /** Technical text the application supplied itself, which the rewrite may therefore mention. */
  allowed?: readonly string[];
  /** The layout that was asked for. With "xml", section tags on their own line are layout, not content. */
  format?: OutputFormat;
}

/** A line holding only an opening or closing section tag, such as <context> or </context>. */
const TAG_LINE = /^[ \t]*<\/?[a-z][a-z0-9_-]{0,40}>[ \t]*$/gim;

export function checkFidelity(input: FidelityInput): string[] {
  const { original, protectedOutput, restoredOutput, protection, mode } = input;
  const allowed = input.allowed ?? [];
  const warnings: string[] = [];
  // A checklist line that was never filled in ("Expected result:") says nothing, so leaving it out is not a loss.
  // Section tags the author wrote themselves are layout on both sides, not words that went missing.
  const untagged = input.format === 'xml' ? stripBlankLabels(protection.text).replace(TAG_LINE, '') : stripBlankLabels(protection.text);
  const proseBefore = stripTokens(untagged, protection.nonce);
  const proseAfter = stripTokens(input.format === 'xml' ? protectedOutput.replace(TAG_LINE, '') : protectedOutput, protection.nonce);

  // Technical-looking text the model wrote itself, which was not in the original.
  const introduced = new Set<string>();
  for (const literal of protect(proseAfter).literals.values()) {
    const bare = literal.replace(/^`|`$/g, '').replace(/^"|"$/g, '');
    if (bare.trim() && !original.includes(bare) && !allowed.includes(bare)) introduced.add(preview(bare));
  }
  for (const literal of [...introduced].slice(0, 5)) {
    warnings.push(`New technical text that was not in your prompt: ${literal}`);
  }

  const before = numbers(proseBefore);
  const after = numbers(proseAfter);
  const missing = [...new Set(before.filter((n) => !after.includes(n)))];
  const added = [...new Set(after.filter((n) => !before.includes(n)))];
  if (missing.length > 0) {
    warnings.push(`Number${missing.length > 1 ? 's' : ''} from your prompt missing in the rewrite: ${missing.slice(0, 5).join(', ')}`);
  }
  if (added.length > 0) {
    warnings.push(`Number${added.length > 1 ? 's' : ''} in the rewrite that you did not write: ${added.slice(0, 5).join(', ')}`);
  }

  const negationsBefore = (proseBefore.match(NEGATIONS) ?? []).length;
  const negationsAfter = (proseAfter.match(NEGATIONS) ?? []).length;
  if (negationsAfter < negationsBefore) {
    warnings.push('A "not", "never" or "don\'t" from your prompt may have been dropped. Check that nothing was reversed.');
  }

  const scriptBefore = scriptFamily(dominantScript(proseBefore));
  const scriptAfter = scriptFamily(dominantScript(proseAfter));
  if (scriptBefore && scriptAfter && scriptBefore !== scriptAfter) {
    warnings.push(`The rewrite is mostly in ${scriptAfter} script but your prompt was in ${scriptBefore}. It may have been translated.`);
  }

  const dropped = droppedWords(proseBefore, proseAfter);
  if (dropped.length >= 2) {
    warnings.push(`Words from your prompt with no match in the rewrite: ${dropped.slice(0, 6).join(', ')}. Check that nothing was left out.`);
  }
  for (const clause of addedClauses(proseBefore, proseAfter).slice(0, 3)) {
    warnings.push(`The rewrite may say something you did not: "${clause}"`);
  }

  if (mode !== 'detailed' && restoredOutput.length > original.length * 4 + 300) {
    warnings.push('The rewrite is much longer than your prompt. Check that nothing was added.');
  }

  return warnings;
}
