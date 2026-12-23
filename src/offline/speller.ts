import { MORE_TECH_WORDS } from './techWords';
/**
 * English spelling correction with no network and no model.
 *
 * Method (the classic noisy-channel corrector, after Kernighan, Church and
 * Gale 1990 and Norvig's well-known version of it):
 *
 *   1. A word found in the frequency list is treated as correct.
 *   2. Otherwise, every string one edit away is generated (delete, insert,
 *      replace, swap neighbours) and those that are real words are kept. Only
 *      if there are none, known words of similar length with the same first
 *      letter are compared, to find one two edits away.
 *   3. Each candidate gets a score: how likely the typo is (a weighted
 *      Damerau-Levenshtein distance that knows the QWERTY layout, doubled
 *      letters and vowel mix-ups) plus how rare the word is.
 *   4. The best candidate is used only when it clearly beats the runner-up.
 *      An unclear case is left exactly as typed.
 *
 * Known limits: it cannot see a wrong word that is itself a real word
 * ("form" typed for "from", "their" for "there"), and it has no idea what a
 * sentence means.
 */

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const VOWELS = new Set('aeiou');

const QWERTY_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

/** Keys next to each key on a QWERTY keyboard, including the rows above and below. */
const NEIGHBOURS: ReadonlyMap<string, ReadonlySet<string>> = (() => {
  const map = new Map<string, Set<string>>();
  QWERTY_ROWS.forEach((row, r) => {
    [...row].forEach((key, c) => {
      const near = new Set<string>();
      for (const [dr, offsets] of [
        [0, [-1, 1]],
        [-1, [0, 1]],
        [1, [-1, 0]],
      ] as const) {
        const other = QWERTY_ROWS[r + dr];
        if (!other) continue;
        for (const dc of offsets) {
          const ch = other[c + dc];
          if (ch) near.add(ch);
        }
      }
      map.set(key, near);
    });
  });
  return map;
})();

/**
 * Words programmers type that a general English list lacks. Without these the
 * corrector would "fix" them into ordinary words.
 */
export const TECH_WORDS: readonly string[] = (
  'api apis json yaml yml toml xml csv html css scss sass js jsx ts tsx sql nosql ui ux url urls uri http https ssh ssl tls dns ' +
  'async await backend frontend fullstack config configs repo repos npm npx pnpm yarn bun deno vite webpack esbuild rollup babel ' +
  'eslint prettier lint linter linting dropdown navbar sidebar tooltip checkbox textarea dialog signup signin logout sso oauth jwt ' +
  'auth middleware localhost webhook webhooks readme codebase github gitlab bitbucket dev devs devops prod staging env envs cli gui sdk ' +
  'ide vscode nodejs node deps dep monorepo refactoring linux macos ubuntu postgres postgresql mysql sqlite mongodb redis kafka nginx ' +
  'docker dockerfile kubernetes k8s aws gcp azure vercel netlify supabase firebase nextjs nuxt svelte vue angular tailwind bootstrap ' +
  'django flask fastapi rails laravel golang kotlin dart flutter pytest jest vitest mocha cypress playwright selenium regex regexes ' +
  'enum enums struct structs tuple tuples bool boolean int uint str stdin stdout stderr args kwargs params param nullable undefined ' +
  'nan utf ascii unicode emoji emojis crud orm cors csrf xss cdn ci cd pr prs todo todos util utils init impl ctx req res repl ' +
  'callback callbacks getter setter getters setters mixin mixins polyfill serializer deserialize serialize parser tokenizer ' +
  'lifecycle rerender rerenders memoize memoized debounce debounced throttled hydration prerender ssr csr spa pwa wasm ' +
  'websocket websockets grpc graphql trpc rpc cron crontab daemon stacktrace traceback changelog hotfix rebase unstaged commits ' +
  'app apps popup popups modal modals dataset datasets dataframe hashmap namespace subfolder subdirectory filename filenames ' +
  'hostname pathname username usernames passcode timestamp timestamps uptime runtime plugin plugins addon addons autocomplete ' +
  'autosave autofill breakpoint breakpoints viewport flexbox favicon svg png jpg jpeg gif webp pdf mp4 mb kb gb ms px rem llm llms ' +
  'gpt claude copilot codex cursor chatbot openai anthropic gemini ollama prompt prompts tokenization embeddings ai ml ' +
  'ok okay vs etc eg ie btw fyi asap wip mvp poc faq etc misc info infos temp tmp src dist lib libs bin pkg docs doc spec specs ' +
  'admin admins signups onboarding checkout paywall dashboard dashboards analytics backoffice ecommerce shopify stripe paypal ' +
  'dedupe dedup upsert upserts paginate pagination paginated sortable draggable resizable clickable scrollable collapsible ' +
  'unmount unmounted onclick onchange onsubmit href iframe canvas dom vdom json5 jsonl ndjson base64 sha md5 uuid guid ' +
  'frontmatter markdown mdx latex katex wysiwyg screenshot screenshots dropdowns navbars sidebars tooltips checkboxes ' +
  // Shorthand developers type on purpose.
  'perf infra creds nav btn func fn var const elem attr attrs prop props obj arr num str idx len tmp dir dirs msg msgs ' +
  'cfg conf db dbs auth authn authz impl ops qa uat repro reqs resp sync desync minified transpile transpiled ' +
  // Names of tools, libraries and services. Lowercase names are the ones at risk of being "corrected".
  'prisma axios redux zod figma expo astro remix hono drizzle turso upstash clerk shadcn tanstack pinia lodash zustand nuxt ' +
  'solidjs qwik htmx alpine jquery numpy pandas scipy pytorch keras tensorflow langchain llamaindex celery gunicorn uvicorn ' +
  'pydantic sqlalchemy alembic poetry conda mamba grafana prometheus kibana logstash terraform ansible helm istio consul vault ' +
  'minio rabbitmq nats clickhouse duckdb pocketbase appwrite convex neon planetscale cockroachdb mariadb dynamodb cassandra ' +
  'sentry datadog posthog mixpanel segment twilio sendgrid resend mailgun postmark algolia meilisearch typesense elasticsearch ' +
  'opensearch storybook chromatic turborepo lerna changesets biome oxlint swc tsup rspack parcel gulp grunt husky commitlint ' +
  'pm2 nodemon bunx corepack volta nvm fnm asdf homebrew chocolatey scoop winget apt yum dnf pacman brew pip pipx uv ' +
  'kubectl minikube podman containerd argo argocd jenkins circleci travis buildkite netlify cloudflare fastly akamai heroku ' +
  'render railway fly digitalocean linode hetzner vultr supabase firebase auth0 okta keycloak cognito nextauth lucia passport ' +
  'express koa fastify nestjs adonis strapi directus payload sanity contentful ghost wordpress drupal magento woocommerce ' +
  'react preact inferno lit stencil ember backbone knockout mobx recoil jotai valtio xstate rxjs immer ramda dayjs moment luxon ' +
  'chartjs recharts d3 threejs babylon pixi phaser leaflet mapbox maplibre openlayers swiper framer gsap lottie radix mui chakra ' +
  'mantine antd daisyui headlessui formik yup joi ajv valibot superstruct trpc orpc urql apollo relay swr msw nock supertest ' +
  'puppeteer webdriverio testcafe karma jasmine ava tap uvu chai sinon enzyme postcss autoprefixer stylelint less stylus ' +
  'spring quarkus micronaut hibernate maven gradle junit mockito dotnet nuget xunit blazor razor laravel symfony composer ' +
  'phpunit rspec sidekiq puma capistrano gin echo fiber gorm cobra tokio actix axum serde rocket diesel clap cargo rustup ' +
  'xcode swiftui uikit cocoapods carthage fastlane jetpack kotlinx retrofit okhttp glide koin dagger hilt ' +
  'openapi swagger postman insomnia ngrok tailscale wireguard certbot letsencrypt haproxy traefik caddy envoy varnish ' +
  'zsh fish tmux vim neovim nvim emacs nano jetbrains webstorm pycharm intellij rider goland clion datagrip ' +
  'huggingface ollama llama mistral deepseek qwen groq cohere replicate pinecone weaviate qdrant chroma milvus faiss'
).split(' ');

export interface Suggestion {
  word: string;
  /** How far the typo is from the suggestion; lower means a more likely slip. */
  cost: number;
  /** How common the suggested word is: 0 is the most common word in the list. */
  rank: number;
}

/** One word the corrector weighed for a typo. */
export interface Candidate {
  word: string;
  /** How far the typo is from this word; lower means a more likely slip. */
  cost: number;
  /** Cost and commonness combined; the lowest wins. */
  score: number;
  /** How common the word is: 0 is the most common word in the list. */
  rank: number;
}

/**
 * Why a word was corrected or left alone.
 * - corrected: one candidate clearly beats the rest.
 * - known: the word is spelled correctly.
 * - not-checked: too short, too long, or not plain letters.
 * - nothing-close: no known word is one or two slips away.
 * - too-short: four letters or fewer, and not just two swapped letters.
 * - coined: built from known parts, such as "denylist" or "rerank".
 * - unlikely: the nearest word is too far or too rare to be what was meant.
 * - two-fit: two candidates fit about equally well.
 */
export type Verdict = 'corrected' | 'known' | 'not-checked' | 'nothing-close' | 'too-short' | 'coined' | 'unlikely' | 'two-fit';

export interface Explanation {
  word: string;
  /** Up to five candidates, best first. */
  candidates: Candidate[];
  verdict: Verdict;
  correction?: string;
}

function substitution(a: string, b: string): number {
  if (a === b) return 0;
  if (NEIGHBOURS.get(a)?.has(b)) return 0.8;
  if (VOWELS.has(a) && VOWELS.has(b)) return 0.9;
  return 1.2;
}

/**
 * Weighted Damerau-Levenshtein distance between what was typed and a
 * candidate. Slips people make often cost less than one: swapped neighbours,
 * a key next to the right one, a doubled or un-doubled letter.
 */
/** Scratch table for `typoCost`, reused between calls so the search allocates nothing per candidate. */
let table = new Float64Array(32 * 32);

export function typoCost(typed: string, candidate: string): number {
  const a = typed;
  const b = candidate;
  const rows = a.length + 1;
  const cols = b.length + 1;
  if (rows * cols > table.length) table = new Float64Array(rows * cols);
  const d = table;
  // Dropping or adding a letter that repeats its neighbour is the cheapest slip of all.
  const gap = (s: string, i: number): number => (s[i] === s[i - 1] || s[i] === s[i + 1] ? 0.6 : 1);
  d[0] = 0;
  for (let i = 1; i < rows; i++) d[i * cols] = d[(i - 1) * cols] + gap(a, i - 1);
  for (let j = 1; j < cols; j++) d[j] = d[j - 1] + gap(b, j - 1);
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      let best = Math.min(
        d[(i - 1) * cols + j] + gap(a, i - 1), // an extra letter was typed
        d[i * cols + j - 1] + gap(b, j - 1), // a letter was left out
        d[(i - 1) * cols + j - 1] + substitution(a[i - 1], b[j - 1]),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] && a[i - 1] !== a[i - 2]) {
        best = Math.min(best, d[(i - 2) * cols + j - 2] + 0.7);
      }
      d[i * cols + j] = best;
    }
  }
  // People rarely get the first letter wrong.
  return d[a.length * cols + b.length] + (a[0] === b[0] ? 0 : 0.6);
}

/** The most `typoCost` a two-edit correction may have. */
export const MAX_DEEP_COST = 2.2;
/**
 * The most two words within `MAX_DEEP_COST` can differ in which letters they hold.
 * Every slip costs at least 0.6, a replaced letter at least 0.8 and a swap 0.7, so 2.2 buys at
 * most two replaced letters and one added or dropped letter. A replacement changes the letter
 * counts by two, an added or dropped letter by one, a swap by none: five in all.
 */
export const MAX_LETTER_DIFFERENCE = 5;

const counts = new Int16Array(26);

/**
 * How many letters would have to be added or removed to turn one word's letters into the
 * other's, ignoring order. It is never more than the edits between the words need, so a pair
 * far apart here cannot be close in `typoCost`, and is skipped without running it.
 */
export function letterDifference(a: string, b: string): number {
  counts.fill(0);
  for (let i = 0; i < a.length; i++) {
    const index = a.charCodeAt(i) - 97;
    if (index >= 0 && index < 26) counts[index]++;
  }
  for (let i = 0; i < b.length; i++) {
    const index = b.charCodeAt(i) - 97;
    if (index >= 0 && index < 26) counts[index]--;
  }
  let total = 0;
  for (let i = 0; i < 26; i++) total += counts[i] < 0 ? -counts[i] : counts[i];
  return total;
}

function edits1(word: string, visit: (candidate: string) => void): void {
  for (let i = 0; i <= word.length; i++) {
    const left = word.slice(0, i);
    const right = word.slice(i);
    if (right) visit(left + right.slice(1));
    if (right.length > 1) visit(left + right[1] + right[0] + right.slice(2));
    for (const ch of LETTERS) {
      if (right) visit(left + ch + right.slice(1));
      visit(left + ch + right);
    }
  }
}

const ALL_TECH_WORDS: readonly string[] = [...TECH_WORDS, ...MORE_TECH_WORDS];

/**
 * Real words that nobody means in a prompt for a coding agent. They stay known, so they are
 * never "corrected", but a typo is never turned into one of them.
 */
const NEVER_SUGGESTED = new Set(
  'dost doth hast hath thou thee thy thine wilt shalt didst canst wouldst shouldst couldst art ye yon nay aye ere oft whence thence hither thither'.split(' '),
);

/** Prefixes developers put in front of a word to make a new one: "rerank", "unstage", "geocode", "pubsub". */
const PREFIXES =
  'un re de pre non sub auto multi micro macro super hyper inter intra over under off out up down back front geo pub dev web net sys meta mono poly semi anti cross self mis dis post hot side top tele uni bi tri'.split(
    ' ',
  );
/** Three-letter words that a prefix or another word is often joined to. Longer words need no list. */
const SHORT_BASES = new Set('set sub run log key map tag zip box bar tab app dev ops doc net web api job row col env pin bit id'.split(' '));
/** Endings that make a new word from a known one: "sharding", "bundler", "requeued". */
const SUFFIXES = 'ing ings ed er ers able ify ize ise ized ised izer iser less ness ish ment ments'.split(' ');
/** How common a word must be to count as the base of a made-up word. */
const BASE_RANK = 30_000;

/** True when one word is the other with two neighbouring letters swapped. */
function isSwap(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i < a.length - 1 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/** True when one word is the other with one letter doubled: "runing" and "running", "untill" and "until". */
function isDoubling(a: string, b: string): boolean {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (long.length !== short.length + 1) return false;
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  // The extra letter repeats a neighbour.
  return short.slice(i) === long.slice(i + 1) && (long[i] === long[i - 1] || long[i] === long[i + 1]);
}

/** True for "useing" and "using": an "e" kept in front of an ending that drops it. */
function isKeptE(typed: string, candidate: string): boolean {
  const match = /^(.*)e(ing|able)$/.exec(typed);
  return Boolean(match && candidate === match[1] + match[2]);
}

/** A slip of the fingers, as opposed to a different word that happens to be one letter away. */
function isSlip(typed: string, candidate: string): boolean {
  return isSwap(typed, candidate) || isDoubling(typed, candidate) || isKeptE(typed, candidate);
}

export class Speller {
  /** Position in the frequency list: 0 is the most common word. */
  private readonly rank = new Map<string, number>();
  private readonly cache = new Map<string, Suggestion | null>();
  private buckets: Map<string, string[]> | undefined;
  /** Words known only from the technical lists, not from the everyday English list. */
  private readonly extraOnly = new Set<string>();

  /** `words` must be ordered from most to least common. */
  constructor(words: readonly string[], extra: readonly string[] = ALL_TECH_WORDS) {
    words.forEach((word, index) => {
      if (word && !this.rank.has(word)) this.rank.set(word, index);
    });
    // Technical words are known, and ranked as fairly common so they can also be suggested.
    for (const word of extra) {
      if (!this.rank.has(word)) {
        this.rank.set(word, 8_000);
        this.extraOnly.add(word);
      }
    }
  }

  /** Known words with a given first letter and length, built on first use. */
  private bucket(first: string, length: number): readonly string[] {
    if (!this.buckets) {
      this.buckets = new Map();
      for (const word of this.rank.keys()) {
        const key = `${word[0]}${word.length}`;
        const list = this.buckets.get(key);
        if (list) list.push(word);
        else this.buckets.set(key, [word]);
      }
    }
    return this.buckets.get(`${first}${length}`) ?? [];
  }

  /** True for a technical word that is not also an everyday English word: "systemd", not "node" or "make". */
  isTechnicalOnly(word: string): boolean {
    return this.extraOnly.has(word.toLowerCase());
  }

  get size(): number {
    return this.rank.size;
  }

  /** True for a correctly spelled word. Case is ignored. */
  has(word: string): boolean {
    const lower = word.toLowerCase();
    if (this.rank.has(lower)) return true;
    // "user's" and "users'" are fine when "user" is.
    const bare = lower.replace(/(?:'s|s'|')$/, '');
    return bare !== lower && this.rank.has(bare);
  }

  private isBase(word: string, minLength = 4): boolean {
    if (word.length < minLength && !SHORT_BASES.has(word)) return false;
    return (this.rank.get(word) ?? Infinity) < BASE_RANK;
  }

  /**
   * True for an unknown word that is clearly built from known ones: two words
   * joined ("denylist", "datetime"), a prefix on a word ("rerank", "unstage"),
   * or a word with an ending ("sharding", "bundler"). Developers coin such
   * words all the time, and the nearest dictionary word is usually a different
   * word altogether ("denylist" -> "dentist", "deduplicate" -> "duplicate").
   */
  looksCoined(word: string): boolean {
    for (const prefix of PREFIXES) {
      if (word.length >= prefix.length + 3 && word.startsWith(prefix) && this.isBase(word.slice(prefix.length), 4)) return true;
    }
    for (let cut = 4; cut <= word.length - 4; cut++) {
      if (this.isBase(word.slice(0, cut)) && this.isBase(word.slice(cut))) return true;
    }
    for (const suffix of SUFFIXES) {
      if (word.length < suffix.length + 4 || !word.endsWith(suffix)) continue;
      const stem = word.slice(0, -suffix.length);
      if (this.isBase(stem) || this.isBase(`${stem}e`)) return true;
    }
    return false;
  }

  private score(typed: string, candidate: string): { cost: number; score: number } {
    const cost = typoCost(typed, candidate);
    const rank = this.rank.get(candidate) ?? 80_000;
    return { cost, score: cost * 5 + Math.log(rank + 2) * 0.4 };
  }

  /**
   * The correction for a misspelled lowercase word, or undefined when the word
   * is fine, too short to judge, or there is no clear winner.
   */
  /** With `deep` false only single-edit corrections are tried, which is much cheaper. */
  suggest(typed: string, deep = true): Suggestion | undefined {
    const word = typed.toLowerCase();
    if (word.length < 3 || word.length > 24 || !/^[a-z]+$/.test(word) || this.has(word)) return undefined;
    const cached = this.cache.get(word);
    if (cached !== undefined) return cached ?? undefined;

    const { found, oneEdit } = this.collect(word, deep);
    if (!oneEdit && !deep) return undefined; // not cached: a later deep search may find something
    const result = this.weigh(word, found, oneEdit).result;
    this.cache.set(word, result);
    return result ?? undefined;
  }

  /** The known words one typing slip away, or, failing that and when `deep`, two slips away. */
  private collect(word: string, deep: boolean): { found: Set<string>; oneEdit: boolean } {
    const found = new Set<string>();
    edits1(word, (candidate) => {
      if (this.rank.has(candidate)) found.add(candidate);
    });
    const oneEdit = found.size > 0;
    if (!oneEdit && deep && word.length >= 5) {
      // Two edits away: generating every such string is slow, so compare against the known
      // words of similar length that start with the same letter instead.
      for (let length = word.length - 2; length <= word.length + 2; length++) {
        for (const candidate of this.bucket(word[0], length)) {
          // Most candidates share too few letters to be two edits away: skip them without the full comparison.
          if (letterDifference(word, candidate) > MAX_LETTER_DIFFERENCE) continue;
          if (typoCost(word, candidate) <= MAX_DEEP_COST) found.add(candidate);
        }
      }
    }
    return { found, oneEdit };
  }

  /** Orders the candidates and decides whether the best one is safe to use. */
  private weigh(word: string, found: ReadonlySet<string>, oneEdit: boolean): { scored: Candidate[]; result: Suggestion | null; verdict: Verdict } {
    const scored = [...found]
      .filter((candidate) => candidate.length >= 2 && !NEVER_SUGGESTED.has(candidate))
      .map((candidate) => ({ word: candidate, ...this.score(word, candidate), rank: this.rank.get(candidate) ?? 80_000 }))
      .sort((x, y) => x.score - y.score);

    const best = scored[0];
    if (!best) return { scored, result: null, verdict: 'nothing-close' };
    const runnerUp = scored[1];
    // The margin by which the best candidate must win. At half this margin the corrector turned "respone" into
    // "respond" and "dosen" into "dozen": a missed typo is harmless, a wrong word is not.
    // A plain slip of the fingers (two letters swapped, a letter doubled) needs only the smaller margin.
    const slip = isSlip(word, best.word);
    const clear = !runnerUp || runnerUp.score - best.score >= (slip ? 0.5 : 1);
    const rank = best.rank;
    let plausible: boolean;
    if (word.length <= 4) {
      // Three or four letters leave little evidence, and short unknown words are usually names of
      // tools (tty, sse, mmap, sudo). Only two swapped letters, or a missing double, into a very common word.
      plausible = rank < 3_000 && (isSwap(word, best.word) || (best.word.length === word.length + 1 && isDoubling(word, best.word)));
      if (!plausible) return { scored, result: null, verdict: 'too-short' };
    } else if (oneEdit) {
      // A replaced letter that is neither a neighbouring key nor a vowel mix-up is the least
      // likely slip, so it needs a longer word behind it. A rare word is only offered for a slip.
      plausible = (best.cost <= 1 || (word.length >= 7 && best.cost <= 1.3)) && (slip || rank < 30_000);
    } else {
      plausible = word.length >= 6 && best.cost <= 2.2 && rank < 20_000;
    }
    // A word built from known parts is taken as meant, unless the correction is a plain slip of the
    // fingers, or one letter away from a very common word ("diffrent" is "different", not "diff" + "rent").
    if (plausible && !slip && !(oneEdit && rank < 3_000) && this.looksCoined(word)) return { scored, result: null, verdict: 'coined' };
    if (!plausible) return { scored, result: null, verdict: 'unlikely' };
    if (!clear) return { scored, result: null, verdict: 'two-fit' };
    return { scored, result: { word: best.word, cost: best.cost, rank }, verdict: 'corrected' };
  }

  /**
   * How the corrector reaches its decision for one word: the candidates it
   * weighed, best first, and why it corrects the word or leaves it alone. For
   * documentation and tests; the engine itself calls `suggest`.
   */
  explain(typed: string): Explanation {
    const word = typed.toLowerCase();
    if (!/^[a-z]+$/.test(word) || word.length < 3 || word.length > 24) return { word, candidates: [], verdict: 'not-checked' };
    if (this.has(word)) return { word, candidates: [], verdict: 'known' };
    const { found, oneEdit } = this.collect(word, true);
    const { scored, result, verdict } = this.weigh(word, found, oneEdit);
    return { word, candidates: scored.slice(0, 5), verdict, ...(result ? { correction: result.word } : {}) };
  }
}
