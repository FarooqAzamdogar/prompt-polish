// Builds the static PromptPolish site into website/dist.
//
//   npm run site
//   SITE_URL=https://example.com npm run site   also writes canonical links, sitemap.xml and robots.txt
//
// Run it from the repository root (or pass the root as the first argument):
// paths are resolved from there, not from where this script was bundled to.
//
// Pages live in website/pages as HTML fragments that start with a
// <!--meta {...}--> comment. A fragment can pull in a generated block with
// <!--include name-->. Those blocks are made from the saved evaluation
// results, or by running the built-in engine from src/ right here, so the site
// only ever shows text that the engine or a model actually produced. The
// browser scripts in website/src are TypeScript, bundled here with esbuild.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { buildDemoData, findRow, loadLockedText, loadResults } from './lib/data';
import { buildLabData, loadEngine, polish } from './lib/engine';
import { buildFilm, filmMatches, renderFilm } from './lib/film';
import type { StageName } from './lib/lab';
import { renderStage } from './lib/lab';
import { renderPlayground } from './lib/playground';
import type { SiteInfo } from './lib/layout';
import { layout, pageUrl, parseMeta } from './lib/layout';
import { renderDemo, renderFlow, renderHero } from './lib/render';

/** The short prompt in the hero, and the long one the walk-through follows. */
const HERO_EXAMPLE = 'paths-identifiers';
const FLOW_EXAMPLE = 'long-rambling';

const root = resolve(process.argv[2] ?? process.cwd());
const source = join(root, 'website');
const dist = join(source, 'dist');
if (!existsSync(join(source, 'pages'))) {
  throw new Error(`No website/pages folder under ${root}. Run the build from the repository root.`);
}

function readVersion(): string {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as unknown;
  if (typeof manifest !== 'object' || manifest === null || !('version' in manifest) || typeof manifest.version !== 'string') {
    throw new Error('package.json has no version');
  }
  return manifest.version;
}

const site: SiteInfo = { url: (process.env.SITE_URL ?? '').replace(/\/$/, ''), version: readVersion() };

const results = loadResults(root);
const demoData = buildDemoData(results);

// The engine itself, run now, for the "how the engine works" pictures.
const engine = loadEngine(root);
const lab = await buildLabData(engine);
const stageInclude = (name: StageName, flipped: boolean, heading: 2 | 3) => () => renderStage(name, lab, { flipped, heading });

// The README's animated picture. It claims to show real engine output, so the
// engine is run on the prompt in the picture and the two are compared.
const film = buildFilm(readFileSync(join(root, 'docs', 'assets', 'demo.svg'), 'utf8'));
const filmCheck = await polish(engine, film.prompt, 'improve');
const filmVerified = film.mode === 'Improve mode' && filmMatches(film, filmCheck.text, filmCheck.changes);
if (!filmVerified) {
  console.warn('docs/assets/demo.svg no longer shows what the engine returns for its prompt. The site says so under the picture; redraw the picture to fix it.');
}

const includes: Readonly<Record<string, () => string>> = {
  hero: () => renderHero(findRow(results.builtin, HERO_EXAMPLE), loadLockedText(root, HERO_EXAMPLE)),
  flow: () => renderFlow(findRow(results.builtin, FLOW_EXAMPLE), loadLockedText(root, FLOW_EXAMPLE)),
  'demo-first': () => renderDemo(demoData, 1),
  'demo-all': () => renderDemo(demoData, demoData.examples.length),
  film: () => renderFilm(film, filmVerified),
  playground: renderPlayground,
  'lab-lock': stageInclude('lock', false, 2),
  'lab-spelling': stageInclude('spelling', true, 2),
  'lab-rules': stageInclude('rules', false, 2),
  'lab-sort': stageInclude('sort', true, 2),
  'lab-spelling-home': stageInclude('spelling', false, 3),
  'word-count': () => lab.wordCount.toLocaleString('en-US'),
  version: () => site.version,
};

function expandIncludes(file: string, html: string): string {
  return html.replace(/<!--include ([\w-]+)-->/g, (_, name: string) => {
    const render = includes[name];
    if (!render) throw new Error(`${file}: unknown include "${name}"`);
    return render();
  });
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'assets'), { recursive: true });
cpSync(join(source, 'assets'), join(dist, 'assets'), { recursive: true });
cpSync(join(root, 'media', 'logo.svg'), join(dist, 'assets', 'logo.svg'));
writeFileSync(join(dist, 'assets', 'film.css'), film.css);
// The engine's word list as a script of its own. The "Try it here" box asks
// for it, and for the engine, only when a visitor first uses the box, so no
// page pays for them up front. As a script from this site it needs no change
// to the content security policy.
const wordList = readFileSync(join(root, 'data', 'words-en.txt'), 'utf8').replace(/\r\n/g, '\n');
// Plain words and line breaks can sit in a template literal as they are, which is smaller than escaping every line break.
const wordsAsScript = /[`\\$]/.test(wordList) ? JSON.stringify(wordList) : `\`${wordList}\``;
writeFileSync(join(dist, 'assets', 'words.js'), `window.PromptPolishWords=${wordsAsScript};\n`);

// Browser scripts: TypeScript in, plain scripts out. The saved results are
// inlined into the demo script, so the pages make no request for them.
await build({
  entryPoints: {
    boot: join(source, 'src', 'boot.ts'),
    site: join(source, 'src', 'site.ts'),
    demo: join(source, 'src', 'demo.ts'),
    story: join(source, 'src', 'story.ts'),
    try: join(source, 'src', 'try.ts'),
    engine: join(source, 'src', 'engine-entry.ts'),
  },
  outdir: join(dist, 'assets'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  define: { __DEMO_DATA__: JSON.stringify(demoData) },
  logLevel: 'warning',
});

const pages = readdirSync(join(source, 'pages')).filter((name) => name.endsWith('.html'));
for (const file of pages) {
  const fragment = readFileSync(join(source, 'pages', file), 'utf8');
  const header = /^<!--meta\s+([\s\S]*?)-->/.exec(fragment);
  if (!header) throw new Error(`${file} has no <!--meta {...}--> header`);
  const body = expandIncludes(file, fragment.slice(header[0].length));
  writeFileSync(join(dist, file), layout(file, parseMeta(file, header[1]), body, site));
}

if (site.url) {
  const urls = pages.map((file) => `  <url><loc>${pageUrl(site, file)}</loc></url>`).join('\n');
  writeFileSync(
    join(dist, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
  );
  writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`);
}

console.log(
  `Built ${pages.length} pages into ${dist}${site.url ? ` for ${site.url}` : ' (no SITE_URL: canonical links, sitemap and robots.txt skipped)'}`,
);
