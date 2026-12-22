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
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", dark ? "#121214" : "#f4f4f5");
  }
})();
