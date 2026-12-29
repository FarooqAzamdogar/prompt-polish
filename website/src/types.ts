// Shapes shared by the site build (Node) and the browser scripts.
import type { preparePromptFile } from '../../src/core/library';

/** What produced a rewrite: the built-in engine (no AI) or an LLM provider. */
export type EngineId = 'builtin' | 'llm';

export interface Rewrite {
  /** Mode as the panel names it, for example "Fix only". */
  mode: string;
  after: string;
  /** "What changed", exactly as the engine or the model reported it. */
  changes: string[];
  /** "Review before sending" warnings the extension raised for this rewrite. */
  warnings: string[];
}

export interface DemoExample {
  id: string;
  title: string;
  /** BCP 47 language tag when the prompt is not English, otherwise null. */
  lang: string | null;
  before: string;
  results: Record<EngineId, Rewrite>;
}

export interface DemoData {
  /** Short engine names shown next to a result. */
  engines: Record<EngineId, string>;
  examples: DemoExample[];
}

// ---------------------------------------------------------------------------
// "Try it here": the built-in engine running in the visitor's browser.

export type TryMode = 'fix' | 'improve' | 'detailed';
export type TryFormat = 'plain' | 'markdown' | 'xml';

/** The prompt checklist, as the extension's panel shows it. */
export interface TryBrief {
  taskLabel: string;
  /** 0 to 100: the share of the checklist that is present. */
  score: number;
  items: Array<{ label: string; present: boolean }>;
}

export type TryOutcome =
  | { ok: true; improved: string; changes: string[]; warnings: string[]; label: string }
  /** `message` is the engine's own, written for the reader. */
  | { ok: false; message: string };

/**
 * What assets/engine.js puts on the window. It is the extension's own code:
 * the same checklist, tips and rewrite functions, bundled for a browser.
 */
export interface PlaygroundEngine {
  preparePromptFile: typeof preparePromptFile;
  review(text: string): TryBrief | null;
  tips(text: string): string[];
  /** Hands the engine its word list. Call once, before `improve`. */
  prepare(wordList: string): void;
  improve(text: string, mode: TryMode, format: TryFormat): Promise<TryOutcome>;
}
