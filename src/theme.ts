// A missing preference opens the dark design. Never write on startup.
const key = 'pulse:appearance';
export const isLight = () => document.documentElement.classList.contains('light');

export async function initTheme() {
  document.documentElement.classList.toggle('host-dark', nt.context.theme.dark);
  try {
    document.documentElement.classList.toggle('light', await nt.storage.get(key) === 'light');
  } catch { /* A failed preference read should not prevent access to tasks. */ }
}

export async function switchTheme() {
  const light = !isLight();
  await nt.storage.set(key, light ? 'light' : 'dark');
  document.documentElement.classList.toggle('light', light);
}
