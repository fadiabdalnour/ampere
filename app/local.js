/* The phone app's own engine: talks to the WatchPower cloud directly, so no PC and no address are needed.
   It answers the same /api/... calls as app.py. Does nothing in a normal browser.
   Same rules as sources.py / storage.py / alerts.py: change them together (tools/test_phone.py compares both). */
(function () {
  const NET = window.AmpereNative;
  if (!NET) return;
  window.LOCAL_APP = true;
  const BG = !!window.AMPERE_BG;  // running for a moment with the app closed (bg.html), only to look for alerts

  /* ---------------- helpers ---------------- */
  const now = () => Date.now() / 1000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const num = (v) => { const s = String(v ?? "").trim(); return s === "" ? NaN : Number(s); };
  const round0 = (x) => { const f = Math.floor(x), d = x - f; return (d === 0.5 ? (f % 2 ? f + 1 : f) : Math.round(x)) + 0; };
  const round1 = (x) => Math.round(x * 10) / 10;
  const quote = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%2F/g, "/");
  const sha1 = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const addDays = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  async function pool(list, n, fn) {
    const out = []; let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
    return out;
  }
  class Refused extends Error {}   // the cloud answered no
  class NoNet extends Error {}     // the cloud could not be reached
  class Bad extends Error { constructor(m, code = 400) { super(m); this.code = code; } }

  /* ---------------- phone storage ---------------- */
  const dbP = new Promise((ok, no) => {
    const q = indexedDB.open("ampere", 1);
    q.onupgradeneeded = () => q.result.createObjectStore("kv");
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  });
  const store = async (mode, fn) => { const s = (await dbP).transaction("kv", mode).objectStore("kv"), q = fn(s); return new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
  const get = (k) => store("readonly", (s) => s.get(k));
  const put = (k, v) => store("readwrite", (s) => s.put(v, k));
  const range = (p) => IDBKeyRange.bound(p, p + "\uffff");
  const all = (p) => store("readonly", (s) => s.getAll(range(p)));
  async function prune() {
    const old = addDays(new Date().toISOString().slice(0, 10), -60);
    for (const k of await store("readonly", (s) => s.getAllKeys(range("r|")))) if (k.slice(-10) < old) await store("readwrite", (s) => s.delete(k));
  }

  /* ---------------- settings ---------------- */
  const DEFAULT_CFG = {
    source: "simulator", cloud_user: "", cloud_pwd_sha1: "", cloud_device_sn: "", battery_ah: 200, battery_v: 48, battery_min_soc: 20,
    pv_peak_w: 3500, panel_n: 0, panel_w: 0, inverter_w: 5000, price_per_kwh: 0, currency: "", unit_main: "A", rules: {},
    report_on: true, report_hour: 21, sun_on: true, sun_hour: 18, sun_less: 3, customers: {}, lang: "ar",
    user_type: "", price_low: 0, tier_kwh: 300, battery_type: "", battery_brand: "", setup_done: false, wx_place: "", wx_station: "",
    sites: {},  // inverter -> its own values of SITE_KEYS; the ones above are for those without
  };
  /* what belongs to the place an inverter is in, not to the account */
  const SITE_KEYS = ["user_type", "price_low", "tier_kwh", "price_per_kwh", "currency", "battery_type", "battery_brand", "battery_ah", "battery_v", "battery_min_soc", "pv_peak_w", "panel_n", "panel_w", "inverter_w", "setup_done", "wx_place", "wx_station"];
  const LOCKED = ["source", "cloud_user", "cloud_pwd_sha1", "sites"];  // only signing in changes these
  const readCfg = (acct) => { try { return JSON.parse(localStorage.getItem("cfg|" + acct)); } catch (_) { return null; } };
  function note(k, v) {  // small things kept between runs; v = null forgets
    if (v === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } }
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
  }
  const writeCfg = (acct, cfg) => localStorage.setItem("cfg|" + acct, JSON.stringify(cfg));

  /* ---------------- readings ---------------- */
  const EMPTY = { ts: 0, mode: "unknown", grid_v: null, grid_hz: null, out_v: null, out_hz: null, load_va: null, load_w: null, load_pct: null,
    bus_v: null, batt_v: null, batt_chg_a: null, batt_dis_a: null, batt_soc: null, temp: null, pv_v: null, pv_a: null, pv_w: null, batt_w: null, grid_w: null };
  function finish(r) {
    const o = { ...EMPTY };
    for (const k in r) if (r[k] != null) o[k] = r[k];
    o.warnings = [...(r.warnings || [])];
    const chg = o.batt_chg_a || 0, dis = o.batt_dis_a || 0;
    if (o.batt_w == null && o.batt_v != null) o.batt_w = round0(o.batt_v * (chg - dis));
    if (o.pv_w == null && o.pv_v != null && o.pv_a != null) o.pv_w = round0(o.pv_v * o.pv_a);
    if (o.grid_w == null && o.load_w != null) o.grid_w = o.mode === "line" ? Math.max(0, round0(o.load_w + (o.batt_w || 0) - (o.pv_w || 0))) : 0;
    o.ts = o.ts || now();
    return o;
  }
  /* one day's energy from its readings (gaps over 15 min are not counted) */
  function dayTotals(day, rows) {
    const t = { day, pv_kwh: 0, load_kwh: 0, grid_kwh: 0, batt_in_kwh: 0, batt_out_kwh: 0, peak_load_w: 0, peak_pv_w: 0, outage_min: 0 };
    let p = null;
    for (const r of rows) {
      const dt = p ? r.ts - p.ts : 0;
      if (dt > 0 && dt <= 900) {
        const h = dt / 3600 / 1000, avg = (k) => ((p[k] || 0) + (r[k] || 0)) / 2, bw = avg("batt_w");
        t.pv_kwh += avg("pv_w") * h; t.load_kwh += avg("load_w") * h; t.grid_kwh += avg("grid_w") * h;
        t.batt_in_kwh += Math.max(0, bw) * h; t.batt_out_kwh += Math.max(0, -bw) * h;
        if ((r.grid_v || 0) < 100) t.outage_min += dt / 60;
      }
      t.peak_load_w = Math.max(t.peak_load_w, r.load_w || 0); t.peak_pv_w = Math.max(t.peak_pv_w, r.pv_w || 0);
      p = r;
    }
    return t;
  }
  const THIN = ["pv_w", "load_w", "grid_w", "batt_w", "batt_soc", "batt_v", "grid_v", "out_v", "temp"];
  function thin(data, max = 600) {
    if (data.length <= max) return data;
    const step = data.length / max, out = [];
    for (let i = 0; i < max; i++) {
      const c = data.slice(Math.floor(i * step), Math.floor((i + 1) * step)), o = { ts: c[c.length >> 1].ts, mode: c[c.length - 1].mode };
      for (const k of THIN) { const v = c.map((x) => x[k]).filter((x) => x != null); o[k] = v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null; }
      out.push(o);
    }
    return out;
  }

  /* ---------------- control fields ---------------- */
  const items = (t) => t.split(",").map((p) => { const i = p.indexOf("="); return { key: p.slice(0, i), val: p.slice(i + 1) }; });
  const steps = (a, b, s = 1) => { const o = []; for (let i = a; i <= b; i += s) o.push({ key: String(i), val: String(i) }); return o; };
  const OUT_PRIO = "12336=Utility Solar Bat,12337=Solar Utility Bat,12338=Solar Bat Utility";
  const CHG_PRIO = "12336=Utility First,12337=Solar First,12338=Solar + Utility,12339=Only Solar Charging Permitted";
  function voltRange(hint, rated) {
    const m = /(-?\d+(?:\.\d+)?)\s*(?:V|min|h)?\s*(?:~|to)\s*(-?\d+(?:\.\d+)?)/.exec(hint || "");
    if (!m) return null;
    const lo = +m[1], hi = +m[2];
    if (!rated) return [lo, hi];
    for (const k of [1, 2, 0.5, 4, 0.25]) { const q = (lo + hi) / 2 * k / rated; if (q >= 0.8 && q <= 1.4) return [round1(lo * k), round1(hi * k)]; }
    return null;
  }
  function tidy(f, rated) {
    const o = { id: f.id, name: f.name || f.id, unit: f.unit || "", hint: f.hint || "" }, list = [], seen = new Set();
    for (const i of f.item || []) {
      if (seen.has(i.val)) continue;
      seen.add(i.val);
      if (rated && (f.id === "bat_battery_charging_voltage" || f.id === "bat_battery_dischargevoltage")) {
        const q = num(i.val) / rated;
        if (!isNaN(q) && (q < 0.85 || q > 1.3)) continue;
      }
      list.push({ key: i.key, val: i.val });
    }
    if (list.length) o.item = list;
    else {
      const r = voltRange(o.hint, o.unit === "V" ? rated : null);
      if (r) { [o.min, o.max] = r; o.step = o.unit === "V" ? 0.1 : 1; }
    }
    return o;
  }
  function checkValue(f, value) {
    if (f.item) { if (f.item.some((i) => i.key === value)) return value; throw new Bad("هالقيمة مو من خيارات الإنفرتر"); }
    if ("min" in f) {
      const v = num(value);
      if (isNaN(v) && !/^\s*nan\s*$/i.test(value)) throw new Bad("اكتب رقم");
      if (!(v >= f.min && v <= f.max)) throw new Bad(`القيمة لازم تكون بين ${f.min} و ${f.max}`);
      return f.unit === "V" ? v.toFixed(1) : String(v);
    }
    if (!value.trim()) throw new Bad("اكتب قيمة");
    return value.trim();
  }
  function same(a, b) {
    const x = num(a), y = num(b);
    return isNaN(x) || isNaN(y) ? String(a ?? "None").trim().toLowerCase() === String(b ?? "None").trim().toLowerCase() : Math.abs(x - y) < 0.05;
  }

  /* ---------------- try it without an account ---------------- */
  class Demo {
    constructor(cfg) {
      this.name = "simulator"; this.cfg = cfg; this.device = null; this.ratings = {};
      this.values = {
        bse_output_source_priority: "Solar Bat Utility", bat_charging_source: "Solar First", bat_max_charging_current: "80", bat_ac_charging_current: "30",
        bat_maximum_battery_discharge_current: "120", bat_charging_bulk_voltage: "56.4", bat_charging_float_voltage: "54.0", bat_battery_cut_off_voltage: "46.0",
        bat_battery_type: "Lib", bat_battery_charging_voltage: "48", bat_battery_dischargevoltage: "54", bat_battery_recharge_capacity: "30",
        bat_battery_redischarge_capacity: "90", bat_battery_under_capacity: "15", bat_battery_equalization: "Disable", bse_ac_input_range: "UPS",
        gd_bse_input_voltage: "230.0", gd_bse_output_frequency: "50.0", std_buzzer_ctrl_a: "Enable", std_backlight_function_ctrl_x: "Enable",
        std_power_saving_function_ctrl_j: "Disable", std_overload_restart_ctrl_u: "Enable", std_temperature_restart_ctrl_v: "Enable", std_bypass_function_ctrl_b: "Disable",
      };
    }
    today() { const d = new Date(); return addDays(new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), 0); }
    /* an invented but steady day, a reading every 5 minutes */
    async readDay(day = this.today()) {
      const t0 = new Date(day + "T00:00").getTime() / 1000, end = Math.min(now(), t0 + 86400), rows = [];
      let seed = [...day].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), soc = 55;
      const rnd = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (b - a) * (seed / 4294967296); };
      const sky = rnd(0.75, 1), cut = rnd(13, 16);
      for (let t = t0; t <= end; t += 300) {
        const h = (t - t0) / 3600, up = !(h > cut && h < cut + 2);
        const pv = h < 6 || h > 18.5 ? 0 : (+this.cfg.pv_peak_w || 3500) * sky * Math.max(0, Math.sin(Math.PI * (h - 6) / 12.5)) * rnd(0.9, 1);
        const load = (450 + (h >= 18 ? 700 : 0) + (h >= 12 && h < 16 ? 500 : 0)) * rnd(0.85, 1.2) + (rnd(0, 1) < 0.04 ? 1100 : 0);
        const line = up && (soc < 30 || this.values.bse_output_source_priority !== "Solar Bat Utility");
        const net = soc > 99 && pv > load ? 0 : line ? pv * 0.6 : pv - load, bv = 48 + (soc - 50) * 0.08;
        soc = Math.max(12, Math.min(100, soc + net / 12 / ((+this.cfg.battery_ah || 200) * 48) * 100));
        const pvV = pv > 5 ? round1(rnd(280, 330)) : 0;
        rows.push(finish({ ts: t, mode: line ? "line" : "battery", grid_v: up ? round1(rnd(218, 232)) : 0, grid_hz: up ? 50 : 0, out_v: round1(rnd(229, 231)), out_hz: 50,
          load_w: round0(load), load_va: round0(load * 1.08), load_pct: round0(load / 50), bus_v: 390, batt_v: round1(bv), batt_soc: round0(soc), temp: round0(32 + load / 200),
          batt_chg_a: round1(Math.max(0, net) / bv), batt_dis_a: round1(Math.max(0, -net) / bv), pv_v: pvV, pv_w: round0(pv), pv_a: pvV ? round1(pv / pvV) : 0,
          warnings: up ? [] : ["انقطاع الشبكة"] }));
      }
      return rows;
    }
    async newest() {
      const rows = await this.readDay(), r = rows[rows.length - 1], load = round0(r.load_w * (0.95 + Math.random() * 0.1));
      return finish({ ...r, ts: now(), load_w: load, load_pct: round0(load / 50), grid_w: null, warnings: r.warnings });
    }
    fields() {
      const F = (id, name, unit = "", k = {}) => ({ id, name, unit, ...k }), L = (s) => ({ item: items(s) }), V = (hint) => ({ hint });
      const raw = [
        F("bse_output_source_priority", "Output Source Priority", "", L(OUT_PRIO)), F("bat_charging_source", "Charging Source Priority", "", L(CHG_PRIO)),
        F("bat_max_charging_current", "Max. Charging Current", "A", { item: steps(10, 150, 10) }),
        F("bat_ac_charging_current", "Max. AC Charging Current", "A", { item: [...steps(2, 2), ...steps(10, 100, 10)] }),
        F("bat_maximum_battery_discharge_current", "Maximum Battery Discharge Current", "A", { item: [{ key: "000", val: "Disable" }, ...steps(30, 150, 10)] }),
        F("bat_charging_bulk_voltage", "Bulk Charging Voltage", "V", V("25.0~30.0")), F("bat_charging_float_voltage", "Float Charging Voltage", "V", V("25.0~30.0")),
        F("bat_battery_cut_off_voltage", "Battery Cut-off Voltage", "V", V("21.0~24.0")),
        F("bat_battery_type", "Battery Type", "", L("48=AGM,49=Flooded,50=User,51=Pylon,56=Lib")),
        F("bat_battery_charging_voltage", "Back to Grid Voltage", "V", { item: steps(44, 57) }),
        F("bat_battery_dischargevoltage", "Back to Discharge Voltage", "V", { item: [{ key: "0.0", val: "FULL" }, ...steps(48, 58)] }),
        F("bat_battery_recharge_capacity", "Back to Grid Capacity", "%", { item: steps(5, 95, 5) }),
        F("bat_battery_redischarge_capacity", "Back to Discharge Capacity", "%", { item: steps(10, 100, 5) }),
        F("bat_battery_under_capacity", "Battery Cut-off Capacity", "%", { item: steps(0, 90, 5) }),
        F("bat_battery_equalization", "Battery Equalization", "", L("48=Disable,49=Enable")), F("bse_ac_input_range", "AC Input Range", "", L("12336=Appliance,12337=UPS")),
        F("gd_bse_input_voltage", "Output Voltage", "V", L("220=220.0,230=230.0,240=240.0")), F("gd_bse_output_frequency", "Output Frequency", "Hz", L("13616=50.0,13872=60.0")),
        ...[["std_buzzer_ctrl_a", "Buzzer"], ["std_backlight_function_ctrl_x", "Backlight"], ["std_power_saving_function_ctrl_j", "Power Saving Function"],
          ["std_overload_restart_ctrl_u", "Overload Auto Restart"], ["std_temperature_restart_ctrl_v", "Over Temperature Auto Restart"],
          ["std_bypass_function_ctrl_b", "Bypass Function"]].map(([i, n]) => F(i, n, "", L("68=Disable,69=Enable"))),
      ];
      return raw.map((f) => tidy(f, 48));
    }
    async settings() { return { fields: this.fields(), rated_v: 48 }; }
    async value(k) { return this.values[k] ?? null; }
    async control(k, value) {
      const f = this.fields().find((x) => x.id === k);
      if (!f) throw new Bad("أمر غير معروف");
      const v = checkValue(f, value), i = (f.item || []).find((x) => x.key === v);
      this.values[k] = i ? i.val : v;
    }
  }

  /* ---------------- asking the inverter itself ---------------- */
  /* The cloud passes on ANY command, also ones that change settings, so only these questions ever go that way. */
  const READ_ONLY = ["QPIGS", "QMOD"], NO_ANSWER = "الإنفرتر ما ردّ";
  const MODES = { P: "standby", S: "standby", L: "line", B: "battery", F: "fault", H: "standby", D: "standby" };
  function crc16(bytes) {
    let c = 0;
    for (const b of bytes) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; }
    return [c >> 8, c & 0xff].map((x) => ([0x28, 0x0d, 0x0a].includes(x) ? x + 1 : x));
  }
  function parseQpigs(text) {
    const f = text.trim().split(/\s+/), n = f.slice(0, 16).map(num), pv = f.length > 19 ? num(f[19]) : null;
    if (n.length < 16 || n.some(isNaN) || (pv != null && isNaN(pv)) || !(n[0] >= 0 && n[0] <= 300 && n[2] >= 0 && n[2] <= 300 && n[8] > 0 && n[8] <= 100 && n[10] >= 0 && n[10] <= 100)) throw new Error(NO_ANSWER);
    return { grid_v: n[0], grid_hz: n[1], out_v: n[2], out_hz: n[3], load_va: n[4], load_w: n[5], load_pct: n[6], bus_v: n[7], batt_v: n[8], batt_chg_a: n[9], batt_soc: n[10], temp: n[11],
      pv_a: n[12], pv_v: n[13], batt_dis_a: n[15], pv_w: pv };
  }

  /* ---------------- WatchPower cloud ---------------- */
  const pending = new Map(); let reqId = 0;
  window.AmpereNet = (id, status, text) => { const p = pending.get(id); pending.delete(id); if (p) p(status, text); };
  const httpGet = (url, why = "ما قدرنا نوصل لسيرفر WatchPower. تأكد من الإنترنت.") => new Promise((ok, no) => {
    const id = ++reqId;
    pending.set(id, (status, text) => (status === 200 ? ok(text) : no(new NoNet(why))));
    NET.get(id, url);
  });
  const BASE = "https://android.shinemonitor.com/public/";
  const SUFFIX = "&i18n=en_US&lang=en_US&source=1&_app_client_=android&_app_id_=wifiapp.volfw.watchpower&_app_version_=1.0.6.3";
  const FIELD = {
    "timestamp": "time", "model": "mode", "working state": "mode", "grid voltage": "grid_v", "grid frequency": "grid_hz",
    "ac output voltage": "out_v", "ac1 output voltage": "out_v", "ac output frequency": "out_hz", "ac1 output frequency": "out_hz",
    "ac output apparent power": "load_va", "ac1 output apparent power": "load_va", "ac output active power": "load_w", "ac1 output active power": "load_w",
    "output load percent": "load_pct", "bus voltage": "bus_v", "battery voltage": "batt_v", "battery capacity": "batt_soc",
    "battery charging current": "batt_chg_a", "battery discharge current": "batt_dis_a", "heat sink temperature": "temp", "inverter heat sink temperature": "temp",
    "pv input voltage": "pv_v", "pv1 input voltage": "pv_v", "pv2 input voltage": "pv2_v",
    "pv input current": "+pv_a", "pv1 input current": "+pv_a", "pv2 input current": "+pv_a",
    "pv charging power": "+pv_w", "pv1 charging power": "+pv_w", "pv2 charging power": "+pv_w", "pv input power": "+pv_w",
    "output source priority": "output_priority_txt", "charger source priority": "charger_priority_txt",
    "inverter fault": "fault_txt", "fault code": "fault_txt", "warning code": "warn_txt",
  };
  const QUICK = {
    "output source priority": "bse_output_source_priority", "charger source priority": "bat_charging_source", "max charging current": "bat_max_charging_current",
    "max ac charging current": "bat_ac_charging_current", "battery bulk voltage": "bat_charging_bulk_voltage", "battery float voltage": "bat_charging_float_voltage",
    "battery re-charge voltage": "bat_battery_charging_voltage", "battery re-discharge voltage": "bat_battery_dischargevoltage",
    "battery type": "bat_battery_type", "ac input range": "bse_ac_input_range",
  };
  const STATUS_AR = { 0: "شغال", 1: "أوفلاين", 2: "عطل", 3: "استعداد", 4: "تحذير" };
  const phoneTz = () => -new Date().getTimezoneOffset() * 60;
  const noRecord = (e) => String(e.message).includes("ERR_NO_RECORD");

  class Cloud {
    constructor(cfg, acct) { this.name = "cloud"; this.cfg = cfg; this.acct = acct; this.device = null; this.ratings = {}; this.tok = acct ? note("tok|" + acct) : null; this.logging = null; this.fieldsOf = {}; this.vals = {}; this.quick = {}; this.changed = {}; this.lastOf = {}; this.nowOf = {}; this.modeOf = {}; this.asking = null; }
    async raw(url) {
      const text = await httpGet(url);
      let j; try { j = JSON.parse(text); } catch (_) { throw new NoNet("رد غير مفهوم من سيرفر WatchPower"); }
      if (j.err !== 0 && j.err !== "0") throw new Refused(`السحابة رفضت الطلب: ${j.desc || j.err}`);
      return j.dat || {};
    }
    login() {
      return this.logging ||= (async () => {
        const salt = String(Date.now());
        const action = `&action=auth&usr=${quote(this.cfg.cloud_user)}&company-key=bnrl_frRFjEz8Mkn${SUFFIX}`;
        const d = await this.raw(`${BASE}?sign=${await sha1(salt + this.cfg.cloud_pwd_sha1 + action)}&salt=${salt}${action}`);
        this.tok = { secret: d.secret, token: d.token, from: now(), exp: now() + parseInt(d.expire ?? 3600, 10) - 120 };
        if (this.acct) note("tok|" + this.acct, this.tok);  // so the background look needs no new sign-in
      })().finally(() => { this.logging = null; });
    }
    /* signed request; a lost connection is retried once, except for commands */
    async call(action, retry = true) {
      const asks = action.startsWith("&action=sendCmdToDevice");  // a silent inverter does not mean our sign-in ended
      action += SUFFIX;
      for (let n = 1; ; n++) {
        if (!this.tok || now() > this.tok.exp) await this.login();
        const t = this.tok, salt = String(Date.now());
        try { return await this.raw(`${BASE}?sign=${await sha1(salt + t.secret + t.token + action)}&salt=${salt}&token=${t.token}${action}`); }
        catch (e) {
          const oldToken = e instanceof Refused && !noRecord(e) && now() - t.from > 60 && (!asks || /AUTH|TOKEN/.test(e.message));
          if (oldToken && this.tok === t) this.tok = null;  // perhaps ended by a sign-in elsewhere
          if (n === 2 || !retry || !(e instanceof NoNet || oldToken)) throw e;
        }
      }
    }
    list() { return this.listing ||= this.listNow().finally(() => { this.listing = null; }); }  // several screens ask at once
    async listNow() {
      const es = (await this.call("&action=webQueryDeviceEs&page=0&pagesize=100")).device || [], tz = {};
      try { for (const d of (await this.call("&action=queryDevices&page=0&pagesize=100")).device || []) tz[d.sn] = d.timezone; } catch (_) {}
      return es.map((d) => ({
        sn: d.sn ?? null, pn: d.pn ?? null, devcode: d.devcode ?? null, devaddr: d.devaddr ?? null, alias: d.devalias || d.sn, status: d.status ?? null,
        status_txt: STATUS_AR[d.status] || "؟", out_w: round0((num(d.outpower || 0) || 0) * 1000), timezone: tz[d.sn] ?? null,
      }));
    }
    async dev() {
      if (this.device) return this.device;
      const l = await this.list(), want = String(this.cfg.cloud_device_sn || "").trim();
      if (!l.length) throw new Error("ما لقيت أي جهاز بحساب WatchPower");
      this.device ||= l.find((d) => want && d.sn === want) || l.find((d) => d.status === 0) || l[0];
      if (this.acct) note("dev|" + this.acct, this.device);
      return this.device;
    }
    tz() { const t = this.device && this.device.timezone; return t == null ? phoneTz() : parseInt(t, 10); }
    today() { return new Date((now() + this.tz()) * 1000).toISOString().slice(0, 10); }
    q(d) { return `&pn=${d.pn}&sn=${d.sn}&devcode=${d.devcode}&devaddr=${d.devaddr}`; }
    parse(titles, values, tz) {
      const o = { warnings: [] };
      titles.forEach((t, i) => {
        const f = FIELD[String(t || "").trim().toLowerCase()], val = values[i];
        if (!f || val == null || val === "" || val === "-") return;
        const s = String(val);
        if (f === "mode") { const m = s.toLowerCase(); o.mode = m.includes("line") || m.includes("grid") ? "line" : m.includes("batt") ? "battery" : m.includes("fault") ? "fault" : "standby"; }
        else if (f === "time") { const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/.exec(s), t0 = m && Date.parse(`${m[1]}T${m[2]}Z`); if (t0) o.ts = t0 / 1000 - tz; }
        else if (f === "fault_txt" || f === "warn_txt") { if (!["0", "00", "No", "Normal", "none"].includes(s.trim())) o.warnings.push(Faults.label(f === "warn_txt" ? "W" : "F", s)); }
        else if (f.endsWith("_txt")) o[f] = s;
        else { const n = num(val); if (isNaN(n)) return; if (f[0] === "+") o[f.slice(1)] = (o[f.slice(1)] || 0) + n; else if (!(f in o)) o[f] = n; }
      });
      return o;
    }
    /* newest upload of any inverter on the account */
    async lastData(d) {
      const hit = this.lastOf[d.sn];
      if (hit && now() - hit.at < 45) return hit.r;
      let rows;
      try { rows = await this.call("&action=queryDeviceLastData" + this.q(d)); } catch (e) { if (noRecord(e)) return null; throw e; }
      if (!Array.isArray(rows) || !rows.length) return null;
      const by = {}; for (const x of rows) by[String(x.title ?? "").trim().toLowerCase()] = x.val;
      const w = num(by["ac output rating active power"]), v = num(by["battery rating voltage"]);
      if (!isNaN(w) && !isNaN(v)) this.ratings[d.sn] = { w, v };
      let r = this.parse(rows.map((x) => x.title), rows.map((x) => x.val), d.timezone == null ? phoneTz() : parseInt(d.timezone, 10));
      if (!r.ts) return null;
      const q = {}; for (const t in QUICK) if (![undefined, null, "", "-"].includes(by[t])) q[QUICK[t]] = by[t];
      this.quick[d.sn] = [r.ts, q];
      this.seePanels(d.sn, [r]);
      r = finish(r); this.lastOf[d.sn] = { at: now(), r };
      return r;
    }
    async readDay(day) {
      const d = await this.dev(); let dat;
      try { dat = await this.call(`&action=queryDeviceDataOneDayPaging${this.q(d)}&date=${day || this.today()}&page=0&pagesize=300`); }
      catch (e) { if (noRecord(e)) return []; throw e; }
      const titles = (dat.title || []).map((t) => t.title), tz = this.tz();
      const rows = (dat.row || []).map((r) => this.parse(titles, r.field || [], tz)).filter((r) => r.ts).map(finish).sort((a, b) => a.ts - b.ts);
      this.seePanels(d.sn, rows);
      return rows;
    }
    async newest() { return this.lastData(await this.dev()); }
    /* remembers the inverters that have a second panel input */
    seePanels(sn, rows) { if (note("two|" + sn) !== true && rows.some((r) => r.pv2_v)) note("two|" + sn, true); }
    /* one question to the inverter through its WiFi Plug, a few seconds; never anything outside READ_ONLY */
    async ask(d, cmd) {
      if (!READ_ONLY.includes(cmd)) throw new Bad(cmd);
      const c = [...cmd].map((x) => x.charCodeAt(0)), hex = [...c, ...crc16(c), 13].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
      const dat = await this.call(`&action=sendCmdToDevice&pn=${d.pn}&devaddr=${d.devaddr}&cmd=${hex}`, false), s = String(dat.dat ?? "").replace(/ /g, "");
      let b = /^([0-9a-f]{2})+$/i.test(s) ? s.match(/../g).map((x) => parseInt(x, 16)) : [];
      if (b.includes(13)) b = b.slice(0, b.indexOf(13));
      const own = crc16(b.slice(0, -2));
      if (b.length < 4 || b[0] !== 0x28 || own[0] !== b[b.length - 2] || own[1] !== b[b.length - 1]) throw new Error(NO_ANSWER);
      return String.fromCharCode(...b.slice(1, -2));
    }
    /* the inverter's own answer this very moment, for complete() */
    askNow(manual) { return this.asking ||= this.askOnce(manual).finally(() => { this.asking = null; }); }
    async askOnce(manual) {
      const d = await this.dev(), hit = this.nowOf[d.sn];
      if (hit && now() - hit.ts < 3) return hit;
      const r = { ...parseQpigs(await this.ask(d, "QPIGS")), ts: now() }, grid = r.grid_v >= 100, m = this.modeOf[d.sn] || { at: 0 };
      let mode = m.mode ?? null;
      if (manual || m.grid !== grid || now() - m.at > 60) {
        let got = null; try { got = MODES[(await this.ask(d, "QMOD"))[0]]; } catch (_) {}
        mode = got || (m.grid === grid ? mode : null);  // null: complete() tells it from the grid
        this.modeOf[d.sn] = { at: now(), mode, grid };
      }
      r.mode = mode;
      return this.nowOf[d.sn] = r;
    }
    /* that answer as a reading, with what it leaves out taken from the newest upload */
    complete(sn, answer, up) {
      const r = { ...answer };
      if (!up || Math.abs(now() - up.ts) > 3600) up = {};  // says nothing about now any more
      if (!r.mode) {  // it did not say. The upload knows, unless the grid went or came back since
        const grid = r.grid_v >= 100;
        r.mode = up.mode && (up.grid_v >= 100) === grid ? up.mode : grid ? "line" : "battery";
      }
      if (up.temp == null) r.temp = null;  // some models put a raw sensor number there
      // the answer covers the first panel input only, and some models leave the watts out
      if ((note("two|" + sn) === true || r.pv_w == null) && up.pv_w != null) for (const k of ["pv_w", "pv_a", "pv_v"]) r[k] = up[k];
      if ((up.mode === "fault") === (r.mode === "fault")) r.warnings = up.warnings;
      return finish(r);
    }
    async rawFields() { const d = await this.dev(); return this.fieldsOf[d.sn] ||= (await this.call("&action=queryDeviceCtrlField" + this.q(d))).field || []; }
    async ratedV() {
      const d = await this.dev();
      if (!this.ratings[d.sn]) { try { await this.lastData(d); } catch (_) {} }
      const own = (this.cfg.sites || {})[d.sn] || {}, up = (this.lastOf[d.sn] || {}).r || {};
      return Battery.volts({ battery_v: own.battery_v || this.cfg.battery_v }, (this.ratings[d.sn] || {}).v, up.batt_v) || null;
    }
    async settings() { const v = await this.ratedV(); return { fields: (await this.rawFields()).map((f) => tidy(f, v)), rated_v: v }; }
    async value(key, fresh = false) {
      const d = await this.dev(), ck = d.sn + "|" + key, hit = this.vals[ck], [qt, qv] = this.quick[d.sn] || [0, {}];
      if (hit && !fresh && now() - hit[0] < 120) return hit[1];
      if (!fresh && key in qv && now() - qt < 900 && qt > (this.changed[ck] || 0)) return qv[key];
      const v = (await this.call(`&action=queryDeviceCtrlValue${this.q(d)}&id=${quote(key)}`)).val ?? null;
      this.vals[ck] = [now(), v];
      return v;
    }
    async control(key, value) {
      const d = await this.dev(), raw = (await this.rawFields()).find((f) => f.id === key);
      if (!raw) throw new Bad("هالإعداد مو موجود بهالإنفرتر");
      const f = tidy(raw, await this.ratedV()), v = checkValue(f, value), tries = [v];
      if (f.item) { const want = f.item.find((i) => i.key === v).val; for (const i of raw.item) if (i.val === want && i.key !== v) tries.push(i.key); }
      delete this.vals[d.sn + "|" + key]; this.changed[d.sn + "|" + key] = now();
      let no;
      for (const t of tries) {
        try { await this.call(`&action=ctrlDevice${this.q(d)}&id=${quote(key)}&val=${quote(t)}`, false); return; }
        catch (e) {
          if (!(e instanceof Refused)) throw new Error("انقطع الاتصال وقت الإرسال، وما منعرف إذا وصل الأمر. شوف القيمة الحالية قبل ما تعيد.");
          no = e;
        }
      }
      throw no;
    }
  }

  /* ---------------- alert rules ---------------- */
  const RULES = {
    soc_low: { on: true, value: 30, label: "البطارية تحت %" }, soc_critical: { on: true, value: 15, label: "البطارية حرجة تحت %" },
    batt_v_low: { on: false, value: 46, label: "جهد البطارية تحت (فولت)" }, load_high: { on: true, value: 85, label: "الحمل فوق %" },
    temp_high: { on: true, value: 60, label: "حرارة الإنفرتر فوق °C" }, grid_lost: { on: true, value: null, label: "انقطاع الكهرباء" },
    grid_back: { on: true, value: null, label: "رجعت الكهرباء" }, batt_full: { on: false, value: 100, label: "البطارية امتلأت %" },
    fault: { on: true, value: null, label: "عطل أو تحذير من الإنفرتر" }, offline: { on: true, value: 15, label: "ما في بيانات من (دقيقة)" },
  };
  function rules(cfg, mine) {  // mine: 12, 24 or 48, of the inverter they are for
    const o = JSON.parse(JSON.stringify(RULES));
    for (const k in cfg.rules || {}) if (o[k]) for (const p of ["on", "value"]) if (p in cfg.rules[k]) o[k][p] = cfg.rules[k][p];
    const low = o.batt_v_low, of = Battery.system(low.value);
    if (mine && of && of !== mine) low.value = round1(low.value * mine / of);  // 46 volts on a 48 system are 23 on a 24 one
    return o;
  }

  /* Which rules fire over these readings, given what was already active. Each fires once until it clears. */
  function judge(rows, lastTs, R, st) {
    const on = new Set(st.active), out = [], f0 = round0; let gridUp = st.up;
    const fire = (k, level, msg, ts) => { if (!on.has(k)) { on.add(k); out.push([level, k, msg, ts]); } };
    const cond = (k, c, level, msg, ts) => { if (c) { if (R[k].on) fire(k, level, msg, ts); } else on.delete(k); };
    for (const r of rows) {
      const t = r.ts, soc = r.batt_soc, w = (r.warnings || []).filter((x) => x !== "انقطاع الشبكة");
      if (soc != null) {
        cond("soc_critical", soc <= R.soc_critical.value, "critical", `البطارية حرجة: ${f0(soc)}%`, t);
        cond("soc_low", soc <= R.soc_low.value, "warning", `البطارية ضعفت: ${f0(soc)}%`, t);
        cond("batt_full", soc >= R.batt_full.value, "good", `البطارية امتلأت: ${f0(soc)}%`, t);
      }
      if (r.batt_v) cond("batt_v_low", r.batt_v <= R.batt_v_low.value, "warning", `جهد البطارية منخفض: ${r.batt_v.toFixed(1)}V`, t);
      if (r.load_pct != null) cond("load_high", r.load_pct >= R.load_high.value, "serious", `حمل عالي: ${f0(r.load_pct)}% (${f0(r.load_w || 0)}W)`, t);
      if (r.temp != null) cond("temp_high", r.temp >= R.temp_high.value, "serious", `حرارة الإنفرتر عالية: ${f0(r.temp)}°C`, t);
      if (r.grid_v != null) {
        const up = r.grid_v > 150;
        if (gridUp === true && !up && R.grid_lost.on) { on.delete("grid_lost"); fire("grid_lost", "warning", "انقطعت كهرباء الشبكة، والبيت شغال عالبطارية", t); }
        if (gridUp === false && up && R.grid_back.on) { on.delete("grid_back"); fire("grid_back", "good", "رجعت كهرباء الشبكة", t); }
        gridUp = up;
      }
      if (r.mode === "fault") w.unshift("الإنفرتر بوضع عطل");
      cond("fault", w.length > 0, "critical", w.join("، "), t);
      on.delete("offline");
    }
    const min = R.offline.value || 15;
    if (R.offline.on && now() - lastTs > min * 60) fire("offline", "serious", `ما وصلت بيانات من الإنفرتر من أكتر من ${min} دقيقة`, now());
    return { out, next: { active: [...on], up: gridUp, ts: Math.max(st.ts, lastTs) } };
  }

  /* the evening summary in one message. Same words as report_text in alerts.py */
  function reportText(s) {
    const ltr = (x) => "\u2066" + x + "\u2069", kwh = (k) => ltr(s[k].toFixed(1) + " kWh");
    const out = [`الألواح أنتجت ${kwh("pv_kwh")}، والبيت صرف ${kwh("load_kwh")}`, `من الشبكة ${kwh("grid_kwh")}، والاكتفاء الذاتي ${ltr(s.self_sufficiency + "%")}`];
    const money = s.savings || 0, cut = round0(s.outage_min), h = Math.floor(cut / 60), m = cut % 60;
    if (money > 0) out.push(`وفّرت ${ltr(money < 100 ? money.toFixed(1) : round0(money).toLocaleString("en-US"))} ${s.currency || ""}`.trim());
    if (cut >= 5) out.push("انقطعت الكهرباء " + [h && `${h} س`, m && `${m} د`].filter(Boolean).join(" و"));
    return out.join(". ") + ".";
  }

  /* tomorrow's sun, for the evening. Same as sun_low and sun_text in alerts.py */
  const sunLow = (d, c) => !!d && d.sun != null && d.sun < +c.sun_less;
  const sunText = (place, d, soc) => `${soc >= 95 ? `البطارية هلق ${round0(soc)}%، والأحسن تضل مليانة لبكرة` : "الأحسن تنشحن البطارية الليلة من الشبكة" + (soc == null ? "" : `، هي هلق ${round0(soc)}%`)}. ${place}: ${Weather.words(d)}.`;
  /* the forecast file of one weather station, unpacked; weather.js reads it */
  const files = {};
  async function forecast(id) {
    if (!files[id] || now() - files[id].at > 1800) files[id] = { text: await httpGet(`https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations/${id}/kml/MOSMIX_L_LATEST_${id}.kmz`, "ما قدرنا نجيب الطقس هلق. تأكد من الإنترنت."), at: now() };
    return files[id].text;
  }

  /* ---------------- activation. Same as Licenses in license.py ---------------- */
  const ENDED = { false: "خلصت الفترة المجانية، فوقفت التنبيهات. فعّل البرنامج لترجع.", true: "خلصت مدة التفعيل، فوقفت التنبيهات. فعّل البرنامج لترجع." };  // true: there was a code
  const ENDS = {};
  async function endOf(code, sn) { const v = ENDS[code + sn] ??= await License.read(code, sn); return typeof v === "number" ? v : null; }
  async function licence(sn) {
    const k = "lic|" + (sn = License.clean(sn)), l = note(k) || {};
    if (!Number.isInteger(l.start)) { l.start = License.today(); note(k, l); }
    return { sn, ...License.status(l.start, l.code ? await endOf(l.code, sn) : null) };
  }
  async function activate(text, sns) {
    const codes = License.find(text), done = []; let why = "هالكود لإنفرتر تاني، مو من إنفرتراتك.";
    if (!codes.length) throw new Bad("ما لقينا كود كامل. انسخ رسالة الكود كلها والصقها هون.");
    for (const sn of new Set(sns.map(License.clean))) for (const code of codes) {
      const end = await License.read(code, sn), k = "lic|" + sn;
      if (end === "other") continue;
      if (end === "bad") { why = "هالكود مو صحيح. انسخ الرسالة من جديد والصقها."; continue; }
      if (end && end < License.today()) { why = "هالكود خلصت مدته. اطلب كود جديد."; continue; }
      await licence(sn);  // makes its record
      const l = note(k), old = l.code ? await endOf(l.code, sn) : null;
      if (old == null || License.better(end, old)) l.code = code;
      delete l.told; note(k, l);
      if (!done.includes(sn)) done.push(sn);
    }
    if (!done.length) throw new Bad(why);
    return done;
  }

  /* ---------------- the signed-in account ---------------- */
  const listeners = {};
  const publish = (kind, data) => (listeners[kind] || []).forEach((f) => f({ data: JSON.stringify(data) }));

  class State {
    constructor(acct, cfg) { this.acct = acct; this.cfg = { ...DEFAULT_CFG, ...cfg }; this.fleet = { ts: 0, devices: [], error: null }; this.demoSrc = null; this.reset(); if (!BG) prune().catch(() => {}); }
    reset() {
      const old = this.source;
      this.source = this.cfg.source === "cloud" ? new Cloud(this.cfg, this.acct) : this.demoSrc ||= new Demo(this.cfg);
      if (old && old.name === "cloud") { this.source.tok = old.tok; this.source.ratings = old.ratings; }
      this.source.cfg = this.cfg;
      this.today = null; this.last = null; this.status = { ok: false, error: null, loading: true, last_poll: 0 };
      this.polling = null; this.filled = null; this.memo = {}; this.jobs = {};
    }
    save(up) {
      const pick = up.cloud_device_sn !== undefined && up.cloud_device_sn !== this.cfg.cloud_device_sn;
      const sn = this.source.name === "cloud" ? String(up.site_sn || this.siteSn()).slice(0, 64) : "", own = {};
      if (sn) for (const k of SITE_KEYS) if (k in up) own[k] = up[k];
      if (Object.keys(own).length) this.cfg.sites = { ...this.cfg.sites, [sn]: { ...this.cfg.sites[sn], ...own } };
      for (const k in up) if (k in DEFAULT_CFG && !LOCKED.includes(k) && !(k in own)) this.cfg[k] = up[k];
      writeCfg(this.acct, this.cfg);
      if (pick) { this.reset(); this.poll(); }
    }
    /* the inverter on screen; "" while it is not known, or without a cloud account */
    siteSn() {
      if (this.source.name !== "cloud") return "";
      const d = this.source.device, known = Object.keys(this.cfg.sites);
      return (d && d.sn) || this.cfg.cloud_device_sn || (known.length === 1 ? known[0] : "");
    }
    siteCfg() { return { ...this.cfg, ...this.cfg.sites[this.siteSn()] }; }
    pub() {
      const { cloud_pwd_sha1, sites, ...o } = this.siteCfg(), sn = this.siteSn(), own = sites[sn] || {};
      return { ...o, site_sn: sn, site_done: own.setup_done ?? DEFAULT_CFG.setup_done, telegram_token: "", rules_full: rules(this.cfg, Battery.system(this.volts())), account: this.acct === "demo" ? "حساب تجريبي" : this.cfg.cloud_user, account_kind: this.acct === "demo" ? "demo" : "cloud" };
    }
    /* whether the inverter on screen is in its free period, activated, or neither ("over") */
    async lic() {
      const none = { sn: "", state: this.source.name === "cloud" ? "wait" : "free", left: null, until: "", code: false }, sn = this.siteSn();
      return sn ? licence(sn) : none;
    }
    /* the text to tell when alerts have just stopped, once; "" when they go on or it was told */
    async ended(key, tell) {
      const l = await this.lic(), k = "lic|" + l.sn, n = note(k);
      if (l.state !== "over" || n.told) return "";
      note(k, { ...n, told: true });
      await this.addEvent(key, "warning", "license", ENDED[l.code], now(), tell);
      return ENDED[l.code];
    }
    async over() { return (await this.lic()).state === "over"; }
    async activate(text) {
      let list = []; try { list = await this.source.list(); } catch (_) {}  // the one on screen is known without it
      const done = await activate(text, [...new Set([this.siteSn(), ...Object.keys(this.cfg.sites), ...list.map((d) => d.sn)])].filter(Boolean));
      publish("device", {}); return done;
    }
    async key() { return this.acct + "|" + (this.source.name === "cloud" ? (await this.source.dev()).sn : "local"); }
    rating() { const d = this.source.device; return (d && this.source.ratings[d.sn]) || {}; }
    /* the battery volts of the inverter on screen, as everything is counted with */
    volts(r) { return Battery.volts(this.siteCfg(), this.rating().v, (r || this.last || {}).batt_v); }

    /* One look for news. The whole day is fetched once; after that only the newest upload, to save mobile data. */
    poll() { return this.polling ||= this.pollOnce().finally(() => { this.polling = null; }); }
    async pollOnce() {
      const src = this.source, mine = () => this.source === src;
      try {
        const key = await this.key();
        if (!mine()) return;
        const day = src.today(), first = !this.last;
        if (first) publish("device", { key });
        let r = null, fresh = !this.today || this.today.day !== day || now() - this.today.at > 3600;
        if (!fresh) {
          r = await src.newest();
          const p = this.last;
          if (r && p && src.name === "cloud" && r.ts - p.ts > 660) fresh = true;  // missed some uploads
        }
        if (fresh) {
          const rows = await src.readDay(day);
          if (!mine()) return;
          this.today = { day, rows, at: now() };
          if (src.name === "cloud" && !BG) await src.ratedV();  // the battery's volts: how long it lasts is counted from them
          if (!mine()) return;
          r = src.name === "cloud" ? rows[rows.length - 1] || null : await src.newest();
          if (!r && !this.last) { const y = await this.dayRows(addDays(day, -1)); r = y[y.length - 1] || null; }
        }
        if (!mine()) return;
        const isNew = r && (!this.last || r.ts > this.last.ts);
        if (isNew) {
          const rows = this.today.rows, end = rows[rows.length - 1];
          if (!fresh && (!end || r.ts - end.ts >= (src.name === "cloud" ? 1 : 240))) rows.push(r);
          this.last = r;
        }
        if (!this.last) throw new Error(`"${src.device ? src.device.alias : ""}": ما في بيانات اليوم لسا`);
        this.status = { ok: true, error: null, last_poll: now() };
        const over = await this.over();
        if (over) { await this.skip(key); await this.ended(key, true); }
        else { await this.check(key, first); if (mine()) await this.report(key, true); }
        if (isNew && mine()) publish("live", { reading: this.last, summary: this.summary() });
        if (mine() && !over) this.sun(key, true).catch(() => {});  // not waited for: the weather service may be slow
      } catch (e) { if (!mine()) return; this.status = { ok: false, error: e.message, last_poll: now() }; }
      publish("status", this.status);
    }

    hour() { return (now() + (this.source.name === "cloud" ? this.source.tz() : phoneTz())) % 86400 / 3600; }  // of the inverter's own clock
    /* the summary is due once a day, from the chosen hour on */
    reportDue() { return this.cfg.report_on && this.hour() >= +this.cfg.report_hour && note("rep|" + this.acct) !== this.source.today(); }
    /* marks it as sent and puts it in the list; returns the text, or "" when there is nothing to tell */
    async report(key, tell) {
      const s = this.summary();
      if (!this.reportDue() || s.day !== this.source.today() || !(s.load_kwh + s.pv_kwh >= 0.1)) return "";
      note("rep|" + this.acct, s.day);
      const text = reportText(s);
      await this.addEvent(key, "info", "report", "ملخص اليوم: " + text, now(), tell);
      return text;
    }

    /* tomorrow's sky where the inverter on screen is; null when that place is not known */
    async tomorrow(c) {
      const day = this.source.today();
      return (c.wx_station && Weather.read(await forecast(c.wx_station), new Date(day + "T12:00")).find((d) => d.day === addDays(day, 1))) || null;
    }
    /* Looks once in the evening, from the chosen hour on. Little sun tomorrow: puts it in the list and returns the text, else "".
       The mark is the day once it was told; before that also the place and the limit, so another one is looked at again */
    async sun(key, tell, r = this.last) {
      const c = this.siteCfg(), day = this.source.today(), mark = "sun|" + this.acct, seen = `${day}|${c.wx_station}|${c.sun_less}`;
      if (!c.sun_on || !c.wx_station || this.hour() < +c.sun_hour || [day, seen].includes(note(mark)) || now() - (this.sunTried || 0) < 900) return "";
      this.sunTried = now();  // no weather now: again in a quarter of an hour
      const d = await this.tomorrow(c), low = sunLow(d, c);
      this.sunTried = 0; note(mark, low ? day : seen);
      if (!low) return "";
      const text = sunText(c.wx_place, d, r && now() - r.ts < 3600 ? r.batt_soc : null);  // an old one is not "now"
      await this.addEvent(key, "warning", "sun", "بكرة شمسها قليلة. " + text, now(), tell);
      return text;
    }

    summary(at) {
      const s = dayTotals(this.today ? this.today.day : "", this.today ? this.today.rows : []), r = at || this.last || {}, c = this.siteCfg();
      const wh = +c.battery_ah * this.volts(r), soc = r.batt_soc, bw = r.batt_w, known = soc != null && bw != null;
      return { ...s, savings: Math.round(Money.saved(c, s.load_kwh, s.grid_kwh, 1) * 100) / 100, currency: c.currency || "",
        runtime_min: known && bw < -30 ? round0(Math.max(0, soc - (+c.battery_min_soc || 20)) / 100 * wh / -bw * 60) : null,
        full_min: known && bw > 30 && soc < 100 ? round0((100 - soc) / 100 * wh / bw * 60) : null,
        self_sufficiency: s.load_kwh > 0 ? round0(Math.max(0, Math.min(100, (1 - s.grid_kwh / s.load_kwh) * 100))) : 0 };
    }

    /* readings of any day: today from memory, finished days kept on the phone, the rest from the cloud */
    async dayRows(day) {
      const src = this.source, key = await this.key(), cur = src.today();
      if (day > cur) return [];
      if (this.today && this.today.day === day) return this.today.rows;
      if (src.name !== "cloud") return this.memo[day] ||= await src.readDay(day);
      const k = `r|${key}|${day}`, hit = await get(k);
      if (hit) return hit;
      const rows = await src.readDay(day);
      if (addDays(day, 1) < cur || (day < cur && (now() + src.tz()) % 86400 > 3600)) {  // the last uploads of a day come late
        await put(k, rows); if (rows.length) await put(`d|${key}|${day}`, dayTotals(day, rows)); else await put(`x|${key}|${day}`, 1);
      }
      return rows;
    }
    async history(date, hours) {
      if (date) return thin(await this.dayRows(date));
      const to = now(), from = to - (hours || 24) * 3600; await this.key();
      const cur = this.source.today(), n = Math.ceil((hours || 24) / 24), days = Array.from({ length: n + 1 }, (_, i) => addDays(cur, i - n));
      return thin((await pool(days, 3, (d) => this.dayRows(d))).flat().filter((r) => r.ts >= from && r.ts <= to));
    }
    async daily(n) {
      const src = this.source, key = await this.key(), cur = src.today(), since = addDays(cur, 1 - n);
      const now_ = this.today && this.today.day === cur && this.today.rows.length ? [dayTotals(cur, this.today.rows)] : [];
      if (src.name !== "cloud") {
        const days = Array.from({ length: Math.min(n, 30) - 1 }, (_, i) => addDays(cur, i + 2 - Math.min(n, 30)));
        return [...await Promise.all(days.map(async (d) => dayTotals(d, await this.dayRows(d)))), ...now_];
      }
      if (n <= 31 && this.filled !== key) { this.filled = key; this.fill(key, cur, n); }
      return [...(await all(`d|${key}|`)).filter((d) => d.day >= since && d.day < cur), ...now_];
    }
    async fill(key, cur, n) {  // totals of the past month, newest first, a day at a time
      let got = 0; const src = this.source;
      try {
        for (let i = 1; i < n; i++) {
          const day = addDays(cur, -i);
          if (await get(`d|${key}|${day}`) || await get(`x|${key}|${day}`)) continue;
          if (this.source !== src) return;
          await this.dayRows(day);
          if (++got % 7 === 0) publish("daily", {});
        }
      } catch (_) { if (this.filled === key) setTimeout(() => { this.filled = null; }, 60000); }
      if (got % 7) publish("daily", {});
    }

    /* every day of a month; days not on the phone yet are fetched meanwhile, "left" says how many are still coming */
    async month(m, start) {
      const src = this.source, key = await this.key(), cur = src.today(), n = new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
      const days = Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`).filter((d) => d <= cur);
      const o = { month: m, today: cur, of: days.length, days: [], left: 0, error: null, device: src.device && { sn: src.device.sn, alias: src.device.alias } };
      const live = days.includes(cur) && this.today && this.today.day === cur && this.today.rows.length ? [dayTotals(cur, this.today.rows)] : [], past = days.filter((d) => d < cur);
      if (src.name !== "cloud") return { ...o, days: [...await Promise.all(past.map(async (d) => dayTotals(d, await this.dayRows(d)))), ...live] };
      const jobs = this.jobs; let job = jobs[m];
      if (start && !(job && job.todo.size && !job.error)) {
        job = { todo: new Set(), error: null, got: {} };
        for (const d of past) if (!(await get(`d|${key}|${d}`) || await get(`x|${key}|${d}`))) job.todo.add(d);
        jobs[m] = job;
        pool([...job.todo].reverse(), 3, async (d) => {
          if (job.error || this.source !== src) return;
          try { const rows = await this.dayRows(d); if (rows.length) job.got[d] = dayTotals(d, rows); job.todo.delete(d); } catch (e) { job.error = e.message; }
        });
      }
      const have = Object.fromEntries((await all(`d|${key}|${m}`)).map((d) => [d.day, d]));
      return { ...o, left: job ? job.todo.size : 0, error: job ? job.error : null, days: [...past.map((d) => have[d] || (job && job.got[d])).filter(Boolean), ...live] };
    }

    async events() { return ((await get("e|" + await this.key())) || []).slice().sort((a, b) => b.ts - a.ts || b.id - a.id); }
    async ack() { const k = "e|" + await this.key(); await put(k, ((await get(k)) || []).map((e) => ({ ...e, acked: 1 }))); }
    async addEvent(key, level, rule, message, ts = now(), tell = true) {
      const l = (await get("e|" + key)) || [], ev = { id: (l.length ? l[l.length - 1].id : 0) + 1, ts, level, rule, message, acked: 0 };
      l.push(ev); await put("e|" + key, l.slice(-200));
      if (tell) publish("event", ev);
    }
    /* what happened without a code is not told later */
    async skip(key) { const st = await get("s|" + key); await put("s|" + key, { active: [], up: this.last.grid_v == null ? null : this.last.grid_v > 150, ts: Math.max((st && st.ts) || 0, this.last.ts) }); }
    /* Rules on every reading since the last look, so what happened while the app was closed is listed too. */
    async check(key, first) {
      const st = (await get("s|" + key)) || { active: [], up: null, ts: 0 }, rows = [];
      if (st.ts && this.today) {
        if (first && this.source.name === "cloud") {  // closed since yesterday or the day before
          for (const n of [-2, -1]) { const d = addDays(this.today.day, n); if (st.ts < Date.parse(d + "T00:00:00Z") / 1000 - this.source.tz() + 86400) rows.push(...await this.dayRows(d).catch(() => [])); }
        }
        rows.push(...this.today.rows);
      }
      const news = rows.filter((r) => r.ts > st.ts && r.ts < this.last.ts);
      if (this.last.ts > st.ts) news.push(this.last);
      const { out, next } = judge(news, this.last.ts, rules(this.cfg, Battery.system(this.volts())), st);
      await put("s|" + key, next);
      for (const [level, k, msg, ts] of out) await this.addEvent(key, level, k, msg, ts, !first && now() - ts < 900);
      if (first && out.length) publish("device", { key });  // redraw the list without a beep for each old one
    }

    async loadFleet() {
      const src = this.source;
      if (this.fleetBusy || src.name !== "cloud") return;
      this.fleetBusy = true;
      try {
        const devices = await pool(await src.list(), 4, async (d) => {
          if (d.status === 1) return d;
          try { return { ...d, reading: await src.lastData(d) }; } catch (e) { return { ...d, error: e.message }; }
        });
        this.fleet = { ts: now(), devices, error: null };
        publish("fleet", this.fleet);
      } catch (e) { this.fleet = { ...this.fleet, error: e.message }; }
      this.fleetBusy = false;
    }
  }

  /* ---------------- sign-in ---------------- */
  let S = null;
  const acctOf = () => sessionStorage.getItem("acct") || localStorage.getItem("acct");
  function resume() {
    const a = acctOf(), cfg = a && readCfg(a);
    if (cfg && (a === "demo" || cfg.cloud_pwd_sha1)) S = new State(a, cfg);
  }
  async function signIn(b) {
    let acct = "demo", cfg = { ...readCfg("demo"), source: "simulator" };
    if (b.mode !== "demo") {
      const user = String(b.user || "").trim(), pwd = String(b.password || "");
      if (!user || !pwd) throw new Bad("اكتب اسم المستخدم وكلمة السر");
      const c = { cloud_user: user, cloud_pwd_sha1: await sha1(pwd) }, cloud = new Cloud(c);
      try { await cloud.login(); } catch (e) { throw e instanceof Refused ? new Bad(e.message.includes("ERR_SALT") ? "ساعة الموبايل مو مظبوطة. خلّي الوقت والتاريخ تلقائي وجرّب كمان مرة." : "اسم المستخدم أو كلمة السر غلط. جرّبهم بتطبيق WatchPower أول.", 401) : new Bad(e.message, 502); }
      acct = (await sha1(user.toLowerCase())).slice(0, 16);
      cfg = { ...readCfg(acct), ...c, source: "cloud" };
      signOut(acct); note("tok|" + acct, cloud.tok);
    } else signOut(acct);
    writeCfg(acct, { ...DEFAULT_CFG, ...cfg });
    (b.remember === false ? sessionStorage : localStorage).setItem("acct", acct);
    S = new State(acct, cfg); schedule();
  }
  function signOut(keep) {
    const a = acctOf(), cfg = a && a !== keep && readCfg(a);
    if (cfg) writeCfg(a, { ...cfg, cloud_pwd_sha1: "" });  // the password does not stay on the phone
    if (a) { note("tok|" + a, null); note("dev|" + a, null); }
    sessionStorage.removeItem("acct"); localStorage.removeItem("acct"); S = null; schedule();
  }

  /* ---------------- phone notifications ---------------- */
  const wanted = () => note("notify") === true;
  const kept = () => !!localStorage.getItem("acct") && localStorage.getItem("acct") !== "demo";
  function schedule() { if (!BG) NET.watch(wanted() && NET.canNotify() && kept()); }
  window.PHONE_NOTES = {
    state: () => ({ on: wanted() && NET.canNotify(), battery: NET.freeOfBatteryLimit(), kept: kept(), asked: note("asked") === true }),
    async turn(on) {  // resolves once the phone's own question is answered
      note("notify", on); note("asked", true);
      if (on && !NET.canNotify()) await new Promise((ok) => { window.AmpereAllowed = ok; NET.askNotify(); });
      schedule();
    },
    battery: () => new Promise((ok) => { window.AmpereAllowed = ok; NET.askBattery(); }),
    test: () => NET.testSoon(),
  };
  window.AmpereAllowed = () => {};
  const clock = (ts) => new Date(ts * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const tell = (tag, title, text, level) => NET.notify(tag, Look.t(title), Look.t(text), level);
  /* One small request: the newest upload of the chosen inverter. It keeps its own memory (b|), and leaves s| alone,
     so opening the app still lists everything that happened, each at its real time. */
  async function background(test) {
    if (!S || S.source.name !== "cloud") return;
    const src = S.source, stop = !wanted() || !NET.canNotify();
    if (stop && !test) return;
    src.device = note("dev|" + S.acct);
    const r = await src.newest(), key = await S.key(), name = src.device.alias;
    if (test) {
      return tell("test", "الإشعارات شغّالة", r ? `${name} · البطارية ${r.batt_soc == null ? "—" : round0(r.batt_soc) + "%"} · الحمل ${r.load_w == null ? "—" : round0(r.load_w) + " W"} · قراءة ${clock(r.ts)}` : `${name} · ما في قراءة هلق`, "info");
    }
    if (await S.over()) {
      if (r) { S.last = r; await S.skip(key); }
      const text = await S.ended(key, false);
      if (text) tell("license", "وقفت التنبيهات", text, "warning");
      return;
    }
    const s = await get("s|" + key), b = await get("b|" + key), st = b && (!s || b.ts >= s.ts) ? b : s || { active: [], up: null, ts: 0 };
    const last = r ? r.ts : st.ts;
    if (!last) return;
    if (S.reportDue()) {  // the whole day is read once, for the evening summary
      try {
        const day = src.today(); S.today = { day, rows: await src.readDay(day), at: now() };
        const text = await S.report(key, false);
        if (text) tell("report", `ملخص اليوم · ${name}`, text, "info");
      } catch (_) {}  // next quarter of an hour tries again
    }
    const { out, next } = judge(r && r.ts > st.ts ? [r] : [], last, rules(S.cfg, Battery.system(S.volts(r))), st);
    await put("b|" + key, next);
    for (const [level, k, msg, ts] of out) tell(key.split("|")[1] + k, msg, `${name} · ${clock(ts)}`, level);
    const text = await S.sun(key, false, r);  // last, because the weather service may be slow
    if (text) tell("sun", `بكرة شمسها قليلة · ${name}`, text, "warning");
  }

  /* ---------------- the /api calls ---------------- */
  const SWITCHED = "الإنفرتر المختار تغيّر. ارجع اختار الإنفرتر وجرّب كمان مرة.";
  const sameDev = (sn) => { if (S.source.device && S.source.device.sn !== sn) throw new Bad(SWITCHED, 409); };
  const devOut = () => S.source.device && { sn: S.source.device.sn, alias: S.source.device.alias };
  const API = {
    "/api/live": async () => {
      if (!S.status.loading && !S.status.ok && now() - S.status.last_poll > 5) await S.poll();
      else if (!S.status.last_poll) S.poll();
      return { reading: S.last, summary: S.summary(), status: S.status, source: S.source.name, rating: S.rating(), device: devOut(), lic: await S.lic() };
    },
    "/api/activate": async (q, b) => { const done = await S.activate(b && b.text); return { ok: true, done, lic: await S.lic() }; },
    "/api/devices": async () => (S.source.name === "cloud" ? S.source.list() : []),
    "/api/fleet": async () => { if (now() - S.fleet.ts > 150) S.loadFleet(); return { ...S.fleet, source: S.source.name, selected: S.source.device && S.source.device.sn }; },
    "/api/device": async (q, b) => { S.save({ cloud_device_sn: b.sn || "" }); return { ok: true }; },
    "/api/history": async (q) => S.history(q.get("date"), +q.get("hours")),
    "/api/daily": async (q) => S.daily(+q.get("days") || 30),
    "/api/month": async (q) => {
      const m = q.get("m") || "";
      if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(m)) throw new Bad("شهر غير معروف");
      return S.month(m, q.get("start") === "1");
    },
    "/api/report": async () => { const s = S.summary(); return { text: s.load_kwh + s.pv_kwh >= 0.1 ? reportText(s) : "" }; },
    "/api/events": async () => S.events(),
    "/api/events/ack": async () => { await S.ack(); return { ok: true }; },
    "/api/config": async (q, b) => { if (b) S.save(b); return { ...S.pub(), lic: await S.lic() }; },
    "/api/now": async (q) => {  // only for the screen: history and alerts go on with the uploads
      if (S.source.name !== "cloud") throw new Bad("غير موجود", 404);
      sameDev(q.get("sn"));
      const st = S, src = S.source, first = st.status.loading ? st.poll() : null;  // the upload that completes the answer is on its way
      const [answer] = await Promise.all([src.askNow(q.get("manual") === "1"), first]);
      if (st.source !== src) throw new Bad(SWITCHED, 409);
      const sn = src.device.sn, reading = src.complete(sn, answer, st.last);
      return { sn, reading, summary: st.summary(reading) };
    },
    "/api/sun": async () => {
      const c = S.siteCfg(), d = await S.tomorrow(c);
      return { text: d ? `${c.wx_place}: ${Weather.words(d)}` : "", low: sunLow(d, c), sent: note("sun|" + S.acct) === S.source.today() };
    },
    "/api/weather": async (q) => {
      const id = q.get("station") || "";
      if (!/^[0-9A-Z][0-9]{4}$/.test(id)) throw new Bad("غير موجود", 404);
      return { text: await forecast(id) };
    },
    "/api/inverter": async () => ({ source: S.source.name, ...(await S.source.settings()), device: devOut() }),
    "/api/inverter/values": async (q) => {
      sameDev(q.get("sn"));
      const src = S.source, ids = (q.get("ids") || "").split(",").filter(Boolean).slice(0, 12);
      const v = await pool(ids, 4, async (i) => { try { return { val: await src.value(i, q.get("fresh") === "1") }; } catch (e) { return { error: e.message }; } });
      return Object.fromEntries(ids.map((i, k) => [i, v[k]]));
    },
    "/api/control": async (q, b) => {
      sameDev(b.sn);
      const st = S, src = S.source, dbKey = await S.key(), key = String(b.key), value = String(b.value);
      const label = `${String(b.label || key).slice(0, 60)}: ${String(b.value_label || value).slice(0, 60)}`;
      try { await src.control(key, value); }
      catch (e) { if (!(e instanceof Bad)) await st.addEvent(dbKey, "warning", "control", `ما تأكد تغيير ${label} (${e.message})`, now(), false); throw e; }
      await st.addEvent(dbKey, "info", "control", `انبعت تغيير ${label}`, now(), false);
      let got = null;  // read it back: the inverter's own answer is the only proof
      for (const w of src.name === "cloud" ? [3, 5] : [0]) {
        await sleep(w * 1000);
        try { got = await src.value(key, true); } catch (_) { continue; }
        if (same(got, b.expect)) break;
      }
      return { ok: true, now: got, confirmed: got != null && same(got, b.expect) };
    },
  };
  const PAID = ["/api/month", "/api/report", "/api/sun", "/api/weather", "/api/inverter", "/api/inverter/values", "/api/control"];  // closed after the free period, as in app.py
  async function answer(url, body) {
    const u = new URL(url, location.origin);
    try {
      if (u.pathname === "/api/login") { await signIn(body || {}); return [200, { ok: true }]; }
      if (u.pathname === "/api/logout") { signOut(); return [200, { ok: true }]; }
      if (!S) return [401, { error: "سجّل دخول أول", login: true }];
      if (PAID.includes(u.pathname) && await S.over()) return [402, { error: "هالميزة بدها كود تفعيل.", over: true }];
      const f = API[u.pathname];
      return f ? [200, await f(u.searchParams, body)] : [404, { error: "غير موجود" }];
    } catch (e) { return [e.code || 502, { error: e.message }]; }
  }
  const webFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    if (!String(url).startsWith("/api/")) return webFetch(url, opts);
    const [status, data] = await answer(url, opts && opts.body ? JSON.parse(opts.body) : null);
    return new Response(JSON.stringify(data ?? null), { status, headers: { "Content-Type": "application/json" } });
  };
  window.EventSource = class { addEventListener(kind, fn) { (listeners[kind] ||= []).push(fn); } close() {} };

  /* ---------------- keep it live, only while the app is on screen ---------------- */
  const every = () => (S.source.name === "cloud" ? 120 : 3);
  function tick() {
    if (!S || document.hidden) return;
    if (now() - S.status.last_poll >= every()) S.poll();
    if (S.source.name === "cloud" && S.fleet.ts && now() - S.fleet.ts >= 120) S.loadFleet();
  }
  resume();
  if (BG) { background(location.search === "?test").catch(() => {}).finally(() => NET.done()); return; }
  setInterval(tick, 3000);
  document.addEventListener("visibilitychange", tick);
  schedule();
})();
