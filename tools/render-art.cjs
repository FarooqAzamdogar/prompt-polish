// Renders the PNG pictures from their SVG sources with a Chrome you already
// have. Run it after changing media/logo.svg or website/assets/social-card.svg:
//
//   node tools/render-art.cjs
//   CHROME_PATH="/path/to/chrome" node tools/render-art.cjs
//
// PNG is needed where SVG is not accepted: the extension's icon in the
// editor's extension list, the home-screen icon, and link previews.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const chrome = candidates.find((candidate) => fs.existsSync(candidate));
if (!chrome) throw new Error('Chrome was not found. Set CHROME_PATH to its program file.');

/** One picture: the SVG to draw, the PNG to write, and its size in pixels. */
const pictures = [
  ['media/logo.svg', 'media/icon.png', 256, 256],
  ['media/logo.svg', 'website/assets/apple-touch-icon.png', 180, 180],
  // For the publisher profile on the extension marketplace, which asks for 128 by 128.
  ['media/logo.svg', 'docs/assets/publisher-logo-128.png', 128, 128],
  ['website/assets/social-card.svg', 'website/assets/social-card.png', 1200, 630],
];

const scratch = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'promptpolish-art-'));
try {
  for (const [source, target, width, height] of pictures) {
    // A page that holds only the picture, at exactly the size wanted, on a see-through background.
    const page = path.join(scratch, `${path.basename(target)}.html`);
    // The picture is written into the page itself, not linked as an image, so that the site's
    // fonts apply to any text in it: a linked SVG cannot load a font.
    const font = (file) => pathToFileURL(path.join(root, 'website', 'assets', 'fonts', file));
    const fonts =
      `@font-face{font-family:Figtree;src:url("${font('figtree-latin-wght-normal.woff2')}") format("woff2");font-weight:300 900}` +
      `@font-face{font-family:"Instrument Sans";src:url("${font('instrument-sans-latin-wght-normal.woff2')}") format("woff2");font-weight:400 700}` +
      `@font-face{font-family:"Martian Mono";src:url("${font('martian-mono-latin-wght-normal.woff2')}") format("woff2");font-weight:100 800}`;
    const picture = fs.readFileSync(path.join(root, source), 'utf8').replace(/<svg\b/, `<svg style="display:block;width:${width}px;height:${height}px"`);
    fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${fonts}html,body{margin:0;background:transparent}</style>${picture}`);
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--allow-file-access-from-files',
        '--default-background-color=00000000',
        `--window-size=${width},${height}`,
        '--virtual-time-budget=4000',
        `--screenshot=${path.join(root, target)}`,
        String(pathToFileURL(page)),
      ],
      { stdio: 'ignore' },
    );
    console.log(`${target}  ${width}x${height}  ${fs.statSync(path.join(root, target)).size} bytes`);
  }
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
