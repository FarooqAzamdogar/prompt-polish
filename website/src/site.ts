import { initReveal } from './reveal';
import { initThemeSwitch } from './theme';

function initMenu(): void {
  const menu = document.querySelector<HTMLButtonElement>('.menu-toggle');
  const nav = document.getElementById('main-nav');
  if (!menu || !nav) return;
  const compact = window.matchMedia('(max-width: 58rem)');
  const close = (): void => {
    menu.setAttribute('aria-expanded', 'false');
    menu.hidden = !compact.matches;
    nav.hidden = compact.matches;
  };
  menu.addEventListener('click', () => {
    nav.hidden = !nav.hidden;
    menu.setAttribute('aria-expanded', String(!nav.hidden));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden && !nav.hidden) {
      close();
      menu.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!nav.hidden && !menu.hidden && event.target instanceof Node && !menu.contains(event.target)) close();
  });
  compact.addEventListener('change', close);
  close();
}

// A direct link to an optional step should reveal its instructions.
function revealTarget(): void {
  const target = document.getElementById(location.hash.slice(1));
  if (target instanceof HTMLDetailsElement) target.open = true;
}

window.addEventListener('hashchange', revealTarget);
revealTarget();
initThemeSwitch();
initMenu();
initReveal();
