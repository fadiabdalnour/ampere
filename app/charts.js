/* Tiny canvas charts: line (crosshair tooltip) and grouped bars (per-bar tooltip). */
(function () {
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const tip = () => document.getElementById("tooltip");
  const fmt = (v, d = 0) => v == null || isNaN(v) ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: 0 });

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.2, 1.6, 2, 2.4, 3.2, 4, 6, 8, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  /* scale with round lines and one of them on zero, for values that go below it */
  function niceRange(lo, hi) {
    const raw = (hi - lo) / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw * 0.999);
    return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step, step];
  }

  function setup(el) {
    let c = el.querySelector("canvas");
    if (!c) { c = document.createElement("canvas"); el.appendChild(c); }
    const r = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    c.width = Math.max(1, r.width * dpr); c.height = Math.max(1, r.height * dpr);
    const ctx = c.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    ctx.font = `12px ${css("--font")}`;
    return { c, ctx, w: r.width, h: r.height };
  }

  function showTip(x, y, html) {
    const t = tip(); t.innerHTML = html; t.hidden = false;
    const tw = t.offsetWidth, th = t.offsetHeight;
    let left = x + 14, top = y - th - 10;
    if (left + tw > innerWidth - 6) left = x - tw - 14;
    if (top < 6) top = y + 16;
    t.style.left = left + "px"; t.style.top = top + "px";
  }
  const hideTip = () => { tip().hidden = true; };

  function yAxis(ctx, pad, w, h, yMin, yMax, unitFmt, n = 4) {
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let i = 0; i <= n; i++) {
      const v = yMin + (yMax - yMin) * i / n;
      const y = pad.t + (h - pad.t - pad.b) * (1 - i / n);
      ctx.strokeStyle = i === 0 ? css("--axis") : css("--grid");
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, Math.round(y) + .5); ctx.lineTo(w - pad.r, Math.round(y) + .5); ctx.stroke();
      ctx.fillStyle = css("--ink-2");
      ctx.fillText(unitFmt(v), pad.l - 6, y);
    }
  }

  const registry = new Map();
  const ro = new ResizeObserver((entries) => entries.forEach((e) => { const f = registry.get(e.target); f && f(); }));
  function register(el, draw) { if (!registry.has(el)) ro.observe(el); registry.set(el, draw); draw(); }

  /* ---------------- line ---------------- */
  function line(el, opt) {
    const { series, data } = opt;
    const draw = () => {
      const { c, ctx, w, h } = setup(el);
      const pad = { l: 48, r: 10, t: 10, b: 24 };
      if (!data.length) {
        ctx.fillStyle = css("--ink-2"); ctx.textAlign = "center";
        ctx.fillText(Look.t("لا توجد قراءات لهذه الفترة"), w / 2, h / 2); return;
      }
      const t0 = data[0].ts, t1 = data[data.length - 1].ts || t0 + 1;
      let lo = opt.yMin ?? Infinity, hi = opt.yMax ?? -Infinity;
      if (opt.yMin == null || opt.yMax == null) for (const d of data) for (const s of series) {
        const v = d[s.key]; if (v == null) continue;
        if (opt.yMin == null) lo = Math.min(lo, v);
        if (opt.yMax == null) hi = Math.max(hi, v);
      }
      if (!isFinite(lo)) lo = 0; if (!isFinite(hi)) hi = 1;
      let lines = 4;
      if (opt.yMin == null && lo < 0) { const [a, b, step] = niceRange(lo, Math.max(hi, 0)); lo = a; hi = b; lines = Math.round((b - a) / step); }
      else { if (opt.yMin == null) lo = 0; if (opt.yMax == null) hi = niceMax(hi); }
      const X = (t) => pad.l + (w - pad.l - pad.r) * ((t - t0) / Math.max(1, t1 - t0));
      const Y = (v) => pad.t + (h - pad.t - pad.b) * (1 - (v - lo) / (hi - lo || 1));
      yAxis(ctx, pad, w, h, lo, hi, (v) => fmt(v, hi - lo < 20 ? 1 : 0) + (opt.unit === "%" ? "%" : ""), lines);
      if (lo < 0) { ctx.strokeStyle = css("--axis"); ctx.beginPath(); ctx.moveTo(pad.l, Y(0)); ctx.lineTo(w - pad.r, Y(0)); ctx.stroke(); }
      // x ticks
      const span = t1 - t0, multiDay = span > 36 * 3600;
      ctx.fillStyle = css("--ink-2"); ctx.textAlign = "center"; ctx.textBaseline = "top";
      const n = Math.max(2, Math.floor((w - pad.l) / 80));
      for (let i = 0; i <= n; i++) {
        const t = t0 + span * i / n, d = new Date(t * 1000);
        const s = multiDay ? `${d.getDate()}/${d.getMonth() + 1}` : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
        ctx.fillText(s, Math.min(w - 20, Math.max(pad.l + 12, X(t))), h - pad.b + 6);
      }
      const gap = opt.gapS || 900;
      for (const s of series) {
        const col = css(s.color);
        if (s.fill) {
          ctx.beginPath(); let open = false, firstX = 0, lastX = 0;
          const close = () => { ctx.lineTo(lastX, Y(Math.max(lo, 0))); ctx.lineTo(firstX, Y(Math.max(lo, 0))); ctx.closePath(); };
          data.forEach((d, i) => {
            const v = d[s.key]; if (v == null) return;
            const broken = i > 0 && d.ts - data[i - 1].ts > gap;
            if (!open || broken) { if (open) close(); ctx.moveTo(X(d.ts), Y(v)); firstX = X(d.ts); open = true; } else ctx.lineTo(X(d.ts), Y(v));
            lastX = X(d.ts);
          });
          if (open) close();
          const g = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
          g.addColorStop(0, col + "1f"); g.addColorStop(1, col + "1f");
          ctx.fillStyle = g; ctx.fill();
        }
        ctx.beginPath(); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineJoin = "round";
        let started = false;
        data.forEach((d, i) => {
          const v = d[s.key]; if (v == null) { started = false; return; }
          const broken = i > 0 && d.ts - data[i - 1].ts > gap;
          if (!started || broken) { ctx.moveTo(X(d.ts), Y(v)); started = true; } else ctx.lineTo(X(d.ts), Y(v));
        });
        ctx.setLineDash(s.dash || []); ctx.stroke(); ctx.setLineDash([]);
      }
      // hover
      c.onpointermove = (e) => {
        const rect = c.getBoundingClientRect(), x = e.clientX - rect.left;
        if (x < pad.l || x > w - pad.r) { hideTip(); draw.overlay = null; return; }
        const t = t0 + (x - pad.l) / (w - pad.l - pad.r) * (t1 - t0);
        let best = data[0];
        for (const d of data) if (Math.abs(d.ts - t) < Math.abs(best.ts - t)) best = d;
        draw(); // redraw clean
        const ctx2 = c.getContext("2d"), bx = X(best.ts);
        ctx2.strokeStyle = css("--ink-2"); ctx2.lineWidth = 1; ctx2.setLineDash([3, 3]);
        ctx2.beginPath(); ctx2.moveTo(bx, pad.t); ctx2.lineTo(bx, h - pad.b); ctx2.stroke(); ctx2.setLineDash([]);
        for (const s of series) {
          const v = best[s.key]; if (v == null) continue;
          ctx2.beginPath(); ctx2.arc(bx, Y(v), 4.5, 0, 7); ctx2.fillStyle = css(s.color); ctx2.fill();
          ctx2.lineWidth = 2; ctx2.strokeStyle = css("--surface"); ctx2.stroke();
        }
        const d = new Date(best.ts * 1000);
        let html = `<div class="tt-h">${d.toLocaleString(Look.loc, { weekday: "short", hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" })}</div>`;
        for (const s of series) html += `<div class="tt-r"><span><i style="background:${css(s.color)}"></i>${s.label}</span><b>${fmt(best[s.key], s.dec || 0)} ${opt.unit}</b></div>`;
        showTip(e.clientX, e.clientY, html);
      };
      c.onpointerdown = c.onpointermove;  // a tap shows the values too
      c.onpointerleave = () => { hideTip(); draw(); };
    };
    register(el, draw);
  }

  /* ---------------- grouped bars ---------------- */
  function bars(el, opt) {
    const { series, data } = opt;
    const draw = () => {
      const { c, ctx, w, h } = setup(el);
      const pad = { l: 44, r: 8, t: 10, b: 24 };
      if (!data.length) { ctx.fillStyle = css("--ink-2"); ctx.textAlign = "center"; ctx.fillText(Look.t("لا توجد قراءات لهذه الفترة"), w / 2, h / 2); return; }
      let hi = 0; for (const d of data) for (const s of series) hi = Math.max(hi, d[s.key] || 0);
      hi = niceMax(hi);
      yAxis(ctx, pad, w, h, 0, hi, (v) => fmt(v, hi < 2 ? 2 : 1));
      const slot = (w - pad.l - pad.r) / data.length;
      const groupW = Math.max(4, slot * 0.78), gapPx = series.length > 1 ? 2 : 0;
      const bw = Math.max(1.5, (groupW - gapPx * (series.length - 1)) / series.length);
      const Y = (v) => pad.t + (h - pad.t - pad.b) * (1 - v / hi);
      const base = Y(0), rects = [];
      data.forEach((d, i) => {
        const gx = pad.l + slot * i + (slot - groupW) / 2;
        series.forEach((s, j) => {
          const v = d[s.key] || 0, x = gx + j * (bw + gapPx), y = Y(v), hh = base - y;
          if (hh > 0.5) {
            ctx.fillStyle = css(s.color);
            const r = Math.min(4, bw / 2, hh);
            ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
            ctx.lineTo(x + bw - r, y); ctx.quadraticCurveTo(x + bw, y, x + bw, y + r); ctx.lineTo(x + bw, base); ctx.fill();
          }
        });
        rects.push({ x0: pad.l + slot * i, x1: pad.l + slot * (i + 1), d });
        const every = Math.ceil(data.length / Math.max(1, Math.floor((w - pad.l) / 44)));
        if (i % every === 0) { ctx.fillStyle = css("--ink-2"); ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillText(d.short, pad.l + slot * (i + .5), h - pad.b + 6); }
      });
      c.onpointermove = (e) => {
        const rect = c.getBoundingClientRect(), x = e.clientX - rect.left;
        const hit = rects.find((r) => x >= r.x0 && x < r.x1);
        if (!hit) return hideTip();
        draw();
        const ctx2 = c.getContext("2d"); ctx2.fillStyle = css("--hover");
        ctx2.fillRect(hit.x0, pad.t, hit.x1 - hit.x0, h - pad.t - pad.b);
        let html = `<div class="tt-h">${hit.d.label}</div>`;
        for (const s of series) html += `<div class="tt-r"><span><i style="background:${css(s.color)}"></i>${s.label}</span><b>${fmt(hit.d[s.key], 1)} ${opt.unit}</b></div>`;
        showTip(e.clientX, e.clientY, html);
      };
      c.onpointerdown = c.onpointermove;
      c.onpointerleave = () => { hideTip(); draw(); };
    };
    register(el, draw);
  }

  window.Charts = { line, bars, fmt, redraw: () => registry.forEach((draw) => draw()) };
})();
