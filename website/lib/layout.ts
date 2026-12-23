// The page shell: head tags for search engines and link previews, the header,
// the footer, and the structured data blocks.
import { escapeHtml } from './render';

export const REPOSITORY = 'https://github.com/FarooqAzamdogar/prompt-polish';

/** Every page allows its own stylesheet, scripts and images, and nothing else. */
const CONTENT_SECURITY_POLICY = "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'";

const NAV: ReadonlyArray<readonly [file: string, label: string]> = [
  ['index.html', 'Home'],
  ['modes.html', 'Modes'],
  ['examples.html', 'Examples'],
  ['get-started.html', 'Get started'],
  ['privacy.html', 'Privacy'],
  ['faq.html', 'FAQ'],
];

export type StructuredData = 'software' | 'faq';

export interface PageMeta {
  title: string;
  description: string;
  /** Extra scripts for this page, as paths under the site root. */
  scripts: string[];
  /** Which schema.org block the page carries, if any. */
  structuredData: StructuredData | null;
}

export interface SiteInfo {
  /** Public address of the site without a trailing slash, or an empty string when it is not known. */
  url: string;
  version: string;
}

export function parseMeta(file: string, json: string): PageMeta {
  const value = JSON.parse(json) as unknown;
  if (typeof value !== 'object' || value === null) throw new Error(`${file}: the meta header is not an object`);
  const { title, description, scripts, structuredData } = value as Record<string, unknown>;
  if (typeof title !== 'string' || typeof description !== 'string') {
    throw new Error(`${file}: the meta header needs a "title" and a "description"`);
  }
  const scriptList = scripts === undefined ? [] : scripts;
  if (!Array.isArray(scriptList) || !scriptList.every((item): item is string => typeof item === 'string')) {
    throw new Error(`${file}: "scripts" must be a list of paths`);
  }
  const data = structuredData === undefined ? null : structuredData;
  if (data !== null && data !== 'software' && data !== 'faq') {
    throw new Error(`${file}: "structuredData" must be "software" or "faq"`);
  }
  return { title, description, scripts: scriptList, structuredData: data };
}

export function pageUrl(site: SiteInfo, file: string): string {
  return `${site.url}/${file === 'index.html' ? '' : file}`;
}

/** Text of an HTML fragment: tags removed, entities decoded, white space collapsed. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A JSON-LD data block. Browsers do not run it, so the script rule of the
 * content security policy does not apply. "<" is escaped so that no text in
 * the data can close the element early.
 */
function jsonLd(data: unknown): string {
  return `\n  <script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

function softwareData(site: SiteInfo, description: string): unknown {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'PromptPolish',
    description,
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'Editor extension',
    softwareVersion: site.version,
    softwareRequirements: 'Visual Studio Code 1.100 or later, or an editor built on that version or later',
    url: site.url ? pageUrl(site, 'index.html') : REPOSITORY,
    sameAs: [REPOSITORY],
    license: 'https://spdx.org/licenses/MIT.html',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    inLanguage: 'en',
    keywords:
      'prompt improver, prompt enhancer, prompt optimizer, prompt engineering, VS Code extension, Cursor, Claude Code, Codex, GitHub Copilot Chat, fix typos in AI prompts, works offline, no API key, open source',
    featureList: [
      'Corrects English spelling, punctuation and common wrong words in a prompt',
      'Groups sentences under goal, context, requirements, constraints and expected result',
      'Keeps code, file paths, URLs, identifiers and quoted error messages character for character',
      'Built-in engine runs on your computer with no API key, no account and no network request',
      'Optional rewriting by an LLM with your own Anthropic or OpenAI key, a local model, or the editor\u2019s models',
      'Copy, replace the selection, or type the prompt into a terminal you pick; nothing is submitted for you',
      'No telemetry',
    ],
  };
}

/** Builds FAQPage data from the page's own headings and answers, so the two cannot drift apart. */
function faqData(file: string, body: string): unknown {
  const entries = [...body.matchAll(/<h2>([\s\S]*?)<\/h2>\s*<p>([\s\S]*?)<\/p>/g)].map((match) => ({
    '@type': 'Question',
    name: textOf(match[1]),
    acceptedAnswer: { '@type': 'Answer', text: textOf(match[2]) },
  }));
  if (entries.length === 0) throw new Error(`${file}: no questions found for the FAQ data block`);
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: entries };
}

export function layout(file: string, meta: PageMeta, body: string, site: SiteInfo): string {
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === file ? ' aria-current="page"' : ''}>${label}</a>`).join('\n        ');
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  // A canonical link and og:url need the public address, which is only known when SITE_URL is set.
  const addressed = site.url
    ? `\n  <link rel="canonical" href="${pageUrl(site, file)}">\n  <meta property="og:url" content="${pageUrl(site, file)}">` +
      // Link previews only accept a picture given by its full address.
      `\n  <meta property="og:image" content="${site.url}/assets/social-card.png">\n  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">` +
      `\n  <meta property="og:image:alt" content="PromptPolish: a prompt improver for AI coding agents in VS Code and Cursor">\n  <meta name="twitter:image" content="${site.url}/assets/social-card.png">`
    : '';
  const scripts = ['assets/site.js', ...meta.scripts].map((src) => `\n  <script src="${escapeHtml(src)}" defer></script>`).join('');
  const data =
    meta.structuredData === 'software'
      ? jsonLd(softwareData(site, meta.description))
      : meta.structuredData === 'faq'
        ? jsonLd(faqData(file, body))
        : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fbfaf7">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#14130f">
  <meta property="og:site_name" content="PromptPolish">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta name="twitter:card" content="${site.url ? 'summary_large_image' : 'summary'}">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${description}">${addressed}
  <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
  <link rel="icon" href="assets/logo.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
  <link rel="stylesheet" href="assets/site.css">
  <script src="assets/boot.js"></script>${scripts}${data}
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="index.html"><img src="assets/logo.svg" width="28" height="28" alt=""> PromptPolish</a>
      <nav aria-label="Main">
        ${nav}
        <a href="${REPOSITORY}">Source on GitHub</a>
      </nav>
    </div>
  </header>
  <main id="main">
${body.trim()}
  </main>
  <footer class="site-footer">
    <div class="wrap">
      <p>PromptPolish ${escapeHtml(site.version)} is not on a marketplace yet. It is open source under the MIT licence and has no telemetry.</p>
      <p>Tested on VS Code 1.151.1 (Windows). Not yet tested in Cursor or against a live provider account.</p>
      <p><a href="${REPOSITORY}">PromptPolish source code on GitHub</a></p>
    </div>
  </footer>
</body>
</html>
`;
}
