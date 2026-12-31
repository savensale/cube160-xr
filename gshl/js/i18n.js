// Page translations. Elements carry data-i18n="key"; the key's text replaces their content.
const query = new URLSearchParams(location.search).get("lang");
if (query) localStorage.setItem("lang", query);
const stored = query || localStorage.getItem("lang") || navigator.language;
export const lang = stored.startsWith("zh") ? "zh" : "en";

export function translate(dictionary) {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  for (const el of document.querySelectorAll("[data-i18n]")) {
    const text = dictionary[lang][el.dataset.i18n];
    if (text !== undefined) el.textContent = text;
  }
  for (const a of document.querySelectorAll("a[data-home]")) a.href = lang === "zh" ? "zh/" : "./";
  const other = document.querySelector("[data-lang-switch]");
  if (other) {
    other.textContent = lang === "zh" ? "English" : "中文";
    const url = new URL(location.href);
    url.searchParams.set("lang", lang === "zh" ? "en" : "zh");
    other.href = url;
  }
  return (key, values = {}) =>
    Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, v), dictionary[lang][key]);
}

const chineseNames = { "Floating island": "浮空岛" };
export const sceneName = (name) => (lang === "zh" && chineseNames[name]) || name;
