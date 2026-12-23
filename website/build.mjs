// Builds the static PromptPolish site into website/dist. No dependencies.
//
//   node website/build.mjs
//   SITE_URL=https://example.com node website/build.mjs   also writes canonical links, sitemap.xml and robots.txt
//
// Pages live in website/pages as HTML fragments that start with a
// <!--meta {...}--> comment. Example data comes from the evaluation results,
// so the site only ever shows rewrites that a model actually produced.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');
const siteUrl = (process.env.SITE_URL ?? '').replace(/\/$/, '');

const NAV = [
  ['index.html', 'Home'],
  ['modes.html', 'Modes'],
  ['examples.html', 'Examples'],
  ['get-started.html', 'Get started'],
  ['privacy.html', 'Privacy'],
  ['faq.html', 'FAQ'],
];

const EXAMPLE_IDS = ['paths-identifiers', 'code-block', 'exact-error', 'roman-urdu', 'spanish', 'ambiguity', 'negation', 'long-rambling'];
const EXAMPLE_TITLES = {
  'paths-identifiers': 'Paths and odd names',
  'code-block': 'Code block',
  'exact-error': 'Exact error message',
  'roman-urdu': 'Roman Urdu',
  spanish: 'Spanish',
  ambiguity: 'Ambiguous request',
  negation: 'Constraints',
  'long-rambling': 'Long request',
};
const MODE_LABELS = { fix: 'Fix only', improve: 'Improve', detailed: 'Detailed' };

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function layout(file, meta, body) {
  const nav = NAV.map(
    ([href, label]) => `<a href="${href}"${href === file ? ' aria-current="page"' : ''}>${label}</a>`,
  ).join('\n        ');
  const canonical = siteUrl ? `\n  <link rel="canonical" href="${siteUrl}/${file === 'index.html' ? '' : file}">` : '';
  const scripts = (meta.scripts ?? []).map((src) => `\n  <script src="${src}" defer></script>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(meta.title)}</title>
  <meta name="description" content="${escapeHtml(meta.description)}">
  <meta property="og:title" content="${escapeHtml(meta.title)}">
  <meta property="og:description" content="${escapeHtml(meta.description)}">
  <meta property="og:type" content="website">${canonical}
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'">
  <link rel="icon" href="assets/icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="assets/site.css">${scripts}
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="index.html">PromptPolish</a>
      <nav aria-label="Main">
        ${nav}
      </nav>
    </div>
  </header>
  <main id="main">
${body.trim()}
  </main>
  <footer class="site-footer">
    <div class="wrap">
      <p>PromptPolish 0.1.0 is an unreleased build. It is MIT licensed and has no telemetry.</p>
      <p>Tested on VS Code 1.151.1 (Windows). Not yet tested in Cursor or against a live provider account.</p>
    </div>
  </footer>
</body>
</html>
`;
}

function buildExamples() {
  const results = JSON.parse(readFileSync(join(here, '..', 'evals', 'results', '2026-12-22-claude-opus-subagents-30.json'), 'utf8'));
  const examples = [];
  for (const id of EXAMPLE_IDS) {
    const row = results.find((result) => result.id === id && result.policy === 'structured-1.1' && result.accepted);
    if (!row) continue;
    examples.push({
      id,
      title: EXAMPLE_TITLES[id],
      mode: MODE_LABELS[row.mode],
      before: row.original,
      after: row.improvedPrompt,
      changes: row.changes,
      warnings: row.warnings,
    });
  }
  return `window.PROMPTPOLISH_EXAMPLES = ${JSON.stringify(examples, null, 2)};\n`;
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'assets'), { recursive: true });
cpSync(join(here, 'assets'), join(dist, 'assets'), { recursive: true });
cpSync(join(here, '..', 'media', 'icon.svg'), join(dist, 'assets', 'icon.svg'));
writeFileSync(join(dist, 'assets', 'examples.js'), buildExamples());

const pages = readdirSync(join(here, 'pages')).filter((name) => name.endsWith('.html'));
for (const file of pages) {
  const source = readFileSync(join(here, 'pages', file), 'utf8');
  const match = source.match(/^<!--meta\s+([\s\S]*?)-->/);
  if (!match) throw new Error(`${file} has no <!--meta {...}--> header`);
  writeFileSync(join(dist, file), layout(file, JSON.parse(match[1]), source.slice(match[0].length)));
}

if (siteUrl) {
  const urls = pages.map((file) => `  <url><loc>${siteUrl}/${file === 'index.html' ? '' : file}</loc></url>`).join('\n');
  writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`);
}

console.log(`Built ${pages.length} pages into ${dist}${siteUrl ? ` for ${siteUrl}` : ' (no SITE_URL: canonical links, sitemap and robots.txt skipped)'}`);
