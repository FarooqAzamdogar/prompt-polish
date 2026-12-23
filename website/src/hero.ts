// Types the hero's rough prompt, then shows what the built-in engine returned.
// The text is already in the page; this only replays its arrival. It runs
// once, takes under five seconds and does not loop.
import { motionAllowed, onMotionChange } from './motion';

/** Milliseconds per typed character. */
const PACE = 24;

export function initHero(): void {
  const root = document.getElementById('hero-demo');
  const before = root?.querySelector<HTMLElement>('.hero-before');
  if (!root || !before || !motionAllowed()) return;

  const text = before.textContent ?? '';
  const typed = document.createElement('span');
  typed.className = 'hero-typed';
  const rest = document.createElement('span');
  rest.className = 'hero-rest';
  rest.textContent = text;
  // The untyped part stays in the box, invisible, so the box never changes size.
  before.replaceChildren(typed, rest);
  root.classList.add('is-live', 'is-typing');

  let finished = false;
  const finish = (): void => {
    if (finished) return;
    finished = true;
    before.textContent = text;
    root.classList.remove('is-typing');
    root.classList.add('is-done');
  };

  let started = 0;
  const frame = (now: number): void => {
    if (finished) return;
    if (started === 0) started = now;
    const count = Math.min(text.length, Math.floor((now - started) / PACE));
    typed.textContent = text.slice(0, count);
    rest.textContent = text.slice(count);
    if (count >= text.length) finish();
    else window.requestAnimationFrame(frame);
  };
  window.requestAnimationFrame(frame);

  onMotionChange((allowed) => {
    if (allowed) return;
    finish();
    root.classList.remove('is-live');
  });
}
