// Apply before the app and styles load, without an inline script (CSP stays strict).
(() => {
  let preference;
  try {
    preference = localStorage.getItem("scrobbl.theme");
  } catch {}
  const dark =
    preference === "dark" ||
    (preference !== "light" &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);

  const color = dark ? "#121214" : "#f4f4f5";
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", color);
  }
  const colorScheme = document.querySelector('meta[name="color-scheme"]');
  if (colorScheme) {
    colorScheme.setAttribute("content", dark ? "dark" : "light");
  }
  const appleBar = document.querySelector(
    'meta[name="apple-mobile-web-app-status-bar-style"]',
  );
  if (appleBar) {
    appleBar.setAttribute("content", dark ? "black" : "default");
  }
})();
