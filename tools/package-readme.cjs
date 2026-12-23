// Writes the README that goes inside the .vsix.
//
// The README on GitHub shows two animated SVG pictures. The extension
// packager refuses SVG images in a README, so the packaged copy is the same
// text with those pictures, and the lines that only make sense next to them,
// taken out.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const packaged = source
  .replace(/^[ \t]*<img\b[^>]*\.svg"[^>]*>[ \t]*\r?\n/gm, '')
  .replace(/^<sub>The text in this animation[^\n]*\r?\n/gm, '')
  .replace(/, and the two animations above were rendered in Chrome/, '')
  .replace(/\n{3,}/g, '\n\n');

if (/<img\b[^>]*\.svg/i.test(packaged) || /!\[[^\]]*\]\([^)]*\.svg\)/i.test(packaged)) {
  throw new Error('The packaged README still refers to an SVG image.');
}
fs.mkdirSync(path.join(root, 'out'), { recursive: true });
fs.writeFileSync(path.join(root, 'out', 'README.vsix.md'), packaged);
