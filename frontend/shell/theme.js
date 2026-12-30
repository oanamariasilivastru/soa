// Applies the saved (or system) colour theme before the first paint, so there is no light/dark flash.
(function () {
  var theme = 'light';
  try {
    var saved = localStorage.getItem('clinic.theme');
    theme = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  } catch (e) {
    // storage unavailable: keep the light theme
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
