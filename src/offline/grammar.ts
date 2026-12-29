import { mapProse } from '../core/prose';
import type { Speller } from './speller';

/**
 * Fixes for a wrong word that is spelled correctly ("your a", "could of",
 * "more then"), which a spelling corrector cannot see.
 *
 * There is no grammar model and no part-of-speech tagger here. Each rule is a
 * fixed pattern of neighbouring words in which one reading is, for practical
 * purposes, always the slip. Pattern-based checkers work the same way: the
 * rule ideas and many of the counter-examples in the tests come from Harper
 * (Apache-2.0) and LanguageTool (LGPL; ideas only, no rule text copied), and
 * the a/an exceptions follow retext-indefinite-article (MIT). Where those
 * tools lean on a tagger, the rule here is narrowed to closed word lists, and
 * where a pattern also has a sensible reading in developer text ("one to
 * many", "server side affects", "its possible values") it is left out. A
 * confusable word outside these patterns stays as typed.
 */

interface Rule {
  find: RegExp;
  /** The replacement, with $1, $2 for groups. */
  to: string;
  /** The rule is skipped when this matches the part of the clause before the match. */
  unlessEarlier?: RegExp;
  /** Some ambiguous slips require evidence of a prior action in the same clause. */
  needsEarlier?: RegExp;
}

/** A following word from the list, as a lookahead. The word must end there: "not-found" does not count as "not". */
function before(words: string): string {
  return `(?= (?:${words})(?![\\w'/-]))`;
}

/** The end of a clause: punctuation or the end of the line. */
const EOC = '(?=[.,;:!?)]|$)';
/** The start of a sentence, as a captured group. */
const BOS = '(^|[.!?][ \\t]+)';

const PARTICIPLE =
  'been|done|had|gone|made|got|gotten|seen|known|said|thought|taken|come|given|found|kept|left|run|set|put|written|broken|thrown|caught|shown|used|[a-z]{2,}ed';

/** Words after "then" when it means "next", so "do more then commit" is not a comparison. */
const NEXT_STEP =
  'run|commit|push|deploy|test|check|fix|add|remove|update|restart|rebuild|try|do|go|move|stop|start|call|return|merge|ship|build|install|delete|write|make|create|use|open|close|save|show|skip|exit|retry|continue|we|i|you|it|please';

const DETERMINER = 'the|a|an|my|your|our|his|her|their|its|this|that|these|those';
const OBJECT = `${DETERMINER}|all|any|some|data|it|them|track|focus|state|context|precision|access|changes|progress|connection|everything|information|work`;
const DEGREE_ADJECTIVE = 'big|small|large|long|short|late|early|hard|easy|complex|complicated|verbose|noisy|strict|high|low|many|much|few|little|often|heavy';
const BE = "is|are|was|were|it's|that's|isn't|aren't|wasn't|seems|looks|feels|gets|getting|got";

const BASE_VERB =
  'work|load|show|run|compile|return|render|open|start|save|update|build|pass|fail|respond|connect|exist|match|trigger|fire|appear|display|crash|happen|support|change|send|call|accept|handle|help|need|want|seem|look|redirect|refresh|reload|close|print|log|validate|submit|install|import|export|fetch|scroll|resize|stop|finish|complete|execute|listen|remember|detect|recognize|recognise';
const DO_AUX = "didn't|did not|doesn't|does not|don't|do not";
const SINGULAR_AUX = "didn't|did not|doesn't|does not|can't|cannot|can not|won't|will not|couldn't|could not|shouldn't|should not|wouldn't|would not";
/** Verbs and nouns that introduce an indirect question. */
const ASK = 'know|knows|wonder|sure|unsure|idea';
const ASK_WIDE = `${ASK}|see|find|check|decide|determine|test|verify`;

// Restrict agreement to complete, familiar subjects at a clause boundary.
// Matching the nearest noun would corrupt "the list of files is empty",
// "downloading the files is slow" and "the server and the client are ready".
const CLAUSE =
  '(?:^|(?<=[.!?;] )|(?<=\\b(?:because|when|why|how|unless|if|whether|although|while|the fact that) )|(?<=\\b(?:is|are|was|were|does not|do not|doesn\'t|don\'t) (?:not )?[a-z]{2,20} (?:and|but) ))';
const COUNT_NOUN =
  'app|application|button|page|screen|site|server|client|build|test|script|file|folder|path|function|method|component|module|form|field|input|user|service|request|response|endpoint|result|error|warning|issue|bug|change|feature|message|log|image|link|label|item|record|value|option|step|example|task|prompt|sentence|word|paragraph';
const QUALIFIER = '(?:(?:new|old|first|last|current|existing|unit|integration|login|submit|save|search|selected|updated|following) )?';
const ONE = `(?:it|he|she|(?:the|a|an|this|that|my|your|our|their) ${QUALIFIER}(?:${COUNT_NOUN}))`;
const MANY = `(?:we|you|they|(?:the|these|those|my|your|our|their|both|all) ${QUALIFIER}(?:${COUNT_NOUN})s)`;
const ROLE = '(?:(?:senior|junior|experienced|professional|expert|lead|technical|software|english) ){0,3}(?:developer|engineer|designer|reviewer|professor|teacher|writer|editor|tester|programmer|architect)';
const ACTION = 'review|check|explain|fix|write|add|implement|update|improve|compare|test|run|build|create|deploy|verify|remove|apply|analy[sz]e|identify|find|edit|rewrite|proofread|assess|evaluate|suggest';
// These verbs can also be nouns in phrases like "the app crash report".
// Require a predicate cue before adding an ending to a singular verb.
const SIMPLE_VERB = 'fail|work|run|load|start|stop|open|close|hang|freeze|respond|compile|connect|appear|disappear|break';
const VERB_TAIL = before('when|whenever|every|each|during|after|before|again|sometimes|only|slowly|quickly|correctly|properly|intermittently|now|unexpectedly|immediately');
const INDIRECT = '\\b(explain|describe|show me|tell me|find out|figure out|understand) (how|why|where|when)';

const RULES: readonly Rule[] = [
  // A role before a request is an introduction. Leave "as a user clicks" alone.
  { find: new RegExp(`${BOS}(as) a(senior|junior|professional|software|technical|lead)(?= ${ROLE}\\b)`, 'gim'), to: '$1$2 a $3' },
  { find: /\benglish(?= (?:professor|teacher|editor|writer|grammar|language|spelling|class|translation|version|text|writing|sentences?|words?|prose)\b)|(?<=\b(?:in|into|plain|written|spoken|to) )english(?=[.,!?;]|$)/gm, to: 'English' },
  { find: new RegExp(`${BOS}(as (?:a|an) ${ROLE})(?= (?:please |can you |could you )?(?:${ACTION})\\b)`, 'gim'), to: '$1$2,' },
  { find: new RegExp(`${BOS}(as (?:a|an) (?:${ROLE}|user|admin|customer|visitor))(?= (?:i|we) (?:want|need|would like)\\b)`, 'gim'), to: '$1$2,' },
  // In an instruction, "and them fix" often means "and then fix".
  // Keep object pronouns in "let both you and them review the changes".
  {
    find: new RegExp(`\\band them${before(ACTION)}`, 'gi'),
    to: 'and then',
    needsEarlier: new RegExp(`\\b(?:${ACTION})\\b`, 'i'),
    unlessEarlier: /\b(?:you|him|her|me|us|them|both)\s*$|\b(?:let|watch|saw|heard|help|make|ask|asked|tell|told)\b/i,
  },

  // could of -> could have. "should of course" and "the might of" are not followed by a participle.
  { find: new RegExp(`(?<!\\b(?:the|a|my|your|his|her|its|their|our) )\\b(could|should|would|must|might)(n't)? of${before(PARTICIPLE)}`, 'gi'), to: '$1$2 have' },
  { find: /\ballot of\b/gi, to: 'a lot of' },

  // your -> you're, and back
  // No "i" flag: in "your A record" the capital letter is a name, not an article.
  { find: new RegExp(`(?<!\\b[Ww]hat )\\b[Yy]our${before('a|an|the')}(?= \\S+ \\S)`, 'g'), to: "you're" },
  { find: new RegExp(`\\byour${before('not|gonna|going to|supposed to|able to|unable to|allowed to|trying to')}(?! not (?:found|null|nullable|empty|equals?)\\b)(?= \\S+ \\S)`, 'gi'), to: "you're" },
  {
    find: new RegExp(`\\byour (probably|clearly|likely|certainly|definitely|surely) (right|wrong|correct|incorrect|fine|okay|ok|ready|welcome|safe)${EOC}`, 'gim'),
    to: "you're $1 $2",
  },
  { find: new RegExp(`${BOS}your (welcome|right|wrong|correct)(?=[.!,]|$)`, 'gim'), to: "$1you're $2" },
  { find: /\b(when|if|once|after|until|unless) your (done|finished|sure|stuck)\b(?![-'])/gi, to: "$1 you're $2" },
  { find: /\byou're(?= own\b)/gi, to: 'your' },

  // its -> it's, and back
  { find: new RegExp(`\\b[Ii]ts${before('a|an|my|your|his|her|our|their')}(?! \\S+ (?:own|intended)\\b)(?= \\S+ \\S)`, 'g'), to: "it's" },
  {
    find: new RegExp(
      // "its not null constraint" and "its just in time compiler" own something: the next word decides.
      `\\bits${before('the|not|been|gonna|going to|supposed to|because|anybody|anyone|anything|everybody|everyone|everything|nobody|nothing|somebody|someone|something|too|very|really|just|still|also|already|always|never')}(?! (?:not|never|just|still|also|already|always) (?:null|found|nullable|empty|in[- ]time|stale|ending|expiring)\\b)`,
      'gi',
    ),
    to: "it's",
  },
  { find: /\bits (common|easy|hard|possible|impossible|important|better|best)(?= (?:to|that|if|when|because)\b)/gi, to: "it's $1" },
  {
    find: new RegExp(`\\bits ((?:very|really|pretty|quite|completely|totally|so) )?(wrong|correct|incorrect|useless|useful|fine|ok|okay|true|done|ready|good|bad|great|broken|slow|working)(?=[.!?]|$)`, 'gim'),
    to: "it's $1$2",
  },
  { find: /\bit's(?= own\b)/gi, to: 'its' },
  { find: new RegExp(`\\bdue to it's(?! (?:${DETERMINER}|not|been|going)\\b)(?= \\S)`, 'gi'), to: 'due to its' },

  // their / there / they're
  { find: new RegExp(`\\btheir${before("is|are|was|were|isn't|aren't|wasn't|weren't|has been|have been")}`, 'gi'), to: 'there' },
  { find: /\btheir (will|can|could|should|would|may|might|must) be\b(?![-'])/gi, to: 'there $1 be' },
  { find: new RegExp(`\\btheir's${before('the|no|a|an|my|your|our|another|enough|nothing|something')}`, 'gi'), to: "there's" },
  { find: /\b(?:they're|theyre)(?= own\b)/gi, to: 'their' },
  { find: /(?<!\b(?:people|users|developers|folks|those|ones|them|someone|everyone|anyone) )\bthere(?= own\b)/gi, to: 'their' },
  { find: new RegExp(`\\btheir${before('going to|gonna|supposed to|allowed to|trying to|not')}(?! not (?:found|null|nullable|empty)\\b)(?= \\S+ \\S)`, 'gi'), to: "they're" },
  { find: /\bthere fore\b/gi, to: 'therefore' },

  // then -> than after a comparison, unless "then" starts the next step
  {
    find: new RegExp(`\\b(more|less|fewer|better|worse) then(?! (?:${NEXT_STEP})\\b)(?= \\S)`, 'gi'),
    to: '$1 than',
    unlessEarlier: /\b(?:if|when|once|unless|after|first)\b/i,
  },
  { find: /\brather then\b/gi, to: 'rather than' },
  { find: new RegExp(`(?<!\\bthe )\\bother then(?! (?:${NEXT_STEP})\\b)(?= \\S)`, 'gi'), to: 'other than' },
  {
    find: new RegExp(
      `\\b(faster|slower|bigger|smaller|larger|higher|lower|greater|longer|shorter|older|newer|easier|harder|simpler|earlier|later|quicker|cheaper|safer) then(?= (?:before|expected|usual|necessary|needed|ever|what|mine|ours|yours|\\d|(?:${DETERMINER}) (?:old|current|previous|other|rest|original|default|last|first|existing|one)\\b))`,
      'gi',
    ),
    to: '$1 than',
    unlessEarlier: /\b(?:if|when|once|unless)\b/i,
  },
  { find: /\b(more|less) (\w+(?:ent|ant|ive|ous|ful|able|ible|al|ic)) then(?= (?:before|expected|usual|necessary|needed|ever|what|the|a|an|it|this|that|\d))/gi, to: '$1 $2 than', unlessEarlier: /\b(?:if|when|once|unless)\b/i },
  { find: /\bworst than\b/gi, to: 'worse than' },
  // than -> then
  { find: /\b(now and|until|since|back) than\b(?! (?:the|a|an|that|what|\d))/gi, to: '$1 then' },
  { find: /\bthan again\b/gi, to: 'then again' },

  // too -> to
  {
    find: new RegExp(`\\b(want|wants|wanted|need|needs|needed|have|has|had|going|trying|tried|supposed|able|unable|seems?) (not )?too${before('be|do|make|get|have|see|use|run|fix|add|go|check|change|update|create|remove|show|handle')}`, 'gi'),
    to: '$1 $2to',
  },
  { find: /\b(according|due|prior|thanks|related|compared|similar|limited) too(?= (?!many\b|much\b|few\b|little\b)\S)/gi, to: '$1 to' },
  // to -> too
  // "not" only after a form of "be": in "cast it to int, not to long" the word is a type.
  { find: new RegExp(`\\b(${BE}|way|far|(?:${BE}) not) to (${DEGREE_ADJECTIVE})(?![\\w'/-])(?=[.,;:!?)]|$| (?:to|for)\\b)`, 'gim'), to: '$1 too $2' },
  { find: /\b(is|are|was|were|it's|that's|way|far|runs|feels|loads) to slow(?=[.!?]|$)/gim, to: '$1 too slow' },
  // "its to big": both words are wrong, and nothing else fits at the end of a clause.
  { find: new RegExp(`\\bits to (${DEGREE_ADJECTIVE}|slow)(?![\\w'/-])(?=[.,;:!?)]|$)`, 'gim'), to: "it's too $1" },
  { find: /\b(is|are|was|were|there are|there is|way|far|has|have|had) to (many|much)\b(?![-'])/gi, to: '$1 too $2' },
  { find: /\b(go|goes|going|gone|went) to far(?=[.,;:!?)]|$)/gim, to: '$1 too far' },

  // loose -> lose
  { find: new RegExp(`\\b(to|will|would|might|may|can|could|don't|doesn't|didn't|won't|never|we|i|you|they) loose${before(OBJECT)}`, 'gi'), to: '$1 lose' },
  { find: new RegExp(`\\b(is|are|was|were|keep|keeps|kept|without|avoid|started|stop) loosing${before(OBJECT)}`, 'gi'), to: '$1 losing' },

  // affect / effect
  { find: /\b(a|an|no|any|the|some|little|big|huge|major|minor|same|net|negative|positive|adverse|desired|visible|noticeable) affect(s?)(?= on\b)/gi, to: '$1 effect$2' },
  { find: /\bside affect\b(?![-'])/gi, to: 'side effect' },
  { find: /\b(no|any|unwanted|unexpected|without|has|have|avoid|causes?|with|other|these|those|its|their) side affects\b/gi, to: '$1 side effects' },
  { find: /\b(take|takes|took|taken|taking) affect\b(?![-'])/gi, to: '$1 effect' },
  { find: /\b(go|goes|went|come|comes|came) into affect\b/gi, to: '$1 into effect' },
  { find: /\bcause and affect\b/gi, to: 'cause and effect' },
  {
    find: new RegExp(
      `(?<!\\bside )\\b(will|would|can|could|may|might|should|does|doesn't|did|didn't|won't|wouldn't|not) effect${before('the|my|your|our|their|its|this|that|these|those|any|all|other|how|performance|users')}(?! \\S+ (?:changes?|substitutions?)\\b)`,
      'gi',
    ),
    to: '$1 affect',
  },

  // were / where
  { find: /\bif (i|we|they|you|he|she|it) where to\b/gi, to: 'if $1 were to' },
  { find: new RegExp(`${BOS}(they|we) where\\b(?! (?:possible|needed|necessary|applicable)\\b)`, 'gim'), to: '$1$2 were' },
  { find: new RegExp(`\\b(${ASK}) were${before('the|it|they|we|you|i|this|that|my|your|our')}(?= \\S+ \\S)`, 'gi'), to: '$1 where' },
  { find: new RegExp(`${BOS}were${before('is|do|does|did|can|should')}`, 'gim'), to: '$1where' },

  // off / of
  { find: /\b(all|any|some|many|much|several|few|couple|dozens|hundreds) off (them|these|those)\b/gi, to: '$1 of $2' },
  { find: /\b(get|gets|getting|got|gotten) rid off\b(?![-'])/gi, to: '$1 rid of' },
  { find: /\b(instead|because) off\b(?![-'])/gi, to: '$1 of' },

  // passed / past
  { find: /\b(has|have|had|having) past(?=[.,;:!?)]|$| (?:the|all|it|this|that|since|by|through)\b)/gim, to: '$1 passed' },
  { find: /\b(walk|scroll|scrolls|scrolling|move|moves|look|skip|go|goes|went) passed(?= (?:the|it|this|that|my|your|line)\b)/gi, to: '$1 past' },

  // other confusable pairs
  { find: /\bweather or not\b/gi, to: 'whether or not' },
  { find: new RegExp(`\\b(${ASK_WIDE}|regardless of|depending on) weather${before('to|it|we|you|they|the|this|that|i|a|an|there')}`, 'gi'), to: '$1 whether' },
  {
    find: new RegExp(`\\b(should|will|would|can|could|must|doesn't|don't|didn't|won't|can't|cannot) except${before('a|an|null|any|empty|input|values?|requests?|connections?|strings?|numbers?|arguments?|files?')}(?![^.!?\\n]{0,40}\\bfrom\\b)`, 'gi'),
    to: '$1 accept',
  },
  { find: /\bplease advice\b/gi, to: 'please advise' },
  { find: /\b(any|some|your|good|more) advise(?=[.,;:!?)]|$| (?:on|about|for)\b)/gim, to: '$1 advice' },
  { find: /\b(has|have|had|having|was|were|been) lead to\b/gi, to: '$1 led to' },
  { find: /\b(don't|doesn't|didn't|do not|does not|did not|want to|need to|let me) no(?= (?:how|what|why|if|when|where|whether|which|about)\b)/gi, to: '$1 know' },
  { find: /\b(right|for|until|by) know(?=[.,;:!?)]|$)/gim, to: '$1 now' },
  { find: /\b(apart|aside|away) form\b(?![-'])/gi, to: '$1 from' },
  { find: /\bform (scratch|now on)\b/gi, to: 'from $1' },
  {
    find: new RegExp(`\\b(comes?|coming|came|derived|inherited|copied|fetched|migrated) form${before('the|a|an|my|your|this|that')}`, 'gi'),
    to: '$1 from',
  },
  { find: new RegExp(`\\bdose not(?= (?:${BASE_VERB})\\b)`, 'gi'), to: 'does not' },
  { find: new RegExp(`\\b(he|she|it|how|when|where|who|why) dose(?= (?:it|this|that|not|n't|${BASE_VERB})\\b)`, 'gi'), to: '$1 does' },
  { find: /\bit seams(?= (?:like|that|to)\b)/gi, to: 'it seems' },
  { find: /\bseams to(?= (?:be|work|have)\b)/gi, to: 'seems to' },

  // verb forms and fixed phrases
  { find: /\b(am|is|are|was|were|be|been|it's|i'm|you're|we're|they're|that's|isn't|aren't|wasn't|not) suppose to\b/gi, to: '$1 supposed to' },
  { find: /\b(am|are|is|was|were|i'm|we're|you're|they're|he's|she's|get|getting|got) use to\b/gi, to: '$1 used to' },
  // Only after a word that takes a comparison: "load more older messages" asks for more of them.
  { find: /\b(is|are|was|were|be|been|it's|that's|much|even|way|far|bit|lot|little|gets?|got|becomes?|runs?|works?|feels?|looks?|seems?|it|them|this|that) (?:more|most) (better|worse|faster|slower|easier|harder|bigger|smaller|simpler|cleaner|clearer|higher|lower|larger|longer|shorter|quicker|safer|newer|older|cheaper)\b(?![-'])/gi, to: '$1 $2' },
  { find: /\bwill (?:gonna|going to)\b/gi, to: 'will' },
  { find: /\bhow (it|he|she) looks like\b/gi, to: 'what $1 looks like' },
  { find: /\bhow they look like\b/gi, to: 'what they look like' },
  { find: /\b(is|are|was|were|be|been|become|became|not) apart of\b/gi, to: '$1 a part of' },
  // Only after a verb of telling: "wrong in details" names a section called Details.
  { find: /(?<=\b(?:explain|describe|discuss|cover|show|tell|elaborate|write|document|outline|walk|go|goes|look|answer)\b[^.!?\n]{0,60})\bin (more )?details(?=[.,;:!?)]|$)/gim, to: 'in $1detail' },
  { find: /\b(make|makes|made|making) senses\b/gi, to: '$1 sense' },
  { find: /\b(discuss(?:ed|es|ing)?) about\b/gi, to: '$1' },
  { find: /\b(look(?:s|ed|ing)?) forward for\b/gi, to: '$1 forward to' },
  { find: /\bexplain me\b(?![-'])/gi, to: 'explain to me' },
  // An embedded question uses statement order. A direct question retains inversion.
  { find: new RegExp(`${INDIRECT} (can|could|should|would|will) (i|you|we|they|it)(?= [a-z]+\\b)`, 'gi'), to: '$1 $2 $4 $3' },
  { find: new RegExp(`${INDIRECT} (is|was) (it|this|that)${before('not|so|still|slow|broken|failing|running|missing|happening|working|needed|used|called|set|stored|defined|loaded|saved|done|possible')}`, 'gi'), to: '$1 $2 $4 $3' },
  { find: new RegExp(`${INDIRECT} does (${ONE}) (${SIMPLE_VERB})\\b`, 'gi'), to: '$1 $2 $3 $4s' },
  { find: new RegExp(`${INDIRECT} does (${ONE}) (crash|pass)\\b`, 'gi'), to: '$1 $2 $3 $4es' },
  { find: new RegExp(`${INDIRECT} do (${MANY}|i)${before(BASE_VERB)}`, 'gi'), to: '$1 $2 $3' },
  // Subject–verb agreement. Keep the author's tense and choice of contraction.
  { find: new RegExp(`${CLAUSE}(${ONE}) are\\b`, 'gim'), to: '$1 is' },
  { find: new RegExp(`${CLAUSE}(${MANY}) is\\b`, 'gim'), to: '$1 are' },
  { find: new RegExp(`${CLAUSE}(${ONE}) aren't\\b`, 'gim'), to: "$1 isn't" },
  { find: new RegExp(`${CLAUSE}(${MANY}) isn't\\b`, 'gim'), to: "$1 aren't" },
  { find: new RegExp(`${CLAUSE}(${ONE}) have\\b`, 'gim'), to: '$1 has' },
  { find: new RegExp(`${CLAUSE}(${MANY}|i) has\\b`, 'gim'), to: '$1 have' },
  { find: new RegExp(`${CLAUSE}(${ONE}) do(n't| not)\\b`, 'gim'), to: '$1 does$2' },
  { find: new RegExp(`${CLAUSE}(${MANY}|i) does(n't| not)\\b`, 'gim'), to: '$1 do$2' },
  { find: new RegExp(`${CLAUSE}(${MANY}|i) (${SIMPLE_VERB}|need|want)s\\b`, 'gim'), to: '$1 $2' },
  { find: new RegExp(`${CLAUSE}(${MANY}|i) (crash|pass)es\\b`, 'gim'), to: '$1 $2' },
  { find: new RegExp(`${CLAUSE}(${ONE}) (${SIMPLE_VERB})${VERB_TAIL}`, 'gim'), to: '$1 $2s' },
  { find: new RegExp(`${CLAUSE}(${ONE}) (crash|pass)${VERB_TAIL}`, 'gim'), to: '$1 $2es' },
  { find: new RegExp(`${CLAUSE}(${ONE}) (need|want)(?= to \\w)`, 'gim'), to: '$1 $2s' },
  { find: new RegExp(`${BOS}(why |how |when |where )?do (${ONE})${before(BASE_VERB)}`, 'gim'), to: '$1$2does $3' },
  { find: new RegExp(`${BOS}(why |how |when |where )?does (${MANY}|i)${before(BASE_VERB)}`, 'gim'), to: '$1$2do $3' },
  { find: new RegExp(`${CLAUSE}there is(?= (?:two|three|four|five|many|several|multiple|[2-9]|[1-9]\\d+) (?:${COUNT_NOUN})s\\b)`, 'gim'), to: 'there are' },
  { find: new RegExp(`${CLAUSE}there are(?= (?:one|a|an|1) (?:${COUNT_NOUN})\\b)`, 'gim'), to: 'there is' },
  // "Does it works?" and "Can you explains ...?" need the base form.
  // Only match a question with an explicit subject, never "why do tests fail".
  {
    find: new RegExp(`\\b((?:does|did) ${ONE}|(?:can|could|would|will|should|do|did) (?:you|we|i|they|it|he|she)) (please )?(${BASE_VERB}|explain|fix|add|review|implement|write|create|check|delete|remove|improve|cause|break)(?:s|es)\\b`, 'gi'),
    to: '$1 $2$3',
  },
  // Not after "don't": in "why don't imports resolve" the word is a plural subject, not a verb.
  { find: new RegExp(`\\b(${SINGULAR_AUX}) (${BASE_VERB})(?:s|es)\\b(?![-'])`, 'gi'), to: '$1 $2', unlessEarlier: /\b(?:why|how)\b/i },
  { find: new RegExp(`\\b(${DO_AUX}) (${BASE_VERB})(?:ed|d)\\b(?![-'])`, 'gi'), to: '$1 $2' },
  // "it don't" only where "it" starts the clause: "tests that use it don't pass" is correct.
  { find: /(^|[.!?,;][ \t]+|\b(?:and|but|because|so|when|if|then|why)[ \t]+)(it|he|she) don't\b/gim, to: "$1$2 doesn't" },
  {
    find: new RegExp(`(^|[.!?][ \\t]+|\\b(?:so|and|ok|okay|then|now|but)[, \\t]+)lets${before('add|fix|make|use|try|see|go|start|do|keep|move|remove|check|create|update|change|just|not|say|write|build|run|test')}`, 'gim'),
    to: "$1let's",
  },
  { find: /\bsneak peak\b/gi, to: 'sneak peek' },
  { find: /\btake a peak\b/gi, to: 'take a peek' },
  { find: /\bper say\b/gi, to: 'per se' },
  { find: /\bbare with me\b/gi, to: 'bear with me' },
  { find: /\bcase and point\b/gi, to: 'case in point' },
  { find: /\bfor all intensive purposes\b/gi, to: 'for all intents and purposes' },
  { find: /\ball of the sudden\b/gi, to: 'all of a sudden' },
  { find: /\birregardless\b/gi, to: 'regardless' },
  { find: /\bundoubtably\b/gi, to: 'undoubtedly' },

  // words with no plural
  // Not before a word that makes it a name: "the feedbacks table".
  { find: /\b(information|software|feedback|advice|documentation|equipment|knowledge|stuff)s\b(?![-'])(?! (?:table|tables|column|collection|model|endpoint|array|list|field|page|route|api|schema|index|key|id|controller|service|module|component)\b)/gi, to: '$1' },
];

/** Words after "a" that are not nouns or adjectives: here "a" is more likely a name ("if a is null"). */
const NOT_AFTER_ARTICLE = new Set(
  'and or nor in is if of on as at it an are am also always either else even ever every each all any into onto over under until unless about above across after against along among around inside outside otherwise instead only equals equal except'.split(
    ' ',
  ),
);
/** Words before "a" that make it a label: "option a", "plan a", "column a". */
const LABEL_BEFORE =
  /\b(?:option|plan|variable|point|type|case|step|part|section|class|grade|vitamin|team|group|side|column|row|table|node|server|branch|file|item|player|user|input|param|parameter|arg|argument|value|key|letter|label|version|variant|test|set|list|array|object|button|tab|page|field|box|line|block|cell|element|component|service|module|function|method|schema|model|layer|phase|stage|level|route|path|pin|port|drive|vector|matrix|string|char|station|from)\s+$/i;

/** Starts with a vowel letter and a consonant sound: "a user", "a one", "a European". */
const CONSONANT_SOUND =
  /^(?:eu|ewe|once$|one(?:$|s$|self|time|ness|fold)|ubiq|uk|unanim|unary|uni(?![nm]|d(?!irect))|uran|ure|uri|url|uro|us(?:$|a|b|e|i|u)|ute|uti|uto|utf|uvu|uu|ui$|ux$)/;
/** Pronounced "oi": the article depends on who is speaking. */
const EITHER_ARTICLE = /^(?:eule|herb|histor|hotel|habitual|homage|sql|led|faq)/;
const SILENT_H = /^(?:hour|honest|honor|honour|heir)/;
/** Three-letter words that are words, not letter-by-letter acronyms. */
const SHORT_WORDS = new Set('new fix few far fit fun log lot low lab leg map man mix net row run raw red set sum sub six'.split(' '));

/** Whether a lowercase word takes "an". Undefined when it cannot be told, so nothing is changed. */
function takesAn(word: string): boolean | undefined {
  if (EITHER_ARTICLE.test(word)) return undefined;
  const first = word[0];
  if ('aeiou'.includes(first)) return !CONSONANT_SOUND.test(word);
  if (first === 'h') return SILENT_H.test(word) ? true : undefined; // "an historic" is a matter of dialect
  if ('flmnrsx'.includes(first)) {
    // These letters are named with a vowel sound, so a lowercase acronym keeps "an":
    // "an sql query", "an nmap scan", "an rsync job". Only a word that is clearly spoken as a word is judged.
    if (word.length === 3) return SHORT_WORDS.has(word) ? false : undefined;
    if (word.length < 3) return undefined;
    const second = word[1];
    if ('aeiou'.includes(second)) return false;
    if (first === 'f' && 'lr'.includes(second)) return false;
    if (first === 's' && 'chklmnptw'.includes(second) && word.length >= 5 && /[aeiou]/.test(word.slice(2, 4))) return false;
    return undefined;
  }
  return false;
}

/**
 * "a error" -> "an error" and "an button" -> "a button". Only for lowercase
 * words the word list knows: a capital marks a name or an acronym, whose
 * article depends on how the author says it.
 */
function fixArticles(prose: string, speller: Speller, fixes: Array<[string, string]>): string {
  return prose.replace(/\b(a|an)([ \t]+)([a-z]{2,})\b(?![\w'/-])/gi, (whole, article: string, gap: string, word: string, offset: number) => {
    if (word !== word.toLowerCase() || !speller.has(word)) return whole;
    if (/[\w'/@#$.-]/.test(prose[offset - 1] ?? '')) return whole;
    const isAn = article.toLowerCase() === 'an';
    const wantsAn = takesAn(word);
    if (wantsAn === undefined || wantsAn === isAn) return whole;

    // A short look back is enough to see a sentence boundary, and keeps a long line cheap.
    const lookBack = prose.slice(Math.max(0, offset - 40), offset);
    const sentenceStart = (offset <= 40 && lookBack.trim() === '') || /(?:[.!?]\s+|\n\s*)$/.test(lookBack);
    if (wantsAn) {
      // "a" may be a name here: "option a or b", "if a is null", "Station A equals".
      if (NOT_AFTER_ARTICLE.has(word)) return whole;
      // An article is followed by a singular noun or an adjective. "a exists" and "a overflows" are a name and a verb.
      if (/s$/.test(word) && !/(?:ss|us|is)$/.test(word)) return whole;
      if (article === 'A' && !sentenceStart) return whole;
      if (LABEL_BEFORE.test(prose.slice(Math.max(0, offset - 24), offset))) return whole;
    }
    const fixedArticle = (wantsAn ? 'an' : 'a').replace(/^a/, article[0]);
    fixes.push([`${article} ${word}`, `${fixedArticle} ${word}`]);
    return `${fixedArticle}${gap}${word}`;
  });
}

/** How far back in a line a rule looks for an earlier "if". */
const MAX_LOOK_BACK = 400;

function keepCapital(typed: string, fixed: string): string {
  return /^\p{Lu}/u.test(typed) && /^\p{Ll}/u.test(fixed) ? fixed[0].toUpperCase() + fixed.slice(1) : fixed;
}

export interface GrammarResult {
  text: string;
  /** Each fix as [typed, corrected], in the order made. */
  fixes: Array<[string, string]>;
}

/**
 * Applies the rules to the prose of a prompt whose technical parts are
 * already placeholder tokens. Tokens are never touched, a pattern never
 * reaches across one, and nothing glued to a hyphen, slash or other code
 * punctuation, or inside double quotes, is changed.
 */
export function fixGrammar(protectedText: string, speller: Speller): GrammarResult {
  const fixes: Array<[string, string]> = [];
  const text = mapProse(protectedText, (prose) => {
    let out = prose;
    for (const rule of RULES) {
      out = out.replace(rule.find, (...args: unknown[]) => {
        const whole = args[0] as string;
        const source = args[args.length - 1] as string;
        const offset = args[args.length - 2] as number;
        const groups = args.slice(1, -2) as Array<string | undefined>;

        // The match may start with a captured sentence boundary; the words begin after it.
        const lead = /^(?:[.!?,;][ \t]+)/.exec(whole)?.[0] ?? '';
        const start = offset + lead.length;
        const end = offset + whole.length;
        if (/[\w'/\\@#$_-]/.test(source[start - 1] ?? '') || /[\w'/\\@#$_-]/.test(source[end] ?? '')) return whole;
        if (rule.unlessEarlier || rule.needsEarlier) {
          // The clause so far: back to the last sentence mark, within the capped window.
          const window = source.slice(Math.max(0, start - MAX_LOOK_BACK), start);
          const lastMark = Math.max(window.lastIndexOf('.'), window.lastIndexOf('!'), window.lastIndexOf('?'), window.lastIndexOf(';'), window.lastIndexOf('\n'));
          const clause = window.slice(lastMark + 1);
          if (rule.unlessEarlier?.test(clause) || (rule.needsEarlier && !rule.needsEarlier.test(clause))) return whole;
        }

        const replaced = rule.to.replace(/\$(\d)/g, (_, n: string) => groups[Number(n) - 1] ?? '');
        // The capital of the first typed word is kept: "Your a" -> "You're a".
        const fixed = replaced.slice(0, lead.length) + keepCapital(whole.slice(lead.length), replaced.slice(lead.length));
        if (fixed !== whole) fixes.push([whole.slice(lead.length).trim(), fixed.slice(lead.length).trim()]);
        return fixed;
      });
    }
    return fixArticles(out, speller, fixes);
  });
  return { text, fixes };
}
