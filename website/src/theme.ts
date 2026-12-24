// The light and dark themes. Light is the default whatever the system is set
// to; dark is chosen with the switch in the top bar and remembered under one
// localStorage key. Nothing else is ever stored by this site.

export type Theme = 'light' | 'dark';

const KEY = 'promptpolish-theme';
/** The page colour of each theme, for the browser's own toolbar. Keep in step with --page in site.css. */
const PAGE_COLOUR: Readonly<Record<Theme, string>> = { light: '#f7f6f4', dark: '#1b1a17' };

export function storedTheme(): Theme {
  try {
    return window.localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    // Storage can be switched off; the page is then simply light.
    return 'light';
  }
}

export function rememberTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // Not remembered, but still applied for this visit.
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAGE_COLOUR[theme]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
}

/** Wires up the Light / Dark buttons in the top bar. They are hidden until this runs. */
export function initThemeSwitch(): void {
  const group = document.querySelector<HTMLElement>('.theme-switch');
  if (!group) return;
  const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>('button[data-theme-choice]'));
  const show = (theme: Theme): void => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
  };
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const theme: Theme = button.dataset.themeChoice === 'dark' ? 'dark' : 'light';
      applyTheme(theme);
      rememberTheme(theme);
      show(theme);
    });
  }
  show(storedTheme());
  group.hidden = false;
}
