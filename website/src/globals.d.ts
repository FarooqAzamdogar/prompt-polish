import type { DemoData, PlaygroundEngine } from './types';

declare global {
  /** Saved evaluation results, inlined by website/build.ts when it bundles the browser scripts. */
  const __DEMO_DATA__: DemoData;

  interface Window {
    /** Set by assets/engine.js, which the "Try it here" box loads on first use. */
    PromptPolishEngine?: PlaygroundEngine;
    /** Set by assets/words.js: the engine's word list, one word per line, most common first. */
    PromptPolishWords?: string;
  }
}
