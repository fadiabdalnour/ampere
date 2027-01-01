/* Charging & control page. Every option the inverter offers, grouped and in plain Arabic.
   Uses $, $$, api, toast, esc, ic, kw from app.js (called after both files load). */
const Control = (() => {
  const GROUPS = [
    ["source", "من وين الكهربا والشحن", "plug", true],
    ["charge", "قوة الشحن", "bolt", true],
    ["limits", "حدود البطارية", "battery", true],
    ["eq", "معادلة البطارية (Equalization)", "chart", false],
    ["ac2", "المخارج الإضافية AC2 / AC3", "home", false],
    ["general", "خيارات عامة", "sliders", false],
    ["led", "إضاءة الإنفرتر", "sun", false],
    ["other", "خيارات تانية", "gear", false],
    ["danger", "إعدادات حساسة", "shield", false],
  ];
  // id: [group, title, explanation]
  const META = {
    bse_output_source_priority: ["source", "مين بيشغّل البيت أول؟", "الترتيب اللي بياخد فيه الإنفرتر الكهربا للبيت"],
    bat_charging_source: ["source", "مين بيشحن البطارية؟", "من وين بتنشحن البطارية"],
    bat_max_charging_current: ["charge", "أعلى تيار شحن", "المجموع من الألواح والشبكة سوا"],
    bat_ac_charging_current: ["charge", "أعلى تيار شحن من الشبكة", "قديش بيسحب من الكهربا العامة أو المولدة للشحن"],
    bat_maximum_battery_discharge_current: ["charge", "أعلى تيار تفريغ", "أكتر شي بينسحب من البطارية"],
    bat_charging_bulk_voltage: ["charge", "جهد الشحن السريع (Bulk)", "حسب ورقة مواصفات البطارية"],
    bat_charging_float_voltage: ["charge", "جهد الشحن العائم (Float)", "الجهد اللي بيضل بعد ما تمتلي"],
    bat_battery_recharge_capacity: ["limits", "ارجع للشبكة لما البطارية تنزل لـ", "تحت هالنسبة بيتحول البيت عالشبكة"],
    bat_battery_redischarge_capacity: ["limits", "ارجع للبطارية لما الشحن يوصل لـ", "فوق هالنسبة بيرجع البيت عالبطارية"],
    bat_battery_under_capacity: ["limits", "وقّف التفريغ عند", "أقل نسبة مسموحة قبل ما يفصل الإنفرتر"],
    bat_battery_charging_voltage: ["limits", "جهد الرجوع للشبكة", "تحت هالجهد بيتحول البيت عالشبكة"],
    bat_battery_dischargevoltage: ["limits", "جهد الرجوع للبطارية", "فوق هالجهد بيرجع البيت عالبطارية"],
    bat_battery_cut_off_voltage: ["limits", "جهد فصل البطارية", "تحت هالجهد بيفصل الإنفرتر ليحمي البطارية"],
    bat_battery_equalization: ["eq", "المعادلة", "لبطاريات الأسيد بس. لا تفعّلها على الليثيوم."],
    bat_activate_battery_equalization: ["eq", "شغّل المعادلة هلق", ""],
    bat_equalization_time: ["eq", "مدة المعادلة", ""], bat_equalization_time_out: ["eq", "أقصى مدة للمعادلة", ""],
    bat_equalization_period: ["eq", "كل كم يوم", ""], bat_equalization_voltage: ["eq", "جهد المعادلة", ""],
    std_buzzer_ctrl_a: ["general", "صوت التنبيه", "الزمّور تبع الإنفرتر"],
    std_primary_source_alarm_ctrl_y: ["general", "زمّر لما ينقطع المصدر الأساسي", ""],
    std_backlight_function_ctrl_x: ["general", "إضاءة الشاشة", ""],
    std_lcd_display_ctrl_k: ["general", "الشاشة ترجع لحالها للصفحة الرئيسية", ""],
    std_power_saving_function_ctrl_j: ["general", "وضع توفير الطاقة", "بيخفف استهلاك الإنفرتر لما الحمل قليل"],
    std_overload_restart_ctrl_u: ["general", "إعادة تشغيل بعد الحمل الزايد", ""],
    std_temperature_restart_ctrl_v: ["general", "إعادة تشغيل بعد الحرارة العالية", ""],
    std_bypass_function_ctrl_b: ["general", "تمرير الشبكة وقت الحمل الزايد (Bypass)", ""],
    std_fault_code_record_ctrl_z: ["general", "تسجيل أكواد الأعطال", ""],
    sled_led_status: ["led", "الإضاءة", ""], sled_led_speed: ["led", "السرعة", ""], sled_led_effect: ["led", "الحركة", ""],
    sled_led_brightness: ["led", "السطوع", ""], sled_led_total_number_of_colors: ["led", "شو بتعرض الألوان", ""],
    sled_led_color: ["led", "اللون الأول", ""], sled_led_color_2: ["led", "اللون التاني", ""], sled_led_color_3: ["led", "اللون التالت", ""],
    bat_battery_type: ["danger", "نوع البطارية", "بيغيّر جهد الشحن. نوع غلط ممكن يخرّب البطارية."],
    bse_ac_input_range: ["danger", "حساسية كهربا الدخل", "Appliance بيتحمل جهد متذبذب، UPS أدق للكمبيوترات"],
    gd_bse_input_voltage: ["danger", "جهد الخرج", "جهد الكهربا اللي بتوصل لأجهزة البيت"],
    gd_bse_output_frequency: ["danger", "تردد الخرج", ""],
    bse_ac_output_mode: ["danger", "طريقة ربط الإنفرترات", "لحالو، أو توازي، أو 3 فاز"],
    std_solar_feed_to_grid_ctrl_d: ["danger", "ضخ الشمس للشبكة", "ممنوع بكتير بلاد بدون موافقة شركة الكهربا"],
    cts_scheduled_time_for_ac_output_on: ["danger", "حد الضخ للشبكة", ""],
    std_enable_or_disable_ctrl_i: ["danger", "حساس تيار خارجي (CT)", ""],
    cts_secendin_time_for_enable_ac_charger_working: ["danger", "اتجاه الحساس الخارجي", ""],
    cts_set_date_time: ["danger", "تاريخ ووقت الإنفرتر", "بهالشكل: 2026-01-31 14:30:00"],
    cts_scheduled_time_for_ac_output_off: ["danger", "مسح كل السجلات", "ما بترجع بعد المسح"],
    sys_set_default: ["danger", "رجوع لإعدادات المصنع", "بيمسح كل الإعدادات، وبدك تظبط البطارية من جديد"],
    bse_battery_capacity_turnoff: ["ac2", "افصل AC2 لما البطارية تنزل لـ", ""], bse_battery_capacity_turnoff_ac3: ["ac2", "افصل AC3 لما البطارية تنزل لـ", ""],
    bse_turnoff_capacity: ["ac2", "شغّل AC2 لما البطارية توصل لـ", ""], bse_turnoff_capacity_ac2: ["ac2", "شغّل AC3 لما البطارية توصل لـ", ""],
    bse_battery_voltage_time_turnoff: ["ac2", "افصل AC2 تحت جهد", ""], bse_battery_voltage_time_turnoff_ac3: ["ac2", "افصل AC3 تحت جهد", ""],
    bse_turnoff_voltage: ["ac2", "شغّل AC2 فوق جهد", ""], bse_turnoff_voltage_ac2: ["ac2", "شغّل AC3 فوق جهد", ""],
    bse_battery_discharge_time_turnoff: ["ac2", "افصل AC2 بعد تفريغ (دقيقة)", ""], bse_battery_discharge_time_turnoff_ac3: ["ac2", "افصل AC3 بعد تفريغ (دقيقة)", ""],
    bse_turnoff_time: ["ac2", "شغّل AC2 بعد شحن (دقيقة)", ""], bse_turnoff_time_ac2: ["ac2", "شغّل AC3 بعد شحن (دقيقة)", ""],
    bse_time_interval_turnon: ["ac2", "ساعة تشغيل AC2", ""], bse_time_interval_turnoff: ["ac2", "ساعة إطفاء AC2", ""],
    bse_time_interval_turnon_ac3: ["ac2", "ساعة تشغيل AC3", ""], bse_time_interval_turnoff_ac3: ["ac2", "ساعة إطفاء AC3", ""],
  };
  // the big picture cards: option -> [title, explanation, order of icons]
  const CARDS = {
    bse_output_source_priority: {
      "Solar Bat Utility": ["الشمس ثم البطارية", "أقصى توفير. الشبكة آخر حل.", ["sun", "battery", "grid"]],
      "Solar Utility Bat": ["الشمس ثم الشبكة", "البطارية بتضل مليانة للانقطاع.", ["sun", "grid", "battery"]],
      "Utility Solar Bat": ["الشبكة أولاً", "البيت عالشبكة، والبطارية احتياط.", ["grid", "sun", "battery"]],
    },
    bat_charging_source: {
      "Solar First": ["الشمس أولاً", "الشبكة بتشحن بس لما ما يكون في شمس.", ["sun", "grid"]],
      "Solar + Utility": ["الشمس والشبكة سوا", "أسرع شحن.", ["sun", "plus", "grid"]],
      "Only Solar Charging Permitted": ["الشمس فقط", "ما بيشحن من الشبكة أبداً.", ["sun"]],
      "Utility First": ["الشبكة أولاً", "الشمس بتشحن بس لما تنقطع الشبكة.", ["grid", "sun"]],
    },
  };
  const VAL = {
    Enable: "شغّال", Disable: "مطفي", FULL: "لما تمتلي", User: "يدوي (User)", Flooded: "أسيد سائل",
    Appliance: "أجهزة عادية (Appliance)", UPS: "دقيق (UPS)", "Generator-Sensitive": "مولدة",
    "Single Machine Output": "إنفرتر واحد", "Parallel Output": "توازي", Activation: "شغّل", Cancel: "إلغاء",
    "Restore To The Default": "رجّع إعدادات المصنع", Yes: "نعم، امسح", Normal: "عادي", Revesed: "معكوس",
    Blue: "أزرق", "Sky Blue": "سماوي", Green: "أخضر", Purple: "بنفسجي", Pink: "زهري", Orange: "برتقالي", Yellow: "أصفر",
    Cycling: "تدوير", Wheel: "عجلة", Chasing: "ملاحقة", "Solid on": "ثابت", "Means Solid": "ثابت", "Means Right Scrolling": "تحريك يمين",
    "Means Low": "قليل", "Means Normal": "وسط", "Means High": "عالي", "Means Fast": "سريع",
    "PV Input Power": "إنتاج الألواح", "Battery Capacity Percentage": "نسبة البطارية", "Load Percentage": "نسبة الحمل",
    "Energy Source": "مصدر الكهربا", "Battery Charge/Discharge Status": "شحن أو تفريغ",
  };
  const PRESETS = [
    ["save", "توفير", "leaf", "الشمس، بعدها البطارية، والشبكة آخر شي", { bse_output_source_priority: "Solar Bat Utility", bat_charging_source: "Solar First" }],
    ["ready", "جاهز للانقطاع", "shield", "البطارية بتضل مليانة", { bse_output_source_priority: "Solar Utility Bat", bat_charging_source: "Solar + Utility" }],
    ["fast", "شحن سريع", "bolt", "البيت عالشبكة، والشمس والشبكة عم يشحنوا", { bse_output_source_priority: "Utility Solar Bat", bat_charging_source: "Solar + Utility" }],
  ];

  let S = null;            // { fields, sn, rated_v, vals }
  let token = 0;           // drops answers that belong to a page load we already left

  const same = (a, b) => (a != null && b != null) && (!isNaN(+a) && !isNaN(+b) ? Math.abs(a - b) < 0.05 : String(a).trim().toLowerCase() === String(b).trim().toLowerCase());
  const nice = (v) => (v == null ? "—" : VAL[v] || (v !== "" && !isNaN(+v) ? String(+v) : v));
  const ltr = (s) => "\u2066" + s + "\u2069";  // keeps "80 A" readable inside Arabic text
  const withUnit = (f, v) => isNaN(+v) || v === "" || v == null ? nice(v) : ltr(numUnit(f, v));
  const numUnit = (f, v) => nice(v) + (f.unit && !isNaN(+v) ? " " + ({ min: "د", m: "د", day: "يوم" }[f.unit] || f.unit) : "");
  const field = (id) => S.fields.find((f) => f.id === id);
  const titleOf = (f) => (META[f.id] || [])[1] || f.name;
  const cardTxt = (f, v) => (CARDS[f.id] && CARDS[f.id][v] ? CARDS[f.id][v][0] : withUnit(f, v));

  function kind(f) {
    if (CARDS[f.id]) return "cards";
    const it = f.item || [];
    if (it.length === 2 && it.some((i) => i.val === "Enable") && it.some((i) => i.val === "Disable")) return "toggle";
    if (it.length === 1) return "action";
    if (it.length > 3 && it.filter((i) => !isNaN(+i.val)).length >= it.length - 1) return "slider";
    if (it.length) return "select";
    return f.min != null ? "slider" : "text";
  }
  /* slider steps: list of {key, val}, sorted, for both option lists and free ranges */
  function steps(f) {
    if (f.steps) return f.steps;
    if (f.item) f.steps = [...f.item].sort((a, b) => (isNaN(+a.val) ? 1e9 : +a.val) - (isNaN(+b.val) ? 1e9 : +b.val));
    else {
      f.steps = [];
      const n = Math.round((f.max - f.min) / f.step);
      for (let i = 0; i <= n; i++) { const v = (f.min + i * f.step).toFixed(f.step < 1 ? 1 : 0); f.steps.push({ key: v, val: v }); }
    }
    return f.steps;
  }

  /* ---------- drawing ---------- */
  function row(f) {
    const [, , desc] = META[f.id] || [], k = kind(f);
    const head = `<div class="c-txt"><b>${esc(titleOf(f))}</b>${desc ? `<small>${esc(desc)}</small>` : ""}</div>`;
    let body = "";
    if (k === "cards") {
      const order = Object.keys(CARDS[f.id]);
      const list = [...f.item].sort((a, b) => order.indexOf(a.val) - order.indexOf(b.val));
      body = `<div class="opts">${list.map((i) => {
        const [t, d, icons] = CARDS[f.id][i.val] || [i.val, "", []];
        return `<button class="opt" data-key="${esc(i.key)}" data-val="${esc(i.val)}">
          <span class="opt-ico">${icons.map((x, n) => (n && x !== "plus" && icons[n - 1] !== "plus" ? `<i class="arr"></i>` : "") + `<span class="oi ${x}">${ic(x)}</span>`).join("")}</span>
          <b>${esc(t)}</b><small>${esc(d)}</small><span class="tick">${ic("check")}</span></button>`;
      }).join("")}</div>`;
      return `<div class="c-row block" data-id="${f.id}">${head}${body}</div>`;
    }
    if (k === "toggle") body = `<button class="switch" role="switch" aria-checked="false" aria-label="${esc(titleOf(f))}" disabled><i></i></button>`;
    if (k === "action") body = `<button class="btn danger" data-act>${esc(nice(f.item[0].val))}</button>`;
    if (k === "select") body = `<select disabled aria-label="${esc(titleOf(f))}"><option value="">…</option>${f.item.map((i) => `<option value="${esc(i.key)}">${esc(withUnit(f, i.val))}</option>`).join("")}</select><button class="btn apply" hidden>طبّق</button>`;
    if (k === "text") body = `<input class="c-in" placeholder="${esc(f.hint || "القيمة")}" aria-label="${esc(titleOf(f))}"><button class="btn apply" hidden>طبّق</button>`;
    if (k === "slider") {
      return `<div class="c-row block" data-id="${f.id}"><div class="c-line">${head}<div class="c-now"><span class="c-val">…</span><small class="c-extra"></small></div></div>
        <div class="c-slide"><button class="step" data-d="-1" aria-label="نقّص" disabled>${ic("minus")}</button>
        <input type="range" min="0" max="${steps(f).length - 1}" step="1" value="0" disabled aria-label="${esc(titleOf(f))}">
        <button class="step" data-d="1" aria-label="زيد" disabled>${ic("plus")}</button></div>
        <div class="c-pend" hidden><span></span><button class="btn apply">طبّق</button><button class="btn ghost undo">تراجع</button></div></div>`;
    }
    return `<div class="c-row" data-id="${f.id}">${head}<div class="c-ctl">${body}</div></div>`;
  }

  const el = (id) => $(`#ctrlBody [data-id="${id}"]`);
  function extra(f, v) {  // amps on the battery side mean little to people; show the power too
    return f.unit === "A" && S.rated_v && !isNaN(+v) ? "حوالي " + ltr(kw(v * S.rated_v)) : "";
  }
  function drawSlider(f, idx) {
    const e = el(f.id), st = steps(f), r = $("input[type=range]", e), cur = S.vals[f.id];
    r.value = idx; r.style.setProperty("--p", (st.length > 1 ? idx / (st.length - 1) * 100 : 0) + "%");
    const v = st[idx].val, changed = !same(v, cur);
    r.setAttribute("aria-valuetext", withUnit(f, v));
    $(".c-val", e).textContent = withUnit(f, v); $(".c-extra", e).textContent = extra(f, v);
    $(".c-pend", e).hidden = !changed;
    if (changed) $(".c-pend span", e).textContent = cur == null ? "" : `هلق ${withUnit(f, cur)}`;
  }
  function showValue(f) {
    const e = el(f.id), v = S.vals[f.id], k = kind(f);
    if (!e) return;
    e.classList.remove("wait"); e.classList.toggle("unk", v == null && k !== "action");
    if (k === "cards") $$(".opt", e).forEach((b) => { const on = same(b.dataset.val, v); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
    else if (k === "toggle") { const b = $(".switch", e); b.disabled = v == null; b.setAttribute("aria-checked", v === "Enable"); }
    else if (k === "select") { const s = $("select", e); s.disabled = false; const it = f.item.find((i) => same(i.val, v)); s.value = it ? it.key : ""; $(".apply", e).hidden = true; if (!it) s.options[0].textContent = v ? nice(v) : "غير معروف"; }
    else if (k === "text") $("input", e).value = v ?? "";
    else if (k === "slider") {
      const st = steps(f);
      let i = st.findIndex((x) => same(x.val, v));
      $$("button,input", e).forEach((b) => (b.disabled = false));
      if (i < 0) {  // value unknown or between the offered steps: park on the nearest one, say what it really is
        const n = isNaN(+v) || v == null ? 0 : st.reduce((best, x, j) => (Math.abs(x.val - v) < Math.abs(st[best].val - v) ? j : best), 0);
        i = n;
        drawSlider(f, i);
        $(".c-val", e).textContent = v == null ? "غير معروف" : withUnit(f, v); $(".c-pend", e).hidden = true;
      } else drawSlider(f, i);
    }
    drawPresets();
  }
  function drawPresets() {
    const box = $("#ctrlPresets"); if (!box) return;
    $$("button", box).forEach((b) => {
      const p = PRESETS.find((x) => x[0] === b.dataset.p);
      b.classList.toggle("on", Object.entries(p[4]).every(([id, v]) => same(S.vals[id], v)));
    });
  }

  /* ---------- reading ---------- */
  async function loadValues(ids, fresh) {
    const mine = token, todo = ids.filter((id) => fresh || !(id in S.vals));
    ids.forEach((id) => el(id) && el(id).classList.toggle("wait", todo.includes(id)));
    for (let i = 0; i < todo.length; i += 4) {
      const part = todo.slice(i, i + 4);
      let j;
      try { j = await api(`/api/inverter/values?sn=${encodeURIComponent(S.sn)}&ids=${part.join(",")}${fresh ? "&fresh=1" : ""}`); }
      catch (e) { j = {}; if (mine === token) toast(e.message, 5000); }
      if (mine !== token) return;
      part.forEach((id) => { S.vals[id] = j[id] ? j[id].val ?? null : null; showValue(field(id)); });
    }
  }

  /* ---------- writing ---------- */
  async function send(f, item, ask = true) {
    const danger = (META[f.id] || [])[0] === "danger", cur = S.vals[f.id];
    const to = kind(f) === "action" ? nice(item.val) : cardTxt(f, item.val);
    if (ask && !(await confirmBox({
      title: titleOf(f), device: S.alias, danger,
      from: cur == null ? null : cardTxt(f, cur), to,
      note: danger ? (META[f.id][2] || "") + " غيّره بس إذا متأكد." : "" }))) { showValue(f); return false; }
    const e = el(f.id); e.classList.add("busy");
    try {
      const j = await api("/api/control", { sn: S.sn, key: f.id, value: item.key, expect: item.val, label: titleOf(f), value_label: to });
      if (j.now != null) S.vals[f.id] = j.now;
      toast(j.confirmed ? `تم: ${titleOf(f)} صار ${to}` : kind(f) === "action" ? "انبعت الأمر" : `انبعت الأمر، بس الإنفرتر لسا ما أكّد. القيمة هلق: ${cardTxt(f, S.vals[f.id])}`, j.confirmed ? 3000 : 7000);
      return true;
    } catch (err) {
      toast("ما زبط: " + err.message, 7000);
      try { const r = await api(`/api/inverter/values?sn=${encodeURIComponent(S.sn)}&ids=${f.id}&fresh=1`); if (r[f.id].val != null) S.vals[f.id] = r[f.id].val; } catch (_) {}
      return false;
    } finally { e.classList.remove("busy"); showValue(f); }
  }
  async function preset(p) {
    const jobs = Object.entries(p[4]).filter(([id, v]) => !same(S.vals[id], v)).map(([id, v]) => [field(id), field(id).item.find((i) => i.val === v)]);
    if (!jobs.length) return toast("هالوضع شغّال أصلاً");
    if (!(await confirmBox({ title: `وضع "${p[1]}"`, device: S.alias, to: jobs.map(([f, i]) => cardTxt(f, i.val)).join(" + "), note: p[3] }))) return;
    $("#ctrlPresets").classList.add("busy");
    for (const [f, i] of jobs) if (!(await send(f, i, false))) break;
    $("#ctrlPresets").classList.remove("busy");
  }

  function wire() {
    UI.enhance($("#ctrlBody"));
    S.fields.forEach((f) => {
      const e = el(f.id), k = kind(f);
      if (k === "cards") $$(".opt", e).forEach((b) => (b.onclick = () => !b.classList.contains("on") && send(f, { key: b.dataset.key, val: b.dataset.val })));
      if (k === "toggle") $(".switch", e).onclick = (ev) => { const on = ev.currentTarget.getAttribute("aria-checked") === "true"; send(f, f.item.find((i) => i.val === (on ? "Disable" : "Enable"))); };
      if (k === "action") $("[data-act]", e).onclick = () => send(f, f.item[0]);
      if (k === "select") {
        const s = $("select", e), pick = () => f.item.find((i) => i.key === s.value);
        s.onchange = () => ($(".apply", e).hidden = !pick() || same(pick().val, S.vals[f.id]));
        $(".apply", e).onclick = () => pick() && send(f, pick());
      }
      if (k === "text") {
        const i = $("input", e);
        i.oninput = () => ($(".apply", e).hidden = !i.value.trim() || same(i.value, S.vals[f.id]));
        $(".apply", e).onclick = () => send(f, { key: i.value.trim(), val: i.value.trim() });
      }
      if (k === "slider") {
        const r = $("input[type=range]", e), max = steps(f).length - 1;
        r.oninput = () => drawSlider(f, +r.value);
        $$(".step", e).forEach((b) => (b.onclick = () => drawSlider(f, Math.max(0, Math.min(max, +r.value + +b.dataset.d)))));
        $(".apply", e).onclick = () => send(f, steps(f)[+r.value]);
        $(".undo", e).onclick = () => showValue(f);
      }
    });
    $$("#ctrlPresets button").forEach((b) => (b.onclick = () => preset(PRESETS.find((p) => p[0] === b.dataset.p))));
    $$("#ctrlBody details").forEach((d) => (d.ontoggle = () => d.open && loadValues(d.dataset.ids.split(","))));
  }

  async function load() {
    const mine = ++token, body = $("#ctrlBody");
    body.innerHTML = `<div class="card skeleton"></div><div class="card skeleton"></div>`;
    $("#ctrlDev").textContent = ""; $("#ctrlRefresh").hidden = true;
    let j;
    try { j = await api("/api/inverter"); }
    catch (e) { if (mine === token) body.innerHTML = `<div class="card">${UI.empty("unplugged", "ما قدرنا نقرأ إعدادات الإنفرتر", esc(e.message), `<button class="btn" onclick="Control.load()">جرّب كمان مرة</button>`)}</div>`; return; }
    if (mine !== token) return;
    S = { fields: j.fields, rated_v: j.rated_v, sn: j.device ? j.device.sn : "", alias: j.device ? j.device.alias : "", vals: {} };
    $("#ctrlDev").toggleAttribute("data-raw", !!S.alias); $("#ctrlDev").textContent = S.alias || (j.source === "simulator" ? "إنفرتر تجريبي" : "إنفرتر موصول بالكبل");
    $("#ctrlHint").textContent = j.source === "cloud" ? "القيم مقروءة من الإنفرتر نفسه. التغيير بياخد لحد نص دقيقة."
      : j.source === "simulator" ? "هاد إنفرتر تجريبي. غيّر متل ما بدك، ما بيأثر على شي حقيقي." : "متصل مباشرة. التغيير فوري.";
    $("#ctrlRefresh").hidden = false;
    if (!S.fields.length) { body.innerHTML = `<div class="card">${UI.empty("unplugged", "هالإنفرتر ما بيعطي إعدادات للتحكم")}</div>`; return; }
    const by = {};
    S.fields.forEach((f) => (by[(META[f.id] || ["other"])[0]] ||= []).push(f));
    const order = Object.keys(META);
    Object.values(by).forEach((l) => l.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)));
    const usable = PRESETS.filter((p) => Object.entries(p[4]).every(([id, v]) => field(id) && (field(id).item || []).some((i) => i.val === v)));
    body.innerHTML = (usable.length ? `<h3 class="section">أوضاع جاهزة</h3><div class="presets" id="ctrlPresets">${usable.map((p) =>
      `<button data-p="${p[0]}"><span class="oi">${ic(p[2])}</span><b>${p[1]}</b><small>${p[3]}</small></button>`).join("")}</div>` : "")
      + GROUPS.filter((g) => by[g[0]]).map(([g, t, icon, open]) =>
        `<details class="card c-group ${g}" ${open ? "open" : ""} data-ids="${by[g].map((f) => f.id).join(",")}">
          <summary><span class="oi">${ic(icon)}</span>${t}<i class="chev"></i></summary>
          ${g === "danger" ? `<p class="warn-note">هالإعدادات ممكن توقف الكهربا أو تخرّب البطارية إذا انحطت غلط.</p>` : ""}
          ${by[g].map(row).join("")}</details>`).join("");
    wire();
    for (const [g, , , open] of GROUPS) if (open && by[g]) { await loadValues(by[g].map((f) => f.id)); if (mine !== token) return; }
  }
  const refresh = () => { const ids = $$("#ctrlBody details[open]").flatMap((d) => d.dataset.ids.split(",")); loadValues(ids, true); };
  return { load, refresh };
})();
