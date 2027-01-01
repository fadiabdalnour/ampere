/* The first questions: home or shop, the battery, the panels. Asked once per inverter; Settings opens them again. */
const Setup = (() => {
  const BRANDS = ["Must", "Voltronic", "Number One", "Renovo", "Felicity", "Sako", "New Energy", "Livoltek", "Legacy", "Sunoxx"];
  const SIZES = [100, 200, 300, 500];
  let a = null, step = 0, done = null, otherBrand = false, otherSize = false, count = "", each = "", sn = "", name = "", first = true, guess = false;

  const num = (name, val, unit) => `<span class="num"><input data-n="${name}" type="number" inputmode="decimal" step="any" min="0" value="${val || ""}"><i>${unit}</i></span>`;
  const row = (title, note, field) => `<label class="s-row"><span class="c-txt"><b>${title}</b>${note ? `<small>${note}</small>` : ""}</span>${field}</label>`;
  const chip = (k, v, label, on, off) => `<button type="button" class="chipb ${on ? "on" : ""}" aria-pressed="${on}" data-k="${k}" data-v="${v}"${off ? " disabled" : ""}>${label}</button>`;
  const card = (k, v, icon, title, note) => { const on = a[k] === v; return `<button type="button" class="opt ${on ? "on" : ""}" aria-pressed="${on}" data-k="${k}" data-v="${v}"><span class="opt-ico"><span class="oi">${ic(icon)}</span></span><b>${title}</b><small>${note}</small><i class="tick">${ic("check")}</i></button>`; };

  /* lead batteries are 12 volts each, and a row of them has the capacity of one */
  const IN_ROW = { 24: "كل بطاريتين 12 فولت موصولين ورا بعض بينحسبوا وحدة: بطاريتين 200 يعني السعة 200، مو 400.",
    48: "كل 4 بطاريات 12 فولت موصولين ورا بعض بينحسبوا وحدة: 4 بطاريات 200 يعني السعة 200، مو 800." };
  const systemQ = () => {  // answered by the inverter itself when it tells its rating
    const told = Battery.system(RATING.v), mine = Battery.system(a.battery_v);
    return RATING.v && !told ? "" : `<h3>نظامك كم فولت؟</h3><div class="chips">${Battery.SYSTEMS.map((v) => chip("battery_v", v, `${v} فولت`, mine === v, told && told !== v)).join("")}</div><p class="hint" id="setSys"></p>`;
  };

  const STEPS = [
    { title: "وين مركّب النظام؟", note: "سعر الكهرباء بيختلف بين البيت والمحل، وعليه منحسب قديش وفّرت.", ok: () => a.user_type && +a.price_per_kwh > 0,
      html: () => `<div class="opts">${card("user_type", "home", "home", "بيت", "عدّاد منزلي، السعر شريحتين")}${card("user_type", "shop", "shop", "محل أو شغل", "عدّاد تجاري، سعر واحد لكل الكمية")}</div>`
        + (a.user_type === "home" ? `<div class="card s-card">${row("أول 300 كيلوواط", "بكل فاتورة شهرين", num("price_low", a.price_low, "ل.س"))}${row("اللي فوقهن", "سعر الكيلوواط بعد الـ 300", num("price_per_kwh", a.price_per_kwh, "ل.س"))}</div>` : "")
        + (a.user_type === "shop" ? `<div class="card s-card">${row("سعر الكيلوواط", "1700 للمعفى من التقنين، و1400 للتجاري العادي", num("price_per_kwh", a.price_per_kwh, "ل.س"))}</div>` : "")
        + (a.user_type ? `<p class="hint">إذا تغيّر السعر، بتعدّله من الإعدادات.</p>` : "") },
    { title: "شو البطارية عندك؟", note: "منها منحسب قديش بتكفيك لما تنقطع الكهرباء.", ok: () => +a.battery_ah > 0 && (RATING.v || +a.battery_v > 0),
      html: () => `${systemQ()}
        <h3>النوع</h3><div class="chips">${chip("battery_type", "lithium", "ليثيوم", a.battery_type === "lithium")}${chip("battery_type", "lead", "أنبوبية أو جل", a.battery_type === "lead")}</div>
        <h3>الماركة</h3><div class="chips">${BRANDS.map((b) => chip("battery_brand", b, b, !otherBrand && a.battery_brand === b)).join("")}${chip("battery_brand", "", "غير ماركة", otherBrand)}</div>
        ${otherBrand ? `<input class="s-text" data-n="battery_brand" maxlength="24" aria-label="اسم الماركة" placeholder="اسم الماركة" value="${esc(a.battery_brand)}">` : ""}
        <h3>السعة (أمبير)</h3><div class="chips">${SIZES.map((v) => chip("battery_ah", v, v, !otherSize && +a.battery_ah === v)).join("")}${chip("battery_ah", "", "غير سعة", otherSize)}</div>
        ${otherSize ? `<div class="card s-card">${row("السعة", "", num("battery_ah", a.battery_ah, "Ah"))}</div>` : ""}
        <p class="hint">${(a.battery_type === "lead" && IN_ROW[Battery.system(a.battery_v)]) || "عندك أكتر من بطارية ليثيوم موصولين سوا؟ اجمع سعتهن: بطاريتين 100 يعني 200."}</p>
        <p class="set-sum" id="setWh"></p>` },
    { title: "قديش عندك ألواح؟", note: "منها منحسب قديش عم تستفيد منهن. إذا ما بتعرف، اضغط خلصنا.", ok: () => true,
      html: () => `<div class="card s-card">${row("عدد الألواح", "", num("count", count, "لوح"))}${row("قدرة اللوح الواحد", "مكتوبة على ضهر اللوح", num("each", each, "واط"))}</div><p class="set-sum" id="setSum"></p>` },
  ];

  function draw() {
    const s = STEPS[step], box = $("#setup"), last = step === STEPS.length - 1;
    box.innerHTML = `<div class="set-top"><span>سؤال ${step + 1} من ${STEPS.length}</span><button type="button" id="setSkip">بعدين</button></div>
      <div class="set-bar" aria-hidden="true">${STEPS.map((_, i) => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div>
      ${name ? `<p class="set-for">الإنفرتر: ${esc(name)}</p>` : ""}<h1 id="setT" tabindex="-1">${s.title}</h1><p class="set-note">${s.note}</p><div class="set-body">${s.html()}</div>
      <div class="set-foot">${step ? `<button type="button" class="btn ghost" id="setBack">رجوع</button>` : ""}<button type="button" class="btn" id="setNext">${last ? "خلصنا" : "التالي"}</button></div>`;
    $$("[data-k]", box).forEach((b) => b.onclick = () => choose(b.dataset.k, b.dataset.v));
    $$("[data-n]", box).forEach((i) => i.oninput = () => {
      const n = i.dataset.n;
      if (n === "count") count = i.value; else if (n === "each") each = i.value; else a[n] = i.type === "number" ? +i.value : i.value.trim();
      check();
    });
    $("#setSkip").onclick = () => finish(false);
    if (step) $("#setBack").onclick = back;
    $("#setNext").onclick = () => { if (!s.ok()) return; if (last) finish(true); else { step++; if (step === 1) { volts(); if (!RATING.v) refreshLive(); } draw(); top(); } };
    check();
  }
  const top = () => { scrollTo(0, 0); $("#setT").focus({ preventScroll: true }); };
  function check() {
    $("#setNext").disabled = !STEPS[step].ok();
    const sum = $("#setSum"); if (sum) sum.textContent = count * each > 0 ? `المجموع ${fmt(count * each)} واط` : "";
    const sys = $("#setSys"), wh = $("#setWh"), told = Battery.system(RATING.v), v = seen();
    if (sys) {
      sys.textContent = told ? `الإنفرتر نفسه بيقول إنه نظام ${told}، وعليه منحسب.` : v ? `جهد البطارية هلق ${fmt(LAST.batt_v, 1)} فولت، يعني نظامك ${v}.` : "مكتوب على لصاقة الإنفرتر أو البطارية";
      sys.classList.toggle("warn", !told && v > 0 && Battery.system(a.battery_v) !== v);
    }
    if (wh) { const kwh = Battery.volts(a, RATING.v, v && LAST.batt_v) * a.battery_ah / 1000; wh.textContent = kwh > 0 ? `بتخزّن حوالي ${fmt(kwh, 1)} كيلوواط ساعي` : ""; }
  }
  function choose(k, v) {
    if (k === "battery_brand") { otherBrand = v === ""; a[k] = v; }
    else if (k === "battery_ah") { otherSize = v === ""; a[k] = +v; }
    else if (k === "battery_v") { a[k] = +v; guess = false; }
    else {
      if (k === "user_type" && a[k] !== v) Object.assign(a, Money.DEFAULTS[v]);
      if (k === "battery_type" && a[k] !== v) a.battery_min_soc = v === "lead" ? 50 : 20;  // lead batteries wear out when emptied further
      a[k] = v;
    }
    draw();
    const el = (v === "" && $(`#setup input[data-n="${k}"]`)) || $$(`#setup [data-k="${k}"]`).find((b) => b.dataset.v === v);
    if (el) el.focus({ preventScroll: v !== "" });
  }
  /* the inverter usually tells its battery volts; until it does, the battery's own voltage shows which system it is */
  const seen = () => (STATUS.ok && LAST && Battery.system(LAST.batt_v)) || 0;  // STATUS: not before the readings are of this inverter
  function volts() {
    const told = Battery.system(RATING.v), v = seen();
    if (told) a.battery_v = told;  // kept too, for when the inverter does not answer
    else if (first && v && (!a.battery_v || guess)) { a.battery_v = v; guess = true; }
  }
  /* called when readings arrive */
  let drawnV = null;
  function fresh() {
    if (!a || step !== 1 || !document.body.classList.contains("asking")) return;
    volts();
    const now = `${RATING.v || ""}|${a.battery_v}`;
    if (now === drawnV || document.activeElement.tagName === "INPUT") return check();
    drawnV = now; draw();
  }
  function back() { if (!step) return false; step--; draw(); top(); return true; }

  /* "later" keeps what was answered in the steps already finished */
  async function finish(all) {
    const up = { setup_done: true, site_sn: sn }, take = (...k) => k.forEach((x) => { if (a[x] !== undefined && a[x] !== null) up[x] = a[x]; });
    if (!a.battery_v) delete a.battery_v;  // not a 12, 24 or 48 system: the inverter tells it
    if (all || step > 0) take("user_type", "price_low", "tier_kwh", "price_per_kwh", "currency");
    if (all || step > 1) take("battery_type", "battery_brand", "battery_ah", "battery_v", "battery_min_soc");
    if (all && count * each > 0) Object.assign(up, { panel_n: +count, panel_w: +each, pv_peak_w: Math.round(count * each) });
    $("#setNext").disabled = true;
    try { CFG = await api("/api/config", up); } catch (e) { check(); return toast("ما انحفظ: " + e.message, 5000); }
    document.body.classList.remove("asking"); $("#setup").hidden = true; $("#setup").innerHTML = ""; scrollTo(0, 0);
    done(all);
  }
  /* resolves when the questions are gone: true if they were answered to the end */
  function open(dev) {  // dev: the inverter asked about, named on screen when there are several
    sn = (dev && dev.sn) || ""; name = dev && !document.body.classList.contains("one") ? dev.alias : ""; first = !CFG.setup_done; guess = false; drawnV = null;
    a = {}; for (const k of ["user_type", "price_low", "tier_kwh", "price_per_kwh", "currency", "battery_type", "battery_brand", "battery_v", "battery_min_soc"]) a[k] = CFG[k];
    a.battery_ah = CFG.setup_done ? CFG.battery_ah : 0;  // the first time nothing is chosen: 200 would be a guess
    if (first) a.battery_v = 0;
    step = 0; count = CFG.setup_done && CFG.panel_n || ""; each = CFG.setup_done && CFG.panel_w || "";
    otherBrand = !!a.battery_brand && !BRANDS.includes(a.battery_brand); otherSize = a.battery_ah > 0 && !SIZES.includes(+a.battery_ah);
    UI.close(); $("#toast").hidden = true; document.body.classList.add("asking"); $("#setup").hidden = false; draw(); top();
    return new Promise((r) => (done = r));
  }
  return { open, back, fresh, isOpen: () => document.body.classList.contains("asking") };
})();
