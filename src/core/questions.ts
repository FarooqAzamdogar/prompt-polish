/**
 * The "Open questions" section a rewrite may end with, and how the author's
 * answers go back into the prompt.
 *
 * The section is found by shape, not by its English title, so it also works
 * when the model wrote the heading in the prompt's language: a short heading
 * line followed, to the end of the text, only by lines that are questions.
 */

export const MAX_QUESTIONS = 10;
export const MAX_ANSWER_CHARS = 2_000;

const QUESTION_END = /[?？؟]["'”’)\]]*$/;
const LIST_MARKER = /^[\s>]*(?:[-*•–]|\d+[.)])\s+/;

function isHeading(line: string): boolean {
  const bare = line.replace(/^[\s#*_>-]+|[\s*_:：]+$/g, '');
  return bare.length > 0 && bare.length <= 60 && !QUESTION_END.test(bare) && !/[.!]$/.test(bare);
}

/** The questions the rewrite ends with, in order. Empty when it has no such section. */
export function extractOpenQuestions(improved: string): string[] {
  const lines = improved.split(/\r?\n/);
  const questions: string[] = [];
  let index = lines.length - 1;
  for (; index >= 0; index--) {
    const line = lines[index].trim();
    if (!line) continue;
    if (!QUESTION_END.test(line)) break;
    questions.unshift(line.replace(LIST_MARKER, '').trim());
  }
  if (questions.length === 0 || index < 0) return [];
  // The line above the questions must be a heading; otherwise these are the author's own questions.
  if (!isHeading(lines[index])) return [];
  return questions.slice(0, MAX_QUESTIONS);
}

/**
 * The author's prompt with their answers added at the end, ready to be
 * rewritten again. Unanswered questions are left out. Returns undefined when
 * nothing was answered.
 */
export function withAnswers(original: string, questions: readonly string[], answers: readonly string[]): string | undefined {
  const lines: string[] = [];
  questions.forEach((question, i) => {
    const answer = (answers[i] ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER_CHARS);
    if (answer) lines.push(`- ${question} ${answer}`);
  });
  if (lines.length === 0) return undefined;
  return `${original.trimEnd()}\n\nMore details:\n${lines.join('\n')}`;
}
