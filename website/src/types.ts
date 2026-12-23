// Shapes shared by the site build (Node) and the browser scripts.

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
