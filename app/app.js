/* Ampere front-end */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmt = (v, d = 0) => Charts.fmt(v, d);
const api = async (url, opts) => {
  const r = await fetch(url, opts && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(opts) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.login) showLogin();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const noEmoji = (s) => String(s).replace(/[\p{Extended_Pictographic}\uFE0F]\s?/gu, "");  // alerts saved by older versions
const IN_APP = navigator.userAgent.includes("SolarWatchApp");  // the Android app
let RATING = {};
let CFG = {}, LAST = null, SUMMARY = null, SOURCE = "";
const MODE_AR = { line: "على الشبكة", battery: "على البطارية", standby: "استعداد", fault: "عطل", unknown: "—", charging: "شحن" };

function toast(msg, ms = 2600) {
  const t = $("#toast"); t.textContent = msg; t.className = "toast"; t.hidden = false; t.onclick = () => (t.hidden = true);
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}
function hm(min) {
  if (min == null) return "";
  const h = Math.floor(min / 60), m = min % 60;
  if (h >= 48) return `${Math.floor(h / 24)} يوم${h % 24 ? ` ${h % 24} س` : ""}`;
  return h ? `${h} س ${m} د` : `${m} د`;
}
const u = (v, unit, d = 0) => (v == null || isNaN(v) ? "—" : fmt(v, d) + unit);  // a missing reading is never shown as zero
function kw(w) { return w == null ? "—" : Math.abs(w) >= 1000 ? fmt(w / 1000, 2) + " kW" : fmt(w) + " W"; }

/* Amps: most people think in amps (on 220-230 V), so every power shows A and W.
   AC amps = watts / output voltage (or 230 V when unknown). */
const vac = (v) => (v > 100 ? v : LAST && LAST.out_v > 100 ? LAST.out_v : 230);
const amps = (w, v) => (w == null ? null : Math.abs(w) / vac(v));
const fA = (a) => (a == null || isNaN(a) ? "—" : fmt(a, a < 10 ? 1 : 0) + " A");
const ampsFirst = () => (CFG.unit_main || "A") === "A";
/* returns [main, secondary] text for a power value */
function pw(w, v) {
  const a = fA(amps(w, v)), k = kw(w == null ? null : Math.abs(w));
  return ampsFirst() ? [a, k] : [k, a];
}

/* ---------------- tabs ---------------- */
$$("#tabs button").forEach((b) => b.onclick = () => showTab(b.dataset.tab));
function showTab(name) {
  Report.close(); UI.close();  // a list or calendar left open belongs to the page before
  $$("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === (name === "faults" ? "alerts" : name === "activate" ? "settings" : name)));
  $$(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + name));
  if (location.hash.slice(1) !== name) history.replaceState(null, "", "#" + name);
  scrollTo(0, 0);
  if (name === "fleet") loadFleet();
  if (name === "charts") loadCharts();
  if (name === "faults") FaultPage.draw();
  if (name === "alerts") { loadEvents(); notesUI(); loadReport(); loadSun(); }
  if (name === "control" && !Activate.over()) Control.load();
  if (name === "settings") loadSettings();
}

/* the phone's back button: close what is open, then home. false = leave the app */
window.appBack = () => {
  const d = $("#confirmDlg"), now = $("#tabs .active").dataset.tab, base = "home";
  if (document.body.classList.contains("locked")) return false;
  if (Setup.isOpen()) return Setup.back();
  if (d.open) { d.close("no"); return true; }
  if (UI.isOpen()) { UI.close(true); return true; }
  if (Report.close()) return true;
  if ($("#tab-faults").classList.contains("active")) { FaultPage.back(); return true; }
  if ($("#tab-activate").classList.contains("active")) { Activate.back(); return true; }
  if (now === base) return false;
  showTab(base);
  return true;
};

/* ---------------- flow diagram ---------------- */
function buildFlow() { $("#flow").innerHTML = UI.scene(); }
function setPulse(id, watts, outward) {
  const p = $("#p-" + id);
  const on = watts != null && Math.abs(watts) > 15;
  p.classList.toggle("run", on);
  p.classList.toggle("rev", !!outward);
  const spd = Math.max(0.35, Math.min(3, 2.8 - Math.abs(watts || 0) / 1500));
  p.style.setProperty("--spd", spd + "s");
}
function setNode(k, main, sub, lbl) {
  $("#v-" + k).textContent = main; $("#s-" + k).textContent = sub === "—" ? "" : sub;
  if (lbl != null) $("#l-" + k).textContent = lbl;
}
/* how much of the load each source covers. An estimate: the inverter reports totals, not paths */
function loadMix(r) {
  const L = r.load_w;
  if (L == null || L < 15) return null;
  const pv = Math.min(r.pv_w || 0, L), dis = Math.max(0, -(r.batt_w || 0));
  let b = Math.min(dis, L - pv), g = L - pv - b, s = pv;
  if ((r.grid_v || 0) < 100 || (r.grid_w || 0) < 15) { if (dis > 15) b += g; else s += g; g = 0; }
  const list = [["sun", "الشمس", s], ["battery", "البطارية", b], ["grid", "الشبكة", g]].map(([k, n, w]) => [k, n, Math.round(w / L * 100)]);
  return list.filter((x) => x[2] > 0);
}
function updateHero(r) {
  const [m, x] = pw(r.load_w, r.out_v), mix = loadMix(r);
  $("#heroV").textContent = m; $("#heroS").textContent = x === "—" ? "" : x;
  $("#heroSrc").hidden = !mix;
  if (mix) {
    $("#mixBar").innerHTML = mix.map(([k, , p]) => `<i class="${k}" style="flex:${p}"></i>`).join("");
    $("#mixLeg").innerHTML = mix.map(([k, n, p]) => `<span class="${k}">${ic(k)}${n} <b>${p}%</b></span>`).join("");
  }
}
function updateFlow(r) {
  const known = r.grid_v != null, gridOn = (r.grid_v || 0) >= 100, bw = r.batt_w || 0, soc = r.batt_soc;
  setNode("solar", ...pw(r.pv_w));
  setNode("home", ...pw(r.load_w, r.out_v));
  setNode("pct", u(r.load_pct, "%"), "");
  if (!known) setNode("grid", "—", "", "الشبكة");
  else if (gridOn) setNode("grid", ...pw(r.grid_w, r.grid_v), r.grid_w > 15 ? "سحب من الشبكة" : "الشبكة");
  else setNode("grid", "مقطوعة", "", "الشبكة");
  const [bm, bs] = pw(r.batt_w == null ? null : bw);
  setNode("battery", bm, bs === "—" ? "" : bs, bw > 15 ? "شحن البطارية" : bw < -15 ? "تفريغ البطارية" : "البطارية");
  const hr = new Date().getHours(), svg = $("#flow");
  svg.classList.toggle("night", (r.pv_w || 0) < 20 && (hr < 6 || hr >= 17));
  svg.classList.toggle("grid-off", known && !gridOn); svg.classList.toggle("lit", (r.load_w || 0) > 15);
  const f = $("#battFill"); f.setAttribute("y", 207 + 98 * (1 - (soc ?? 0) / 100));
  f.style.fill = `var(${soc <= 20 ? "--critical" : soc <= 45 ? "--warning" : "--batt"})`;
  $("#battPct").textContent = soc == null ? "" : fmt(soc) + "%";
  svg.setAttribute("aria-label", `حمل البيت ${pw(r.load_w, r.out_v)[0]}، إنتاج الألواح ${pw(r.pv_w)[0]}، البطارية ${u(soc, "%")}، ${MODE_AR[r.mode] || ""}`);
  setPulse("solar", r.pv_w, false);
  setPulse("grid", gridOn ? r.grid_w : 0, false);
  setPulse("battery", r.batt_w, bw > 0);
}

/* ---------------- gauges ---------------- */
function arcGauge(pct, color) {
  // 240° arc, pathLength 100
  const r = 62, cx = 80, cy = 78, a0 = 150, a1 = 390;
  const pt = (a) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)];
  const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
  const d = `M${x0},${y0} A${r},${r} 0 1 1 ${x1},${y1}`;
  const p = Math.max(0, Math.min(100, pct || 0));  // at zero the bar is hidden: its round end would still show as a dot
  return `<svg viewBox="0 0 160 130"><path class="g-track" d="${d}" pathLength="100"/>
    <path class="g-bar" d="${d}" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${100 - p}" style="stroke:${color};opacity:${+(p > 0)}"/></svg>`;
}
function statusOf(v, warn, crit, invert) {
  if (v == null) return ["--ink-2", ""];
  if (invert ? v <= crit : v >= crit) return ["--critical", "خطر"];
  if (invert ? v <= warn : v >= warn) return ["--serious", "مرتفع"];
  return ["--good", "طبيعي"];
}
/* what the panels can really give: a fifth of the power written on them is lost to heat, dust, angle and wiring */
const PANEL_LOSS = 0.2;
function panels() {
  const n = +CFG.panel_n || 0, each = +CFG.panel_w || 0, old = +CFG.pv_peak_w || 0;
  const total = n * each || (old === 3500 ? 0 : old);  // 3500 stands for "never told"
  return { n, each, total, real: total * (1 - PANEL_LOSS) };
}
function updateSun(r, s) {
  const box = $("#sun"), p = panels(), kind = p.real ? "known" : "ask";
  if (box.dataset.kind !== kind) {
    box.dataset.kind = kind;
    box.innerHTML = kind === "ask" ? `<h2>الاستفادة من الألواح</h2><p class="muted">اكتب كم لوح عندك وقدرة اللوح، ومنحسب قديش عم تستفيد منهن.</p><button type="button" class="btn ghost" id="sunSet">اكتب معلومات الألواح</button>`
      : `<div class="sun-top"><h2>الاستفادة من الألواح</h2><b id="sunPct" dir="ltr"></b></div><div class="bar" aria-hidden="true"><i id="sunBar"></i></div>
        <div class="b-row"><span>عم تعطي هلق</span><b id="sunNow" dir="ltr"></b></div><div class="b-row"><span>أقصى شي متوقع منهن</span><b id="sunMax" dir="ltr"></b></div>
        <div class="b-row"><span>أعلى نسبة اليوم</span><b id="sunTop" dir="ltr"></b></div><p class="hint" id="sunHow"></p><p class="hint">إذا البطارية مليانة والاستهلاك قليل، بتنزل النسبة وهاد طبيعي.</p>`;
    if (kind === "ask") $("#sunSet").onclick = async () => { showTab("settings"); await loadSettings(); const i = $("#cfgForm").elements.panel_n; i.scrollIntoView({ block: "center" }); i.focus({ preventScroll: true }); };
  }
  if (kind === "ask") return;
  const pct = (w) => (w == null ? null : Math.round(Math.max(0, w) / p.real * 100)), now = pct(r.pv_w);
  $("#sunPct").textContent = u(now, "%"); $("#sunBar").style.width = Math.min(100, now || 0) + "%";
  $("#sunNow").textContent = kw(r.pv_w); $("#sunMax").textContent = kw(p.real); $("#sunTop").textContent = u(pct(s && s.peak_pv_w), "%");
  $("#sunHow").textContent = p.n * p.each ? `${p.n} لوح، كل واحد ${fmt(p.each)} واط، ناقص 20% ضياعات` : `ألواحك ${fmt(p.total)} واط، ناقص 20% ضياعات`;
}
function gaugeDefs(r) {
  const inv = RATING.w || +CFG.inverter_w || 5000, pvPeak = panels().real || 3500, bv = Battery.volts(CFG, RATING.v, r.batt_v) || 48;
  const known = r.grid_v != null, gridOk = (r.grid_v || 0) > 100;
  const [loadM, loadS] = pw(r.load_w, r.out_v), [pvM, pvS] = pw(r.pv_w);
  const bw = r.batt_w || 0, battA = bw >= 0 ? r.batt_chg_a : r.batt_dis_a;
  return [
    { lbl: "الاستهلاك", val: loadM, sub: loadS, pct: (r.load_w || 0) / inv * 100, color: "--load" },
    { lbl: "نسبة الحمل", val: u(r.load_pct, "%"), pct: r.load_pct, st: statusOf(r.load_pct, 70, 90) },
    { lbl: "إنتاج الألواح", val: pvM, sub: pvS, pct: (r.pv_w || 0) / pvPeak * 100, color: "--solar" },
    { lbl: "جهد الألواح", val: u(r.pv_v, " V"), sub: r.pv_a != null ? fmt(r.pv_a, 1) + " A DC" : "", pct: (r.pv_v || 0) / 500 * 100, color: "--solar" },
    { lbl: bw >= 0 ? "تيار شحن البطارية" : "تيار تفريغ البطارية", val: u(battA, " A"), sub: r.batt_w == null ? "" : "DC · " + kw(Math.abs(bw)),
      pct: (battA || 0) / 150 * 100, color: "--batt" },
    { lbl: "جهد الشبكة", val: gridOk ? fmt(r.grid_v) + " V" : known ? "مقطوعة" : "—",
      sub: gridOk ? pw(r.grid_w, r.grid_v).join(" · ") : "", pct: ((r.grid_v || 0) - 180) / 80 * 100,
      st: gridOk ? ((r.grid_v < 200 || r.grid_v > 245) ? ["--serious", "غير مستقر"] : ["--good", fmt(r.grid_hz, 1) + "\u00a0Hz"]) : known ? ["--critical", ""] : ["--ink-2", ""] },
    { lbl: "جهد الخرج", val: u(r.out_v, " V"), pct: ((r.out_v || 0) - 180) / 80 * 100, color: "--load", note: r.out_hz == null ? "" : fmt(r.out_hz, 1) + "\u00a0Hz" },
    { lbl: "جهد البطارية", val: u(r.batt_v, " V", 1), pct: ((r.batt_v || 0) - bv * 0.83) / (bv * 0.38) * 100, color: "--batt" },
    r.temp != null && { lbl: "حرارة الإنفرتر", val: fmt(r.temp) + "°", pct: (r.temp || 0) / 90 * 100, st: statusOf(r.temp, 50, 65) },
  ].filter(Boolean);  // cloud models don't report temperature
}
function updateGauges(r) {
  const box = $("#gauges"), defs = gaugeDefs(r);
  if (box.children.length !== defs.length) box.innerHTML = defs.map(() => `<div class="gauge"></div>`).join("");
  defs.forEach((g, i) => {
    const el = box.children[i];
    const colorVar = g.st ? g.st[0] : g.color;
    const note = g.st ? g.st[1] : g.note || "";
    const bar = el.querySelector(".g-bar");
    if (bar) {
      bar.setAttribute("stroke-dashoffset", 100 - Math.max(0, Math.min(100, g.pct || 0)));
      bar.style.stroke = `var(${colorVar})`; bar.style.opacity = +(g.pct > 0);
      el.querySelector(".g-val").textContent = g.val;
      el.querySelector(".g-sub").textContent = g.sub || "";
      el.querySelector(".g-lbl").textContent = g.lbl + (note ? " · " + note : "");
    } else {
      el.innerHTML = arcGauge(g.pct, `var(${colorVar})`) +
        `<div class="g-val">${g.val}</div><div class="g-sub">${g.sub || ""}</div><div class="g-lbl">${g.lbl}${note ? " · " + note : ""}</div>`;
    }
  });
}

/* ---------------- battery ring ---------------- */
function updateBattery(r, s) {
  const known = r.batt_soc != null, soc = r.batt_soc ?? 0;
  const [col, word] = !known ? ["--ink-2", ""] : soc <= 20 ? ["--critical", "ضعيفة"] : soc <= 45 ? ["--warning", "متوسطة"] : ["--good", "جيدة"];
  const C = 2 * Math.PI * 80;
  $("#socRing").innerHTML = `
    <circle cx="100" cy="100" r="80" fill="none" stroke="var(--surface-2)" stroke-width="16"/>
    <circle cx="100" cy="100" r="80" fill="none" stroke="var(${col})" stroke-width="16" stroke-linecap="round"
      stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - soc / 100)}" transform="rotate(-90 100 100)"/>
    <text x="100" y="104" text-anchor="middle" fill="var(--ink)" font-size="44" font-weight="700">${u(r.batt_soc, "%")}</text>
    <text x="100" y="132" text-anchor="middle" fill="var(--ink-2)" font-size="14">${word}</text>`;
  const bw = r.batt_w || 0;
  const battA = bw >= 0 ? r.batt_chg_a : r.batt_dis_a;
  const noW = r.batt_w == null;
  $("#battW").textContent = ampsFirst() ? u(battA, " A") : noW ? "—" : kw(Math.abs(bw));
  $("#battW2").textContent = noW ? "" : ampsFirst() ? `${kw(Math.abs(bw))} · DC ${fmt(r.batt_v)} V` : `${fmt(battA, 0)} A DC`;
  $("#battState").textContent = noW ? "" : bw > 15 ? "البطارية قيد الشحن" : bw < -15 ? "البطارية قيد التفريغ" : "ثابتة";
  $("#battEta").textContent = s.runtime_min != null ? `بتكفي تقريباً ${hm(s.runtime_min)} (للحد ${CFG.battery_min_soc ?? 20}%)`
    : s.full_min != null ? `بتمتلي بعد تقريباً ${hm(s.full_min)}` : "";
  $("#battV").textContent = u(r.batt_v, " V", 1);
  $("#battA").textContent = noW ? "—" : bw >= 0 ? `+${fmt(r.batt_chg_a, 1)} A` : `-${fmt(r.batt_dis_a, 1)} A`;
}

/* ---------------- tiles ---------------- */
function tile(lbl, val, unit, color, extra) {  // extra: not on the short page of a single inverter
  return `<div class="tile${extra ? " extra" : ""}"><div class="t-lbl">${color ? `<i style="background:var(${color})"></i>` : ""}${lbl}</div><div class="t-val${/[\u0600-\u06ff]/.test(val) ? " words" : ""}">${val}<small>${unit || ""}</small></div></div>`;
}
function updateTiles(s) {
  $("#tiles").innerHTML = [
    tile("إنتاج اليوم", fmt(s.pv_kwh, 2), "kWh", "--solar"),
    tile("استهلاك اليوم", fmt(s.load_kwh, 2), "kWh", "--load"),
    tile("من الشبكة", fmt(s.grid_kwh, 2), "kWh", "--grid-pw"),
    tile("شحن / تفريغ البطارية", `${fmt(s.batt_in_kwh, 1)} / ${fmt(s.batt_out_kwh, 1)}`, "kWh", "--batt", true),
    tile("التوفير", fmt(s.savings, 0), s.currency || "", "", !Money.on(CFG)),  // says nothing until a price is set
    tile("الاكتفاء الذاتي", fmt(s.self_sufficiency), "%"),
    tile("مدة انقطاع الشبكة", hm(Math.round(s.outage_min || 0)) || "0 د", ""),
    tile("أعلى حمل اليوم", pw(s.peak_load_w)[0], pw(s.peak_load_w)[1], "--load", Money.on(CFG)),
  ].join("");
}

const RAW_LABELS = [
  ["mode", "الوضع", (v) => MODE_AR[v] || v], ["grid_v", "جهد الشبكة", "V"], ["grid_hz", "تردد الشبكة", "Hz"],
  ["out_v", "جهد الخرج", "V"], ["out_hz", "تردد الخرج", "Hz"], ["load_w", "الحمل الفعلي", "W"], ["load_va", "الحمل الظاهري", "VA"],
  ["load_pct", "نسبة الحمل", "%"], ["bus_v", "جهد الباص", "V"], ["batt_v", "جهد البطارية", "V"], ["batt_soc", "شحن البطارية", "%"],
  ["batt_chg_a", "تيار الشحن", "A"], ["batt_dis_a", "تيار التفريغ", "A"], ["batt_w", "قدرة البطارية", "W"],
  ["pv_v", "جهد الألواح", "V"], ["pv_a", "تيار الألواح", "A"], ["pv_w", "قدرة الألواح", "W"], ["grid_w", "سحب من الشبكة (تقديري)", "W"],
  ["temp", "الحرارة", "°C"], ["ts", "آخر قراءة", (v) => new Date(v * 1000).toLocaleString("en-GB")],
];
function updateRaw(r) {
  $("#rawTable").innerHTML = RAW_LABELS.map(([k, l, u]) =>
    `<tr><td>${l}</td><td>${typeof u === "function" ? u(r[k]) : (r[k] ?? "—") + " " + u}</td></tr>`).join("");
}

let STATUS = { loading: true };
const staleMin = () => (SOURCE === "cloud" ? 12 : 2);  // twice the reporting interval, and a little
const ageMin = () => (LAST ? (Date.now() / 1000 - LAST.ts) / 60 : null);
function whenTxt(ts, sec) {
  const d = new Date(ts * 1000), today = d.toDateString() === new Date().toDateString();
  return "\u2066" + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...(sec ? { second: "2-digit" } : {}) }) + "\u2069" + (today ? "" : " " + d.toLocaleDateString(Look.loc, { day: "numeric", month: "long" }));
}
function paint(r, s) { updateHero(r); updateFlow(r); updateGauges(r); updateBattery(r, s); updateSun(r, s); }
/* Two kinds of reading: UP, the newest upload (every 5 minutes), and LIVE, the inverter's own answer a moment ago. The newer is shown. */
let UP = null, LIVE = null;
const isLive = () => !!LIVE && Date.now() - LIVE.at < 90000;
function render(reading, summary) {
  if (!reading) return;
  UP = { reading, summary }; show();
}
function show() {
  if (!UP && !LIVE) return;
  const own = LIVE && (!UP || isLive() || LIVE.reading.ts > UP.reading.ts), reading = own ? LIVE.reading : UP.reading;
  const summary = !own ? UP.summary : { ...(UP || LIVE).summary, runtime_min: LIVE.summary.runtime_min, full_min: LIVE.summary.full_min };
  LAST = reading; SUMMARY = summary;
  updateTiles(summary); updateRaw(reading);
  const mb = $("#modeBadge"); mb.textContent = MODE_AR[reading.mode] || reading.mode; mb.className = "mode " + reading.mode;
  const w = reading.warnings || [];
  $("#warnStrip").hidden = !w.length && reading.mode !== "fault";
  const wt = w.join("، ") || "الإنفرتر بوضع عطل"; $("#warnStrip").innerHTML = `<span>${esc(wt)}</span>${FaultPage.button(wt)}`;
  drawState();
}
/* another inverter was chosen: nothing of the one before may stay on screen, also when the new one has no data */
function blank() {
  LAST = SUMMARY = UP = LIVE = null; RATING = {}; billKey = "";
  paint({}, {}); updateTiles({}); $("#rawTable").innerHTML = "";
  for (const id of ["modeBadge", "warnStrip", "bill", "wx", "nowNote"]) $("#" + id).hidden = true;
}
function setStatus(st) { STATUS = st; drawState(); }
/* connected / old reading / connection lost. Live numbers are hidden once the link is down and the reading is old */
function drawState() {
  const el = $("#status"), st = STATUS, age = ageMin(), live = LAST && LIVE && LAST === LIVE.reading && isLive(), old = !live && age != null && age > staleMin();
  const last = LAST ? `آخر قراءة عند ${whenTxt(LAST.ts)}` : "لسا ما وصلت أي قراءة";
  const kind = live ? "ok" : st.loading ? "" : !st.ok ? "bad" : old ? "old" : "ok";
  const word = { "": "جاري الاتصال…", bad: "انقطع الاتصال", old: "قراءة قديمة", ok: live ? "مباشر" : SOURCE === "simulator" ? "وضع تجريبي" : "متصل" }[kind];
  el.className = "status " + kind; $("#statusText").textContent = word; el.title = st.error || "";
  $("#heroT").className = "hero-t " + kind; $("#heroT").textContent = LAST ? `${word} · ${kind === "ok" ? "آخر تحديث " + whenTxt(LAST.ts, live) : last}` : word;
  $("#connNote").hidden = kind !== "bad" && kind !== "old";
  $("#connT").textContent = kind === "bad" ? "انقطع الاتصال بالجهاز" : "القراءة قديمة";
  $("#connP").textContent = `${last}. ` + (kind === "bad" ? (st.error || "تحقّق من الاتصال ثم أعد المحاولة.") : "الأرقام المبيّنة هي آخر شي وصل من الجهاز.");
  if (LAST) { const hide = kind === "bad" && old; $("#modeBadge").hidden = hide; paint(hide ? {} : LAST, hide ? {} : SUMMARY || {}); }
}
$("#connRetry").onclick = async (e) => { const b = e.target; b.disabled = true; b.textContent = "جاري المحاولة…"; await refreshLive(); b.disabled = false; b.textContent = "إعادة المحاولة"; };
setInterval(() => LAST && drawState(), 30000);

/* ---------------- asking the inverter itself, only while the home page is on screen ---------------- */
let nowJob = null, nowAt = 0, nowFails = 0, nowSn = "", touched = Date.now();
const EVERY = [10, 30, 60], every = () => { const v = +localStorage.getItem("every"); return EVERY.includes(v) ? v : EVERY[0]; };  // seconds, chosen on this device
/* From one question to the next. Slower on a screen nobody touches, ever more seldom when there is no answer */
const nowGap = () => (nowFails ? Math.min(300, 15 * 2 ** nowFails) : Math.max(every(), Date.now() - touched < 6e5 ? 0 : 30)) * 1000;
function askNow(manual) {
  const sn = DEVICE.sn;
  return nowJob ||= (async () => {
    nowAt = Date.now(); $("#nowBtn").classList.add("busy");
    try {
      const j = await api(`/api/now?sn=${encodeURIComponent(sn)}${manual ? "&manual=1" : ""}`);
      if (!DEVICE || DEVICE.sn !== sn || j.sn !== sn) return false;  // another inverter was chosen meanwhile
      LIVE = { ...j, at: Date.now() }; nowFails = 0; $("#nowNote").hidden = true; show();
      return true;
    } catch (_) { if (DEVICE && DEVICE.sn === sn) nowFails++; return false; }
    finally { nowJob = null; $("#nowBtn").classList.remove("busy"); nowAt = Math.max(nowAt, Date.now() + 4000 - nowGap()); nowRing(); }  // after a slow answer the inverter gets some rest
  })();
}
/* the ring on the button fills until the next question */
function nowRing() {
  const r = $("#nowRing"); r.classList.remove("on"); void r.getBoundingClientRect();
  r.style.setProperty("--left", Math.max(0, nowAt + nowGap() - Date.now()) + "ms"); r.classList.add("on");
}
/* how often the numbers really change. Without the inverter's own answers there are only the uploads */
function nowSays(on) {
  const p = $("#nowEvery"), t = nowFails ? "5 دقايق تقريباً" : nowGap() === 10000 ? "10 ثواني" : nowGap() / 1000 + " ثانية";
  p.hidden = !on || !$("#connNote").hidden;  // nothing new comes at all then
  if (p.dataset.t !== t) { p.dataset.t = t; p.textContent = "الأرقام بتتجدد لحالها كل " + t; }
}
$("#nowBtn").onclick = async () => {
  if (!DEVICE) return;
  const b = $("#nowBtn"), sn = DEVICE.sn; b.disabled = true; $("#nowTxt").textContent = "عم نسأل الإنفرتر…"; $("#nowNote").hidden = true;
  const ok = (nowJob && await nowJob) || await askNow(true);
  b.disabled = false; $("#nowTxt").textContent = "اقرأ هلق";
  $("#nowNote").hidden = ok || !DEVICE || DEVICE.sn !== sn;
};
function nowTick() {
  const on = SOURCE === "cloud" && !!DEVICE; $("#nowBtn").hidden = !on; nowSays(on);
  if (!on) return;
  if (DEVICE.sn !== nowSn) { nowSn = DEVICE.sn; nowFails = 0; nowAt = 0; $("#nowNote").hidden = true; if (LIVE && LIVE.sn !== nowSn) LIVE = null; }
  if (document.hidden || document.body.classList.contains("locked") || Setup.isOpen() || !$("#tab-home").classList.contains("active")) return;
  if (!nowJob && Date.now() - nowAt >= nowGap() - 300) askNow();  // looked at once a second, so a little early rather than a second late
}
setInterval(nowTick, 1000);
/* on the phone the place is told while Android's own question is still in front of the page */
document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("#wx").hidden) Weather.show(); });
["pointerdown", "keydown", "visibilitychange"].forEach((k) => document.addEventListener(k, () => { touched = Date.now(); }));

/* ---------------- inverter picker (cloud accounts with many inverters) ---------------- */
const DEV_DOT = { 0: "good", 1: "off", 2: "bad", 3: "idle", 4: "warn" };
let DEVICE = null;
/* Most people have one inverter: they get no device list, and a short home page with the details behind a button.
   Remembered, so the right page opens before the list of devices arrives. */
function setMany(many) {
  document.body.classList.toggle("one", !many);
  $("#fleetTabBtn").hidden = !many;
  $("#mrNameT").textContent = many ? "اسم الزبون" : "الاسم";
  if (!many && $("#tab-fleet").classList.contains("active")) showTab("home");
}
$("#moreBtn").onclick = () => { $("#moreBtn").textContent = document.body.classList.toggle("more") ? "إخفاء التفاصيل" : "العدادات وكل القراءات"; };
async function loadDevices() {
  const sel = $("#devPick");
  if (SOURCE !== "cloud") { sel.hidden = true; setMany(false); return; }
  try {
    const list = await api("/api/devices");
    sel.innerHTML = list.map((d) =>
      `<option value="${esc(d.sn)}" data-dot="${DEV_DOT[d.status] || "off"}" data-note="${esc(d.status === 0 ? pw(d.out_w, 230)[0] : d.status_txt)}">${esc(d.alias)}</option>`).join("");
    if (DEVICE) sel.value = DEVICE.sn;
    sel.hidden = list.length < 2;
    if (list.length) { localStorage.setItem("many", list.length > 1 ? "1" : ""); setMany(list.length > 1); }
  } catch (_) {}
}
$("#devPick").onchange = async (e) => {
  const sel = e.target, name = sel.selectedOptions[0].textContent;
  DEVICE = { sn: sel.value, alias: name }; Report.card();
  blank();
  STATUS = { loading: true }; drawState(); toast("عم جيب بيانات " + name + "…");
  await api("/api/device", { sn: sel.value });
  CFG = await api("/api/config"); Weather.show();  // battery, panels, prices and place of this one
  if ($("#tab-alerts").classList.contains("active")) loadSun();
  if ($("#tab-settings").classList.contains("active")) loadSettings();
  if (!CFG.site_done && CFG.site_sn === sel.value) Setup.open(DEVICE).then(afterSetup);
  for (const ms of [2500, 6000, 12000]) setTimeout(refreshLive, ms);
  setTimeout(() => { if ($("#tab-charts").classList.contains("active")) loadCharts(); loadEvents(); }, 6000);
  if ($("#tab-control").classList.contains("active")) { Activate.show(CFG.lic); if (!Activate.over()) Control.load(); }
};

/* ---------------- all inverters ("أجهزتي") ---------------- */
let FLEET = null, FLEET_FILTER = "all";
const minsAgo = (ts) => (ts ? Math.max(0, Math.round((Date.now() / 1000 - ts) / 60)) : null);
function devState(d) {
  const r = d.reading;
  if (d.status === 1 || !r) return { key: "offline", txt: "أوفلاين", cls: "off" };
  if (r.mode === "fault" || d.status === 2) return { key: "fault", txt: "عطل", cls: "bad" };
  if ((r.grid_v || 0) < 100 || r.mode === "battery") return { key: "battery", txt: "على البطارية", cls: "batt" };
  return { key: "line", txt: "على الشبكة", cls: "line" };
}
const isProblem = (d) => {
  const s = devState(d), soc = d.reading && d.reading.batt_soc;
  return s.key === "offline" || s.key === "fault" || (soc != null && soc <= 25) || d.status === 4;
};
function fleetCard(d) {
  const r = d.reading || {}, s = devState(d), soc = r.batt_soc;
  const socCls = soc == null ? "" : soc <= 20 ? "crit" : soc <= 45 ? "warn" : "good";
  const age = minsAgo(r.ts);
  const stat = (ico, lbl, val) => `<div class="ds"><span>${ic(ico)}${lbl}</span><b>${val}</b></div>`;
  const gridTxt = s.key === "offline" ? "—" : (r.grid_v || 0) < 100 ? "مقطوعة" : pw(r.grid_w, r.grid_v)[0];
  return `<button class="dcard ${s.cls} ${DEVICE && DEVICE.sn === d.sn ? "sel" : ""}" data-sn="${d.sn}">
    <div class="dc-top"><span class="dc-name">${esc(d.alias)}</span><span class="chip ${s.cls}">${s.txt}${d.status === 4 ? " · تحذير" : ""}</span></div>
    ${s.key === "offline" ? `<div class="dc-off">ما في اتصال بالجهاز</div>` : `
    <div class="dc-batt"><div class="bar"><i class="${socCls}" style="width:${soc ?? 0}%"></i></div><b>${fmt(soc)}%</b></div>
    <div class="dc-stats">
      ${stat("home", "الحمل", s.key === "offline" ? "—" : pw(r.load_w, r.out_v)[0])}
      ${stat("sun", "الألواح", pw(r.pv_w)[0])}
      ${stat("grid", "الشبكة", gridTxt)}
    </div>`}
    <div class="dc-foot">${age != null ? (age < 1 ? "هلق" : `من ${age < 60 ? age + " د" : hm(age)}`) : ""}</div>
  </button>`;
}
function renderFleet() {
  if (!FLEET) return;
  const list = FLEET.devices || [];
  const q = $("#fleetSearch").value.trim().toLowerCase();
  const shown = list.filter((d) => (!q || (d.alias || "").toLowerCase().includes(q) || (d.sn || "").includes(q))
    && (FLEET_FILTER === "all" || (FLEET_FILTER === "battery" ? devState(d).key === "battery" : isProblem(d))));
  // urgent first (fault / low battery / warning), then on battery, then on grid, offline last
  const rank = (d) => {
    const k = devState(d).key;
    return k === "offline" ? 3 : isProblem(d) ? 0 : k === "battery" ? 1 : 2;
  };
  shown.sort((a, b) => rank(a) - rank(b) || (a.alias || "").localeCompare(b.alias || ""));
  const online = list.filter((d) => devState(d).key !== "offline").length;
  const onBatt = list.filter((d) => devState(d).key === "battery").length;
  const probs = list.filter(isProblem).length;
  const st = (n, lbl, cls) => `<div class="fs ${cls || ""}"><b>${n}</b><span>${lbl}</span></div>`;
  $("#fleetStats").innerHTML = st(list.length, "جهاز") + st(online, "متصل", "good") + st(onBatt, "على البطارية", "batt") + st(probs, "بدها متابعة", probs ? "bad" : "");
  $("#fleetList").innerHTML = shown.length ? shown.map(fleetCard).join("") : UI.empty("calm", FLEET_FILTER === "problem" && !q ? "ما في ولا مشكلة" : "ما لقينا أجهزة", q ? "جرّب اسم تاني." : "");
  $("#fleetNote").textContent = FLEET.ts ? `آخر تحديث للقائمة ${minsAgo(FLEET.ts) ? `من ${minsAgo(FLEET.ts)} د` : "هلق"} · بتتحدث كل دقيقتين` : "";
  $$("#fleetList .dcard").forEach((c) => c.onclick = () => openDevice(c.dataset.sn));
}
async function loadFleet() {
  try { FLEET = await api("/api/fleet"); renderFleet(); if (!FLEET.ts) setTimeout(loadFleet, 4000); }
  catch (e) { $("#fleetList").innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}
async function openDevice(sn) {
  const sel = $("#devPick");
  if (!DEVICE || DEVICE.sn !== sn) {
    sel.value = sn;
    await sel.onchange({ target: sel });
  }
  showTab("home");
}
$("#fleetSearch").oninput = renderFleet;
$$("#fleetFilter button").forEach((b) => b.onclick = () => {
  FLEET_FILTER = b.dataset.f; $$("#fleetFilter button").forEach((x) => x.classList.toggle("on", x === b)); renderFleet();
});

/* ---------------- the electricity bill of this month, more or less ---------------- */
let billKey = "";
async function loadBill() {
  const box = $("#bill"), key = [DEVICE && DEVICE.sn, SOURCE, Math.floor(Date.now() / 3e5), JSON.stringify(CFG)].join("|");
  if (!Money.on(CFG)) { box.hidden = true; billKey = ""; return; }
  if (key === billKey) return;  // every 5 minutes is enough
  billKey = key;
  let days;
  try { days = await api("/api/daily?days=31"); } catch (_) { billKey = ""; return; }
  if (billKey !== key) return;  // another inverter was chosen meanwhile
  const now = new Date(), m = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  days = days.filter((d) => d.day.startsWith(m) && d.load_kwh + d.pv_kwh >= 0.05);
  const sum = (k) => days.reduce((a, d) => a + (d[k] || 0), 0), load = sum("load_kwh"), grid = Math.min(load, sum("grid_kwh")), n = days.length, cur = esc(CFG.currency || "");
  box.hidden = !n;
  const line = (t, kwh, v, c = "") => `<div class="b-row ${c}"><span>${t}<small dir="ltr">${fmt(kwh, 1)} kWh</small></span><b>${fmt(v)}<i>${cur}</i></b></div>`;
  box.innerHTML = `<h2>حساب الكهرباء هالشهر</h2>`
    + line("كلفة استهلاكك كله", load, Money.cost(CFG, load, n)) + line("منها من الشبكة", grid, Money.cost(CFG, grid, n))
    + line("وفّرت بالشمس", load - grid, Money.saved(CFG, load, grid, n), "win")
    + `<p class="hint">تقريباً، محسوب على ${n} يوم من هالشهر. ${CFG.user_type === "home" ? "عدّاد منزلي" : CFG.user_type === "shop" ? "عدّاد تجاري" : ""}</p>`;
}

/* ---------------- live updates ---------------- */
let landed = Promise.resolve();  // done when it is known whether there is one inverter or several
async function refreshLive() {
  try {
    const sn = DEVICE && DEVICE.sn, j = await api("/api/live");
    if (sn && DEVICE.sn !== sn) return;  // another inverter was chosen while this was on its way
    const first = SOURCE !== j.source;
    if (sn && j.device && j.device.sn !== sn) blank();  // chosen on another screen
    SOURCE = j.source; RATING = j.rating || {}; DEVICE = j.device || DEVICE;
    if (DEVICE && $("#devPick").value !== DEVICE.sn) $("#devPick").value = DEVICE.sn;
    if (j.device && CFG.site_sn !== j.device.sn) { CFG = await api("/api/config"); if ($("#tab-settings").classList.contains("active")) loadSettings(); if ($("#tab-alerts").classList.contains("active")) loadSun(); }  // chosen elsewhere, or known only now
    Activate.show(j.lic);
    if (first) {
      const known = SOURCE !== "cloud" ? "" : localStorage.getItem("many");
      setMany(!!known);
      landed = loadDevices();  // not awaited: the live stream must open meanwhile
    }
    render(j.reading, j.summary); setStatus(j.status); loadBill(); Weather.show(); Setup.fresh();
    if ($("#tab-settings").classList.contains("active")) showRated();
    notesUI();
  } catch (e) { setStatus({ ok: false, error: "السيرفر مش شغال" }); }
}
function connectStream() {
  const es = new EventSource("/api/stream");
  es.addEventListener("live", (e) => { const j = JSON.parse(e.data); render(j.reading, j.summary); });
  es.addEventListener("status", (e) => setStatus(JSON.parse(e.data)));
  es.addEventListener("event", (e) => onNewEvent(JSON.parse(e.data)));
  es.addEventListener("fleet", (e) => { FLEET = { ...JSON.parse(e.data), source: SOURCE }; renderFleet(); });
  es.addEventListener("device", () => { billKey = ""; refreshLive(); loadEvents().catch(() => {}); });
  es.addEventListener("daily", () => { billKey = ""; loadBill(); if ($("#tab-charts").classList.contains("active")) loadCharts(); });  // phone app: older days arrived
  es.onerror = () => setStatus({ ok: false, error: "انقطع الاتصال بالسيرفر، عم حاول من جديد" });
}

/* ---------------- charts ---------------- */
const POWER_SERIES = [
  { key: "load_w", label: "الاستهلاك", color: "--load", dash: [7, 5], cue: "dash" },
  { key: "grid_w", label: "من الشبكة", color: "--grid-pw", dash: [2, 4], cue: "dot" },
  { key: "batt_w", label: "البطارية (+شحن/−تفريغ)", color: "--batt" },
  { key: "pv_w", label: "الألواح", color: "--solar", fill: true },
];
const DAILY_SERIES = [
  { key: "load_kwh", label: "الاستهلاك", color: "--load" },
  { key: "grid_kwh", label: "من الشبكة", color: "--grid-pw" },
  { key: "pv_kwh", label: "الألواح", color: "--solar" },
];
let RANGE = "today", CHART_UNIT = null;
$$("#unitSeg button").forEach((b) => b.onclick = () => {
  CHART_UNIT = b.dataset.unit;
  $$("#unitSeg button").forEach((x) => x.classList.toggle("on", x === b));
  loadCharts();
});
function legend(el, series, sq) {
  el.innerHTML = series.map((s) => `<span><i class="${sq ? "sq" : s.cue || ""}" style="--c:var(${s.color});background:var(${s.color})"></i>${s.label}</span>`).join("");
}
function table(el, cols, rows) {
  el.innerHTML = `<table><thead><tr>${cols.map((c) => `<th>${c[1]}</th>`).join("")}</tr></thead><tbody>${
    rows.map((r) => `<tr>${cols.map((c) => `<td>${c[2] ? c[2](r[c[0]]) : fmt(r[c[0]], 1)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
const dstr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
async function loadCharts() {
  Report.card();
  if (!CHART_UNIT) {  // follow the main-unit setting until the user flips the switch
    CHART_UNIT = ampsFirst() ? "A" : "W";
    $$("#unitSeg button").forEach((x) => x.classList.toggle("on", x.dataset.unit === CHART_UNIT));
  }
  let url;
  if (RANGE === "today") url = "/api/history?date=" + dstr(new Date());
  else if (RANGE === "yesterday") url = "/api/history?date=" + dstr(new Date(Date.now() - 864e5));
  else if (/^\d{4}-/.test(RANGE)) url = "/api/history?date=" + RANGE;
  else url = "/api/history?hours=" + RANGE;
  const [hist, daily] = await Promise.all([api(url), api("/api/daily?days=30")]);
  legend($("#powerLegend"), POWER_SERIES);
  const gapS = SOURCE === "cloud" ? 900 : 300;
  const inA = CHART_UNIT === "A";
  $("#powerTitle").textContent = inA ? "القدرة (أمبير على 230 فولت)" : "القدرة (واط)";
  const pData = inA ? hist.map((d) => {
    const v = vac(d.out_v), o = { ...d };
    for (const s of POWER_SERIES) if (d[s.key] != null) o[s.key] = Math.round(d[s.key] / v * 10) / 10;
    return o;
  }) : hist;
  Charts.line($("#powerChart"), { series: POWER_SERIES.map((s) => ({ ...s, dec: inA ? 1 : 0 })), data: pData, unit: inA ? "A" : "W", gapS });
  Charts.line($("#socChart"), { series: [{ key: "batt_soc", label: "شحن البطارية", color: "--batt", fill: true }], data: hist, unit: "%", yMin: 0, yMax: 100, gapS });
  const oneDay = !/^\d+$/.test(RANGE);  // the day is already chosen above, so the rows need only the time
  const timeFmt = (t) => new Date(t * 1000).toLocaleString(Look.loc, { hour: "2-digit", minute: "2-digit", ...(oneDay ? {} : { day: "numeric", month: "numeric" }) });
  const thin = hist.filter((_, i) => i % Math.ceil(hist.length / 150 || 1) === 0);
  const pThin = pData.filter((_, i) => i % Math.ceil(pData.length / 150 || 1) === 0);
  table($("#powerTable"), [["ts", "الوقت", timeFmt], ...POWER_SERIES.map((s) => [s.key, `${s.label} (${inA ? "A" : "W"})`, (v) => fmt(v, inA ? 1 : 0)])], pThin);
  table($("#socTable"), [["ts", "الوقت", timeFmt], ["batt_soc", "الشحن %", (v) => fmt(v)], ["batt_v", "الجهد V", (v) => fmt(v, 1)]], thin);

  const days = daily.map((d) => {
    const dt = new Date(d.day + "T00:00");
    return { ...d, short: `${dt.getDate()}/${dt.getMonth() + 1}`, label: dt.toLocaleDateString(Look.loc, { weekday: "long", day: "numeric", month: "long" }) };
  });
  legend($("#dailyLegend"), DAILY_SERIES, true);
  const few = innerWidth < 600;  // 30 days of three bars are hairlines on a phone; the table keeps them all
  $("#dailyTitle").textContent = `الطاقة اليومية (kWh)، آخر ${few ? 14 : 30} يوم`;
  Charts.bars($("#dailyChart"), { series: DAILY_SERIES, data: few ? days.slice(-14) : days, unit: "kWh" });
  table($("#dailyTable"), [["day", "التاريخ", (v) => v], ...DAILY_SERIES.map((s) => [s.key, s.label + " kWh"]), ["outage_min", "انقطاع (د)", (v) => fmt(v)]], [...days].reverse());
  const sum = (k) => daily.reduce((a, d) => a + (d[k] || 0), 0);
  const load30 = sum("load_kwh"), grid30 = sum("grid_kwh"), cur = CFG.currency || "", money = Money.on(CFG);
  $("#monthTiles").innerHTML = [
    tile("إنتاج 30 يوم", fmt(sum("pv_kwh"), 1), "kWh", "--solar"),
    tile("استهلاك 30 يوم", fmt(sum("load_kwh"), 1), "kWh", "--load"),
    tile("من الشبكة 30 يوم", fmt(sum("grid_kwh"), 1), "kWh", "--grid-pw"),
    ...(money ? [tile("كلفة الشبكة 30 يوم", fmt(Money.cost(CFG, Math.min(load30, grid30), daily.length)), cur), tile("توفير 30 يوم", fmt(Money.saved(CFG, load30, grid30, daily.length)), cur)] : []),
    tile("انقطاع 30 يوم", hm(Math.round(sum("outage_min"))) || "0 د", ""),
    tile("متوسط الإنتاج اليومي", fmt(daily.length ? sum("pv_kwh") / daily.length : 0, 1), "kWh"),
  ].join("");
}
$$("#rangeSeg button").forEach((b) => b.onclick = () => {
  $$("#rangeSeg button").forEach((x) => x.classList.toggle("on", x === b));
  RANGE = b.dataset.range; $("#datePick").value = ""; loadCharts();
});
$("#datePick").onchange = (e) => { if (!e.target.value) return; $$("#rangeSeg button").forEach((x) => x.classList.remove("on")); RANGE = e.target.value; loadCharts(); };
$("#showTables").onchange = (e) => ["powerTable", "socTable", "dailyTable"].forEach((id) => ($("#" + id).hidden = !e.target.checked));
setInterval(() => { if ($("#tab-charts").classList.contains("active") && RANGE === "today") loadCharts(); }, 60000);

/* ---------------- alerts ---------------- */
const LV_AR = { critical: "حرج", serious: "مهم", warning: "تحذير", good: "جيد", info: "معلومة" };
let unread = 0;
function evItem(e) {
  return `<li class="${e.acked ? "" : "new"}"><span class="lv ${e.level}">${LV_AR[e.level] || e.level}</span><span class="ev-t">${esc(noEmoji(e.message))}${e.rule === "fault" ? FaultPage.button(e.message) : ""}</span>
    <time>${new Date(e.ts * 1000).toLocaleString(Look.loc, { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}</time></li>`;
}
async function loadEvents() {
  const evs = await api("/api/events");
  const more = $("#evMore"), few = evs.length > 8 && !loadEvents.all;
  more.hidden = !few; more.textContent = `عرض كل التنبيهات (${evs.length})`; more.onclick = () => { loadEvents.all = true; loadEvents(); };
  $("#events").innerHTML = evs.length ? (few ? evs.slice(0, 8) : evs).map(evItem).join("") : `<li class="muted none">${UI.empty("calm", "كل شي تمام", "ما في تنبيهات لسا.")}</li>`;
  unread = evs.filter((e) => !e.acked).length; badge();
  renderRules();
}
function badge() { const b = $("#alertCount"); b.hidden = !unread; b.textContent = unread; $("#ackBtn").hidden = !unread; }
function beep(level) {
  try {
    const ac = new AudioContext(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = level === "critical" ? 880 : level === "good" ? 660 : 520;
    o.connect(g); g.connect(ac.destination); g.gain.value = 0.08; o.start(); o.stop(ac.currentTime + 0.35);
  } catch (_) {}
}
function onNewEvent(e) {
  unread++; badge(); beep(e.level); toast(noEmoji(e.message), 5000);
    $("#toast").classList.add("ev"); $("#toast").onclick = () => { $("#toast").hidden = true; showTab("alerts"); };
  const ul = $("#events"); if (ul.querySelector(".muted")) ul.innerHTML = "";
  ul.insertAdjacentHTML("afterbegin", evItem(e));
  if ("Notification" in window && Notification.permission === "granted") new Notification(Look.t("الأمبير"), { body: Look.t(noEmoji(e.message)), icon: "icon.svg" });
  if (navigator.vibrate && e.level === "critical") navigator.vibrate([200, 100, 200]);
}
$("#ackBtn").onclick = async () => { await api("/api/events/ack", {}); loadEvents(); };
/* the phone app: real notifications, also with the app closed */
const NOTES = window.PHONE_NOTES;
const notesOff = () => !!NOTES && SOURCE === "cloud" && !NOTES.state().on;
function notesUI() {
  const b = $("#notifyBtn"), hint = $("#noteHint");
  if (!NOTES) {
    const on = "Notification" in window && Notification.permission === "granted";
    $("#noteTitle").textContent = "إشعارات المتصفح"; b.hidden = on;
    hint.textContent = on ? "شغّالة. بتوصلك والصفحة مفتوحة." : "بتوصلك والصفحة مفتوحة بالمتصفح.";
    return;
  }
  const s = NOTES.state(), cloud = SOURCE === "cloud";
  $("#noteCard").hidden = !cloud; $("#noteTitle").textContent = s.on ? "الإشعارات شغّالة" : "الإشعارات";
  b.hidden = !s.kept; b.textContent = s.on ? "إيقاف" : "تفعيل"; b.classList.toggle("ghost", s.on);
  $("#noteTestRow").hidden = !s.kept || !s.on; $("#noteBattRow").hidden = !s.kept || !s.on || s.battery;
  hint.textContent = !s.kept ? "لتوصلك إشعارات، سجّل دخول مع خيار \"خلّيني داخل على هالجهاز\"."
    : !s.on ? "فعّلها ليرن الموبايل حتى والتطبيق مسكّر."
    : `الموبايل بيفحص "${DEVICE && DEVICE.alias || Look.t("الإنفرتر المختار")}" كل ربع ساعة تقريباً، حتى والتطبيق مسكّر.`;
}
async function askNotesOnce() {
  if (!NOTES || SOURCE !== "cloud" || Activate.over()) return;
  const s = NOTES.state();
  if (!s.asked && s.kept) await NOTES.turn(true);
  notesUI();
}
if (NOTES) {
  $("#noteTest").onclick = () => { NOTES.test(); toast("سكّر التطبيق هلق. الإشعار بيوصلك خلال نص دقيقة تقريباً.", 7000); };
  $("#noteBatt").onclick = async () => { await NOTES.battery(); notesUI(); };
}
$("#notifyBtn").onclick = async () => {
  if (NOTES) {
    const on = !NOTES.state().on;
    await NOTES.turn(on); notesUI(); loadSun(); Weather.show();
    return toast(NOTES.state().on ? "تم تفعيل الإشعارات" : on ? "الموبايل ما سمح بالإشعارات" : "وقفت الإشعارات");
  }
  if (!("Notification" in window)) return toast("المتصفح ما بيدعم الإشعارات");
  const p = await Notification.requestPermission();
  notesUI();
  toast(p === "granted" ? "تم تفعيل الإشعارات" : "المتصفح ما سمح بالإشعارات (على الموبايل بتحتاج https، فاستعمل تيليغرام)");
};
/* the evening summary: on/off, hour, and how it reads so far */
function reportUI() {
  $("#repOn").checked = !!CFG.report_on; $("#repHour").value = String(CFG.report_hour ?? 21); $("#repHourRow").hidden = !CFG.report_on;
}
async function loadReport() {
  reportUI();
  if (Activate.over()) return;
  try { $("#repNow").textContent = (await api("/api/report")).text || "لسا ما وصلت بيانات كافية."; } catch (_) { $("#repNow").textContent = "ما قدرنا نحسبو هلق."; }
}
$("#repOn").onchange = $("#repHour").onchange = async () => {
  try { CFG = await api("/api/config", { report_on: $("#repOn").checked, report_hour: +$("#repHour").value }); toast("انحفظ"); } catch (e) { toast("ما انحفظ: " + e.message, 5000); }
  reportUI();
};

/* the evening notice when tomorrow has little sun: on/off, hour, how little, and what the forecast says now */
async function loadSun() {
  const now = $("#sunNow"), known = !!CFG.wx_station;
  $("#sunOn").checked = !!CFG.sun_on; $("#sunHour").value = String(CFG.sun_hour ?? 18); $("#sunLess").value = String(CFG.sun_less ?? 3);
  $$(".sun-set").forEach((r) => (r.hidden = !CFG.sun_on)); $("#sunPlace").hidden = known;
  if (Activate.over()) return;
  if (!known) { now.textContent = "قلّنا أول وين الإنفرتر، لنعرف طقس مكانه"; return; }
  try {
    const { text, low, sent } = await api("/api/sun");
    now.textContent = !text ? "ما في توقعات لبكرة هلق." : text + (!CFG.sun_on ? "." : notesOff() ? ". بس الإشعارات مطفية. فعّلها من أول الصفحة." : sent ? ". انبعت الإشعار اليوم." : low ? ". يعني بيوصلك إشعار." : ". يعني ما في داعي لإشعار.");
  } catch (e) { now.textContent = e.message; }
}
$("#sunOn").onchange = $("#sunHour").onchange = $("#sunLess").onchange = async () => {
  try { CFG = await api("/api/config", { sun_on: $("#sunOn").checked, sun_hour: +$("#sunHour").value, sun_less: +$("#sunLess").value }); toast("انحفظ"); } catch (e) { toast("ما انحفظ: " + e.message, 5000); }
  loadSun(); Weather.show();
};
$("#sunPlace").onclick = () => { showTab("home"); $("#wx").scrollIntoView({ block: "center" }); };
/* from the weather card. The list above it may still grow, so it is brought into view once that is there */
function openSun() { showTab("alerts"); loadEvents().finally(() => $("#sunCard").scrollIntoView({ block: "center" })); }

/* what each rule says on screen: [group, title, unit] */
const RULE_GROUPS = [["grid", "الكهرباء", "grid"], ["batt", "البطارية", "battery"], ["inv", "الإنفرتر", "bolt"]];
const RULE_UI = {
  grid_lost: ["grid", "انقطعت الكهرباء"], grid_back: ["grid", "رجعت الكهرباء"],
  soc_low: ["batt", "الشحن نزل تحت", "%"], soc_critical: ["batt", "الشحن حرج، تحت", "%"], batt_v_low: ["batt", "الجهد نزل تحت", "V"], batt_full: ["batt", "الشحن وصل لـ", "%"],
  load_high: ["inv", "الحمل فوق", "%"], temp_high: ["inv", "الحرارة فوق", "°C"], fault: ["inv", "عطل أو تحذير"], offline: ["inv", "ما في بيانات من", "دقيقة"],
};
function renderRules() {
  const box = $("#rules"), rules = CFG.rules_full || {};
  if (box.contains(document.activeElement)) return;  // someone is typing here
  const order = Object.keys(RULE_UI), keys = Object.keys(rules).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const line = (k) => {
    const x = rules[k], [, title, unit] = RULE_UI[k] || ["inv", x.label, ""];
    return `<div class="s-row ${x.on ? "" : "off"}"><label class="c-txt"><b>${esc(title)}</b></label>
      ${x.value != null ? `<span class="num"><input type="number" inputmode="decimal" step="any" data-rule-val="${k}" value="${x.value}" aria-label="${esc(title)}"><i>${unit}</i></span>` : ""}
      <input type="checkbox" class="sw" role="switch" data-rule="${k}" ${x.on ? "checked" : ""} aria-label="${esc(title)}"></div>`;
  };
  box.innerHTML = `<p class="hint">نبّهني لما يصير واحد من هدول. التغيير بينحفظ لحالو.</p>` + RULE_GROUPS.map(([g, t, icon]) => {
    const mine = keys.filter((k) => (RULE_UI[k] || ["inv"])[0] === g);
    return mine.length ? `<div class="card s-card"><h2 class="s-head"><span class="oi">${ic(icon)}</span>${t}</h2>${mine.map(line).join("")}</div>` : "";
  }).join("");
  $$("#rules label.c-txt").forEach((l) => (l.onclick = () => $(".sw", l.parentElement).click()));
}
$("#rules").onchange = async (e) => {
  const el = e.target, k = el.dataset.ruleVal || el.dataset.rule;
  if (el.dataset.ruleVal && (el.value === "" || isNaN(+el.value))) { el.value = CFG.rules_full[k].value; return; }
  el.closest(".s-row").classList.toggle("off", !$(".sw", el.closest(".s-row")).checked);
  const rules = {};
  $$("[data-rule]").forEach((c) => (rules[c.dataset.rule] = { on: c.checked }));
  $$("[data-rule-val]").forEach((i) => (rules[i.dataset.ruleVal].value = +i.value));
  try { CFG = await api("/api/config", { rules }); toast("انحفظ"); } catch (err) { toast("ما انحفظ: " + err.message, 5000); }
};

/* ---------------- confirm box ---------------- */
function confirmBox({ title, device, from, to, note, danger, ok }) {
  return new Promise((res) => {
    const d = $("#confirmDlg");
    $("#cfTitle").textContent = title; $("#cfDev").textContent = device ? `على إنفرتر "${device}"` : ""; $("#cfDev").hidden = !device;
    $("#cfFrom").textContent = from || ""; $("#cfTo").textContent = to || ""; $(".cf-change", d).hidden = !to; $("#cfOk").textContent = ok || "طبّق"; $(".cf-change", d).classList.toggle("single", !from);
    $("#cfNote").textContent = note || ""; $("#cfNote").hidden = !note;
    $("#cfOk").classList.toggle("danger", !!danger);
    d.returnValue = "no"; d.onclose = () => res(d.returnValue === "ok"); d.showModal();
  });
}
$("#ctrlRefresh").onclick = () => Control.refresh();

/* ---------------- settings ---------------- */
function showSrc(src) {
  $$("#srcSeg button").forEach((b) => b.classList.toggle("on", b.dataset.src === src));
  $$(".src-opts").forEach((d) => d.classList.toggle("show", d.dataset.for === src));
  $("#cfgForm").dataset.src = src;
}
$$("#srcSeg button").forEach((b) => b.onclick = () => { showSrc(b.dataset.src); saveBar(); });
const cfgData = () => {
  const f = $("#cfgForm"), data = { source: f.dataset.src, site_sn: f.dataset.sn || "" };
  for (const el of f.elements) if (el.name) data[el.name] = el.type === "number" ? (el.value === "" ? 0 : +el.value) : el.value.trim();
  data.battery_v = +data.battery_v || 0;
  const all = data.panel_n * data.panel_w;  // also the scale of the solar gauge
  if (all) data.pv_peak_w = all; else if (CFG.panel_n && CFG.panel_w) data.pv_peak_w = 3500;
  return data;
};
let cfgSaved = null;  // what the form held when it was last loaded or saved
const cfgDirty = () => cfgSaved != null && JSON.stringify(cfgData()) !== cfgSaved;
const saveBar = () => { $("#saveBar").hidden = !cfgDirty(); };
function showUnit() { const v = $("#cfgForm").elements.unit_main.value || "A"; $$("#unitPick button").forEach((b) => b.classList.toggle("on", b.dataset.u === v)); }
$$("#unitPick button").forEach((b) => b.onclick = () => { $("#cfgForm").elements.unit_main.value = b.dataset.u; showUnit(); saveBar(); });
function showType() {
  const v = $("#cfgForm").elements.user_type.value;
  $$("#typePick button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
  $$("#cfgForm .home-only").forEach((r) => (r.hidden = v !== "home"));
  $("#priceNote").textContent = v === "home" ? "بعد الشريحة الأولى" : v === "shop" ? "لكل الكمية" : "من الشبكة أو المولدة";
}
$$("#typePick button").forEach((b) => b.onclick = () => {
  const el = $("#cfgForm").elements, v = b.dataset.v;
  if (el.user_type.value !== v) for (const [k, x] of Object.entries({ ...Money.DEFAULTS[v], user_type: v })) el[k].value = x;
  showType(); saveBar();
});
function showPanels() {
  const f = $("#cfgForm").elements, all = f.panel_n.value * f.panel_w.value || panels().total;
  $("#panSum").textContent = all ? `المجموع ${fmt(all)} واط، منهن ${fmt(all * (1 - PANEL_LOSS))} بعد الضياعات` : "منحسب منها قديش عم تستفيد";
}
/* the inverter's own ratings, when it reports them, are used instead of what was chosen or typed */
function showRated() {
  const clean = cfgSaved != null && !cfgDirty(), el = $("#cfgForm").elements.battery_v, told = Battery.system(RATING.v);
  if (told && Battery.system(el.value) !== told) el.value = told;
  $$("#voltPick button").forEach((b) => { b.classList.toggle("on", +b.dataset.v === Battery.system(el.value)); b.disabled = !!told && +b.dataset.v !== told; });
  $("#ratV").textContent = RATING.v ? `الإنفرتر عطانا ${RATING.v} فولت، وعليها عم نحسب` : "مكتوب على لصاقة الإنفرتر أو البطارية";
  $("#ratW").textContent = RATING.w ? `الإنفرتر عطانا ${fmt(RATING.w)} واط، وعليها عم نحسب` : "مكتوبة على لصاقة الإنفرتر";
  if (clean) cfgSaved = JSON.stringify(cfgData());
}
$$("#voltPick button").forEach((b) => b.onclick = () => { $("#cfgForm").elements.battery_v.value = b.dataset.v; showRated(); saveBar(); });
function fillSettings() {
  for (const el of $("#cfgForm").elements) if (el.name && CFG[el.name] != null) el.value = CFG[el.name];
  for (const k of ["panel_n", "panel_w"]) if (!+CFG[k]) $("#cfgForm").elements[k].value = "";  // not told yet
  showSrc(CFG.source); showUnit(); showType(); showPanels(); showRated();
  $("#cfgForm").dataset.sn = CFG.site_sn || "";
  const n = $("#siteName"), many = !document.body.classList.contains("one") && DEVICE; n.hidden = !many;
  if (many) n.textContent = `البطارية والألواح والسعر لإنفرتر "${DEVICE.alias}" بس`;
  cfgSaved = JSON.stringify(cfgData()); saveBar();
}
async function loadSettings() {
  if (cfgDirty()) return;  // coming back to a half-finished edit
  CFG = await api("/api/config");
  fillSettings();
  $("#acctName").textContent = CFG.account; $("#acctKind").textContent = { cloud: "WatchPower", demo: "أرقام للتجربة، مو حقيقية" }[CFG.account_kind] || "موصول بالكبل";
  $("#srcBox").hidden = !!window.LOCAL_APP || CFG.account_kind !== "cloud";
  $("#everyRow").hidden = CFG.account_kind !== "cloud" || CFG.source !== "cloud";  // the others renew every 3 or 5 seconds anyway
  $("#tgBox").hidden = !!window.LOCAL_APP;  // Telegram is sent by the PC version, which is always on
}
/* theme, language and how often to ask apply at once; they belong to this device, not to the form */
function lookUI() {
  $$("#themePick button").forEach((b) => b.classList.toggle("on", b.dataset.v === Look.theme()));
  $$("#langPick button").forEach((b) => b.classList.toggle("on", b.dataset.v === Look.lang));
  $$("#everyPick button").forEach((b) => b.classList.toggle("on", +b.dataset.v === every()));
  $("#lLang").textContent = Look.lang === "en" ? "العربية" : "English";
}
$$("#themePick button").forEach((b) => b.onclick = () => { Look.setTheme(b.dataset.v); lookUI(); });
$$("#langPick button").forEach((b) => b.onclick = () => (cfgDirty() ? toast("احفظ التغييرات أول، وبعدها غيّر اللغة") : Look.setLang(b.dataset.v)));
$$("#everyPick button").forEach((b) => b.onclick = () => { localStorage.setItem("every", b.dataset.v); lookUI(); });
$("#lLang").onclick = () => Look.setLang(Look.lang === "en" ? "ar" : "en");
lookUI();
$("#toSetup").onclick = async () => {
  if (cfgDirty()) return toast("احفظ التغييرات أول");
  await Setup.open(DEVICE); afterSetup(); fillSettings();
};
function afterSetup() { show(); refreshLive(); }
$("#toAlerts").onclick = () => showTab("alerts");
$("#cfgUndo").onclick = fillSettings;
$("#cfgForm").oninput = () => { saveBar(); showPanels(); };
$("#logoutBtn").onclick = async () => {
  if (!(await confirmBox({ title: "بدك تسجّل خروج؟", note: CFG.account_kind === "cloud" ? "لترجع تدخل بدك تكتب كلمة السر من جديد." : "", ok: "تسجيل خروج" }))) return;
  await api("/api/logout", {}); location.reload();
};
$("#cfgForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    CFG = await api("/api/config", cfgData());
    fillSettings(); toast("تم الحفظ");
    CHART_UNIT = null;
    show();
    loadBill(); setTimeout(refreshLive, 2500);
  } catch (err) { toast("ما انحفظ: " + err.message, 5000); }
};
$("#tgTest").onclick = async () => {
  if (cfgDirty()) return toast("احفظ التغييرات أول، وبعدها جرّب");
  try { await api("/api/test-telegram", {}); toast("انبعتت رسالة تجربة"); } catch (e) { toast("ما زبط: " + e.message, 5000); }
};

/* ---------------- sign in ---------------- */
function showLogin() {
  document.body.classList.remove("booting"); document.body.classList.add("locked");
  $("#login").hidden = false;
  $("#lUsb").hidden = !["localhost", "127.0.0.1"].includes(location.hostname);
}
async function signIn(body) {
  const btn = $("#lBtn"), er = $("#lErr");
  er.hidden = true; btn.disabled = true; btn.textContent = "عم ندخل…";
  try { await api("/api/login", { ...body, remember: $("#lKeep").checked }); location.reload(); }
  catch (e) { er.textContent = e.message === "Failed to fetch" ? "البرنامج مو شغّال عالكمبيوتر" : e.message; er.hidden = false; btn.disabled = false; btn.textContent = "دخول"; }
}
$("#loginForm").onsubmit = (e) => { e.preventDefault(); signIn({ user: $("#lUser").value, password: $("#lPass").value }); };
$("#lDemo").onclick = () => signIn({ mode: "demo" });
$("#lUsb").onclick = () => signIn({ mode: "usb" });
$("#lEye").onclick = () => { const p = $("#lPass"); p.type = p.type === "password" ? "text" : "password"; $("#lEye").classList.toggle("on", p.type === "text"); };

/* ---------------- boot ---------------- */
(async function boot() {
  buildFlow();
  UI.enhance();
  UI.calendar($("#datePick"), { marks: async () => (await api("/api/daily?days=400")).map((d) => d.day) });
  try { CFG = await api("/api/config"); } catch (_) { if (document.body.classList.contains("locked")) return; }
  document.body.classList.remove("booting");
  Activate.show(CFG.lic);
  if (localStorage.getItem("langNew")) api("/api/config", { lang: Look.lang }).then((c) => { CFG = c; localStorage.removeItem("langNew"); }).catch(() => {});
  await refreshLive();
  connectStream();
  /* one question at a time; with several inverters: about the one on screen, and each other one when it is opened */
  landed.then(async () => {
    const known = () => document.body.classList.contains("one") || (DEVICE && CFG.site_sn === DEVICE.sn);  // else the answers would go to all of them
    while (!CFG.setup_done && !known()) { await new Promise((r) => setTimeout(r, 1000)); await refreshLive(); }
    if (!CFG.setup_done && !Setup.isOpen()) await Setup.open(DEVICE).then(afterSetup);
  }).then(askNotesOnce);
  loadEvents().catch(() => {});
  setInterval(refreshLive, 30000);
  setInterval(loadDevices, 120000);
  const fromHash = () => { const t = location.hash.slice(1); if (t && $("#tab-" + t)) showTab(t === "fleet" && $("#fleetTabBtn").hidden ? "home" : t); };
  addEventListener("hashchange", fromHash);
  fromHash();
})();
