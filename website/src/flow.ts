// The "How it works" walk-through. The page already holds all five steps as
// a plain list with every step in its final state. With motion allowed, this
// turns the list into a player: one step at a time, each one animated by the
// stylesheet, with a Pause/Play button and a button per step.
//
// All timing lives in the stylesheet. The player only switches classes:
//   is-enhanced   the list is shown one step at a time
//   is-animating  the visible step plays its animation
//   is-auto       a progress bar runs, and its end moves to the next step
//   is-offscreen  everything is held while the walk-through is out of view
// Without is-animating every step shows its final state, which is also what
// "Pause" gives you.
import { motionAllowed, onMotionChange } from './motion';

interface Parts {
  root: HTMLElement;
  controls: HTMLElement;
  toggle: HTMLButtonElement;
  progress: HTMLElement;
  bar: HTMLElement;
  stage: HTMLElement;
  status: HTMLElement;
  steps: HTMLElement[];
  buttons: HTMLButtonElement[];
}

function findParts(): Parts | null {
  const root = document.getElementById('flow');
  if (!root) return null;
  const controls = root.querySelector<HTMLElement>('.flow-controls');
  const toggle = root.querySelector<HTMLButtonElement>('.flow-toggle');
  const progress = root.querySelector<HTMLElement>('.flow-progress');
  const bar = root.querySelector<HTMLElement>('.flow-progress-bar');
  const stage = root.querySelector<HTMLElement>('.flow-steps');
  const status = root.querySelector<HTMLElement>('.flow-status');
  const steps = Array.from(root.querySelectorAll<HTMLElement>('.flow-step'));
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.flow-nav button'));
  if (!controls || !toggle || !progress || !bar || !stage || !status || steps.length === 0 || buttons.length !== steps.length) return null;
  return { root, controls, toggle, progress, bar, stage, status, steps, buttons };
}

export function initFlow(): void {
  const parts = findParts();
  if (!parts || !('IntersectionObserver' in window)) return;
  const { root, controls, toggle, progress, bar, stage, status, steps, buttons } = parts;
  const last = steps.length - 1;

  let enhanced = false;
  let index = 0;
  let auto = false;
  /** The walk-through starts by itself once, the first time it scrolls into view, unless a control was used first. */
  let mayAutoStart = true;

  // Each animated piece learns its place in line; the stylesheet turns that into a delay.
  for (const step of steps) {
    step.querySelectorAll<HTMLElement>('.st').forEach((piece, position) => {
      piece.style.setProperty('--i', String(position));
    });
  }

  function label(): void {
    toggle.textContent = auto ? 'Pause' : index === last ? 'Replay' : 'Play';
  }

  /**
   * Tells a screen reader which step is showing. Only called when the visitor
   * picked the step: while the walk-through advances by itself it stays quiet.
   */
  function announce(text: string): void {
    status.textContent = text;
  }

  function show(next: number, animate: boolean): void {
    index = next;
    steps.forEach((step, position) => step.classList.toggle('is-active', position === index));
    buttons.forEach((button, position) => {
      if (position === index) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    root.dataset.step = String(index + 1);
    // Dropping the class and reading layout makes the animations start from the top.
    root.classList.remove('is-animating');
    root.getBoundingClientRect();
    root.classList.toggle('is-animating', animate);
    root.classList.toggle('is-auto', auto);
    label();
  }

  function play(): void {
    auto = true;
    announce('');
    show(index === last ? 0 : index, true);
  }

  function pause(): void {
    auto = false;
    show(index, false);
  }

  toggle.addEventListener('click', () => {
    mayAutoStart = false;
    if (auto) pause();
    else play();
  });

  buttons.forEach((button, position) => {
    button.addEventListener('click', () => {
      mayAutoStart = false;
      auto = false;
      show(position, true);
      announce(`Showing step ${steps[position].querySelector('h3')?.textContent ?? String(position + 1)}`);
    });
  });

  // The progress bar finishing is the clock: no timers to keep in step with the stylesheet.
  bar.addEventListener('animationend', (event) => {
    if (event.target !== bar || !auto) return;
    if (index < last) {
      show(index + 1, true);
    } else {
      auto = false;
      root.classList.remove('is-auto');
      label();
    }
  });

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        root.classList.toggle('is-offscreen', !entry.isIntersecting);
        if (entry.isIntersecting && entry.intersectionRatio >= 0.25 && enhanced && mayAutoStart) {
          mayAutoStart = false;
          play();
        }
      }
    },
    { threshold: [0, 0.25] },
  );

  function enhance(): void {
    if (enhanced) return;
    enhanced = true;
    auto = false;
    root.classList.add('is-enhanced');
    controls.hidden = false;
    progress.hidden = false;
    show(0, false);
    observer.observe(stage);
  }

  function restore(): void {
    if (!enhanced) return;
    enhanced = false;
    auto = false;
    observer.disconnect();
    root.classList.remove('is-enhanced', 'is-animating', 'is-auto', 'is-offscreen');
    controls.hidden = true;
    progress.hidden = true;
    announce('');
    for (const step of steps) step.classList.remove('is-active');
  }

  if (motionAllowed()) enhance();
  onMotionChange((allowed) => {
    if (allowed) enhance();
    else restore();
  });
}
