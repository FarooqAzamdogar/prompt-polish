// Entry point for the pages that show saved results: the home page and the
// examples page. Each part does nothing when its markup is not on the page.
// No request is made and nothing is sent anywhere.
import { initDemo } from './demo-view';
import { initFlow } from './flow';
import { initHero } from './hero';

initHero();
initFlow();
initDemo(__DEMO_DATA__);
