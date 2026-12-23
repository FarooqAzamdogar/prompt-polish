/**
 * Code typed straight into a prompt, without backticks or a fence: a shell
 * command on its own line, a few lines of source, a piece of YAML, a table.
 * The literal detector only locks what it can recognise inside a sentence, so
 * such lines used to be treated as prose: capitalised, given a full stop,
 * "corrected" and sorted as sentences.
 *
 * Here whole lines that look like code are swapped for placeholder tokens
 * before any rule runs, and swapped back at the end. A line wrongly taken for
 * code is simply returned as typed, which is the safe mistake to make.
 */

const TOKEN = /\[\[PP_[a-z0-9]+_\d+\]\]/g;

const KEYWORD =
  /^[ \t]*(?:const|let|var|def|class|function|func|fn|import|from|export|return|if|elif|else|for|while|switch|case|try|catch|except|finally|public|private|protected|static|async|await|print|echo|raise|throw|yield|package|using|namespace|interface|type|enum|struct|impl|pub|use|mod|select|insert|update|delete|create|alter|drop)\b/i;

/** Punctuation that prose does not use: a statement end, a block, an operator, an assignment with spaces around it. */
const CODE_MARK = /[;{}][ \t]*$|=>|->|::|\+=|-=|\*=|==|!=|<=|>=|&&|\|\||\S[ \t]=[ \t]\S|\([ \t]*$|^[ \t]*(?:if|for|while|switch|catch)[ \t]*\(/;
const BLOCK_OPENER = /^[ \t]*(?:def|class|elif|else|try|except|finally|with|while|for)\b.*:[ \t]*$/;
const CLOSER = /^[ \t]*[)\]}]+[;,]?[ \t]*$/;

/** An assignment or update with nothing else on the line: "total += u.age", "x = 5". */
const ASSIGNMENT = /^[ \t]*[\w.$[\]]+[ \t]*(?:[-+*/|&]?=)[ \t]*\S/;

const DOCKERFILE = /^(?:RUN|COPY|ADD|ENV|CMD|ENTRYPOINT|WORKDIR|EXPOSE|ARG|FROM)[ \t]+(?!(?:the|a|an|this|that|all|some|my|it|now)\b)\S/;
const SQL = /^[ \t]*(?:SELECT\b.*\bFROM\b|INSERT INTO\b|DELETE FROM\b|CREATE (?:TABLE|INDEX|VIEW)\b|ALTER TABLE\b|DROP TABLE\b|UPDATE\b.*\bSET\b)/;
const SQL_CONTINUATION = /^[ \t]*(?:FROM|WHERE|JOIN|LEFT JOIN|INNER JOIN|GROUP BY|ORDER BY|HAVING|LIMIT|VALUES|SET|AND|OR|ON)\b/;

const TOOLS =
  'npm npx pnpm yarn bun deno git docker docker-compose kubectl helm pip pip3 python python3 node cargo curl wget cd ls rm cp mv mkdir grep sed awk chmod chown brew apt apt-get dotnet mvn gradle terraform psql redis-cli ssh scp tsc eslint jest vitest pytest ng nx uv poetry composer gcc clang rustc tar unzip systemctl';
const SUBCOMMANDS =
  'install i ci run test build start add remove rm init commit push pull clone checkout switch status diff log merge rebase stash fetch reset restore branch tag compose exec logs ps up down apply get describe create delete update upgrade uninstall publish link dev lint format fmt check clippy doc new generate migrate serve watch version config cache audit outdated prune dedupe login logout show list ls freeze sync lock tidy mod vet bench clean deploy plan destroy import output validate enable disable restart stop';
const COMMAND = new RegExp(
  `^[ \\t]*(?:\\$[ \\t]+\\S|(?:sudo[ \\t]+)?(?:${TOOLS.split(' ').join('|')})[ \\t]+(?:(?:${SUBCOMMANDS.split(' ').join('|')})\\b|-{1,2}[A-Za-z]|\\.{0,2}[\\\\/]|X\\b))`,
);
/** Words that mark a line as a sentence about a command, not the command itself. */
const PROSE_MARKER =
  /\b(?:the|is|are|was|were|and|then|but|because|when|please|should|shouldn'?t|doesn'?t|don'?t|didn'?t|won'?t|can'?t|fails?|failed|failing|hangs?|crash(?:es|ed)?|not|it|i|my|this|that|to|again|still|why|how|works?|working|broken|gives?|throws?|says?|returns?|takes?)\b/i;
const SENTENCE_END = /[.!?][ \t]*$/;

const YAML_PAIR = /^(?:[ \t]{2,}|[ \t]*-[ \t]+)["']?[\w.-]+["']?:(?:[ \t]+\S.*)?$/;
const YAML_PARENT = /^[ \t]*[a-z_][\w.-]*:[ \t]*$/;
const YAML_ITEM = /^[ \t]{2,}-[ \t]+\S/;
const JSON_PAIR = /^[ \t]*"[^"\n]+"[ \t]*:/;
const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/;
const MARKUP = /^[ \t]*<[A-Za-z][\w.-]*(?:[ \t][^>\n]*)?(?:\/>|>.*<\/[A-Za-z][\w.-]*>)[ \t]*$/;
const TAIL = /^[ \t]*(?:return|break|continue|pass|end|fi|done|else|endif|esac)\b(?:[ \t]+\S+){0,3}[ \t]*;?[ \t]*$/i;

function wordCount(line: string): number {
  return (line.match(/[A-Za-z]+/g) ?? []).length;
}

/** True for a line that reads as code by itself. `line` has placeholder tokens written as "X". */
function standsAlone(line: string): boolean {
  if (!line.trim()) return false;
  if (CLOSER.test(line) || TABLE_ROW.test(line) || JSON_PAIR.test(line) || MARKUP.test(line)) return true;
  if (DOCKERFILE.test(line) || SQL.test(line)) return true;
  if (BLOCK_OPENER.test(line) && !/^[ \t]*for example\b/i.test(line) && wordCount(line) <= 8 && /[()=<>[\]._]|\bin\b|^[ \t]*(?:else|try|finally)[ \t]*:/.test(line)) return true;
  if (KEYWORD.test(line) && CODE_MARK.test(line)) return true;
  if (ASSIGNMENT.test(line) && wordCount(line) <= 5 && !SENTENCE_END.test(line)) return true;
  if (COMMAND.test(line) && !SENTENCE_END.test(line) && !PROSE_MARKER.test(line.replace(/^[ \t]*(?:\$[ \t]+)?(?:sudo[ \t]+)?\S+/, ''))) return true;
  if (YAML_PAIR.test(line) && !SENTENCE_END.test(line) && wordCount(line) <= 8) return true;
  return false;
}

export interface Shielded {
  /** The text with each code line replaced by a placeholder token. */
  text: string;
  /** Puts the code lines back, exactly as they were. */
  restore(text: string): string;
  /** How many lines were set aside. */
  lines: number;
}

/**
 * Swaps the lines that look like code for placeholder tokens. `protectedText`
 * already has tokens for the literals found inside sentences; those tokens
 * stay as they are, inside the lines that are set aside too.
 */
export function shieldCodeLines(protectedText: string): Shielded {
  const lines = protectedText.split('\n');
  const plain = lines.map((line) => line.replace(/\r$/, '').replace(TOKEN, 'X'));
  const code = plain.map(standsAlone);

  for (let i = 0; i < lines.length; i++) {
    if (code[i]) continue;
    const line = plain[i];
    const after = code[i + 1] === true || (plain[i + 1] !== undefined && (YAML_PAIR.test(plain[i + 1]) || YAML_ITEM.test(plain[i + 1])));
    // A key with its values on the lines below it ("users:" above "  - name: bob").
    if (YAML_PARENT.test(line) && after) code[i] = true;
    // A list item under such a key.
    else if (YAML_ITEM.test(line) && code[i - 1]) code[i] = true;
    // The short last line of a snippet ("return b") or the next clause of a query.
    else if (code[i - 1] && (TAIL.test(line) || SQL_CONTINUATION.test(lines[i]))) code[i] = true;
  }

  if (!code.includes(true)) return { text: protectedText, restore: (text) => text, lines: 0 };

  // A nonce that cannot be mistaken for one of the caller's tokens.
  let nonce = 'code';
  for (let n = 0; protectedText.includes(`[[PP_${nonce}_`); n++) nonce = `code${n}`;
  const saved = new Map<string, string>();
  const out = lines.map((line, i) => {
    if (!code[i]) return line;
    const token = `[[PP_${nonce}_${saved.size + 1}]]`;
    const ending = line.endsWith('\r') ? '\r' : '';
    saved.set(token, ending ? line.slice(0, -1) : line);
    return token + ending;
  });
  const pattern = new RegExp(`\\[\\[PP_${nonce}_\\d+\\]\\]`, 'g');
  return {
    text: out.join('\n'),
    restore: (text) => text.replace(pattern, (token) => saved.get(token) ?? token),
    lines: saved.size,
  };
}
