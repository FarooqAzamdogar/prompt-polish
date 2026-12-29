// Entry point for the "Try it here" box on the home page. Small on purpose:
// the engine and its word list are separate files, loaded on first use.
import { initPlayground } from './playground';
import { initHero } from './hero';

initPlayground();
initHero();
