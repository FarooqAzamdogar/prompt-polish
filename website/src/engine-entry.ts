// The built-in engine, bundled for the browser as assets/engine.js. This is
// the extension's own code from src/, called the way the extension calls it:
// the same provider, the same rewrite function, the same checklist and tips.
// It makes no request and keeps nothing: text goes in, text comes out.
//
// The "Try it here" box loads this file, and the word list beside it, only
// when a visitor first uses the box.
import { reviewPrompt } from '../../src/core/brief';
import { PolishError } from '../../src/core/errors';
import { preparePromptFile } from '../../src/core/library';
import { checkPrompt } from '../../src/core/promptCheck';
import { rewritePrompt } from '../../src/core/rewrite';
import { OfflineProvider, parseWordList } from '../../src/providers/offline';
import type { PlaygroundEngine } from './types';

/** Built once, on the first rewrite, from the word list; kept for every rewrite after it. */
let provider: OfflineProvider | null = null;

const engine: PlaygroundEngine = {
  preparePromptFile,
  review(text) {
    const brief = reviewPrompt(text);
    return brief ? { taskLabel: brief.taskLabel, score: brief.score, items: brief.items } : null;
  },

  tips(text) {
    return checkPrompt(text);
  },

  prepare(wordList) {
    if (provider) return;
    const words = parseWordList(wordList);
    provider = new OfflineProvider(() => words);
  },

  async improve(text, mode, format) {
    if (!provider) return { ok: false, message: 'The word list has not loaded yet. Your text is unchanged.' };
    try {
      const outcome = await rewritePrompt({ text, mode, provider, format });
      return { ok: true, improved: outcome.improvedPrompt, changes: outcome.changes, warnings: outcome.warnings, label: outcome.providerLabel };
    } catch (error) {
      if (error instanceof PolishError) return { ok: false, message: error.message };
      const detail = error instanceof Error ? error.message : String(error);
      return { ok: false, message: `The engine could not run in this browser: ${detail} Your text is unchanged.` };
    }
  },
};

window.PromptPolishEngine = engine;
