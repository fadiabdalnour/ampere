/* The monthly report: two A4 pages with the customer's name, shown on screen first, then saved as PDF by the
   browser's (or the phone's) own print window. Numbers come from /api/month of app.py or local.js. */
const Report = (() => {
  const AR = Look.loc, MIN_DAY = 0.05;  // kWh; less than this is a day without readings
  const pad = (n) => String(n).padStart(2, "0");
  const date = (day, o) => new Date(day + "T00:00").toLocaleDateString(AR, o);
  const monthName = (m) => date(m + "-01", { month: "long", year: "numeric" });
  const daysIn = (m) => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
  const ltr = (s) => `<bdi dir="ltr">${s}</bdi>`;
  const kwh = (v, d = 1) => ltr(fmt(v, d) + " kWh");
  const dur = (min) => (min < 1 ? "—" : min < 60 ? `${min} د` : `${Math.floor(min / 60)} س${min % 60 ? ` ${min % 60} د` : ""}`);  // hours, so days can be added up
  const key = () => (DEVICE && DEVICE.sn) || "local";
  let run = 0, scrollY0 = 0, title = "", typed = null;  // typed: the inverter whose name is being edited

  /* ---------------- the card on the history page ---------------- */
  function card() {
    const sel = $("#mrMonth"), inp = $("#mrName"), now = new Date();
    if (!sel.options.length) {
      const list = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; });
      sel.innerHTML = list.map((m) => `<option value="${m}">${monthName(m)}</option>`).join("");
      sel.value = list[now.getDate() <= 7 ? 1 : 0];  // in the first week people want the month that just ended
    }
    if (typed === key()) return;
    typed = null;
    inp.value = (CFG.customers || {})[key()] || (DEVICE && DEVICE.alias) || "";
  }

  /* ---------------- numbers ---------------- */
  function totals(m, rows) {
    const days = rows.filter((d) => d.load_kwh + d.pv_kwh >= MIN_DAY), sum = (k) => days.reduce((a, d) => a + (d[k] || 0), 0);
    const t = { days, pv: sum("pv_kwh"), load: sum("load_kwh"), grid: sum("grid_kwh"), chg: sum("batt_in_kwh"), cut: Math.round(sum("outage_min")) };
    t.self = t.load > 0 ? Math.round(Math.max(0, Math.min(100, (1 - t.grid / t.load) * 100))) : 0;
    t.own = Math.max(0, t.load - t.grid);  // used by the house and not bought
    t.money = Money.saved(CFG, t.load, t.grid, days.length);
    t.best = days.reduce((a, d) => (!a || d.pv_kwh > a.pv_kwh ? d : a), null);
    t.peak = days.reduce((a, d) => (!a || d.peak_load_w > a.peak_load_w ? d : a), null);
    return t;
  }

  /* ---------------- drawing: production beside consumption, a pair of bars a day ---------------- */
  function chart(m, days, W, H, every) {
    const n = daysIn(m), L = 34, B = 24, T = 8, w = W - L - 6, h = H - B - T, by = {};
    days.forEach((d) => (by[+d.day.slice(8)] = d));
    const max = Math.max(1, ...days.map((d) => Math.max(d.pv_kwh, d.load_kwh))), p = 10 ** Math.floor(Math.log10(max / 4)), step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k * 4 >= max);
    const y = (v) => T + h - v / (step * 4) * h, slot = w / n, bw = Math.min(9, (slot - 4) / 2);
    let s = "";
    for (let i = 0; i <= 4; i++) s += `<path class="${i ? "ch-g" : "ch-a"}" d="M${L} ${y(i * step)}H${W}"/><text x="${L - 6}" y="${y(i * step) + 4}" text-anchor="end">${+(i * step).toFixed(2)}</text>`;
    const bar = (x, v, c) => { const t = y(v), r = Math.min(2.5, bw / 2, T + h - t); return v > 0 ? `<path class="${c}" d="M${x} ${T + h}V${t + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${T + h}z"/>` : ""; };
    for (let d = 1; d <= n; d++) {
      const x = L + slot * (d - .5), v = by[d];
      if (v) s += bar(x - bw - .75, v.pv_kwh, "ch-pv") + bar(x + .75, v.load_kwh, "ch-load");
      if (d === 1 || d % every === 0) s += `<text x="${x}" y="${H - 6}" text-anchor="middle">${d}</text>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" direction="ltr" role="img" aria-label="إنتاج الألواح وصرف البيت لكل يوم">${s}</svg>`;
  }

  /* ---------------- the pages ---------------- */
  function pages(m, name, j) {
    const price = +CFG.price_per_kwh || 0, cur = esc(CFG.currency || ""), t = totals(m, j.days), alias = (j.device && j.device.alias) || "";
    if (!t.days.length) return `<div class="r-page">${UI.empty("unplugged", "ما في بيانات لهالشهر", "جرّب شهر تاني، أو تأكد إنو الإنفرتر كان موصول عالإنترنت.")}</div>`;
    const full = daysIn(m), miss = j.of - t.days.length, running = j.of < full || j.today === `${m}-${pad(full)}`;
    const head = (small) => `<header class="r-head"><img src="logo.svg" alt="الأمبير" width="${small ? 104 : 150}"><div><b>التقرير الشهري</b><span>${monthName(m)}</span></div></header>`;
    const foot = (n) => `<footer class="r-foot"><span>الأمبير، مراقبة أنظمة الطاقة الشمسية</span><span class="r-by">المهندس فادي عبد النور، سوريا - حلب، <a href="https://wa.me/963944407315">${ltr("+963944407315")}</a></span><span>صفحة ${n} من 2</span></footer>`;
    const big = price > 0 ? ["التوفير خلال الشهر", `${ltr(fmt(t.money, t.money < 100 ? 1 : 0))} ${cur}`, CFG.user_type === "home" ? `${kwh(t.own)} صرفها البيت بدون الشبكة` : `${kwh(t.own)} صرفها البيت بدون الشبكة، بسعر ${ltr(price.toLocaleString("en-US"))} ${cur} للكيلوواط`]
      : ["الاكتفاء الذاتي", ltr(t.self + "%"), "نسبة الصرف اللي ما انسحبت من الشبكة"];
    const box = (l, v, s = "", c = "") => `<div class="r-box"><span>${c ? `<i class="${c}"></i>` : ""}${l}</span><b>${v}</b><small>${s}</small></div>`;
    const short = (d) => date(d.day, { day: "numeric", month: "long" }), avg = (v) => `المعدل ${kwh(v / t.days.length)} باليوم`;
    const peakW = t.peak.peak_load_w, notes = [];
    if (running) notes.push(`الشهر لسا ما خلص، والأرقام لحد ${date(j.today, { day: "numeric", month: "long" })}.`);
    if (miss > 0) notes.push(`ما وصلت بيانات من الإنفرتر ${miss === 1 ? "ليوم واحد" : `لـ ${miss} يوم`} من أصل ${j.of}، وما دخلت بالحساب.`);
    notes.push("الأرقام محسوبة من قراءات الإنفرتر، والسحب من الشبكة تقديري. ممكن تختلف شوي عن عدّاد الكهرباء.");
    const legend = `<p class="r-leg"><span><i class="c-pv"></i>إنتاج الألواح</span><span><i class="c-load"></i>صرف البيت</span></p>`;
    const cells = (d) => `<td>${fmt(d.pv, 1)}</td><td>${fmt(d.load, 1)}</td><td>${fmt(d.grid, 1)}</td><td>${fmt(d.chg, 1)}</td><td class="w">${dur(d.cut)}</td>`;
    const by = Object.fromEntries(t.days.map((d) => [+d.day.slice(8), d]));
    const rows = Array.from({ length: j.of }, (_, i) => {
      const d = by[i + 1], lbl = `<span>${date(`${m}-${pad(i + 1)}`, { weekday: "long" })} </span>${i + 1}`;
      return `<tr><th>${lbl}</th>${d ? cells({ pv: d.pv_kwh, load: d.load_kwh, grid: d.grid_kwh, chg: d.batt_in_kwh, cut: Math.round(d.outage_min) }) : `<td colspan="5" class="none">ما في بيانات</td>`}</tr>`;
    }).join("");
    return `<div class="r-page">${head()}
      <div class="r-who"><h1>${esc(name || alias || "—")}</h1>${alias && alias !== name ? `<p>الإنفرتر: ${esc(alias)}</p>` : ""}</div>
      <div class="r-big"><span>${big[0]}</span><b>${big[1]}</b><small>${big[2]}</small></div>
      <div class="r-boxes">
        ${box("إنتاج الألواح", kwh(t.pv), avg(t.pv), "c-pv")}${box("صرف البيت", kwh(t.load), avg(t.load), "c-load")}${box("من الشبكة", kwh(t.grid), price > 0 ? `<bdi>كلفتها تقريباً</bdi> ${ltr(fmt(Money.cost(CFG, Math.min(t.load, t.grid), t.days.length)))} <bdi>${cur}</bdi>` : avg(t.grid), "c-grid")}
        ${price > 0 ? box("الاكتفاء الذاتي", ltr(t.self + "%"), "ما انسحب من الشبكة") : box("شحن البطارية", kwh(t.chg), avg(t.chg), "c-batt")}
        ${box("أحسن يوم إنتاج", kwh(t.best.pv_kwh), short(t.best))}${box("أعلى حمل", ltr(pw(peakW)[0]), `${ltr(pw(peakW)[1])}، ${short(t.peak)}`)}
      </div>
      <p class="r-cut">مدة انقطاع الكهرباء خلال الشهر: <b>${t.cut >= 1 ? dur(t.cut) : "ما في انقطاع"}</b></p>
      <section class="r-chart"><h2>الإنتاج والصرف كل يوم ${ltr("(kWh)")}</h2>${legend}<div class="ch wide">${chart(m, t.days, 700, 230, 2)}</div><div class="ch thin">${chart(m, t.days, 330, 190, 5)}</div></section>
      <div class="r-note">${notes.map((x) => `<p>${x}</p>`).join("")}</div>${foot(1)}</div>
      <div class="r-page">${head(true)}
      <table class="r-days"><thead><tr><th>التاريخ</th><th>إنتاج الألواح</th><th>صرف البيت</th><th>من الشبكة</th><th>شحن البطارية</th><th>انقطاع</th></tr></thead>
        <tbody>${rows}</tbody><tfoot><tr><th>المجموع</th>${cells(t)}</tr></tfoot></table><p class="r-unit">الطاقة بالكيلوواط ساعي ${ltr("(kWh)")}</p>${foot(2)}</div>`;
  }

  /* ---------------- open, wait for the missing days, save ---------------- */
  function wait(text, retry) {
    $("#rpPages").innerHTML = `<div class="r-page r-wait"><b>${esc(text)}</b><div class="r-bar" ${retry ? "hidden" : ""}><i></i></div>${retry ? `<button class="btn" id="rpRetry">إعادة المحاولة</button>` : `<p class="hint" id="rpLeft">أول مرة بتاخد شوي. بعدها بيفتح فوراً.</p>`}</div>`;
    if (retry) $("#rpRetry").onclick = retry;
  }
  async function load(m, name, sn) {
    const me = ++run, gone = () => me !== run;
    $("#rpSave").disabled = true; wait("عم نجهّز التقرير…");
    try {
      for (let start = 1, j; ; start = 0) {
        j = await api(`/api/month?m=${m}${start ? "&start=1" : ""}`);
        if (gone()) return;
        if (((j.device && j.device.sn) || "local") !== sn) throw new Error("الإنفرتر المختار تغيّر. ارجع وافتح التقرير من جديد.");
        if (j.error) throw new Error(j.error);
        if (!j.left) {
          $("#rpPages").innerHTML = pages(m, name, j); $("#rpSave").disabled = !$(".r-head");
          title = Look.t(`تقرير ${name || (j.device && j.device.alias) || ""} ${monthName(m)}`).replace(/[\\/:*?"<>|\u200e\u200f]/g, " ").replace(/\s+/g, " ").trim();
          return;
        }
        $(".r-bar i").style.width = Math.round((1 - j.left / Math.max(1, j.of)) * 100) + "%"; $("#rpLeft").textContent = `عم نجيب الأيام الناقصة، باقي ${j.left}.`;
        await new Promise((r) => setTimeout(r, 1000));
        if (gone()) return;
      }
    } catch (e) { if (!gone()) wait(e.message === "Failed to fetch" ? "البرنامج مو شغّال عالكمبيوتر" : e.message, () => load(m, name, sn)); }
  }
  async function open() {
    const m = $("#mrMonth").value, name = $("#mrName").value.trim(), sn = key();
    UI.close(); scrollY0 = window.scrollY;
    document.body.classList.add("reporting"); $("#report").hidden = false; scrollTo(0, 0);
    if (name !== ((CFG.customers || {})[sn] || (DEVICE && DEVICE.alias) || "")) {
      try { CFG = await api("/api/config", { customers: { ...CFG.customers, [sn]: name } }); } catch (_) {}  // the report itself does not need it saved
    }
    typed = null;
    load(m, name, sn);
  }
  function close() {
    if ($("#report").hidden) return false;
    run++; $("#report").hidden = true; document.body.classList.remove("reporting"); $("#rpPages").innerHTML = ""; card(); scrollTo(0, scrollY0);
    return true;
  }
  function save() {
    const phone = window.AmpereNative;
    if (phone && phone.print) return phone.print(title);
    const old = document.title;  // the browser offers the page's title as the file's name
    document.title = title;
    addEventListener("afterprint", () => { document.title = old; }, { once: true });
    print();
  }
  const on = (id, ev, fn) => document.getElementById(id).addEventListener(ev, fn);  // app.js, with its $, comes after this file
  on("mrOpen", "click", open); on("rpBack", "click", close); on("rpSave", "click", save);
  on("mrName", "input", () => { typed = key(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  return { card, close };
})();
