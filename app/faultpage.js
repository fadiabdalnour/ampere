/* "Faults and fixes": every code with its cause and what to do; opened from an alert at the right place. */
const FaultPage = (() => {
  const LV = [["info", "عادي"], ["good", "بتحلها لحالك"], ["warning", "جرّب، وإلا صيانة"], ["serious", "بدها فني"], ["critical", "خطير، صيانة فوراً"]];
  const PARALLEL = /^F(60|7|8[0-689]|91)/;
  const kind = (e) => (PARALLEL.test(e.id) ? "p" : e.id[0].toLowerCase());
  const KINDS = [["f", "أعطال", "الرمز ثابت ولمبة FAULT حمرا"], ["w", "تحذيرات", "الرمز عم يرمش والإنفرتر شغّال"], ["p", "عالتوازي", "أكتر من إنفرتر موصولين سوا"], ["s", "بدون رمز", "مشاكل بتصير وما بيطلع إلها رقم"]];
  let pick = "", from = "alerts";
  const plain = (s) => s.toLowerCase().replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();
  const hay = new Map(window.FAULTS.map((e) => { const all = [e.t, e.why, ...e.fix]; return [e, plain([...all, ...all.map(Look.t), e.m || ""].join(" "))]; }));
  function hit(e, q) {
    if (!q) return true;
    const m = /^([fw]?)\s*0*(\d{1,2})$/.exec(q);
    if (m) return e.id[0] !== "S" && e.id.slice(1, 3) === m[2].padStart(2, "0") && (!m[1] || e.id[0].toLowerCase() === m[1]);
    return q.split(/\s+/).every((w) => hay.get(e).includes(w));
  }
  const item = (e) => `<details class="card c-group fault" data-id="${e.id}"><summary><b class="f-code" dir="ltr">${e.id[0] === "S" ? ic("warn") : e.id.slice(0, 3)}</b><span class="f-t"><span>${e.t}</span><span class="lv ${LV[e.lvl][0]}">${LV[e.lvl][1]}</span></span><i class="chev"></i></summary>
    <div class="f-body"><h3>السبب</h3><p>${e.why}</p><h3>شو تعمل</h3>${e.fix.length > 1 ? `<ol>${e.fix.map((x) => `<li>${x}</li>`).join("")}</ol>` : `<p>${e.fix[0]}</p>`}
    ${e.m ? `<p class="hint"><span>بالكتيّب</span> <bdi dir="ltr">${esc(e.m)}</bdi></p>` : ""}${e.only ? `<p class="hint"><span>بهالموديلات بس</span> <bdi dir="ltr">${e.only}</bdi></p>` : ""}
    <a class="btn ghost ac-wide" data-help="${e.id}" href="https://wa.me/963944407315" rel="noopener">ما زبط الحل؟ اسأل بالواتساب</a></div></details>`;
  function draw() {
    const q = plain($("#faultQ").value), list = window.FAULTS.filter((e) => (!pick || kind(e) === pick) && hit(e, q));
    $("#faultPick").innerHTML = [["", "الكل"], ...KINDS].map(([k, t]) => `<button type="button" class="chipb ${pick === k ? "on" : ""}" aria-pressed="${pick === k}" data-k="${k}">${t}</button>`).join("");
    $$("#faultPick button").forEach((b) => b.onclick = () => { pick = b.dataset.k; draw(); });
    $("#faultList").innerHTML = KINDS.map(([k, t, note]) => { const x = list.filter((e) => kind(e) === k); return x.length ? `<div class="f-head"><h2>${t}</h2><p class="muted">${note}</p></div>${x.map(item).join("")}` : ""; }).join("")
      || `<div class="card">${UI.empty("calm", "ما لقينا هالرمز", "تأكد من الرقم على شاشة الإنفرتر، أو اكتب كلمة متل بطارية أو حرارة.")}</div>`;
    const all = $$("#faultList details"); if (q && all.length === 1) all[0].open = true;
  }
  /* id: the entry to show, or "" for the whole list */
  function open(id) {
    const now = $(".tab.active").id.slice(4); if (now !== "faults") from = now;
    pick = ""; $("#faultQ").value = ""; showTab("faults");
    const el = id && $(`#faultList [data-id="${id}"]`); if (!el) return;
    el.open = true; el.scrollIntoView({ block: "center" }); el.querySelector("summary").focus({ preventScroll: true });
  }
  const at = (id) => document.getElementById(id);  // app.js, with its $, comes after this file
  at("faultQ").oninput = draw; at("faultBack").onclick = () => back(); document.querySelectorAll(".to-faults").forEach((b) => b.onclick = () => open(""));
  function back() { showTab(from); }
  /* a "see the fix" button for texts that speak about a fault, else nothing */
  const button = (text) => { const id = Faults.find(text); return id == null ? "" : `<button type="button" class="ev-fix" data-fix="${id}">شوف الحل</button>`; };
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-fix]"); if (b) open(b.dataset.fix); });
  /* the message is written when pressed: about this fault, or from the top of the page about the one the inverter shows now */
  function about(id) {
    const e = id && window.FAULTS.find((x) => x.id === id), now = $("#warnStrip");
    return e ? `${e.id[0] === "S" ? "" : `${e.id.slice(0, 3)} `}${Look.t(e.t)}` : now.hidden ? "" : now.querySelector("span").textContent;
  }
  document.addEventListener("click", (e) => { const a = e.target.closest("[data-help]"); if (a) a.href = Activate.help(about(a.dataset.help)); });
  return { draw, open, back, button };
})();
