// Runs in <head> before the first paint: Dark/Light comes from LimitLight's own setting, never from
// the OS (Design-full.md §3).
(() => {
  const theme = window.limitlight.themeSync() === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.themePreference = theme;
})();
