// Runs on every page. Everything it does is decoration on finished HTML,
// apart from the theme switch, which needs a script to exist at all.
import { initReveal } from './reveal';
import { initThemeSwitch } from './theme';

initThemeSwitch();
initReveal();
