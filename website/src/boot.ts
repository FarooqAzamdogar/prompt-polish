// Loaded in <head> without defer, so the class is present before the first
// paint. The stylesheet uses it to keep the hero from flashing its final state
// before the typed-prompt animation starts.
document.documentElement.classList.add('js');
