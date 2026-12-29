import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FILE_REF_STYLES,
  formatChangedFiles,
  formatFileRefs,
  formatSelection,
  isFileRefStyle,
  MAX_CHANGED_FILES,
  MAX_FILE_REFS,
  MAX_SELECTION_CHARS,
} from '../../src/core/attach';
import { detectTask, isTemplateKind, reviewPrompt, TEMPLATE_KINDS, withTemplate } from '../../src/core/brief';
import { buildExport, EXPORT_TARGETS, isExportKind, MAX_EXPORT_CHARS, slugify } from '../../src/core/exportFile';
import {
  addSaved,
  importLibrary,
  LIBRARY_FILE_FORMAT,
  LIBRARY_LIMIT,
  MAX_LIBRARY_FILE_CHARS,
  MAX_SAVED_CHARS,
  MAX_SAVED_NAME,
  parseLibrary,
  preparePromptFile,
  savedItems,
  serializeLibrary,
  togglePinned,
  type SavedPrompt,
} from '../../src/core/library';
import {
  checkNamedPaths,
  closestName,
  describeMissingPaths,
  editDistance,
  findNamedPaths,
  MAX_NAMED_PATHS,
  normalizePath,
  type FolderReader,
} from '../../src/core/paths';
import { checkPrompt } from '../../src/core/promptCheck';
import { protect, restore } from '../../src/core/protect';
import { rewritePrompt } from '../../src/core/rewrite';
import { addStandardLines, isStandardLineId, STANDARD_LINES } from '../../src/core/standardLines';
import { isMcpClient, MCP_CLIENTS, mcpSetup } from '../../src/mcp/config';
import { createMcpServer, LineBuffer, parseErrorReply, PROTOCOL_VERSIONS, TOOLS } from '../../src/mcp/server';
import { Speller } from '../../src/offline/speller';
import { classify } from '../../src/offline/structure';
import { OfflineProvider, parseWordList } from '../../src/providers/offline';
import { parseWebviewMessage } from '../../src/webview/protocol';

const words = parseWordList(readFileSync(join(__dirname, '..', '..', 'data', 'words-en.txt'), 'utf8'));
const provider = new OfflineProvider(() => words);
const polish = async (text: string, mode: 'fix' | 'improve' | 'detailed' = 'improve') => (await rewritePrompt({ text, mode, provider })).improvedPrompt;

describe('task templates', () => {
  it('offers eight kinds, and nothing else passes as a kind', () => {
    expect(TEMPLATE_KINDS).toHaveLength(8);
    expect(TEMPLATE_KINDS.every(isTemplateKind)).toBe(true);
    for (const bad of ['general', '', 'Bug', undefined, 3, null]) expect(isTemplateKind(bad)).toBe(false);
  });

  it.each(TEMPLATE_KINDS)('the %s template is recognised as that kind of task', (kind) => {
    const template = withTemplate('', kind);
    expect(detectTask(template)).toBe(kind);
    // Every line after the opening is a label with nothing after it.
    const labels = template.split('\n').slice(2);
    expect(labels.length).toBeGreaterThanOrEqual(2);
    for (const line of labels) expect(line).toMatch(/^[A-Z][A-Za-z ]+: $/);
  });

  it.each(TEMPLATE_KINDS)('a filled-in %s template scores 100', (kind) => {
    const filled = withTemplate('', kind)
      .split('\n')
      .map((line) => (line.endsWith(': ') ? `${line}the checkout page in src/pages/checkout.tsx` : line))
      .join('\n');
    const brief = reviewPrompt(filled);
    expect(brief?.task).toBe(kind);
    expect(brief?.score).toBe(100);
  });

  it('keeps text that is already there and adds only the lines it lacks', () => {
    const out = withTemplate('the login page crashes\n\nExpected result: the dashboard opens', 'bug');
    expect(out.startsWith('the login page crashes\n\nExpected result: the dashboard opens\n\n')).toBe(true);
    expect(out).not.toContain('Fix this bug.');
    expect(out.match(/Expected result:/g)).toHaveLength(1);
    expect(out).toContain('Steps to reproduce: ');
    // Choosing the template twice adds nothing more.
    expect(withTemplate(out, 'bug')).toBe(out);
  });

  it('an untouched template adds nothing to the improved prompt', async () => {
    expect(await polish(withTemplate('', 'bug'))).toBe('Fix this bug.');
  });

  it('filled lines survive a rewrite and empty ones are dropped', async () => {
    const text =
      'Fix this bug.\n\nFile or function: src/auth/login.ts\nWhat happens now: the page is blank after i sign in\nExpected result: \nSteps to reproduce: \nDo not change: the session cookie name\nHow to check: ';
    const out = await polish(text, 'fix');
    expect(out).toContain('src/auth/login.ts');
    expect(out).toContain('What happens now: the page is blank after I sign in.');
    expect(out).toContain('Do not change: the session cookie name.');
    expect(out).not.toContain('Expected result');
    expect(out).not.toContain('Steps to reproduce');
    expect(out).not.toContain('How to check');
  });
});

describe('standing instructions', () => {
  it('has a unique id and a full sentence for each', () => {
    expect(new Set(STANDARD_LINES.map((line) => line.id)).size).toBe(STANDARD_LINES.length);
    for (const line of STANDARD_LINES) {
      expect(line.text).toMatch(/^[A-Z].*\.$/);
      expect(isStandardLineId(line.id)).toBe(true);
    }
    expect(isStandardLineId('nope')).toBe(false);
    expect(isStandardLineId(undefined)).toBe(false);
  });

  it('adds the chosen lines once each, at the end', () => {
    const first = addStandardLines('fix the login crash', ['plan', 'tests', 'plan', 'unknown']);
    expect(first.added).toBe(2);
    expect(first.text).toBe(
      'fix the login crash\n\nMake a plan first and show it to me before changing any code.\nRun the tests when you are done, and keep going until they pass.',
    );
    expect(addStandardLines(first.text, ['plan', 'tests'])).toEqual({ text: first.text, added: 0 });
    expect(addStandardLines('', ['explain'])).toEqual({ text: 'Explain what you changed and why.', added: 1 });
    expect(addStandardLines('x', [])).toEqual({ text: 'x', added: 0 });
  });

  it('does not add a line the author already typed in other capitals or spacing', () => {
    expect(addStandardLines('DO NOT ADD  new libraries or dependencies.', ['no-deps']).added).toBe(0);
  });

  it.each(STANDARD_LINES.map((line) => [line.id, line.text]))('"%s" is sorted as an instruction, never as background', (_id, text) => {
    expect(['request', 'constraint']).toContain(classify(text, true));
  });

  it('every line passes through the engine word for word', async () => {
    for (const line of STANDARD_LINES) {
      const out = await polish(`Fix the login crash in src/auth/login.ts. The page is blank after sign in.\n\n${line.text}`);
      expect(out).toContain(line.text);
    }
  });
});

describe('"when you are done" sentences', () => {
  it.each([
    'When you are done, report the commands you ran and their output.',
    'Once the tests pass, commit the change.',
    'After you are done, run npm test.',
    "When it's finished, tell me what changed.",
    'As soon as everything is green, push the branch.',
  ])('"%s" is a request', (sentence) => {
    expect(classify(sentence, true)).toBe('request');
  });

  it.each([
    ['When I click save, nothing happens.', 'context'],
    ["When it's done, the page should load in under 2s.", 'expected'],
    ["When you are done, don't push.", 'constraint'],
    ['When the user logs in the page is blank.', 'context'],
  ])('"%s" stays %s', (sentence, role) => {
    expect(classify(sentence, true)).toBe(role);
  });
});

describe('file references', () => {
  it('knows three styles', () => {
    expect(FILE_REF_STYLES).toEqual(['plain', 'at', 'hash']);
    expect(isFileRefStyle('at')).toBe(true);
    expect(isFileRefStyle('AT')).toBe(false);
    expect(isFileRefStyle(undefined)).toBe(false);
  });

  it('writes one file or several on a single line', () => {
    expect(formatFileRefs(['src/app.ts'])).toBe('File: `src/app.ts`');
    expect(formatFileRefs(['src\\app.ts', 'README.md'])).toBe('Files: `src/app.ts`, `README.md`');
    expect(formatFileRefs(['src/app.ts', 'README.md'], 'at')).toBe('Files: @src/app.ts @README.md');
    expect(formatFileRefs(['src/app.ts'], 'hash')).toBe('File: #file:src/app.ts');
    expect(formatFileRefs([])).toBe('');
    expect(formatFileRefs(['', '  '])).toBe('');
  });

  it('drops repeats, and writes a name with a space as code in every style', () => {
    expect(formatFileRefs(['a.ts', 'a.ts', 'my notes.md'], 'at')).toBe('Files: @a.ts `my notes.md`');
    expect(formatFileRefs(['we`ird.ts'])).toBe("File: `we'ird.ts`");
    expect(formatFileRefs(['a\nb.ts'])).toBe('File: `a b.ts`');
  });

  it('lists at most twenty and says how many were left out', () => {
    const many = Array.from({ length: MAX_FILE_REFS + 5 }, (_, i) => `src/f${i}.ts`);
    const line = formatFileRefs(many);
    expect(line.match(/`/g)).toHaveLength(MAX_FILE_REFS * 2);
    expect(line.endsWith('(and 5 more not listed)')).toBe(true);
  });

  it.each(['plain', 'at', 'hash'] as const)('a %s reference survives a rewrite in every mode', async (style) => {
    const line = formatFileRefs(['src/componets/UserCard.tsx', 'utils/formater.ts'], style);
    for (const mode of ['fix', 'improve', 'detailed'] as const) {
      const out = await polish(`teh page is blank after sign in. fix it. dont change the api\n\n${line}`, mode);
      expect(out).toContain(line.replace(/^Files: /, ''));
    }
  });

  it('a #file: mention is locked whole', () => {
    const protection = protect('look at #file:src/app.ts, then #file:README.md.', () => 0.5);
    expect([...protection.literals.values()]).toEqual(['#file:src/app.ts', '#file:README.md']);
    expect(restore(protection.text, protection)).toBe('look at #file:src/app.ts, then #file:README.md.');
    // A heading or an issue number is not a file mention.
    expect([...protect('# file: notes and #42', () => 0.5).literals.values()]).toEqual([]);
  });
});

describe('selected code', () => {
  it('wraps the selection in a fence with its file and lines', () => {
    expect(formatSelection('src/app.ts', 10, 12, 'const a = 1;\nconst b = 2;\n', 'typescript')).toEqual({
      kind: 'block',
      text: 'Selected code from `src/app.ts`, lines 10 to 12:\n```typescript\nconst a = 1;\nconst b = 2;\n```',
    });
    expect(formatSelection('a.py', 3, 3, 'x = 1', 'python')).toEqual({ kind: 'block', text: 'Selected code from `a.py`, line 3:\n```python\nx = 1\n```' });
  });

  it('keeps indentation, drops only blank lines around it, and normalises line endings', () => {
    const block = formatSelection('a.ts', 1, 3, '\r\n    if (x) {\r\n      y();\r\n    }\r\n\r\n', 'typescript');
    expect(block).toEqual({ kind: 'block', text: 'Selected code from `a.ts`, lines 1 to 3:\n```typescript\n    if (x) {\n      y();\n    }\n```' });
  });

  it('uses the other fence when the code holds one, and refuses when it holds both', () => {
    const markdown = formatSelection('README.md', 1, 3, '```js\nlet a;\n```', 'markdown');
    expect(markdown.kind === 'block' && markdown.text.split('\n')[1]).toBe('~~~markdown');
    expect(formatSelection('README.md', 1, 6, '```js\nlet a;\n```\n~~~\nb\n~~~', 'markdown')).toEqual({ kind: 'fences' });
  });

  it('refuses an empty or oversized selection instead of cutting it', () => {
    expect(formatSelection('a.ts', 1, 1, '   \n ', 'typescript')).toEqual({ kind: 'empty' });
    expect(formatSelection('a.ts', 1, 900, 'x'.repeat(MAX_SELECTION_CHARS + 1), 'typescript')).toEqual({ kind: 'tooLong' });
    expect(formatSelection('a.ts', 1, 900, 'x'.repeat(MAX_SELECTION_CHARS), 'typescript').kind).toBe('block');
  });

  it('leaves out a language id that is not a plain word, and bad line numbers', () => {
    expect(formatSelection('', 0, -1, 'x', 'ts"\n```')).toEqual({ kind: 'block', text: 'Selected code:\n```\nx\n```' });
    const plain = formatSelection('notes.txt', 1, 1, 'x', 'plaintext');
    expect(plain.kind === 'block' && plain.text).toBe('Selected code from `notes.txt`, line 1:\n```\nx\n```');
  });

  it('the block comes back from the engine character for character', async () => {
    const code = 'function getUsrName(user) {\n  retrun user.profile.name // teh bug\n}';
    const block = formatSelection('src/componets/UserCard.tsx', 4, 6, code, 'typescriptreact');
    expect(block.kind).toBe('block');
    if (block.kind !== 'block') return;
    for (const mode of ['fix', 'improve', 'detailed'] as const) {
      const out = await polish(`this funtion returns undefined wen the profile is null. fix it\n\n${block.text}`, mode);
      expect(out).toContain(block.text);
      expect(out).toContain('This function returns undefined when the profile is null.');
    }
  });
});

describe('changed files', () => {
  it('names the branch and the files, sorted, with no contents', () => {
    expect(formatChangedFiles('feature/login', ['src\\b.ts', 'src/a.ts', 'src/a.ts'])).toBe(
      'Git branch: `feature/login`\nFiles with uncommitted changes: `src/a.ts`, `src/b.ts`',
    );
    expect(formatChangedFiles('main', [])).toBe('Git branch: `main`');
    expect(formatChangedFiles(undefined, ['a.ts'])).toBe('Files with uncommitted changes: `a.ts`');
    expect(formatChangedFiles(undefined, [])).toBe('');
    expect(formatChangedFiles('we`ird\nname', [])).toBe("Git branch: `we'ird name`");
  });

  it('lists at most thirty', () => {
    const files = Array.from({ length: MAX_CHANGED_FILES + 7 }, (_, i) => `f${String(i).padStart(2, '0')}.ts`);
    expect(formatChangedFiles('main', files).endsWith('(and 7 more not listed)')).toBe(true);
  });

  it('the block survives a rewrite', async () => {
    const block = formatChangedFiles('fix/login-crash', ['src/auth/login.ts', 'tests/login.test.ts']);
    for (const mode of ['fix', 'improve', 'detailed'] as const) {
      const out = await polish(`teh page is blank after sign in. fix it. dont change the api\n\n${block}`, mode);
      for (const literal of ['`fix/login-crash`', '`src/auth/login.ts`', '`tests/login.test.ts`']) expect(out).toContain(literal);
    }
  });
});

describe('paths named in a prompt', () => {
  it.each([
    ['fix src/componets/UserCard.tsx and utils/formater.ts', ['src/componets/UserCard.tsx', 'utils/formater.ts']],
    // A path that climbs out of the project is not looked up.
    ['see ./src/app.ts, then ../shared/util.py.', ['./src/app.ts']],
    ['in `src/a.ts` and (src/b.test.ts)', ['src/a.ts', 'src/b.test.ts']],
    ['@src/auth/login.ts and #file:src/utils/session.ts', ['src/auth/login.ts', 'src/utils/session.ts']],
    ['windows style src\\pages\\Home.vue please', ['src\\pages\\Home.vue']],
    ['twice src/a.ts and ./src/a.ts', ['src/a.ts']],
    ['app/(shop)/[id]/page.tsx is the route', ['app/(shop)/[id]/page.tsx']],
  ])('finds the paths in "%s"', (text, expected) => {
    expect(findNamedPaths(text)).toEqual(expected);
  });

  it.each([
    'open https://example.com/docs/guide.html and http://localhost:3000/api/users.json',
    'the file /usr/local/lib/node.so and C:\\Users\\dev\\app\\main.ts and ~/notes/todo.md',
    'see github.com/foo/bar.git or example.org/a/b.html',
    'use and/or, client/server, input/output, 1/2.5 and v1.2/v1.3',
    'bare names like app.ts and README.md are not looked up',
    'a glob src/**/*.ts and a range a/b..c',
    '```\nimport x from "src/not/checked.ts"\n```',
  ])('finds nothing in "%s"', (text) => {
    expect(findNamedPaths(text)).toEqual([]);
  });

  it('gives up on a huge paste and stops at twenty', () => {
    expect(findNamedPaths(`src/a.ts ${'x '.repeat(10_001)}`)).toEqual([]);
    const many = Array.from({ length: 30 }, (_, i) => `src/f${i}.ts`).join(' ');
    expect(findNamedPaths(many)).toHaveLength(MAX_NAMED_PATHS);
  });

  it('normalises a path and refuses one that leaves the project', () => {
    expect(normalizePath('./src\\a/../b/c.ts')).toBe('src/b/c.ts');
    expect(normalizePath('../x/a.ts')).toBeUndefined();
    expect(normalizePath('a/../../x.ts')).toBeUndefined();
    expect(normalizePath('./')).toBeUndefined();
  });

  it('measures typing distance, counting a swap as one', () => {
    expect(editDistance('componets', 'components')).toBe(1);
    expect(editDistance('formater', 'formatter')).toBe(1);
    expect(editDistance('recieve', 'receive')).toBe(1);
    expect(editDistance('abc', 'abc')).toBe(0);
    expect(editDistance('abc', 'xyz')).toBe(3);
    expect(editDistance('a', 'abcdefgh', 2)).toBe(3);
  });

  it('suggests a name only when exactly one is close', () => {
    expect(closestName('componets', ['components', 'pages', 'hooks'])).toBe('components');
    expect(closestName('usercard.tsx', ['UserCard.tsx', 'UserList.tsx'])).toBe('UserCard.tsx');
    expect(closestName('test', ['tests', 'text'])).toBeUndefined();
    expect(closestName('api', ['app', 'lib'])).toBe('app');
    expect(closestName('zzz', ['components'])).toBeUndefined();
    expect(closestName('utils', ['utils'])).toBeUndefined();
    expect(closestName('utils', [])).toBeUndefined();
  });

  const project = (files: string[]): FolderReader & { lists: string[] } => {
    const all = new Set<string>();
    for (const file of files) {
      const parts = file.split('/');
      for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join('/'));
    }
    const reader = {
      lists: [] as string[],
      exists: (relativePath: string) => Promise.resolve(all.has(relativePath)),
      list(folder: string) {
        reader.lists.push(folder);
        const prefix = folder ? `${folder}/` : '';
        const inside = [...all].filter((entry) => entry.startsWith(prefix) && !entry.slice(prefix.length).includes('/'));
        return Promise.resolve(inside.map((entry) => entry.slice(prefix.length)));
      },
    };
    return reader;
  };

  it('reports nothing for paths that exist', async () => {
    const reader = project(['src/components/UserCard.tsx', 'utils/formatter.ts']);
    expect(await checkNamedPaths(['src/components/UserCard.tsx', './utils/formatter.ts'], reader)).toEqual([]);
    expect(reader.lists).toEqual([]);
  });

  it('suggests the real path for a mistyped folder and file', async () => {
    const reader = project(['src/components/UserCard.tsx', 'src/components/UserList.tsx', 'utils/formatter.ts', 'README.md']);
    expect(await checkNamedPaths(['src/componets/UserCard.tsx', 'utils/formater.ts', 'src/componets/usercard.tsx'], reader)).toEqual([
      { typed: 'src/componets/UserCard.tsx', suggestion: 'src/components/UserCard.tsx' },
      { typed: 'utils/formater.ts', suggestion: 'utils/formatter.ts' },
      { typed: 'src/componets/usercard.tsx', suggestion: 'src/components/UserCard.tsx' },
    ]);
    // Only the folders on the way to a named path were listed.
    expect(new Set(reader.lists)).toEqual(new Set(['src', 'src/components', 'utils']));
  });

  it('reports a new or unknown file without a suggestion, and skips a path outside the project', async () => {
    const reader = project(['src/app.ts']);
    expect(await checkNamedPaths(['src/pages/NewPage.tsx', 'docs/plan.md', '../other/x.ts'], reader)).toEqual([
      { typed: 'src/pages/NewPage.tsx' },
      { typed: 'docs/plan.md' },
    ]);
  });

  it('words the tip for both cases and shows at most three', () => {
    const tips = describeMissingPaths([{ typed: 'a/b.ts', suggestion: 'a/bb.ts' }, { typed: 'c/d.ts' }, { typed: 'e/f.ts' }, { typed: 'g/h.ts' }]);
    expect(tips).toEqual([
      '`a/b.ts` was not found in this project. Did you mean `a/bb.ts`?',
      '`c/d.ts` was not found in this project. Check the spelling, or ignore this if the file is new.',
      '`e/f.ts` was not found in this project. Check the spelling, or ignore this if the file is new.',
    ]);
  });
});

describe('saved prompts: pin, back up, import', () => {
  const make = (n: number): SavedPrompt[] => Array.from({ length: n }, (_, i) => ({ id: `id${i}`, name: `Prompt ${i}`, text: `text ${i}`, saved: i }));
  const content = (list: readonly SavedPrompt[]) => list.map(({ name, text, saved, pinned }) => ({ name, text, saved, pinned }));

  it('pins to the top and unpins again', () => {
    const list = make(3);
    const pinned = togglePinned(list, 'id2');
    expect(savedItems(pinned).map((item) => [item.id, item.pinned])).toEqual([
      ['id2', true],
      ['id0', false],
      ['id1', false],
    ]);
    expect(togglePinned(pinned, 'id2')).toEqual(list);
    expect(togglePinned(list, 'missing')).toEqual(list);
    // The pin survives the stored form, and anything but true is not a pin.
    expect(parseLibrary(JSON.parse(JSON.stringify(pinned)))).toEqual(pinned);
    expect(parseLibrary([{ id: 'a1', name: 'n', text: 't', saved: 1, pinned: 'yes' }])).toEqual([{ id: 'a1', name: 'n', text: 't', saved: 1 }]);
  });

  it('saving again under the same name keeps the pin', () => {
    const pinned = togglePinned(make(2), 'id1');
    const result = addSaved(pinned, 'prompt 1', 'new text', 9, 'newid');
    expect(result.kind === 'saved' && result.list[0]).toEqual({ id: 'newid', name: 'prompt 1', text: 'new text', saved: 9, pinned: true });
  });

  it('a backup holds every prompt and no ids, and comes back the same', () => {
    const list = togglePinned(make(3), 'id1');
    const file = serializeLibrary(list);
    const parsed = JSON.parse(file);
    expect(parsed.format).toBe(LIBRARY_FILE_FORMAT);
    expect(parsed.version).toBe(1);
    expect(file).not.toContain('"id"');
    let n = 0;
    const back = importLibrary([], file, () => `new${n++}`);
    expect(back.kind).toBe('imported');
    if (back.kind !== 'imported') return;
    expect(back).toMatchObject({ added: 3, same: 0, renamed: 0, skipped: 0 });
    expect(content(back.list)).toEqual(content(list));
  });

  it('reproduces the browser download used by the extension host', async () => {
    const fixture = readFileSync(join(__dirname, '..', 'fixtures', 'playground.json'), 'utf8');
    const text = await polish('review {{file}} for typos and fix teh errors', 'fix');
    const file = preparePromptFile('Review typos', text, Date.parse('2026-12-29T12:00:00Z'));
    expect(file.ok && JSON.parse(file.content)).toEqual(JSON.parse(fixture));
  });

  it('passes only a named result from the playground to the editor and keeps template blanks intact', () => {
    const text = 'Review {{file}}.\nKeep “<input>” and مرحبا unchanged. 🧪';
    const file = preparePromptFile('  Review\u202e  logs  ', text, 123);
    expect(file.ok).toBe(true);
    if (!file.ok) return;
    const prompt = { name: 'Review logs', text, saved: 123 };
    expect(JSON.parse(file.content)).toEqual({ format: 'promptpolish-library', version: 1, prompts: [prompt] });
    expect(importLibrary([], file.content, () => 'local')).toEqual({
      kind: 'imported', added: 1, same: 0, renamed: 0, skipped: 0, list: [{ ...prompt, id: 'local' }],
    });
  });

  it('round trips the maximum size without cutting the prompt', () => {
    const text = '🧪'.repeat(MAX_SAVED_CHARS / 2);
    const name = 'A'.repeat(MAX_SAVED_NAME);
    const file = preparePromptFile(name, text, 1);
    expect(file.ok && importLibrary([], file.content)).toMatchObject({ added: 1, list: [{ name, text }] });
    expect(preparePromptFile(name, text + 'a', 1)).toMatchObject({ ok: false });
    expect(preparePromptFile(name + 'a', text, 1)).toMatchObject({ ok: false });
  });

  it('refuses blank prompts and names, including names made entirely of control characters', () => {
    expect(preparePromptFile('\u202e \t', 'hello', 1)).toMatchObject({ ok: false });
    expect(preparePromptFile('Review', '\n \t ', 1)).toMatchObject({ ok: false });
  });

  it('blocks possible credentials in either exported field without returning their value', () => {
    const value = 'synthetic' + '789123';
    const secret = `password=${value}`;
    for (const [name, text] of [[secret, 'Review'], ['Review', secret], [`password=\u200b${value}`, 'Review']]) {
      const file = preparePromptFile(name, text, 1);
      expect(file).toMatchObject({ ok: false, message: expect.stringContaining('password') });
      expect(JSON.stringify(file)).not.toContain(value);
    }
    expect(preparePromptFile('Review', 'password={{password}}', 1).ok).toBe(true);
  });

  it.each([undefined, null, '1', 0, 2])('requires version 1, refusing %s before importing any prompts', (version) => {
    const file = JSON.stringify({ format: LIBRARY_FILE_FORMAT, version, prompts: [{ name: 'Valid', text: 'Review' }] });
    expect(importLibrary([], file, () => { throw new Error('unexpected write'); })).toEqual({ kind: 'unsupportedVersion' });
  });

  it('recognizes a previously renamed copy even in a full library or after a lower suffix is deleted', () => {
    const list = togglePinned(make(LIBRARY_LIMIT - 2), 'id0');
    const file = serializeLibrary([
      { id: 'a', name: 'Prompt 0', text: 'other', saved: 1 },
      { id: 'b', name: 'PROMPT 0', text: 'new', saved: 2 },
      { id: 'c', name: 'Prompt 0', text: 'new', saved: 3 },
    ]);
    const first = importLibrary(list, file);
    expect(first).toMatchObject({ kind: 'imported', added: 2, same: 1, renamed: 2, skipped: 0 });
    if (first.kind !== 'imported') return;
    expect(first.list.slice(0, list.length)).toEqual(list);
    expect(first.list.at(-1)?.name).toBe('PROMPT 0 (imported 2)');
    expect(importLibrary(first.list, file)).toMatchObject({ added: 0, same: 3, renamed: 0, skipped: 0, list: first.list });
    const gap = first.list.filter((item) => item.name !== 'Prompt 0 (imported)');
    const again = preparePromptFile('Prompt 0', 'new', 4);
    expect(again.ok && importLibrary(gap, again.content)).toMatchObject({ added: 0, same: 1, list: gap });
  });

  it('keeps distinct names for identical text and bounds a renamed long name', () => {
    const name = 'A'.repeat(65) + '🧪' + 'A'.repeat(MAX_SAVED_NAME - 67);
    const original = [{ id: 'a', name, text: 'first', saved: 0 }];
    const file = serializeLibrary([{ id: 'b', name, text: 'next', saved: 0 }, { id: 'c', name: 'Another name', text: 'next', saved: 0 }]);
    const imported = importLibrary(original, file);
    expect(imported).toMatchObject({ added: 2, renamed: 1, same: 0 });
    if (imported.kind !== 'imported') return;
    expect(imported.list[1].name.length).toBeLessThanOrEqual(MAX_SAVED_NAME);
    expect(imported.list[1].name).toBe('A'.repeat(65) + ' (imported)');
    expect(importLibrary(imported.list, file)).toMatchObject({ added: 0, same: 2 });
  });

  it('importing changes nothing that is already saved', () => {
    const list = make(2);
    const file = JSON.stringify({
      format: LIBRARY_FILE_FORMAT,
      version: 1,
      prompts: [
        { name: 'PROMPT 0', text: 'text 0', saved: 5 },
        { name: 'Prompt 1', text: 'different text', saved: 6 },
        { name: 'Brand new', text: 'hello', saved: 7 },
        { name: '', text: 'no name' },
        { name: 'No text', text: '   ' },
        'junk',
        null,
      ],
    });
    let n = 0;
    const result = importLibrary(list, file, () => `imp${n++}`);
    expect(result.kind).toBe('imported');
    if (result.kind !== 'imported') return;
    expect(result).toMatchObject({ added: 2, same: 1, renamed: 1, skipped: 4 });
    expect(result.list.slice(0, 2)).toEqual(list);
    expect(result.list.slice(2).map((entry) => entry.name)).toEqual(['Prompt 1 (imported)', 'Brand new']);
  });

  it('stops at the limit and counts the rest as skipped', () => {
    const file = serializeLibrary(Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, name: `Extra ${i}`, text: `t${i}`, saved: i })));
    const result = importLibrary(make(LIBRARY_LIMIT - 4), file);
    expect(result.kind === 'imported' && [result.added, result.skipped, result.list.length]).toEqual([4, 6, LIBRARY_LIMIT]);
  });

  it.each([
    ['not json', 'notALibrary'],
    ['[]', 'notALibrary'],
    ['{"format":"other","prompts":[]}', 'notALibrary'],
    [`{"format":"${LIBRARY_FILE_FORMAT}","prompts":"x"}`, 'notALibrary'],
    ['null', 'notALibrary'],
    ['x'.repeat(MAX_LIBRARY_FILE_CHARS + 1), 'tooLarge'],
  ])('refuses the file %s', (file, kind) => {
    expect(importLibrary([], file).kind).toBe(kind);
  });

  it('reads a file that starts with a byte-order mark, and never reuses an id', () => {
    const file = `\ufeff${serializeLibrary(make(2))}`;
    const result = importLibrary([{ id: 'same', name: 'Mine', text: 'mine', saved: 0 }], file, () => 'same');
    expect(result.kind).toBe('imported');
    if (result.kind !== 'imported') return;
    expect(result.added).toBe(2);
    expect(new Set(result.list.map((entry) => entry.id)).size).toBe(result.list.length);
  });
});

describe('export as a command file', () => {
  it('knows five kinds', () => {
    expect(EXPORT_TARGETS.map((target) => target.kind)).toEqual(['markdown', 'claude', 'copilot', 'codex', 'gemini']);
    expect(isExportKind('claude')).toBe(true);
    expect(isExportKind('cursor')).toBe(false);
  });

  it.each([
    ['Fix the Login Bug!', 'fix-the-login-bug'],
    ['  Café  déjà vu  ', 'cafe-deja-vu'],
    ['../../etc/passwd', 'etc-passwd'],
    ['!!!', ''],
    ['اردو', ''],
    ['a'.repeat(80), 'a'.repeat(48)],
  ])('turns the name "%s" into the file name "%s"', (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  const text = 'Review the diff for security problems.\nSkip style. Look at {{file name}} first.';

  it('writes plain Markdown with the prompt exactly', () => {
    expect(buildExport('markdown', 'Security review', text)).toEqual({ kind: 'file', relativePath: 'security-review.md', content: `${text}\n` });
  });

  it('writes a Claude Code skill', () => {
    expect(buildExport('claude', 'Security review', text)).toEqual({
      kind: 'file',
      relativePath: '.claude/skills/security-review/SKILL.md',
      content: `---\ndescription: "Security review"\n---\n\n${text}\n`,
    });
  });

  it('writes a Copilot prompt file and turns blanks into input variables', () => {
    expect(buildExport('copilot', 'Security review', text)).toEqual({
      kind: 'file',
      relativePath: '.github/prompts/security-review.prompt.md',
      content: '---\ndescription: "Security review"\n---\n\nReview the diff for security problems.\nSkip style. Look at ${input:file_name} first.\n',
    });
  });

  it('writes a Codex skill with the name it requires', () => {
    const file = buildExport('codex', 'Security review', text);
    expect(file.kind === 'file' && file.relativePath).toBe('.agents/skills/security-review/SKILL.md');
    expect(file.kind === 'file' && file.content.startsWith('---\nname: security-review\ndescription: "Security review"\n---\n\n')).toBe(true);
  });

  it('writes a Gemini CLI command as TOML that holds the text exactly', () => {
    expect(buildExport('gemini', 'Say "hi" \\ there', 'Use the path C:\\temp and say "ok".')).toEqual({
      kind: 'file',
      relativePath: '.gemini/commands/say-hi-there.toml',
      content: 'description = "Say \\"hi\\" \\\\ there"\nprompt = \'\'\'\nUse the path C:\\temp and say "ok".\n\'\'\'\n',
    });
    const tricky = buildExport('gemini', 'x', "three ''' quotes and a \\ slash");
    expect(tricky.kind === 'file' && tricky.content).toBe('description = "x"\nprompt = """\nthree \'\'\' quotes and a \\\\ slash\n"""\n');
  });

  it('keeps a description on one line whatever the name holds', () => {
    const file = buildExport('claude', 'line one\nline: two "quoted" \\', 'body');
    expect(file.kind === 'file' && file.content.split('\n')[1]).toBe('description: "line one line: two \\"quoted\\" \\\\"');
  });

  it('refuses an empty prompt, an oversized one, and a name with nothing usable', () => {
    expect(buildExport('claude', 'x', '  \n ')).toEqual({ kind: 'empty' });
    expect(buildExport('claude', 'x', 'y'.repeat(MAX_EXPORT_CHARS + 1))).toEqual({ kind: 'tooLong' });
    expect(buildExport('claude', '???', 'body')).toEqual({ kind: 'noName' });
  });
});

describe('new tips', () => {
  const tip = (text: string, start: string) => checkPrompt(text).some((line) => line.startsWith(start));
  const CLASH = /both short and detailed|no new libraries and also|leave the tests alone/;

  it('points out a code block that never closes, in any language', () => {
    expect(tip('fix this in src/a.ts\n```ts\nconst a = 1;', 'A code block is opened')).toBe(true);
    expect(tip('arregla esto en src/a.ts por favor que no funciona nada\n~~~\ncodigo', 'A code block is opened')).toBe(true);
    expect(tip('fix this in src/a.ts\n```ts\nconst a = 1;\n```', 'A code block is opened')).toBe(false);
    expect(tip('fix this\n```\na\n```\nand\n~~~\nb\n~~~', 'A code block is opened')).toBe(false);
    // A tilde fence inside a backtick block is text, not a second block.
    expect(tip('fix this\n```\n~~~\n```', 'A code block is opened')).toBe(false);
  });

  it.each([
    'keep it short but explain everything in detail in src/a.ts',
    'do not add any new libraries. also npm install lodash for src/util.ts',
    "don't touch the tests in src/a.ts. Then add tests for the new branch.",
  ])('points out a contradiction in "%s"', (text) => {
    expect(checkPrompt(text).some((line) => CLASH.test(line))).toBe(true);
  });

  it.each([
    'give a short summary of src/a.ts',
    'explain src/a.ts in detail',
    'do not add new libraries to src/a.ts',
    'add tests for src/a.ts and run the tests',
  ])('sees no contradiction in "%s"', (text) => {
    expect(checkPrompt(text).some((line) => CLASH.test(line))).toBe(false);
  });

  it('points out a prompt that only says what not to do', () => {
    expect(tip("don't use classes in src/a.ts. never add comments. avoid any new files. no console logs.", 'Mostly says what not to do')).toBe(true);
    expect(tip("refactor src/a.ts into hooks. don't change the props. keep the tests passing. rename nothing public.", 'Mostly says what not to do')).toBe(false);
    expect(tip("fix the crash in src/a.ts. don't change the api.", 'Mostly says what not to do')).toBe(false);
  });

  it('points out unsure wording', () => {
    expect(tip('maybe add caching to src/api.ts if possible', 'Unsure wording (maybe, if possible)')).toBe(true);
    expect(tip('add caching to src/api.ts if possible', 'Unsure wording')).toBe(false);
    expect(tip('add caching to src/api.ts', 'Unsure wording')).toBe(false);
  });
});

describe('contractions typed with a letter missing', () => {
  it.each([
    ['the login buton dosnt work', "The login button doesn't work."],
    ['it dosent load', "It doesn't load."],
    ['i didint change anything', "I didn't change anything."],
    ['it coudnt connect and shoudnt retry', "It couldn't connect and shouldn't retry."],
    ['by dint of retries it works', 'By dint of retries it works.'],
  ])('"%s" becomes "%s"', async (typed, fixed) => {
    expect(await polish(typed, 'fix')).toBe(fixed);
  });

  it('never turns a typo into an old-fashioned word, and leaves such a word alone when typed', () => {
    const speller = new Speller(words);
    const old = ['dost', 'doth', 'thou', 'thy', 'thee', 'hast', 'hath', 'wilt', 'shalt', 'art', 'ye'];
    for (const typo of ['dosnt', 'dotht', 'thoy', 'hasst', 'tehe', 'wiltt', 'shallt', 'arrt', 'yee']) {
      expect(old).not.toContain(speller.suggest(typo)?.word);
    }
    expect(speller.has('thou')).toBe(true);
    expect(speller.suggest('thou')).toBeUndefined();
  });
});

describe('MCP server', () => {
  const server = createMcpServer({ provider, version: '9.9.9' });
  const call = async (method: string, params?: unknown, id: number | string = 1) => (await server({ jsonrpc: '2.0', id, method, params })) as any;

  it('answers initialize with the version asked for, or its newest', async () => {
    for (const version of PROTOCOL_VERSIONS) {
      const reply = await call('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 't', version: '1' } });
      expect(reply.result.protocolVersion).toBe(version);
      expect(reply.result.capabilities).toEqual({ tools: { listChanged: false } });
      expect(reply.result.serverInfo).toMatchObject({ name: 'promptpolish', version: '9.9.9' });
    }
    expect((await call('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
    expect((await call('initialize')).result.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
  });

  it('echoes the request id, string or number', async () => {
    expect((await call('ping', undefined, 'abc')).id).toBe('abc');
    expect(await call('ping', undefined, 0)).toEqual({ jsonrpc: '2.0', id: 0, result: {} });
  });

  it('lists two read-only tools with object schemas', async () => {
    const { tools } = (await call('tools/list')).result;
    expect(tools.map((tool: any) => tool.name)).toEqual(['polish_prompt', 'check_prompt']);
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.inputSchema.required).toEqual(['prompt']);
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.openWorldHint).toBe(false);
      expect(tool.description.length).toBeGreaterThan(80);
    }
    expect(TOOLS).toHaveLength(2);
  });

  it('polishes a prompt and keeps its literals', async () => {
    const reply = await call('tools/call', {
      name: 'polish_prompt',
      arguments: { prompt: 'teh getUsrName funtion in src/componets/UserCard.tsx returns undefined. fix it. dont change the api', mode: 'detailed', format: 'markdown' },
    });
    const text: string = reply.result.content[0].text;
    expect(reply.result.isError).toBeUndefined();
    expect(text).toContain('getUsrName function in src/componets/UserCard.tsx');
    expect(text).toContain('## Goal');
    expect(text).toContain('## Constraints');
    expect(text).toContain('What changed:');
    expect(text).toContain('funtion → function');
  });

  it('defaults to improve mode and plain labels', async () => {
    const reply = await call('tools/call', { name: 'polish_prompt', arguments: { prompt: 'the page is blank after sign in. fix it. dont change the api' } });
    expect(reply.result.content[0].text).toContain("Constraints:\n- Don't change the api.");
  });

  it('checks a prompt', async () => {
    const reply = await call('tools/call', { name: 'check_prompt', arguments: { prompt: 'fix the login bug' } });
    const text: string = reply.result.content[0].text;
    expect(text).toContain('Task guess: Bug fix');
    expect(text).toContain('Missing: Where: a file, function, command or piece of code');
    expect(text).toContain('Tips:\n- ');
    const none = await call('tools/call', { name: 'check_prompt', arguments: { prompt: '' } });
    expect(none.result.content[0].text).toContain('No checklist');
  });

  it('reports a bad argument or an empty prompt as a tool error, not a crash', async () => {
    for (const args of [{}, { prompt: 5 }, { prompt: 'x', mode: 'turbo' }, { prompt: 'x', format: 'pdf' }, { prompt: '   ' }, { prompt: 'x'.repeat(60_001) }]) {
      const reply = await call('tools/call', { name: 'polish_prompt', arguments: args });
      expect(reply.result.isError).toBe(true);
      expect(reply.result.content[0].type).toBe('text');
    }
    expect((await call('tools/call', { name: 'check_prompt', arguments: { prompt: [] } })).result.isError).toBe(true);
  });

  it('never puts the prompt into an error', async () => {
    const reply = await call('tools/call', { name: 'polish_prompt', arguments: { prompt: `private-words-12345 ${'x'.repeat(60_001)}` } });
    expect(reply.result.isError).toBe(true);
    expect(JSON.stringify(reply)).not.toContain('private-words-12345');
  });

  it('answers protocol mistakes with the right error codes', async () => {
    expect((await call('tools/call', { name: 'rm_rf', arguments: {} })).error.code).toBe(-32602);
    expect((await call('tools/call', { name: 'polish_prompt', arguments: 'x' })).error.code).toBe(-32602);
    expect((await call('resources/list')).error.code).toBe(-32601);
    expect((await call('nope')).error.code).toBe(-32601);
    expect(((await server([{ jsonrpc: '2.0', id: 1, method: 'ping' }])) as any).error.code).toBe(-32600);
    expect(((await server({ id: 1, method: 'ping' })) as any).error.code).toBe(-32600);
    expect(((await server('ping')) as any).error.code).toBe(-32600);
    expect(((await server({ jsonrpc: '2.0', id: 4 })) as any).error.code).toBe(-32600);
    expect((parseErrorReply() as any).error.code).toBe(-32700);
  });

  it('says nothing back to a notification or a stray response', async () => {
    expect(await server({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeUndefined();
    expect(await server({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } })).toBeUndefined();
    expect(await server({ jsonrpc: '2.0', id: 7, result: {} })).toBeUndefined();
    expect(await server({ jsonrpc: '2.0', id: null, method: 'ping' })).toBeUndefined();
  });

  it('splits the input stream into whole lines', () => {
    const buffer = new LineBuffer(20);
    expect(buffer.push('{"a":1}\n{"b"')).toEqual(['{"a":1}']);
    expect(buffer.push(':2}\r\n\n  \n')).toEqual(['{"b":2}']);
    expect(buffer.push('')).toEqual([]);
    // A line over the limit is dropped and reported once, however many chunks it came in.
    expect(buffer.push('x'.repeat(30))).toEqual([]);
    expect(buffer.push('x'.repeat(30))).toEqual([]);
    expect(buffer.push('tail\n{"c":3}\n')).toEqual([null, '{"c":3}']);
    expect(buffer.push(`${'y'.repeat(25)}\nok\n`)).toEqual([null, 'ok']);
  });
});

describe('MCP setup text', () => {
  const file = 'C:\\Users\\dev\\.vscode\\extensions\\promptpolish.promptpolish-0.1.0\\dist\\mcp.js';
  const forward = 'C:/Users/dev/.vscode/extensions/promptpolish.promptpolish-0.1.0/dist/mcp.js';

  it('covers four clients', () => {
    expect(MCP_CLIENTS.map((client) => client.id)).toEqual(['claude-code', 'cursor', 'vscode', 'other']);
    expect(isMcpClient('cursor')).toBe(true);
    expect(isMcpClient('emacs')).toBe(false);
  });

  it('writes a terminal command for Claude Code', () => {
    expect(mcpSetup('claude-code', file)).toBe(`claude mcp add promptpolish -- node "${forward}"`);
    expect(mcpSetup('claude-code', '/home/dev/my "ext"/$x/mcp.js')).toBe('claude mcp add promptpolish -- node "/home/dev/my \\"ext\\"/\\$x/mcp.js"');
  });

  it('writes JSON in the shape each editor reads', () => {
    expect(JSON.parse(mcpSetup('cursor', file))).toEqual({ mcpServers: { promptpolish: { command: 'node', args: [forward] } } });
    expect(JSON.parse(mcpSetup('other', file))).toEqual(JSON.parse(mcpSetup('cursor', file)));
    expect(JSON.parse(mcpSetup('vscode', file))).toEqual({ servers: { promptpolish: { type: 'stdio', command: 'node', args: [forward] } } });
  });
});

describe('new panel messages', () => {
  it.each(['template', 'addInstructions', 'addSelection', 'addFiles', 'addChanges', 'exportPrompt'])('accepts %s with text', (type) => {
    expect(parseWebviewMessage({ type, text: 'hello' })).toEqual({ type, text: 'hello' });
    expect(parseWebviewMessage({ type })).toBeUndefined();
    expect(parseWebviewMessage({ type, text: 5 })).toBeUndefined();
    expect(parseWebviewMessage({ type, text: 'x'.repeat(500_001) })).toBeUndefined();
  });

  it('accepts pinning by id and the two backup messages, and drops extra fields', () => {
    expect(parseWebviewMessage({ type: 'pinSaved', id: 'abc123' })).toEqual({ type: 'pinSaved', id: 'abc123' });
    expect(parseWebviewMessage({ type: 'pinSaved', id: '../x' })).toBeUndefined();
    expect(parseWebviewMessage({ type: 'exportLibrary', path: 'C:/x' })).toEqual({ type: 'exportLibrary' });
    expect(parseWebviewMessage({ type: 'importLibrary', path: 'C:/x' })).toEqual({ type: 'importLibrary' });
    expect(parseWebviewMessage({ type: 'copyMcpSetup' })).toBeUndefined();
  });
});
