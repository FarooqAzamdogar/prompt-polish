// Entry point for the pages that explain how the engine works: the "Watch it
// work" player and the stage-by-stage pictures. Each part does nothing when
// its markup is not on the page. No request is made.
import { initFilm } from './film';
import { initLab } from './lab';

initFilm();
initLab();
