import { looksNotEnglish } from './language';
import { shieldQuotations, TOKEN } from './prose';
import { protect } from './protect';

/**
 * A checklist for the prompt as typed: what kind of task it is, and which of
 * the things an agent usually needs for that kind of task it already says.
 * It runs on this computer and sends nothing.
 *
 * It works from cue words, for English prompts. It reads no meaning, so the
 * task can be guessed wrong and an item can be marked wrongly either way. The
 * score is the share of the checklist that is present. It is not a measure of
 * how good the prompt is.
 */

export type TaskKind = 'bug' | 'performance' | 'test' | 'refactor' | 'migration' | 'review' | 'explain' | 'feature' | 'general';

export const TASK_LABELS: Record<TaskKind, string> = {
  bug: 'Bug fix',
  performance: 'Performance problem',
  test: 'Writing tests',
  refactor: 'Refactor',
  migration: 'Migration or upgrade',
  review: 'Code review',
  explain: 'Explanation',
  feature: 'New feature or change',
  general: 'General request',
};

type ItemId =
  | 'request'
  | 'where'
  | 'observed'
  | 'expected'
  | 'repro'
  | 'constraints'
  | 'context'
  | 'reason'
  | 'kept'
  | 'verify'
  | 'cases'
  | 'framework'
  | 'depth'
  | 'focus'
  | 'measure'
  | 'target'
  | 'versions';

interface ItemSpec {
  /** Shown in the checklist. */
  label: string;
  /** The blank line offered for a missing item. Its label marks the item as present once filled in. */
  blank: string;
}

const ITEMS: Record<ItemId, ItemSpec> = {
  request: { label: 'What you want done', blank: 'What I want' },
  where: { label: 'Where: a file, function, command or piece of code', blank: 'File or function' },
  observed: { label: 'What happens now, or the error text', blank: 'What happens now' },
  expected: { label: 'What should happen instead', blank: 'Expected result' },
  repro: { label: 'When it happens, or the steps that lead to it', blank: 'Steps to reproduce' },
  constraints: { label: 'What must not change', blank: 'Do not change' },
  context: { label: 'The situation or background', blank: 'Background' },
  reason: { label: 'Why: what the change should improve', blank: 'Why' },
  kept: { label: 'What must keep working the same way', blank: 'Must keep working' },
  verify: { label: 'How to check the result (a test or command to run)', blank: 'How to check' },
  cases: { label: 'Which cases to cover', blank: 'Cases to cover' },
  framework: { label: 'The test framework or an existing test to follow', blank: 'Test framework' },
  depth: { label: 'How deep or how short the answer should be', blank: 'Level of detail' },
  focus: { label: 'What to look for', blank: 'Review for' },
  measure: { label: 'How slow it is now, with a number', blank: 'How slow now' },
  target: { label: 'The target to reach', blank: 'Target' },
  versions: { label: 'The versions or technologies: from which, to which', blank: 'From and to' },
};

/** The checklist per task, with a weight per item. */
const CHECKLISTS: Record<TaskKind, ReadonlyArray<[ItemId, number]>> = {
  bug: [
    ['where', 3],
    ['observed', 3],
    ['expected', 2],
    ['repro', 2],
  ],
  performance: [
    ['where', 3],
    ['measure', 3],
    ['target', 2],
    ['repro', 2],
  ],
  test: [
    ['where', 3],
    ['cases', 3],
    ['framework', 2],
  ],
  refactor: [
    ['where', 3],
    ['reason', 3],
    ['kept', 2],
    ['verify', 2],
  ],
  migration: [
    ['where', 3],
    ['versions', 3],
    ['kept', 2],
    ['verify', 2],
  ],
  review: [
    ['where', 3],
    ['focus', 3],
  ],
  explain: [
    ['where', 3],
    ['depth', 2],
  ],
  feature: [
    ['request', 3],
    ['where', 2],
    ['expected', 3],
    ['constraints', 2],
  ],
  general: [
    ['request', 3],
    ['where', 3],
    ['context', 2],
    ['expected', 2],
  ],
};

/** Cue words per task. The task with the highest total wins; with nothing found it is "general". */
const TASK_CUES: ReadonlyArray<[TaskKind, ReadonlyArray<[RegExp, number]>]> = [
  [
    'bug',
    [
      [/\b(?:bugs?|buggy|errors?|exceptions?|crash(?:es|ed|ing)?|stack ?trace|traceback|regression)\b/i, 3],
      [/\b(?:not working|doesn'?t work|does not work|isn'?t working|stopped working|broken|broke|fail(?:s|ed|ing|ure)?|throws?|hangs?|freez(?:es|ing)|blank (?:page|screen))\b/i, 3],
      [/\b(?:wrong|incorrect|unexpected(?:ly)?|undefined|null|nan|404|500|instead of|should(?:n'?t| not) (?:be|show|happen))\b/i, 1],
      [/\b(?:fix|debug|repair|solve|resolve|investigate)\b/i, 2],
    ],
  ],
  [
    'performance',
    [
      [/\b(?:slow(?:er|ly|ness)?|sluggish|lag(?:s|gy|ging)?|latency|bottleneck|performance|memory (?:leak|usage)|cpu usage)\b/i, 4],
      [/\b(?:speed (?:it |this |things )?up|faster|optimi[sz]e|takes (?:too long|forever|\d+)|too (?:long|much time|much memory))\b/i, 3],
    ],
  ],
  [
    'test',
    [
      // "a test user" and "test data" are things used by tests, not a request to write tests.
      [/\b(?:write|add|create|generate|need|make|more|missing)\b[^.!?\n]{0,30}\b(?:tests?|specs?|test cases?)\b(?! (?:users?|data|accounts?|env\w*|servers?|db|database|keys?|mode|cards?|emails?|orders?|records?)\b)/i, 5],
      [/\b(?:unit tests?|integration tests?|e2e tests?|end[- ]to[- ]end tests?|test coverage|test suite|coverage)\b/i, 3],
    ],
  ],
  [
    'refactor',
    [
      [/\b(?:refactor(?:ing)?|restructure|reorgani[sz]e|clean(?:ing)? ?up|tidy(?: up)?|simplify|dedup(?:licate)?|modulari[sz]e|decouple)\b/i, 5],
      [/\b(?:rename|extract|split (?:up|into|out)|break (?:up|into)|duplicat(?:e|ed|ion) code|too (?:long|big|complex)|hard to (?:read|follow|maintain)|messy|spaghetti)\b/i, 3],
    ],
  ],
  [
    'migration',
    [
      // "port 8080" is a number and "switch to dark mode" is a feature: neither is a migration.
      [/\b(?:migrat(?:e|ion|ing)|upgrade|upgrading|downgrade|bump|port (?:it|this|that|the|our|my|from|over|to)|switch(?:ing)? (?:from|over)|move (?:from|off|away)|replace \S+ with|convert(?:ing)?)\b/i, 4],
      [/\bfrom\b[^.!?\n]{1,40}\bto\b/i, 1],
    ],
  ],
  [
    'review',
    [
      // Asking for a review, not mentioning one: "implement the feedback from the code review" is a change.
      [/(?:^|[.!?\n]\s*|\b(?:please|can you|could you|would you|to|and) )(?:review|audit|critique|look over|sanity check)\b|\b(?:give|need|want|any|some|your) (?:me |us |some |a |your )?(?:feedback|second opinion|code review|review)\b|\bcode review (?:of|for|on)\b/i, 5],
      [/\b(?:any (?:issues|problems|bugs|mistakes)|what'?s wrong with|is (?:this|it|that) (?:ok|okay|good|right|correct|safe)|check (?:my|this|the) (?:code|pr|diff|changes|implementation))\b/i, 3],
    ],
  ],
  [
    'explain',
    [
      [/\b(?:explain|walk me through|help me understand|describe|summari[sz]e|document|what'?s the difference)\b/i, 5],
      // A "why is it failing" question is a bug report, so a bare question word counts for less than a bug cue.
      [/\b(?:what does|how does|how do|why does|why is|why are|what is|what are)\b/i, 2],
      [/\b(?:understand|confus(?:ed|ing)|meaning|purpose)\b/i, 2],
    ],
  ],
  [
    'feature',
    [
      [/\b(?:add|create|build|implement|introduce|support|allow|enable|new)\b/i, 3],
      [/\b(?:i|we) (?:want|need|would like)\b|\bshould be able to\b|\bfeature\b|\bmake (?:it|the|a)\b/i, 2],
    ],
  ],
];

const REQUEST =
  /(?:^|[.!?\n]\s*)(?:please\s+)?(?:fix|add|make|create|build|write|update|change|remove|delete|refactor|implement|rename|move|check|find|use|show|convert|improve|clean|set|test|debug|replace|handle|optimi[sz]e|ensure|support|investigate|explain|review|generate|migrate|upgrade|simplify|document|describe|compare)\b|\b(?:i|we) (?:want|need|would like)\b|\bi'd like\b|\bplease\b|\b(?:can|could|would|will) you\b|\b(?:need|needs|have|has|want) to\b|\blet'?s\b|\?\s*$/im;
const OBSERVED =
  /\b(?:shows?|says?|returns?|throws?|prints?|displays?|logs?|gives?|get(?:s|ting)?|got|see(?:s|ing)?|saw|instead|nothing happens|blank|empty|message|status|output|result is|keeps?|crash(?:es|ed|ing)?|hangs?|freez(?:es|ing)|redirects?|times? out|error (?:is|says|message))\b/i;
const EXPECTED =
  /\b(?:should|expected|expecting|expect|supposed to|instead of|so that|needs? to (?:show|return|display|be|work|load|open|stay)|the result|done when|when (?:it'?s |it is )?done|success (?:is|means|looks)|must (?:show|return|display|be|work))\b/i;
const REPRO =
  /\b(?:when(?:ever)? (?:i|we|you|a user|the user|users|it|the)|after (?:i|we|you|a|the)|every time|each time|if (?:i|you|we|a user|the user)|steps?(?: to reproduce)?|reproduce|repro|on (?:click|load|submit|save|login|startup|start|refresh|reload|mobile|safari|chrome|firefox|windows|mac|linux|ios|android)|clicking|submitting|opening|loading|saving|only (?:on|in|when|for)|sometimes|always|randomly|intermittent(?:ly)?)\b/i;
const CONSTRAINTS =
  /\b(?:don'?t|do not|never|avoid|without (?:changing|touching|breaking|adding|removing|using|modifying)|must not|mustn'?t|should not|shouldn'?t|leave [^.!?\n]{1,40}(?:alone|as (?:it )?is|untouched)|keep [^.!?\n]{1,40}(?:the same|as (?:it )?is|unchanged|intact|working)|only (?:use|change|touch|edit|modify)|no (?:new|more|other|extra|additional) )\b/i;
const CONTEXT =
  /\b(?:currently|right now|at the moment|already|because|since|so far|used to|we (?:use|have|are using)|i (?:tried|have tried|am using|use)|i'm (?:using|trying|working)|the (?:app|page|site|code|project|api|server|build|component|function) (?:is|uses|has)|for context|background|there (?:is|are))\b/i;
const REASON =
  /\b(?:so that|because|in order to|to make|to keep|to avoid|to reduce|to improve|readab\w*|maintain\w*|duplicat\w*|simpl\w*|easier|cleaner|clearer|testab\w*|reus\w*|consisten\w*|hard to|too (?:long|big|complex)|messy)\b/i;
const KEPT =
  /\b(?:without (?:changing|breaking)|same behaviou?r|behaviou?r (?:must|should) (?:stay|remain)|keep [^.!?\n]{0,40}(?:working|behaviou?r|api|interface|signature|the same)|don'?t (?:change|break)|do not (?:change|break)|no (?:functional|behaviou?r(?:al)?|breaking) changes?|backwards?[- ]compatib\w*|public api|still (?:work|pass)|must (?:still|keep))\b/i;
const VERIFY =
  /\b(?:tests? (?:should |must |still )?pass|run (?:the )?(?:tests?|build|lint|linter|type ?check)|make sure (?:the )?(?:tests?|build)|verify|check (?:that|with|by)|npm (?:run |test)|pytest|cargo test|go test|ci (?:must|should|passes))\b/i;
const CASES =
  /\b(?:edge cases?|cases?|scenarios?|happy path|empty|null|invalid|missing|errors?|fail(?:s|ure|ing)?|boundar(?:y|ies)|when (?:the|a|it|there)|should (?:return|throw|show|reject|accept))\b/i;
const FRAMEWORK =
  /\b(?:jest|vitest|mocha|chai|jasmine|karma|pytest|unittest|junit|testng|rspec|minitest|playwright|cypress|selenium|xunit|nunit|mstest|phpunit|pest|testing[- ]library|go test|cargo test|supertest|same (?:style|way|pattern) as|like the (?:other|existing) tests?|existing tests?)\b/i;
const DEPTH =
  /\b(?:brief(?:ly)?|short(?:ly)?|in detail|detailed|step[- ]by[- ]step|simpl[ey]|plain(?:ly)?|beginner|new to|eli5|high[- ]level|line[- ]by[- ]line|overview|summary|deep dive|with (?:an )?examples?|one (?:paragraph|sentence)|in \d+ (?:words|lines|sentences)|bullet points?)\b/i;
const FOCUS =
  /\b(?:security|performance|bugs?|style|readab\w*|naming|edge cases?|correct(?:ness)?|error handling|accessib\w*|types?|type safety|tests?|architecture|race conditions?|memory|leaks?|sql|injection|best practices?|complexity|duplication|concurrency|thread[- ]safe\w*|validation)\b/i;
const MEASURE = /\b(?:takes?|took|taking|around|about|over|up to|more than)\b[^.!?\n]{0,25}\b(?:\d|seconds?|minutes?|hours?|ms)\b|\b\d+(?:\.\d+)?\s?(?:ms|s|sec|secs|seconds?|minutes?|mins?|hours?|mb|gb|kb|fps|rps|x|%|percent|times|requests|rows|items|users)\b/i;
const TARGET =
  /\b(?:under|below|less than|within|at most|no more than|faster than|as fast as|target|goal is|should (?:take|load|run|respond|finish|be (?:under|below|faster|instant))|down to|half|twice as fast)\b/i;
const VERSIONS = /\bv?\d+(?:\.\d+)+\b|\b(?:version|latest|lts|v\d+)\b|\bfrom\b[^.!?\n]{1,40}\bto\b/i;

const UNIT_LITERAL = /^\d+(?:[.,]\d+)?\s?(?:ms|s|sec|secs|seconds?|minutes?|mins?|hours?|mb|gb|kb|fps|rps|x|%)$/i;
const VERSION_LITERAL = /^v?\d+(?:\.\d+)+/;

const DETECTORS: Record<ItemId, (prose: string, literals: readonly string[]) => boolean> = {
  request: (prose) => REQUEST.test(prose),
  where: (_prose, literals) => literals.some((literal) => !UNIT_LITERAL.test(literal) && !VERSION_LITERAL.test(literal)),
  observed: (prose, literals) => OBSERVED.test(prose) || literals.some((literal) => /^["'`]|\n|(?:Error|Exception|Traceback)\b/.test(literal)),
  expected: (prose) => EXPECTED.test(prose),
  repro: (prose) => REPRO.test(prose),
  constraints: (prose) => CONSTRAINTS.test(prose),
  context: (prose) => CONTEXT.test(prose),
  reason: (prose) => REASON.test(prose),
  kept: (prose) => KEPT.test(prose),
  verify: (prose) => VERIFY.test(prose),
  cases: (prose) => CASES.test(prose),
  framework: (prose) => FRAMEWORK.test(prose),
  depth: (prose) => DEPTH.test(prose),
  focus: (prose) => FOCUS.test(prose),
  measure: (prose, literals) => MEASURE.test(prose) || literals.some((literal) => UNIT_LITERAL.test(literal)),
  target: (prose) => TARGET.test(prose),
  versions: (prose, literals) => VERSIONS.test(prose) || literals.some((literal) => VERSION_LITERAL.test(literal)),
};

const BLANK_LABELS = new Map<string, ItemId>(Object.entries(ITEMS).map(([id, spec]) => [spec.blank.toLowerCase(), id as ItemId]));
const LABEL_LINE = /^[ \t]*([A-Za-z][A-Za-z ]{1,24}):[ \t]*(.*)$/;

/**
 * Removes the blank lines of the checklist that were never filled in, such as
 * a line holding only "Expected result:". An empty label says nothing, and
 * left in it would be sorted into the prompt as if it were a sentence.
 */
export function stripBlankLabels(text: string): string {
  if (!text.includes(':')) return text;
  const lines = text.split('\n');
  const kept = lines.filter((line, i) => !isBlankLabel(line) || isHeading(lines, i));
  return kept.length === lines.length ? text : kept.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}

/** One of the checklist labels with nothing after the colon. */
function isBlankLabel(line: string): boolean {
  const match = LABEL_LINE.exec(line.replace(/\r$/, ''));
  return Boolean(match && !match[2].trim() && BLANK_LABELS.has(match[1].trim().toLowerCase()));
}

function isLabelLine(line: string): boolean {
  const match = LABEL_LINE.exec(line.replace(/\r$/, ''));
  return Boolean(match && BLANK_LABELS.has(match[1].trim().toLowerCase()));
}

/**
 * True when the label at `index` is a heading the author wrote the answer under, on the very
 * next line. Such a label is theirs and stays; only a label with nothing under it is a blank.
 */
function isHeading(lines: readonly string[], index: number): boolean {
  const next = lines[index + 1];
  return next !== undefined && next.trim() !== '' && !isLabelLine(next);
}

/** The checklist items the author answered on a labelled line of their own. */
function filledLabels(text: string): Set<ItemId> {
  const filled = new Set<ItemId>();
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const match = LABEL_LINE.exec(line.replace(/\r$/, ''));
    // Answered on the same line, or on the line right under the label.
    const id = match && (match[2].trim() || isHeading(lines, i)) ? BLANK_LABELS.get(match[1].trim().toLowerCase()) : undefined;
    if (id) filled.add(id);
  });
  return filled;
}

export interface BriefItem {
  label: string;
  present: boolean;
}

export interface PromptBrief {
  task: TaskKind;
  taskLabel: string;
  /** 0 to 100: the weighted share of the checklist that is present. */
  score: number;
  items: BriefItem[];
  /** Blank labelled lines for the missing items, ready to add to the prompt. Empty when nothing is missing. */
  blanks: string;
}

export const MAX_BRIEF_CHARS = 20_000;

function words(text: string): string[] {
  return (text.match(/\p{L}[\p{L}\p{M}'’]*/gu) ?? []).map((word) => word.toLowerCase());
}

/** The kind of task a prompt most likely describes, from cue words alone. */
/** Phrases where "error" or "bug" names a thing to build or use, not a fault being reported. */
const NOT_A_FAULT =
  /\berror (?:handling|handlers?|pages?|boundar(?:y|ies)|codes?|logging|reporting|states?|types?|class(?:es)?|messages? (?:for|to|when))\b|\bbug (?:tracker|reports?|reporting|bounty)\b|\b(?:404|500) pages?\b|\bnot null\b/gi;

export function detectTask(text: string): TaskKind {
  const prose = text.replace(NOT_A_FAULT, ' ');
  let best: TaskKind = 'general';
  let bestScore = 1; // a cue of weight 1 alone is too weak to name a task
  for (const [kind, cues] of TASK_CUES) {
    const score = cues.reduce((sum, [pattern, weight]) => sum + (pattern.test(prose) ? weight : 0), 0);
    // Earlier kinds win a tie: a prompt about a crash that also says "add" is a bug report.
    if (score > bestScore) {
      best = kind;
      bestScore = score;
    }
  }
  return best;
}

/**
 * The checklist for a prompt. Undefined for an empty prompt, a very long
 * paste, or text that is not mostly English.
 */
export function reviewPrompt(text: string): PromptBrief | undefined {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > MAX_BRIEF_CHARS) return undefined;

  const filled = filledLabels(trimmed);
  const protection = protect(stripBlankLabels(trimmed));
  const quoted = shieldQuotations(protection.text);
  const prose = quoted.text.replace(TOKEN, ' ');
  const proseWords = words(prose);
  if (proseWords.length < 2) return undefined;
  if (looksNotEnglish(proseWords)) return undefined;

  const literals = [...protection.literals.values(), ...quoted.quotes];
  const task = detectTask(prose);
  let total = 0;
  let present = 0;
  const items: BriefItem[] = [];
  const missing: string[] = [];
  for (const [id, weight] of CHECKLISTS[task]) {
    const has = filled.has(id) || DETECTORS[id](prose, literals);
    total += weight;
    if (has) present += weight;
    else missing.push(`${ITEMS[id].blank}: `);
    items.push({ label: ITEMS[id].label, present: has });
  }

  return {
    task,
    taskLabel: TASK_LABELS[task],
    score: Math.round((present / total) * 100),
    items,
    blanks: missing.join('\n'),
  };
}

/** The prompt with blank labelled lines for the missing items added at the end. */
export function withBlanks(text: string, brief: PromptBrief): string {
  if (!brief.blanks) return text;
  const base = stripBlankLabels(text).trimEnd();
  return base ? `${base}\n\n${brief.blanks}` : brief.blanks;
}

/** The task kinds a template exists for, in the order they are offered. */
export const TEMPLATE_KINDS: readonly Exclude<TaskKind, 'general'>[] = [
  'bug',
  'feature',
  'refactor',
  'test',
  'review',
  'explain',
  'performance',
  'migration',
];

export function isTemplateKind(value: unknown): value is Exclude<TaskKind, 'general'> {
  return typeof value === 'string' && (TEMPLATE_KINDS as readonly string[]).includes(value);
}

/**
 * A starting point per task: an opening sentence and the labelled lines to
 * fill in. The lines follow the task examples in the Codex and Claude Code
 * prompting guides (symptom, steps to reproduce, constraints and how to
 * verify for a bug; goals, what must not change and how to verify for a
 * refactor; and so on). A line left empty is dropped when the prompt is
 * improved, so the template never adds a requirement of its own.
 */
const TEMPLATES: Record<Exclude<TaskKind, 'general'>, { opening: string; items: readonly ItemId[] }> = {
  bug: { opening: 'Fix this bug.', items: ['where', 'observed', 'expected', 'repro', 'constraints', 'verify'] },
  feature: { opening: 'Add this feature.', items: ['request', 'where', 'expected', 'constraints', 'verify'] },
  refactor: { opening: 'Refactor this code.', items: ['where', 'reason', 'kept', 'verify'] },
  test: { opening: 'Write tests for this code.', items: ['where', 'cases', 'framework'] },
  review: { opening: 'Review this code.', items: ['where', 'focus', 'depth'] },
  explain: { opening: 'Explain this code.', items: ['where', 'depth'] },
  performance: { opening: 'This is too slow. Speed it up.', items: ['where', 'measure', 'target', 'repro', 'constraints'] },
  migration: { opening: 'Migrate this code.', items: ['where', 'versions', 'kept', 'verify'] },
};

/**
 * The prompt with the template for one kind of task. An empty prompt gets the
 * opening sentence and every labelled line. A prompt that already has text
 * keeps it and gets only the labelled lines it has not filled in.
 */
export function withTemplate(text: string, kind: Exclude<TaskKind, 'general'>): string {
  const template = TEMPLATES[kind];
  const base = stripBlankLabels(text).trimEnd();
  const filled = filledLabels(base);
  const lines = template.items.filter((id) => !filled.has(id)).map((id) => `${ITEMS[id].blank}: `);
  if (!base) return `${template.opening}\n\n${lines.join('\n')}`;
  return lines.length > 0 ? `${base}\n\n${lines.join('\n')}` : base;
}
