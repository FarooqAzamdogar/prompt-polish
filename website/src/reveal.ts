// Fades sections in as they scroll into view. Only content that starts below
// the fold is ever hidden, and only when motion is allowed, so nothing is
// lost when this script does not run.
import { motionAllowed, onMotionChange } from './motion';

const UNITS = 'main > section:not(:first-child) > .wrap, .grid > div';

export function initReveal(): void {
  if (!('IntersectionObserver' in window) || !motionAllowed()) return;

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );

  const fold = window.innerHeight;
  const hidden: HTMLElement[] = [];
  for (const unit of document.querySelectorAll<HTMLElement>(UNITS)) {
    if (unit.getBoundingClientRect().top < fold) continue;
    // Cards in a grid arrive one after another.
    if (unit.parentElement?.classList.contains('grid')) {
      const position = Array.from(unit.parentElement.children).indexOf(unit);
      unit.style.setProperty('--i', String(position));
    }
    unit.classList.add('reveal');
    hidden.push(unit);
    observer.observe(unit);
  }

  onMotionChange((allowed) => {
    if (allowed) return;
    observer.disconnect();
    for (const unit of hidden) unit.classList.remove('reveal', 'is-in');
  });
}
