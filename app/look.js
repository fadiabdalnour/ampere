/* Light or dark, Arabic or English. Runs in <head>, before anything is drawn.
   The program is written in Arabic; in English every text put on the page is swapped here, using en.js,
   so screens, server messages and alerts saved earlier all follow the chosen language. */
const Look = (() => {
  const NATIVE = window.AmpereNative, root = document.documentElement, BG = !!window.AMPERE_BG;
  const read = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lang = read("lang") === "en" ? "en" : "ar", EN = lang === "en";
  root.lang = lang; root.dir = EN ? "ltr" : "rtl";

  /* ---------------- words ---------------- */
  const AR = /[\u0600-\u06ff]/, WORDS = window.AMPERE_EN.words, PATTERNS = EN ? window.AMPERE_EN.patterns.map(([r, to]) => [new RegExp(r), to]) : [];
  /* same steps as to_en in i18n.py */
  function find(s) {
    if (!AR.test(s)) return s;
    if (Object.hasOwn(WORDS, s)) return WORDS[s];
    if (s.includes(" · ")) return s.split(" · ").map(find).join(" · ");
    for (const [r, to] of PATTERNS) {
      const m = r.exec(s);
      if (m) return to.replace(/\$(\d)(!?)/g, (_, n, raw) => (raw ? m[n] : find(m[n].trim()))).replace(/\.\. /g, ". ").replace(/^\. /, "");
    }
    for (const [sep, to] of [[". ", ". "], ["، ", ", "], [" + ", " + "]]) if (s.includes(sep)) { const x = s.split(sep).map(find).join(to); return sep === "، " && AR.test(x) ? s : x; }
    return s.endsWith(".") ? find(s.slice(0, -1)) + "." : s;
  }
  function t(s) {
    if (!EN || s == null || !AR.test(s)) return s;
    const [, a, mid, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(String(s));
    return a + find(mid.replace(/[\u2066\u2069\u200f]/g, "")) + b;
  }

  /* ---------------- everything that reaches the page ---------------- */
  const ATTR = ["aria-label", "aria-valuetext", "placeholder", "title", "alt"], KEEP = "[data-raw], [data-dot], script, style, .dc-name, .r-who h1";  // KEEP: names people typed
  function text(n) { if (AR.test(n.data) && !(n.parentElement && n.parentElement.closest(KEEP))) { const x = t(n.data); if (x !== n.data) n.data = x; } }
  function attr(e, k) { const v = e.getAttribute(k); if (v && AR.test(v) && !e.closest("[data-raw]")) { const x = t(v); if (x !== v) e.setAttribute(k, x); } }
  function walk(n) {
    if (n.nodeType === 3) return text(n);
    if (n.nodeType !== 1) return;
    for (const k of ATTR) if (n.hasAttribute(k)) attr(n, k);
    for (const c of n.childNodes) walk(c);
  }
  function seen(list) { for (const m of list) { if (m.type === "childList") m.addedNodes.forEach(walk); else if (m.type === "characterData") text(m.target); else attr(m.target, m.attributeName); } }
  if (EN && !BG) walk(root);  // the title is above this script
  if (EN && !BG) new MutationObserver(seen).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });

  /* ---------------- light and dark ---------------- */
  const media = matchMedia("(prefers-color-scheme: dark)");
  const theme = () => { const v = read("theme"); return v === "light" || v === "dark" ? v : "auto"; };
  const system = () => (NATIVE && NATIVE.systemDark ? NATIVE.systemDark() : media.matches);  // a web view does not know the phone's own setting
  function apply() {
    const dark = theme() === "auto" ? system() : theme() === "dark";
    root.dataset.theme = dark ? "dark" : "light";
    const bar = document.querySelector('meta[name="theme-color"]'); if (bar) bar.content = dark ? "#0a2740" : "#ffffff";
    if (NATIVE && NATIVE.look && !BG) NATIVE.look(dark, lang);
    if (window.Charts) Charts.redraw();
  }
  media.addEventListener("change", apply); apply();

  return { lang, t, apply, theme, walk: (n) => EN && walk(n), loc: EN ? "en-GB" : "ar-SY-u-nu-latn",
    setTheme(v) { localStorage.setItem("theme", v); apply(); },
    /* the page is drawn again; app.js then tells the server, which writes Telegram messages */
    setLang(v) { if (v === lang) return; localStorage.setItem("lang", v); localStorage.setItem("langNew", "1"); location.reload(); } };
})();
