import { motionAllowed, onMotionChange } from './motion';

/** Each page is a complete example from the site build. CSS owns the clock,
 * including suspension while the page is hidden or the demo scrolls away. */
export function initHero(): void {
  const root = document.querySelector<HTMLElement>('.proof');
  const controls = root?.querySelector<HTMLElement>('.proof-tools');
  const toggle = controls?.querySelector<HTMLButtonElement>('.proof-play');
  const status = controls?.querySelector<HTMLElement>('[role="status"]');
  const link = root?.querySelector<HTMLAnchorElement>('.polished a');
  const input = document.querySelector<HTMLTextAreaElement>('#try-input');
  const mode = document.querySelector<HTMLSelectElement>('#try-mode');
  const format = document.querySelector<HTMLSelectElement>('#try-format');
  if (!root || !controls || !toggle || !link || !status || !input || !mode || !format) return;
  const choices = Array.from(controls.querySelectorAll<HTMLButtonElement>('[aria-pressed]'));
  const drafts = Array.from(root.querySelectorAll<HTMLElement>('.draft p'));
  const results = Array.from(root.querySelectorAll<HTMLElement>('.polished p'));
  if (!choices.length || drafts.length !== choices.length || results.length !== choices.length) return;

  let current = 0;
  let running = motionAllowed();
  let visible = true;
  const update = (): void => {
    toggle.hidden = !motionAllowed();
    toggle.title = running ? 'Pause examples' : 'Play examples';
    toggle.setAttribute('aria-label', toggle.title);
    root.classList.toggle('is-paused', !running);
    root.classList.toggle('is-away', !visible || document.hidden);
  };
  const select = (index: number): void => {
    current = index;
    choices.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === current));
      drafts[i].setAttribute('aria-hidden', String(i !== current));
      results[i].setAttribute('aria-hidden', String(i !== current));
    });
  };
  choices.forEach((button, i) => {
    button.addEventListener('click', () => {
      running = false;
      update();
      select(i);
      status.textContent = `${button.title}. Draft. ${drafts[i].textContent} Polished. ${results[i].textContent}`;
    });
    button.addEventListener('animationend', (event) => {
      if (event.animationName === 'example-clock' && running && i === current) select((i + 1) % choices.length);
    });
  });
  toggle.addEventListener('click', () => {
    running = !running;
    status.textContent = '';
    update();
  });

  // Never replace a visitor's existing prompt with a rotating example.
  const offer = (): void => { link.hidden = input.value.length > 0; };
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || input.value) return;
    running = false;
    update();
    mode.value = 'improve';
    format.value = 'plain';
    input.value = drafts[current].textContent ?? '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    event.preventDefault();
    document.getElementById('try-title')?.scrollIntoView();
    input.focus({ preventScroll: true });
  });
  input.addEventListener('input', offer);
  offer();
  onMotionChange((allowed) => {
    if (!allowed) running = false;
    update();
  });
  document.addEventListener('visibilitychange', update);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    }).observe(root);
  }
  controls.hidden = false;
  update();
  root.classList.add('is-live');
}
