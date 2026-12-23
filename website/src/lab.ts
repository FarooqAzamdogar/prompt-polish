// Replays the engine stages on the "How it works" pictures. Each stage is
// finished HTML showing what the engine returned; this script lets it arrive
// piece by piece when it scrolls into view, and again on request. Each replay
// is a single run of a few seconds, so there is nothing to pause.
import { motionAllowed, onMotionChange, restartAnimation } from './motion';

/** Gives each animated piece its place in line; the stylesheet turns that into a delay. */
function numberPieces(group: HTMLElement): void {
  group.querySelectorAll<HTMLElement>('.st').forEach((piece, position) => {
    piece.style.setProperty('--i', piece.dataset.order ?? String(position));
  });
}

/**
 * The spelling stage holds several words. With the script on, one is shown at
 * a time, picked from a row of buttons. This is a choice, not motion, so it
 * is there under reduced motion too.
 */
function setupWordPicker(stage: HTMLElement, play: () => void): void {
  const tabs = stage.querySelector<HTMLElement>('.spell-tabs');
  const cases = Array.from(stage.querySelectorAll<HTMLElement>('.spell-case'));
  if (!tabs || cases.length === 0) return;

  const buttons = cases.map(() => {
    const button = document.createElement('button');
    button.type = 'button';
    return tabs.appendChild(button);
  });
  const show = (active: number): void => {
    cases.forEach((item, index) => {
      item.hidden = index !== active;
    });
    buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === active)));
  };
  buttons.forEach((button, index) => {
    button.textContent = cases[index].dataset.word ?? String(index + 1);
    button.addEventListener('click', () => {
      show(index);
      play();
    });
  });
  tabs.hidden = false;
  show(0);
}

export function initLab(): void {
  const stages = Array.from(document.querySelectorAll<HTMLElement>('.lab-stage'));
  if (stages.length === 0) return;

  const replays: HTMLButtonElement[] = [];
  for (const stage of stages) {
    const groups = Array.from(stage.querySelectorAll<HTMLElement>('[data-group]'));
    for (const group of groups.length > 0 ? groups : [stage]) numberPieces(group);
    const play = (): void => {
      if (motionAllowed()) restartAnimation(stage, 'is-animating');
    };
    setupWordPicker(stage, play);
    const replay = stage.querySelector<HTMLButtonElement>('.lab-replay');
    if (replay) {
      replay.addEventListener('click', play);
      replays.push(replay);
    }
  }
  if (!('IntersectionObserver' in window)) return;

  let observer: IntersectionObserver | null = null;

  const enhance = (): void => {
    if (observer) return;
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) continue;
          restartAnimation(entry.target, 'is-animating');
          watcher.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -15% 0px' },
    );
    observer = watcher;
    for (const replay of replays) replay.hidden = false;
    for (const stage of stages) watcher.observe(stage);
  };

  const restore = (): void => {
    if (!observer) return;
    observer.disconnect();
    observer = null;
    for (const replay of replays) replay.hidden = true;
    for (const stage of stages) stage.classList.remove('is-animating');
  };

  if (motionAllowed()) enhance();
  onMotionChange((allowed) => {
    if (allowed) enhance();
    else restore();
  });
}
