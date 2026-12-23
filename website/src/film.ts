// The "Watch it work" player. The picture is the README's animated SVG, put
// in the page by the build with its rules in assets/film.css. Without this
// script, and under reduced motion, it shows its last frame. With it, the
// picture runs while it is on screen and can be paused and replayed.
//
// Classes on the player:
//   is-live       the picture is animating (without it: the last frame)
//   is-paused     held by the Pause button
//   is-offscreen  held because it scrolled out of view
import { motionAllowed, onMotionChange, restartAnimation } from './motion';

export function initFilm(): void {
  const root = document.getElementById('film');
  const controls = root?.querySelector<HTMLElement>('.film-controls');
  const toggle = root?.querySelector<HTMLButtonElement>('.film-toggle');
  const replay = root?.querySelector<HTMLButtonElement>('.film-replay');
  const screen = root?.querySelector<HTMLElement>('.film-screen');
  if (!root || !controls || !toggle || !replay || !screen || !('IntersectionObserver' in window)) return;

  let enhanced = false;
  /** It starts by itself once, the first time it scrolls into view. */
  let mayAutoStart = true;

  const label = (): void => {
    const running = root.classList.contains('is-live') && !root.classList.contains('is-paused');
    toggle.textContent = running ? 'Pause' : 'Play';
  };

  const start = (): void => {
    mayAutoStart = false;
    root.classList.remove('is-paused');
    restartAnimation(root, 'is-live');
    label();
  };

  toggle.addEventListener('click', () => {
    if (root.classList.contains('is-live')) root.classList.toggle('is-paused');
    else start();
    mayAutoStart = false;
    label();
  });
  replay.addEventListener('click', start);

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        root.classList.toggle('is-offscreen', !entry.isIntersecting);
        if (entry.isIntersecting && entry.intersectionRatio >= 0.4 && enhanced && mayAutoStart) start();
      }
    },
    { threshold: [0, 0.4] },
  );

  const enhance = (): void => {
    if (enhanced) return;
    enhanced = true;
    controls.hidden = false;
    label();
    observer.observe(screen);
  };

  const restore = (): void => {
    if (!enhanced) return;
    enhanced = false;
    observer.disconnect();
    root.classList.remove('is-live', 'is-paused', 'is-offscreen');
    controls.hidden = true;
  };

  if (motionAllowed()) enhance();
  onMotionChange((allowed) => {
    if (allowed) enhance();
    else restore();
  });
}
