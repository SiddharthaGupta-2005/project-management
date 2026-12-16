// Accent colours users can pick from. All are dark enough for white button text.
export const THEMES = [
  ["Violet", "#5b45c2"], ["Indigo", "#4338ca"], ["Blue", "#1d4ed8"],
  ["Sky", "#0369a1"], ["Cyan", "#0e7490"], ["Teal", "#0f766e"],
  ["Emerald", "#047857"], ["Green", "#15803d"], ["Olive", "#4d7c0f"],
  ["Amber", "#b45309"], ["Orange", "#c2410c"], ["Red", "#b91c1c"],
  ["Rose", "#be123c"], ["Pink", "#be185d"], ["Slate", "#334155"],
];

const KEY = "project-camp-accent";

export function loadAccent() {
  try {
    const saved = localStorage.getItem(KEY);
    if (THEMES.some(([, hex]) => hex === saved)) return saved;
  } catch {
    // storage can be blocked; fall back to the default
  }
  return THEMES[0][1];
}

export function applyAccent(hex) {
  // hover, soft and border shades are derived from this one variable in CSS
  document.documentElement.style.setProperty("--accent", hex);
  window.dispatchEvent(new Event("accentchange"));
  try {
    localStorage.setItem(KEY, hex);
  } catch {
    // the colour still applies for this visit
  }
}

export const getAccent = () =>
  document.documentElement.style.getPropertyValue("--accent");

export function subscribeAccent(onChange) {
  window.addEventListener("accentchange", onChange);
  return () => window.removeEventListener("accentchange", onChange);
}
