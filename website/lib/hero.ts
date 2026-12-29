import { alignWords } from './align';
import type { Engine } from './engine';
import { polish } from './engine';
import { escapeHtml } from './render';

const EXAMPLES = [
  ['Spelling', 'fix teh login buton in src/login.ts. dont change the API'],
  ['Steps', 'review src/app.ts for erors, then add tests and then run the build'],
  ['Grammar', 'why does the login buton stops working when i click it'],
] as const;

// Draw a bundle of curves through the mark. The moving strokes follow the
// very same paths as the fine lines, even when the figure changes size.
function threads(): string {
  const curves = Array.from({ length: 31 }, (_, i) => {
    const offset = (i - 15) * 5;
    const d = `M-8 ${242 + offset} C116 ${65 - offset} 142 ${282 + offset} 320 180 S535 ${15 + offset} 650 ${126 + offset}`;
    return `<path d="${d}"/>` +
      (i % 10 === 5 ? `<path class="pulse" pathLength="100" d="${d}"/>` : '');
  });
  return `<svg class="threads" viewBox="0 0 640 360" preserveAspectRatio="none" fill="none" aria-hidden="true">${curves.join('')}</svg>`;
}

// Align the engine's words while preserving its original spacing and line
// breaks. Only substantial changes get a proofreader's mark.
function highlight(before: string, after: string): [string, string] {
  const tokens = alignWords(before.split(/\s+/), after.split(/\s+/));
  const mark = (text: string, side: 'from' | 'to'): string => {
    const words = tokens.filter((token) => token[side] !== null);
    let index = 0;
    return text.replace(/\S+/g, (word) => {
      const token = words[index++];
      const value = escapeHtml(word);
      if (word.startsWith('src/')) return value.replace(/^(src\/\w+\.ts)/, '<code>$1</code>');
      // In an ordered list the aligner may pair "then" with a list number.
      if (side === 'to' && /^\d+\.$/.test(word)) return `<b>${value}</b>`;
      if (token.kind === 'word' && token.from !== 'then') return `<mark>${value}</mark>`;
      return value;
    });
  };
  return [mark(before, 'from'), mark(after, 'to')];
}

export async function renderHero(engine: Engine): Promise<string> {
  const examples = await Promise.all(EXAMPLES.map(async ([label, draft]) => {
    const result = await polish(engine, draft, 'improve');
    const [before, after] = highlight(draft, result.text);
    return { label, before, after };
  }));
  // Inactive pages still reserve space so no line on the page ever jumps.
  const stack = (side: 'before' | 'after') => examples.map((item, i) =>
    `<p aria-hidden="${i !== 0}">${item[side]}</p>`).join('');
  const choices = examples.map(({ label }, i) =>
    `<button type="button" aria-label="Show ${label.toLowerCase()} example" title="${label}" aria-pressed="${i === 0}"><span></span></button>`).join('');
  return `<figure class="proof" id="watch-title" aria-label="PromptPolish examples">
      ${threads()}
      <div class="paper draft">
        <div class="paper-label"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/></svg>Draft</div>
        <div class="paper-text">${stack('before')}</div>
      </div>
      <div class="transfer" aria-hidden="true">
        <svg viewBox="0 0 176 96" fill="none" preserveAspectRatio="none"><path pathLength="100" d="M4 0v20q0 28 28 28h112q28 0 28 28v20"/></svg>
        <img src="assets/logo.svg" width="50" height="50" alt="">
      </div>
      <div class="paper polished">
        <div class="paper-label"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><path d="m7.6 12.1 3 3 6-6"/></svg>Polished
          <a href="#try-title" hidden>Try this <span aria-hidden="true">↓</span></a>
        </div>
        <div class="paper-text">${stack('after')}</div>
      </div>
      <div class="proof-tools" role="group" aria-label="Example controls" hidden>
        ${choices}
        <button type="button" class="proof-play" aria-label="Pause examples">
          <svg aria-hidden="true" viewBox="0 0 16 16"><path class="pause" d="M3 2h3v12H3zm7 0h3v12h-3z"/><path class="play" d="M3 1l12 7-12 7z"/></svg>
        </button>
        <span role="status" class="visually-hidden"></span>
      </div>
    </figure>`;
}
