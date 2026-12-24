// Loaded in <head> without defer, so it runs before the first paint. It does
// two things for the stylesheet:
//   - marks the page as having scripts (the hero waits for its animation);
//   - applies the colour theme the visitor chose, so a dark page never
//     flashes light first. Light is the default for everyone; dark is a
//     choice made with the switch in the top bar.
// The choice is the only thing this site keeps in the browser.
import { applyTheme, storedTheme } from './theme';

document.documentElement.classList.add('js');
applyTheme(storedTheme());
