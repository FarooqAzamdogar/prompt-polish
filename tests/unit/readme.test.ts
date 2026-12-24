import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rewritePrompt } from '../../src/core/rewrite';
import { OfflineProvider, parseWordList } from '../../src/providers/offline';

/**
 * The README shows an animation of a prompt being improved. These tests keep
 * it honest: the text in the picture must be what the built-in engine really
 * returns for that prompt, and every claim the README makes with a number or
 * a file name must still be true.
 */

const root = join(__dirname, '..', '..');
// Line endings are normalised: Git on Windows may check text files out with CRLF.
const read = (path: string) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const provider = new OfflineProvider(() => parseWordList(read('data/words-en.txt')));

/** The words of one group of the picture, in reading order. */
function groupText(svg: string, id: string): string {
  const group = new RegExp(`<g id="${id}">([\\s\\S]*?)</g>`).exec(svg)?.[1] ?? '';
  return [...group.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)]
    .map((match) => match[1].replace(/<[^>]+>/g, ''))
    .join(' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('the README animation', () => {
  const svg = read('docs/assets/demo.svg');

  it('shows the real output of the built-in engine for the prompt it shows', async () => {
    const prompt = groupText(svg, 'before');
    expect(prompt).toMatch(/^teh login buton dosnt work in src\/auth\/login\.ts/);
    const outcome = await rewritePrompt({ text: prompt, mode: 'improve', provider });
    expect(groupText(svg, 'after')).toBe(outcome.improvedPrompt.replace(/\s+/g, ' ').trim());
    expect(outcome.warnings).toEqual([]);
    // Every line of the change list in the picture is one the engine gave.
    const shown = [...svg.matchAll(/• ([^<]+)</g)].map((match) => match[1].trim());
    expect(shown.length).toBeGreaterThanOrEqual(3);
    for (const line of shown) expect(outcome.changes).toContain(line);
  });

  it('marks exactly the words the engine changed, and locks the path', () => {
    const before = new RegExp('<g id="before">([\\s\\S]*?)</g>').exec(svg)?.[1] ?? '';
    const marked = [...before.matchAll(/class="typo live">([^<]+)</g)].map((match) => match[1]);
    expect(marked).toEqual(['teh', 'buton', 'dosnt', 'i', 'dont', 'dashbord']);
    expect([...before.matchAll(/class="lock live">([^<]+)</g)].map((match) => match[1])).toEqual(['src/auth/login.ts']);
  });

  it.each(['docs/assets/demo.svg', 'docs/assets/flow.svg'])('%s is self-contained, described, and still for reduced motion', (file) => {
    const picture = read(file);
    expect(picture).toMatch(/<title id="[\w-]+">[^<]+<\/title>/);
    expect(picture).toMatch(/<desc id="[\w-]+">[^<]{80,}<\/desc>/);
    expect(picture).toContain('@media (prefers-reduced-motion: reduce)');
    expect(picture).not.toMatch(/<script|<foreignObject|<image\b|href=|url\(|@import|@font-face/i);
  });
});

describe('what the README says', () => {
  const readme = read('README.md');
  const manifest = JSON.parse(read('package.json')) as {
    version: string;
    contributes: { commands: Array<{ title: string }>; configuration: { properties: Record<string, { default?: unknown }> } };
  };

  it('names the version being built', () => {
    expect(readme).toContain(`**Status: version ${manifest.version}.**`);
    expect(readme).toContain(`promptpolish-${manifest.version}.vsix`);
  });

  it('lists every setting with its real default, and no setting that does not exist', () => {
    const properties = manifest.contributes.configuration.properties;
    const rows = [...readme.matchAll(/^\| ((?:`promptPolish\.[\w.]+`(?:, )?)+) \| (`[^`]*`|empty) \|/gm)];
    const documented = new Map<string, string>();
    for (const row of rows) for (const name of row[1].matchAll(/`(promptPolish\.[\w.]+)`/g)) documented.set(name[1], row[2]);
    expect([...documented.keys()].sort()).toEqual(Object.keys(properties).sort());
    for (const [name, shown] of documented) {
      const actual = properties[name].default;
      const empty = actual === '' || (Array.isArray(actual) && actual.length === 0) || (typeof actual === 'object' && actual !== null && Object.keys(actual).length === 0);
      expect(shown, name).toBe(empty ? 'empty' : `\`${String(actual)}\``);
    }
  });

  it('names commands that exist', () => {
    const titles = manifest.contributes.commands.map((command) => command.title);
    for (const match of readme.matchAll(/\*\*PromptPolish: ([^*]+)\*\*/g)) expect(titles, match[1]).toContain(match[1]);
  });

  it('links only to files that are in the repository', () => {
    const links = [...readme.matchAll(/\]\((?!https?:|#)([^)#\s]+)(?:#[^)]*)?\)/g), ...readme.matchAll(/<img src="([^"]+)"/g)].map((match) => match[1]);
    expect(links.length).toBeGreaterThan(8);
    for (const link of links) expect(existsSync(join(root, link)), link).toBe(true);
  });

  it('shows before-and-after examples that are what the engine returns', async () => {
    const section = readme.slice(readme.indexOf('## Before and after'), readme.indexOf('## Install'));
    const rows = [...section.matchAll(/^\| `([^`|]+)` \| `([^`|]+)` \| [^|\n]+\|$/gm)];
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const [, typed, shown] of rows) {
      expect((await rewritePrompt({ text: typed, mode: 'fix', provider })).improvedPrompt, typed).toBe(shown);
    }
    const blocks = [...section.matchAll(/```text\n([^\n]+)\n```/g)].map((match) => match[1]);
    expect((await rewritePrompt({ text: blocks[0], mode: 'fix', provider })).improvedPrompt).toBe(blocks[1]);
  });
});

describe('the logo and the link-preview picture', () => {
  it('the preview shows a before and after that the engine really gives', async () => {
    const card = read('website/assets/social-card.svg');
    const lines = [...card.matchAll(/<text\b[^>]*font-family="'Martian Mono'[^>]*>([\s\S]*?)<\/text>/g)].map((match) => match[1].replace(/<[^>]+>/g, ''));
    expect(lines).toHaveLength(2);
    expect((await rewritePrompt({ text: lines[0], mode: 'fix', provider })).improvedPrompt).toBe(lines[1]);
  });

  it('every picture the manifest, the README and the site point at exists, and the PNGs are PNGs', () => {
    const manifest = JSON.parse(read('package.json')) as { icon: string };
    expect(manifest.icon).toBe('media/icon.png');
    for (const file of ['media/icon.png', 'website/assets/apple-touch-icon.png', 'website/assets/social-card.png']) {
      expect(readFileSync(join(root, file)).subarray(1, 4).toString('latin1'), file).toBe('PNG');
    }
    const logo = read('media/logo.svg');
    expect(logo).toContain('<title id="logo-title">PromptPolish</title>');
    expect(logo).not.toMatch(/<script|<image\b|href=|@import/i);
    // The one-colour mark for the activity bar takes its colour from the editor.
    expect(read('media/icon.svg')).toContain('fill="currentColor"');
    // Flat: the logo uses no gradient, filter or picture.
    expect(logo).not.toMatch(/Gradient|<filter|<pattern/);
  });
});
