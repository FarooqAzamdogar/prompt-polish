// One place that answers "may this page move?".

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

/** False when the visitor asked their system for reduced motion. */
export function motionAllowed(): boolean {
  return !reduced.matches;
}

/** Calls the listener whenever the visitor switches reduced motion on or off. */
export function onMotionChange(listener: (allowed: boolean) => void): void {
  reduced.addEventListener('change', () => listener(!reduced.matches));
}

/** Replays a CSS animation that is attached to a class. */
export function restartAnimation(element: HTMLElement, className: string): void {
  element.classList.remove(className);
  // Reading layout makes the browser notice the class went away before it comes back.
  element.getBoundingClientRect();
  element.classList.add(className);
}
