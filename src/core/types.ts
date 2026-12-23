/** The three rewrite modes offered in settings. */
export type Mode = 'fix' | 'improve' | 'detailed';

export const MODES: readonly Mode[] = ['fix', 'improve', 'detailed'];

export const MODE_LABELS: Record<Mode, string> = {
  fix: 'Fix only',
  improve: 'Improve',
  detailed: 'Detailed',
};

export function isMode(value: unknown): value is Mode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

/**
 * How the labelled parts of a structured prompt are written: "Goal:" lines,
 * Markdown headings, or XML-style tags. The words inside are the same in each.
 */
export type OutputFormat = 'plain' | 'markdown' | 'xml';

export const OUTPUT_FORMATS: readonly OutputFormat[] = ['plain', 'markdown', 'xml'];

export function isOutputFormat(value: unknown): value is OutputFormat {
  return typeof value === 'string' && (OUTPUT_FORMATS as readonly string[]).includes(value);
}

/** What a provider is asked to do. Contains no provider SDK types. */
export interface ProviderRequest {
  /** The rewriting policy. Trusted application text. */
  system: string;
  /** The encoded rough prompt. Untrusted data. */
  user: string;
  /** Called with each chunk of response text as it arrives. */
  onDelta: (text: string) => void;
  signal?: AbortSignal;
  /** The same request as plain values, for an engine that does not read the system prompt. */
  task?: { mode: Mode; refinement?: 'shorter' | 'detail' | 'plainer'; format?: OutputFormat };
}

/** How the provider's response ended. */
export type ProviderStatus = 'complete' | 'truncated' | 'refused';

/** Token counts as reported by the provider for one request. */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ProviderResponse {
  text: string;
  status: ProviderStatus;
  /** Absent when the provider does not report usage. */
  usage?: TokenUsage;
}

/**
 * The one interface every LLM backend implements: a single streaming rewrite
 * call. Failures are thrown as `PolishError`; nothing else leaks out.
 */
export interface Provider {
  readonly id: 'anthropic' | 'openai' | 'vscode-lm' | 'offline';
  /** Shown in the panel, for example "Anthropic · claude-opus-5-5". */
  readonly label: string;
  /** The model ID, when the provider knows it. Used to look up a price. */
  readonly model?: string;
  /** True for a model server on this machine: no key, no provider charge. */
  readonly local?: boolean;
  rewrite(request: ProviderRequest): Promise<ProviderResponse>;
}

/** One piece of a word-level diff between the original and the rewrite. */
export interface DiffSegment {
  kind: 'same' | 'add' | 'del';
  text: string;
}

/** An accepted rewrite: it passed the schema and the protected-literal checks. */
export interface RewriteOutcome {
  improvedPrompt: string;
  /** The model's own description of what it changed. */
  changes: string[];
  /** Local fidelity flags for the user to review. Never blocks the result. */
  warnings: string[];
  providerLabel: string;
  /** Tokens the provider reported for this rewrite, if it reported any. */
  usage?: TokenUsage;
  /** Whether the rewrite ran on a model server on this machine. */
  local: boolean;
  /** The provider and model, for looking up a price. */
  providerId: Provider['id'];
  model?: string;
  mode: Mode;
  policyVersion: string;
  /** The adjustment the author asked for, when this rewrite was a refinement. */
  refinement?: 'shorter' | 'detail' | 'plainer';
  /** The layout format that was asked for. */
  format: OutputFormat;
  /** Whether the author's standing instructions were part of the request. */
  usedInstructions: boolean;
  /** The file name and language that were sent along, if any. */
  context?: { fileName: string; language: string };
}
