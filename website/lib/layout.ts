// The page shell: head tags for search engines and link previews, the header,
// the footer, and the structured data blocks.
import { escapeHtml } from './render';

export const REPOSITORY = 'https://github.com/FarooqAzamdogar/prompt-polish';
/** The extension's page on the VS Code Marketplace: the main way to install it. */
export const MARKETPLACE = 'https://marketplace.visualstudio.com/items?itemName=FarooqAzam.promptpolish';
/** The newest release on GitHub, with the .vsix file attached: the way to install in Cursor. */
export const LATEST_RELEASE = `${REPOSITORY}/releases/latest`;

/**
 * Every page allows its own stylesheets, scripts, images and fonts, and
 * nothing else. netlify.toml sends the same policy as a header; keep the two
 * in step.
 */
const CONTENT_SECURITY_POLICY = "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; font-src 'self'";

/** The heading font, fetched early because the first thing on every page is a heading. */
const HEADING_FONT = 'assets/fonts/figtree-latin-wght-normal.woff2';

/** Links in the top bar. The logo leads home, and "Get started" is the button at the end. */
const NAV: ReadonlyArray<readonly [file: string, label: string]> = [
  ['index.html#try-title', 'Playground'],
  ['how-it-works.html', 'How it works'],
  ['examples.html', 'Examples'],
  ['faq.html', 'FAQ'],
];
const GUIDES: typeof NAV = [['modes.html', 'Modes'], ['privacy.html', 'Privacy']];
const START: readonly [file: string, label: string] = ['get-started.html', 'Get started'];

export type StructuredData = 'software' | 'faq';

export interface PageMeta {
  title: string;
  description: string;
  /** Extra scripts for this page, as paths under the site root. */
  scripts: string[];
  /** Extra stylesheets for this page, as paths under the site root. */
  styles: string[];
  /** Which schema.org block the page carries, if any. */
  structuredData: StructuredData | null;
}

export interface SiteInfo {
  /** Public address of the site without a trailing slash, or an empty string when it is not known. */
  url: string;
  version: string;
}

function pathList(file: string, name: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === 'string')) {
    throw new Error(`${file}: "${name}" must be a list of paths`);
  }
  return value;
}

export function parseMeta(file: string, json: string): PageMeta {
  const value = JSON.parse(json) as unknown;
  if (typeof value !== 'object' || value === null) throw new Error(`${file}: the meta header is not an object`);
  const { title, description, scripts, styles, structuredData } = value as Record<string, unknown>;
  if (typeof title !== 'string' || typeof description !== 'string') {
    throw new Error(`${file}: the meta header needs a "title" and a "description"`);
  }
  const scriptList = pathList(file, 'scripts', scripts);
  const styleList = pathList(file, 'styles', styles);
  const data = structuredData === undefined ? null : structuredData;
  if (data !== null && data !== 'software' && data !== 'faq') {
    throw new Error(`${file}: "structuredData" must be "software" or "faq"`);
  }
  return { title, description, scripts: scriptList, styles: styleList, structuredData: data };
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
    installUrl: MARKETPLACE,
    downloadUrl: LATEST_RELEASE,
    sameAs: [REPOSITORY, MARKETPLACE],
    license: 'https://spdx.org/licenses/MIT.html',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    inLanguage: 'en',
    keywords:
      'prompt improver, prompt enhancer, prompt optimizer, prompt engineering, VS Code extension, Cursor, Claude Code, Codex, GitHub Copilot Chat, fix typos in AI prompts, works offline, no API key, open source',
    featureList: [
      'Corrects English spelling, punctuation and common wrong words in a prompt',
      'Groups sentences under goal, context, requirements, constraints and expected result',
      'Protects detected code, file paths, URLs, identifiers and quoted errors during a rewrite',
      'Review word replacements and save a playground result for VS Code',
      'Built-in engine runs on your computer with no API key, no account and no network request',
      'Optional rewriting by an LLM with your own Anthropic or OpenAI key, a local model, or the editor\u2019s models',
      'Copy, replace the selection, or type the prompt into a terminal you pick; nothing is submitted for you',
      'No telemetry',
    ],
  };
}

/** Builds FAQPage data from the page's own headings and answers, so the two cannot drift apart. */
function faqData(file: string, body: string): unknown {
  const entries = [...body.matchAll(/<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>/g)].map((match) => ({
    '@type': 'Question',
    name: textOf(match[1]),
    acceptedAnswer: { '@type': 'Answer', text: textOf(match[2]) },
  }));
  if (entries.length === 0) throw new Error(`${file}: no questions found for the FAQ data block`);
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: entries };
}

export function layout(file: string, meta: PageMeta, body: string, site: SiteInfo): string {
  const current = (href: string): string => (href === file ? ' aria-current="page"' : '');
  const navLink = ([href, label]: readonly [string, string]): string => {
    const target = file === 'index.html' ? href.replace('index.html#', '#') : href;
    return `<a href="${target}"${current(href)}>${label}</a>`;
  };
  const nav = NAV.map(navLink).join('\n        ');
  const footerNav = [...NAV, ...GUIDES, START].map(navLink).join('\n          ');
  const styles = ['assets/site.css', ...meta.styles].map((href) => `\n  <link rel="stylesheet" href="${escapeHtml(href)}">`).join('');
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
  <meta name="color-scheme" content="light">
  <meta name="theme-color" content="#f7f6f4">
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
  <link rel="preload" href="${HEADING_FONT}" as="font" type="font/woff2" crossorigin>${styles}
  <script src="assets/boot.js"></script>${scripts}${data}
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="index.html"${current('index.html')}><img src="assets/logo.svg" width="32" height="32" alt=""> PromptPolish</a>
      <button class="menu-toggle" type="button" aria-controls="main-nav" aria-expanded="false" aria-label="Menu" hidden>
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h18M3 16h18"/></svg>
      </button>
      <nav id="main-nav" aria-label="Main">
        ${nav}
        <a class="mobile-start" href="${START[0]}"${current(START[0])}>${START[1]}</a>
      </nav>
      <div class="theme-switch" role="group" aria-label="Colour theme" hidden>
        <button type="button" data-theme-choice="light" aria-pressed="true" aria-label="Light" title="Light">
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></svg>
        </button>
        <button type="button" data-theme-choice="dark" aria-pressed="false" aria-label="Dark" title="Dark">
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.6 14.2A9 9 0 0 1 9.8 3.4a9 9 0 1 0 10.8 10.8Z"/></svg>
        </button>
      </div>
      <a class="button is-small" href="${START[0]}"${current(START[0])}>${START[1]} <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></a>
    </div>
  </header>
  <main id="main" class="${file === 'index.html' ? 'home' : 'guide'}">
${body.trim()}
  </main>
  <footer class="site-footer">
    <div class="wrap">
      <div class="footer-top">
        <a class="brand" href="index.html"><img src="assets/logo.svg" width="32" height="32" alt=""> PromptPolish</a>
        <nav aria-label="Footer">
          ${footerNav}
          <a href="${REPOSITORY}">GitHub ↗</a>
        </nav>
      </div>
      <div class="footer-bottom">
        <span>PromptPolish ${escapeHtml(site.version)} · MIT license</span>
        <a href="privacy.html#site-title">No tracking or cookies</a>
      </div>
    </div>
  </footer>
</body>
</html>
`;
}
