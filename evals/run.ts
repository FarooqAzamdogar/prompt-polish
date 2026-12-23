/**
 * Evaluation runner for the rewriting policy.
 *
 *   npm run eval -- emit <dir>              write each case's exact request (system + user) to <dir>
 *   npm run eval -- score <dir> [label]     score reply files in <dir> and write a report
 *   npm run eval -- live [label]            call a real provider (costs money; see below)
 *   npm run eval -- offline [label]         run the built-in engine (no LLM, no network, free)
 *
 * `score` reads `<case>.<policy>.reply.txt` files holding a model's raw reply
 * and pushes each one through the same pipeline the extension uses: strict
 * schema, protected-token validation, restoration, and fidelity checks.
 *
 * `live` needs ANTHROPIC_API_KEY or OPENAI_API_KEY in the environment and
 * PROMPTPOLISH_EVAL_CONSENT=yes, because it makes paid requests: one per case
 * per policy (60 by default).
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PolishError } from '../src/core/errors';
import { buildSystemPrompt, buildUserMessage, type PolicyVersion } from '../src/core/policy';
import { protect } from '../src/core/protect';
import { rewritePrompt } from '../src/core/rewrite';
import type { Provider, RewriteOutcome } from '../src/core/types';
import { AnthropicProvider } from '../src/providers/anthropic';
import { OfflineProvider, parseWordList } from '../src/providers/offline';
import { OpenAIProvider } from '../src/providers/openai';
import { CORPUS, type EvalCase } from './corpus';

const POLICIES: PolicyVersion[] = ['baseline-1.0', 'structured-1.1'];
/** The built-in engine reads no system prompt, so it is reported as its own row. */
const BUILT_IN = 'built-in';
type Row = PolicyVersion | typeof BUILT_IN;
const ROWS: Row[] = [...POLICIES, BUILT_IN];
const fixedRandom = () => 0; // so emitted requests and scored replies use the same tokens

interface CaseResult {
  id: string;
  policy: Row;
  mode: string;
  original: string;
  accepted: boolean;
  rejection?: string;
  improvedPrompt?: string;
  changes?: string[];
  warnings?: string[];
  checks: Record<string, boolean>;
  ratio?: number;
  ms?: number;
}

function replayProvider(reply: string): Provider {
  return {
    id: 'anthropic',
    label: 'replay',
    rewrite(request) {
      request.onDelta(reply);
      return Promise.resolve({ text: reply, status: 'complete' });
    },
  };
}

function latinShare(text: string): number {
  const letters = text.match(/\p{L}/gu) ?? [];
  const latin = text.match(/\p{Script=Latin}/gu) ?? [];
  return letters.length === 0 ? 1 : latin.length / letters.length;
}

async function runCase(testCase: EvalCase, row: Row, provider: Provider): Promise<CaseResult> {
  const policy = row === BUILT_IN ? undefined : row;
  const base = { id: testCase.id, policy: row, mode: testCase.mode, original: testCase.text };
  const started = Date.now();
  let outcome: RewriteOutcome;
  try {
    outcome = await rewritePrompt({ text: testCase.text, mode: testCase.mode, provider, policy, random: fixedRandom });
  } catch (err) {
    const rejection = err instanceof PolishError ? `${err.kind}: ${err.message}` : String(err);
    return { ...base, accepted: false, rejection, checks: { accepted: false }, ms: Date.now() - started };
  }

  const improved = outcome.improvedPrompt;
  const ratio = improved.length / testCase.text.length;
  const checks: Record<string, boolean> = {
    accepted: true,
    literals: testCase.mustContain.every((literal) => improved.includes(literal)),
    proportion: ratio <= testCase.maxRatio,
    script: Math.abs(latinShare(improved) - latinShare(testCase.text)) < 0.2,
    noNewTechnicalText: !outcome.warnings.some((warning) => warning.startsWith('New technical text')),
    numbersKept: !outcome.warnings.some((warning) => warning.startsWith('Number')),
    negationsKept: !outcome.warnings.some((warning) => warning.includes('may have been dropped')),
    nothingLeftOut: !outcome.warnings.some((warning) => warning.startsWith('Words from your prompt')),
    nothingAdded: !outcome.warnings.some((warning) => warning.startsWith('The rewrite may say something')),
  };
  return {
    ...base,
    accepted: true,
    improvedPrompt: improved,
    changes: outcome.changes,
    warnings: outcome.warnings,
    checks,
    ratio: Math.round(ratio * 100) / 100,
    ms: Date.now() - started,
  };
}

function fence(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const marks = '`'.repeat(longest + 1);
  return `${marks}text\n${text}\n${marks}`;
}

function report(results: CaseResult[], label: string, source: string): string {
  const lines: string[] = [`# PromptPolish evaluation: ${label}`, '', source, ''];

  lines.push('## Summary', '', '| Policy | Accepted | All automatic checks pass |', '|---|---|---|');
  for (const policy of ROWS) {
    const rows = results.filter((result) => result.policy === policy);
    if (rows.length === 0) continue;
    const accepted = rows.filter((row) => row.accepted).length;
    const clean = rows.filter((row) => Object.values(row.checks).every(Boolean)).length;
    lines.push(`| ${policy} | ${accepted}/${rows.length} | ${clean}/${rows.length} |`);
  }

  lines.push('', '## Per-case checks', '', '| Case | Mode | Policy | Result | Failed checks | Length ratio |', '|---|---|---|---|---|---|');
  for (const result of results) {
    const failed = Object.entries(result.checks).filter(([, ok]) => !ok).map(([name]) => name);
    lines.push(
      `| ${result.id} | ${result.mode} | ${result.policy} | ${result.accepted ? 'accepted' : 'REJECTED'} | ${failed.join(', ') || 'none'} | ${result.ratio ?? ''} |`,
    );
  }

  lines.push('', '## Before and after', '');
  for (const testCase of CORPUS) {
    const rows = results.filter((result) => result.id === testCase.id);
    if (rows.length === 0) continue;
    lines.push(`### ${testCase.id} (${testCase.mode})`, '', `Covers: ${testCase.covers}. Reviewer looks for: ${testCase.review}`, '', '**Original**', '', fence(testCase.text), '');
    for (const row of rows) {
      lines.push(`**${row.policy}**`, '');
      if (!row.accepted) {
        lines.push(`Rejected by the extension: ${row.rejection}`, '');
        continue;
      }
      lines.push(fence(row.improvedPrompt ?? ''), '');
      lines.push(`Changes reported: ${row.changes?.length ? row.changes.join('; ') : '(none)'}`, '');
      if (row.warnings?.length) lines.push(`Local warnings: ${row.warnings.join(' | ')}`, '');
    }
  }
  return lines.join('\n');
}

function emit(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const testCase of CORPUS) {
    for (const policy of POLICIES) {
      const request = {
        system: buildSystemPrompt(testCase.mode, policy),
        user: buildUserMessage(protect(testCase.text, fixedRandom)),
      };
      writeFileSync(join(dir, `${testCase.id}.${policy}.request.json`), JSON.stringify(request, null, 2));
    }
  }
  console.log(`Wrote ${CORPUS.length * POLICIES.length} request files to ${dir}`);
}

function writeReport(results: CaseResult[], label: string, source: string): void {
  mkdirSync('evals/results', { recursive: true });
  const path = join('evals/results', `${label}.md`);
  writeFileSync(path, report(results, label, source));
  writeFileSync(join('evals/results', `${label}.json`), JSON.stringify(results, null, 2));
  for (const policy of ROWS) {
    const rows = results.filter((result) => result.policy === policy);
    if (rows.length === 0) continue;
    const clean = rows.filter((row) => Object.values(row.checks).every(Boolean)).length;
    console.log(`${policy}: ${rows.filter((row) => row.accepted).length}/${rows.length} accepted, ${clean}/${rows.length} pass every automatic check`);
  }
  console.log(`Report: ${path}`);
}

async function score(dir: string, label: string): Promise<void> {
  const results: CaseResult[] = [];
  for (const testCase of CORPUS) {
    for (const policy of POLICIES) {
      const file = join(dir, `${testCase.id}.${policy}.reply.txt`);
      if (!existsSync(file)) continue;
      results.push(await runCase(testCase, policy, replayProvider(readFileSync(file, 'utf8'))));
    }
  }
  writeReport(results, label, `Source: reply files in \`${dir}\`, scored through the extension's validation pipeline.`);
}

async function live(label: string): Promise<void> {
  if (process.env.PROMPTPOLISH_EVAL_CONSENT !== 'yes') {
    console.error(`A live run makes ${CORPUS.length * POLICIES.length} paid API requests. Set PROMPTPOLISH_EVAL_CONSENT=yes to confirm.`);
    process.exit(1);
  }
  let provider: Provider;
  if (process.env.ANTHROPIC_API_KEY) {
    provider = new AnthropicProvider({ apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.PROMPTPOLISH_EVAL_MODEL || 'claude-opus-5-5' });
  } else if (process.env.OPENAI_API_KEY && process.env.PROMPTPOLISH_EVAL_MODEL) {
    provider = new OpenAIProvider({ apiKey: process.env.OPENAI_API_KEY, model: process.env.PROMPTPOLISH_EVAL_MODEL });
  } else {
    console.error('Set ANTHROPIC_API_KEY, or OPENAI_API_KEY together with PROMPTPOLISH_EVAL_MODEL.');
    process.exit(1);
  }
  const results: CaseResult[] = [];
  for (const testCase of CORPUS) {
    for (const policy of POLICIES) {
      const result = await runCase(testCase, policy, provider);
      console.log(`${testCase.id} / ${policy}: ${result.accepted ? 'accepted' : 'REJECTED'} in ${result.ms} ms`);
      results.push(result);
    }
  }
  writeReport(results, label, `Source: live requests to ${provider.label}.`);
}

async function offline(label: string): Promise<void> {
  const provider = new OfflineProvider(() => parseWordList(readFileSync(join('data', 'words-en.txt'), 'utf8')));
  const results: CaseResult[] = [];
  for (const testCase of CORPUS) results.push(await runCase(testCase, BUILT_IN, provider));
  writeReport(results, label, 'Source: the built-in engine (spelling corrector and sentence rules). No LLM and no network request was used.');
}

const [command, arg1, arg2] = process.argv.slice(2);
if (command === 'emit' && arg1) emit(arg1);
else if (command === 'score' && arg1) void score(arg1, arg2 ?? 'scored');
else if (command === 'live') void live(arg1 ?? 'live');
else if (command === 'offline') void offline(arg1 ?? 'built-in');
else {
  console.error('Usage: npm run eval -- emit <dir> | score <dir> [label] | live [label] | offline [label]');
  process.exit(1);
}
