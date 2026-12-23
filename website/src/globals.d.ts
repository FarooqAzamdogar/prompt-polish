import type { DemoData } from './types';

declare global {
  /** Saved evaluation results, inlined by website/build.ts when it bundles the browser scripts. */
  const __DEMO_DATA__: DemoData;
}
