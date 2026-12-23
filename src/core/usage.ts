import type { Provider, TokenUsage } from './types';

/** US dollars per million tokens. */
export interface Price {
  inputPerMillion: number;
  outputPerMillion: number;
}

/**
 * List prices for the Anthropic models this extension suggests, in US dollars
 * per million tokens, as published on 3 November 2026. Prices change; the
 * panel labels every figure derived from them as an estimate. Other providers
 * and models have no built-in price: set promptPolish.pricing to get one.
 */
export const PRICES_AS_OF = '2026-11-03';
const ANTHROPIC_PRICES: Record<string, Price> = {
  'claude-fable-5-2': { inputPerMillion: 8, outputPerMillion: 40 },
  'claude-opus-5-5': { inputPerMillion: 4, outputPerMillion: 20 },
  'claude-opus-5': { inputPerMillion: 5, outputPerMillion: 25 },
  'claude-sonnet-5-5': { inputPerMillion: 2, outputPerMillion: 10 },
  'claude-sonnet-5': { inputPerMillion: 2, outputPerMillion: 10 },
  'claude-haiku-5-5': { inputPerMillion: 0.1, outputPerMillion: 0.5 },
};

function validPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** A price the user set in settings. Both numbers must be given, and not both zero. */
export function customPrice(input: unknown, output: unknown): Price | undefined {
  if (!validPrice(input) || !validPrice(output) || (input === 0 && output === 0)) return undefined;
  return { inputPerMillion: input, outputPerMillion: output };
}

/** The price to use for a provider: the user's own if set, otherwise a built-in one if known. */
export function priceFor(provider: Pick<Provider, 'id' | 'model' | 'local'>, custom?: Price): Price | undefined {
  if (provider.local) return undefined;
  if (custom) return custom;
  if (provider.id === 'anthropic' && provider.model) return ANTHROPIC_PRICES[provider.model];
  return undefined;
}

export function estimateCost(usage: TokenUsage, price: Price): number {
  return (usage.inputTokens * price.inputPerMillion + usage.outputTokens * price.outputPerMillion) / 1_000_000;
}

function formatDollars(amount: number): string {
  if (amount === 0) return '$0';
  if (amount < 0.001) return 'under $0.001';
  return `$${amount < 0.1 ? amount.toFixed(3) : amount.toFixed(2)}`;
}

const count = (n: number) => n.toLocaleString('en-US');

/**
 * One line for the panel, for example
 * "1,204 tokens in, 310 out · about $0.011". Empty when the provider
 * reported no usage.
 */
export function describeUsage(usage: TokenUsage | undefined, price: Price | undefined, local = false): string {
  if (!usage) return '';
  const tokens = `${count(usage.inputTokens)} tokens in, ${count(usage.outputTokens)} out`;
  if (local) return `${tokens} · local model, no provider charge`;
  if (!price) return tokens;
  return `${tokens} · about ${formatDollars(estimateCost(usage, price))}`;
}
