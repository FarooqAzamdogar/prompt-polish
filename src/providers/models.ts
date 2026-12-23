import type { Mode } from '../core/types';

/**
 * The model to use for one mode. `byMode` is the user's optional setting that
 * names a different model per mode, for example a cheaper one for Fix only.
 * Anything missing or malformed falls back to the provider's main model.
 */
export function modelForMode(base: string, byMode: unknown, mode: Mode): string {
  if (byMode && typeof byMode === 'object' && !Array.isArray(byMode)) {
    const chosen: unknown = Object.hasOwn(byMode, mode) ? (byMode as Record<string, unknown>)[mode] : undefined;
    // A model ID is one short line of ordinary characters.
    if (typeof chosen === 'string' && chosen.trim() && chosen.length <= 200 && /^[\w.:/@ -]+$/.test(chosen)) return chosen.trim();
  }
  return base;
}
