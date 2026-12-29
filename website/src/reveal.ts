// Play one short entrance when a section scrolls into view.
import { motionAllowed, onMotionChange } from './motion';

const UNITS = 'main > section:not(:first-child) > .wrap';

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
  const units: HTMLElement[] = [];
  for (const unit of document.querySelectorAll<HTMLElement>(UNITS)) {
    if (unit.getBoundingClientRect().top < fold && !unit.closest('.benefits')) continue;
    unit.classList.add('reveal');
    units.push(unit);
    observer.observe(unit);
  }

  onMotionChange((allowed) => {
    if (allowed) return;
    observer.disconnect();
    for (const unit of units) unit.classList.remove('reveal', 'is-in');
  });
}
