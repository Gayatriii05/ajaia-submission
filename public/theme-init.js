// Loaded synchronously in <head> (external file to satisfy CSP script-src 'self').
(() => {
  try {
    const saved = localStorage.getItem('ajaia-theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = saved === 'dark' || saved === 'light' ? saved : prefersDark ? 'dark' : 'light';
  } catch {
    document.documentElement.dataset.theme = 'light';
  }
})();
