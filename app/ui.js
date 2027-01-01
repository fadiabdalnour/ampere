/* Ampere interface kit: branded dropdown, calendar and drawings.
   Colours come only from the brand variables at the top of style.css. */
const UI = (() => {
  const NATIVE = { select: Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value"),
    input: Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value") };
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  let uid = 0;

  /* ---------- one floating panel at a time: next to the button, or a sheet from the bottom on phones ---------- */
  let open = null;
  function close(refocus) {
    if (!open) return;
    const o = open; open = null;
    o.panel.remove(); o.back.remove(); o.btn.setAttribute("aria-expanded", "false");
    removeEventListener("resize", onMove); removeEventListener("scroll", onScroll, true);
    if (refocus) o.btn.focus({ preventScroll: true });
  }
  const isPhone = () => innerWidth <= 600;
  function place() {
    const { panel, btn } = open;
    panel.classList.toggle("sheet", isPhone()); open.back.classList.toggle("dim", isPhone());
    if (isPhone()) { panel.style.cssText = ""; return; }
    const r = btn.getBoundingClientRect(), gap = 6;
    panel.style.minWidth = r.width + "px";
    panel.style.maxHeight = "340px";
    const w = panel.offsetWidth, h = panel.offsetHeight;
    const below = innerHeight - r.bottom - gap - 8;
    const up = below < h && r.top > below;
    panel.style.maxHeight = Math.min(340, up ? r.top - gap - 8 : below) + "px";
    panel.style.top = (up ? Math.max(8, r.top - gap - Math.min(h, r.top - gap - 8)) : r.bottom + gap) + "px";
    panel.style.left = Math.max(8, Math.min(innerWidth - w - 8, document.dir === "ltr" ? r.left : r.right - w)) + "px";
  }
  const onMove = () => open && place();
  const onScroll = (e) => { if (open && !open.panel.contains(e.target) && !isPhone()) close(); };
  function show(btn, panel) {
    close();
    const back = mk("div", "pop-back");
    back.onclick = () => close(true);
    Look.walk(panel);  // its width is measured next, so in the final words
    document.body.append(back, panel);
    open = { btn, panel, back };
    btn.setAttribute("aria-expanded", "true");
    place();
    addEventListener("resize", onMove); addEventListener("scroll", onScroll, true);
  }

  /* ---------- dropdown: keeps the real <select> underneath as the source of truth ---------- */
  function dropdown(sel) {
    if (sel.dataset.dd) return;
    sel.dataset.dd = "1";
    const wrap = mk("span", "dd"), btn = mk("button", "dd-btn", `<span class="dd-txt"></span><i class="chev"></i>`);
    btn.type = "button";
    const name = sel.getAttribute("aria-label") || (sel.closest("label") ? sel.closest("label").firstChild.textContent.trim() : "اختار");
    btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");
    sel.before(wrap); wrap.append(btn, sel);
    sel.classList.add("dd-native"); sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true");
    const face = (o) => (o.dataset.dot ? `<i class="dd-dot ${o.dataset.dot}"></i>` : "") + `<span class="dd-name"></span>` + (o.dataset.note ? `<small></small>` : "");
    const fill = (el, o) => { el.innerHTML = face(o); el.querySelector(".dd-name").toggleAttribute("data-raw", !!o.dataset.dot); el.querySelector(".dd-name").textContent = o.textContent; if (o.dataset.note) el.querySelector("small").textContent = o.dataset.note; };
    function sync() {
      const o = sel.selectedOptions[0];
      if (o) fill(btn.querySelector(".dd-txt"), o); else btn.querySelector(".dd-txt").textContent = "";
      btn.toggleAttribute("data-raw", !!(o && o.dataset.dot)); btn.setAttribute("aria-label", Look.t(name) + ": " + (o ? o.textContent : ""));
      btn.disabled = sel.disabled; wrap.hidden = sel.hidden;
    }
    Object.defineProperty(sel, "value", { configurable: true, get() { return NATIVE.select.get.call(sel); }, set(v) { NATIVE.select.set.call(sel, v); sync(); } });
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled", "hidden"] });
    sel.addEventListener("change", sync);

    function openList() {
      const panel = mk("div", "pop"), id = "dd" + ++uid;
      const list = mk("ul", "dd-list"); list.id = id; list.tabIndex = -1; list.setAttribute("role", "listbox"); list.setAttribute("aria-label", name);
      const opts = [...sel.options].filter((o) => o.value !== "");
      let at = Math.max(0, opts.findIndex((o) => o.selected)), typed = "", timer;
      const land = (o) => (o && o.parentElement.label) || "";  // <optgroup>
      const rows = opts.map((o, i) => {
        if (land(o) !== land(opts[i - 1])) { const h = mk("li", "dd-group"); h.setAttribute("role", "presentation"); h.textContent = land(o); list.append(h); }
        const li = mk("li"); li.id = id + "-" + i; li.setAttribute("role", "option"); li.setAttribute("aria-selected", o.selected);
        fill(li, o); li.insertAdjacentHTML("beforeend", `<span class="dd-tick">${icon("check")}</span>`);
        li.onclick = () => pick(i); li.onpointermove = () => i !== at && move(i, false);
        list.append(li); return li;
      });
      const move = (i, scroll = true) => {
        if (!rows.length) return;
        rows[at] && rows[at].classList.remove("at"); at = Math.max(0, Math.min(rows.length - 1, i));
        rows[at].classList.add("at"); list.setAttribute("aria-activedescendant", rows[at].id);
        if (scroll) rows[at].scrollIntoView({ block: "nearest" });
      };
      const pick = (i) => {
        const o = opts[i]; close(true);
        if (!o || o.selected) return;
        sel.value = o.value; sel.dispatchEvent(new Event("change", { bubbles: true }));
      };
      list.onkeydown = (e) => {
        const k = e.key;
        if (k === "ArrowDown") move(at + 1); else if (k === "ArrowUp") move(at - 1);
        else if (k === "Home") move(0); else if (k === "End") move(rows.length - 1);
        else if (k === "Enter" || (k === " " && !typed)) pick(at);
        else if (k === "Escape") close(true); else if (k === "Tab") { close(true); return; }
        else if (k.length === 1) {
          typed += k.toLowerCase(); clearTimeout(timer); timer = setTimeout(() => (typed = ""), 700);
          const hit = opts.findIndex((o) => o.textContent.trim().toLowerCase().startsWith(typed));
          if (hit >= 0) move(hit);
        } else return;
        e.preventDefault(); e.stopPropagation();
      };
      const head = mk("div", "pop-head"); head.textContent = name;
      panel.append(head, list); show(btn, panel); move(at); list.focus({ preventScroll: true });
    }
    btn.onclick = (e) => { e.preventDefault(); if (open && open.btn === btn) close(true); else openList(); };
    btn.onkeydown = (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); openList(); } };
    sync();
  }

  /* ---------- calendar on an <input type="hidden">; value stays YYYY-MM-DD ---------- */
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const AR = Look.loc, RTL = Look.lang !== "en";
  function calendar(input, { marks } = {}) {
    const btn = mk("button", "dd-btn cal-btn", `${icon("calendar")}<span class="dd-txt"></span>`);
    btn.type = "button"; btn.setAttribute("aria-haspopup", "dialog"); btn.setAttribute("aria-expanded", "false");
    input.after(btn);
    const sync = () => {
      const v = input.value;
      btn.querySelector(".dd-txt").textContent = v ? new Date(v + "T00:00").toLocaleDateString(AR, { day: "numeric", month: "long", year: "numeric" }) : "اختار يوم";
      btn.classList.toggle("on", !!v);
    };
    Object.defineProperty(input, "value", { configurable: true, get() { return NATIVE.input.get.call(input); }, set(v) { NATIVE.input.set.call(input, v); sync(); } });
    async function openCal() {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      let cur = input.value ? new Date(input.value + "T00:00") : new Date(today);
      let has = null;
      const panel = mk("div", "pop cal"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "اختار يوم");
      const pick = (d) => { if (d > today) return; close(true); input.value = iso(d); input.dispatchEvent(new Event("change", { bubbles: true })); };
      function draw(focus) {
        const y = cur.getFullYear(), m = cur.getMonth(), first = new Date(y, m, 1), lead = (first.getDay() + 1) % 7;  // week starts Saturday
        const days = new Date(y, m + 1, 0).getDate(), last = y === today.getFullYear() && m === today.getMonth();
        let h = `<div class="cal-head"><button type="button" data-go="-1" aria-label="الشهر اللي قبل"><i class="arr back"></i></button>
          <b aria-live="polite">${first.toLocaleDateString(AR, { month: "long", year: "numeric" })}</b>
          <button type="button" data-go="1" aria-label="الشهر اللي بعد" ${last ? "disabled" : ""}><i class="arr"></i></button></div>
          <div class="cal-grid">${["سبت", "أحد", "تنين", "تلاتا", "أربعا", "خميس", "جمعة"].map((d) => `<span>${d}</span>`).join("")}${"<i></i>".repeat(lead)}`;
        for (let d = 1; d <= days; d++) {
          const dt = new Date(y, m, d), k = iso(dt);
          const cls = [k === iso(today) && "today", k === input.value && "on", has && has.has(k) && "has"].filter(Boolean).join(" ");
          h += `<button type="button" data-d="${d}" class="${cls}" tabindex="${d === cur.getDate() ? 0 : -1}" ${dt > today ? "disabled" : ""}
            aria-label="${dt.toLocaleDateString(AR, { weekday: "long", day: "numeric", month: "long" })}${has && has.has(k) ? "، فيه بيانات" : ""}">${d}</button>`;
        }
        panel.innerHTML = h + `</div>${has ? `<p class="cal-note"><i></i>أيام فيها بيانات</p>` : ""}`;
        panel.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => { const t = new Date(y, m + +b.dataset.go, 1); cur = t > today ? new Date(today) : t; draw(); }));
        panel.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => pick(new Date(y, m, +b.dataset.d))));
        if (focus) panel.querySelector('[tabindex="0"]').focus({ preventScroll: true });
      }
      panel.onkeydown = (e) => {
        if (e.key === "Escape") { close(true); e.preventDefault(); return; }
        const step = { ArrowRight: RTL ? -1 : 1, ArrowLeft: RTL ? 1 : -1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        if (!step || !e.target.dataset.d) return;
        const t = new Date(cur); t.setDate(+e.target.dataset.d + step);
        if (t <= today) { cur = t; draw(true); }
        e.preventDefault();
      };
      draw(); show(btn, panel); panel.querySelector('[tabindex="0"]').focus({ preventScroll: true });
      if (marks) { try { const s = new Set(await marks()); if (open && open.panel === panel) { has = s; draw(true); place(); } } catch (_) {} }
    }
    btn.onclick = () => (open && open.btn === btn ? close(true) : openCal());
    sync();
  }

  /* ---------- drawings ---------- */
  const DRAW = {
    calm: `<circle cx="100" cy="62" r="24" class="f-sun"/><path d="M20 112q40-26 80-10t80-6v24H20z" class="f-2"/>
      <path d="M58 104V80h44v24z" class="f-wall"/><path d="M50 82 62 62h36l12 20z" class="f-roof"/><path d="M66 66h13l-3 12H60zM83 66h13l6 12H82z" class="f-panel"/><rect x="74" y="88" width="12" height="16" class="f-roof"/>
      <rect x="112" y="84" width="14" height="20" rx="3" class="f-batt"/>`,
    unplugged: `<path d="M20 70h46" class="s-line"/><rect x="62" y="54" width="34" height="32" rx="8" class="f-2"/><path d="M96 62h12M96 78h12" class="s-sun"/>
      <rect x="124" y="50" width="36" height="40" rx="8" class="f-2"/><circle cx="134" cy="62" r="3" class="f-page"/><circle cx="134" cy="78" r="3" class="f-page"/><path d="M160 70h22" class="s-line"/>`,
  };
  const draw = (n) => `<svg class="ill" viewBox="0 0 200 124" aria-hidden="true">${DRAW[n]}</svg>`;
  const empty = (name, title, text = "", btn = "") => `<div class="empty">${draw(name)}<b>${title}</b>${text ? `<p>${text}</p>` : ""}${btn}</div>`;

  /* the live picture on the home screen: the load is written on the house, the solar power beside the panels */
  function scene() {
    const panel = (x, y, w, k) => `<path class="f-panel" d="M${x} ${y}h${w}l${k} 36h-${w + 2}z"/><path class="s-cell" d="M${x + k / 2} ${y + 18}h${w + 1}M${x + w / 3} ${y}l${k} 36M${x + w * 2 / 3} ${y}l${k} 36"/>`;
    const t = (id, x, y, lbl) => `<text class="lbl" id="l-${id}" x="${x}" y="${y}">${lbl}</text><text class="val" id="v-${id}" x="${x}" y="${y + 29}">—</text><text class="sub" id="s-${id}" x="${x}" y="${y + 50}"></text>`;
    const wire = (id, d) => `<path class="wire" d="${d}"/><path class="pulse" id="p-${id}" d="${d}"/>`;
    return `<defs><clipPath id="battClip"><rect x="355" y="207" width="42" height="93" rx="5"/></clipPath></defs>
      <path class="f-sky" d="M-600 0H1020V320H-600z"/>
      <g class="sky-day"><circle cx="362" cy="58" r="30" class="f-sun"/><path class="s-sun" d="M362 16V9M320 58h-7M404 58h7M332.300 28.300l-5-5M391.700 28.300l5-5M391.700 87.700l5 5"/></g>
      <g class="sky-night f-moon"><path d="M372 28a32 32 0 1 0 24 50 34 34 0 0 1-24-50z"/><circle cx="300" cy="28" r="2.500"/><circle cx="212" cy="36" r="2"/><circle cx="246" cy="66" r="2"/></g>
      <path class="f-hill" d="M-600 250q170-50 330-10T0 252q60-40 130-22t150-4 140 14q130-44 280-14t320-6v100H-600z"/><path class="f-ground" d="M-600 300H1020v20H-600z"/><path class="f-paper" d="M-600 312H1020v700H-600z"/>
      <g class="s-pole"><path d="M30 310 42 160h12l12 150M22 184h52M16 210h64M37 238l26 34M61 238l-27 34M34 272l31 36M64 272l-33 36"/></g>
      ${wire("grid", "M74 186Q88 234 122 238")}${wire("battery", "M352 262H298")}
      <path class="f-wall" d="M120 206h180v104H120z"/><path class="f-ink" d="M96 210 136 108h148l40 102z"/>
      ${panel(145, 116, 40, -13)}${panel(190, 116, 40, 0)}${panel(235, 116, 40, 13)}${panel(129, 160, 48, -14)}${panel(184, 160, 52, 0)}${panel(243, 160, 48, 14)}
      <g class="house"><rect class="lamp" x="128" y="220" width="14" height="22" rx="2"/><rect class="lamp" x="278" y="220" width="14" height="22" rx="2"/>
        <text class="lbl" id="l-home" x="210" y="233">حمل البيت</text><text class="val" id="v-home" x="210" y="274">—</text><text class="sub" id="s-home" x="210" y="298"></text></g>
      <path class="pulse" id="p-solar" d="M338 80 268 132"/>
      <rect class="plate" x="12" y="12" width="156" height="92" rx="14"/><path class="leader" d="M140 104 166 134"/><circle class="leader-dot" cx="166" cy="134" r="4.500"/><text class="lbl" id="l-solar" x="90" y="34">إنتاج الألواح</text><text class="val" id="v-solar" x="90" y="69">—</text><text class="sub" id="s-solar" x="90" y="92"></text>
      <rect x="365" y="196" width="22" height="9" rx="3" class="f-ink"/><rect x="350" y="202" width="52" height="108" rx="9" class="f-ink"/><rect x="355" y="207" width="42" height="98" rx="5" class="f-paper"/>
      <g clip-path="url(#battClip)"><rect id="battFill" x="355" y="305" width="42" height="98"/></g><text class="pct" id="battPct" x="376" y="262"></text>
      <path class="cut s-cut" d="M24 196l48 66M72 196l-48 66"/>
      ${t("grid", 62, 338, "الشبكة")}${t("battery", 358, 338, "البطارية")}
      ${t("pct", 210, 338, "نسبة الحمل")}`;
  }
  const enhance = (root = document) => root.querySelectorAll("select").forEach(dropdown);
  return { enhance, calendar, draw, empty, scene, close, isOpen: () => !!open };
})();
