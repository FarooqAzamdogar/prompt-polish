/**
 * A local check for text that looks like a credential, run before a prompt is
 * sent to a provider. It works on this computer only: nothing is sent or
 * stored, and the full value is never shown or logged.
 *
 * It is a pattern match, not a guarantee. It can miss a secret in a format it
 * does not know, and it can flag a harmless string that looks like one.
 */

export interface SecretFinding {
  /** What the text looks like, for example "GitHub token". */
  kind: string;
  /** The first few characters, enough to find it in the prompt without revealing it. */
  hint: string;
  start: number;
  end: number;
}

export const REDACTED = '[REDACTED]';

interface Rule {
  kind: string;
  pattern: RegExp;
  /** Which capture group holds the secret. The whole match when absent. */
  group?: number;
}

const RULES: readonly Rule[] = [
  { kind: 'Private key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { kind: 'Anthropic API key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { kind: 'OpenAI-style API key', pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g },
  { kind: 'GitHub token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g },
  { kind: 'AWS access key ID', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: 'Slack token', pattern: /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g },
  { kind: 'Google API key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { kind: 'Stripe key', pattern: /\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}/g },
  { kind: 'npm token', pattern: /\bnpm_[A-Za-z0-9]{30,}/g },
  { kind: 'JSON Web Token', pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  { kind: 'Bearer token', pattern: /\bBearer[ \t]+([A-Za-z0-9._~+/-]{20,}=*)/gi, group: 1 },
  { kind: 'Basic auth credentials', pattern: /\bBasic[ \t]+([A-Za-z0-9+/]{16,}={0,2})/gi, group: 1 },
  { kind: 'Password in a URL', pattern: /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@]{1,200}:([^\s@/]{3,200})@/gi, group: 1 },
  {
    kind: 'Password or secret value',
    pattern:
      /(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)\w{0,40}["']?[ \t]{0,10}[:=][ \t]{0,10}["']?([^\s"',;]{8,})/gi,
    group: 1,
  },
];

/** Values that stand in for a secret: placeholders, variable references and masked text. */
function isPlaceholder(value: string): boolean {
  if (/^[<[{($%]/.test(value)) return true; // <your-key>, ${VAR}, $VAR, %VAR%, {{var}}
  if (/^(?:process\.env|os\.environ|env\.|import\.meta|secrets\.|vault\.|config\.)/i.test(value)) return true;
  if (/^(?:your|my|the|some|example|sample|dummy|fake|test|changeme|placeholder|redacted|null|none|undefined|true|false)/i.test(value)) {
    return true;
  }
  if (/^(.)\1+$/.test(value)) return true; // ******** or xxxxxxxx
  if (/^[x*.•-]+$/i.test(value)) return true;
  // A plain lowercase word or identifier is prose or a variable name, not a generated secret.
  if (/^[a-z_]+$/i.test(value)) return true;
  if (/^\w+\(/.test(value)) return true; // a function call such as getToken()
  return false;
}

/** Finds text that looks like a credential. Results are in order and never overlap. */
export function findSecrets(text: string): SecretFinding[] {
  const found: SecretFinding[] = [];
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    for (const match of text.matchAll(rule.pattern)) {
      const value = rule.group === undefined ? match[0] : match[rule.group];
      if (!value) continue;
      if (rule.group !== undefined && isPlaceholder(value)) continue;
      const start = match.index + match[0].lastIndexOf(value);
      const end = start + value.length;
      if (found.some((other) => start < other.end && end > other.start)) continue;
      found.push({ kind: rule.kind, hint: `${value.replace(/\s+/g, ' ').slice(0, 4)}…`, start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** One line per finding for the panel, for example "GitHub token (starts with ghp_…)". */
export function describeSecrets(findings: readonly SecretFinding[]): string[] {
  return findings.slice(0, 8).map((finding) => `${finding.kind} (starts with ${finding.hint})`);
}

/** Replaces every finding with a fixed marker. The rest of the text is untouched. */
export function redactSecrets(text: string): string {
  let result = text;
  for (const finding of findSecrets(text).reverse()) {
    result = result.slice(0, finding.start) + REDACTED + result.slice(finding.end);
  }
  return result;
}
