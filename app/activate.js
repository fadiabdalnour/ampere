/* The activation page, the notice on the home page, and what is closed after the free period. */
const Activate = (() => {
  const PHONE = "963944407315", AFTER = "بعدها بتضل القراءات، وبتوقف التنبيهات والتقارير والطقس وإعدادات الشحن.";
  let L = { state: "free" }, from = "home", drawn = "";
  const el = (id) => document.getElementById(id);
  const days = (n) => (n === 1 ? "يوم واحد" : n === 2 ? "يومين" : `${n} ${n <= 10 ? "أيام" : "يوم"}`);
  const date = (iso) => iso.split("-").reverse().join("/");
  const over = () => L.state === "over";
  const soon = () => L.left != null && L.left <= License.SOON;

  function words() {  // [title, explanation]
    if (over()) return [L.code ? "خلصت مدة التفعيل" : "خلصت الفترة المجانية", "القراءات بتضل شغّالة. لترجع التنبيهات والتقارير والطقس وإعدادات الشحن بدك كود تفعيل."];
    if (L.state === "trial") return [`باقي ${days(L.left)} من الفترة المجانية`, "كل شي مفتوح. بعدها بتضل القراءات، وبتوقف التنبيهات والتقارير والطقس وإعدادات الشحن."];
    if (L.until) return soon() ? [`باقي ${days(L.left)} من مدة التفعيل`, AFTER] : ["البرنامج مفعّل", `شغّال لـ ${date(L.until)}`];
    return ["البرنامج مفعّل", "شغّال دايماً"];
  }
  function show(lic) {
    if (!lic) return;
    const was = over(); L = lic;
    document.body.classList.toggle("over", over());
    const now = JSON.stringify(L); if (now === drawn) return; drawn = now;
    const [t, p] = words(), free = L.state === "free" || L.state === "wait";
    el("toActivate").hidden = free; el("acRow").textContent = t;
    el("acBar").hidden = free || !(over() || soon()); el("acBarT").textContent = t; el("acBarP").textContent = p;
    draw();
    if (was && !over()) Weather.show();
  }
  /* the inverter on screen, as it is named in a message */
  const line = (d) => `${Look.lang === "en" ? "Inverter number" : "رقم الإنفرتر"}: ${d.sn}${d.name && d.name !== d.sn ? ` (${d.name})` : ""}`;
  const listed = () => [...document.querySelectorAll("#devPick option")].map((o) => ({ sn: o.value, name: o.dataset.name || o.textContent.trim() })).filter((d) => d.sn);
  const shown = () => listed().find((d) => License.clean(d.sn) === L.sn) || { sn: L.sn || "", name: "" };
  const chat = (lines) => `https://wa.me/${PHONE}?text=${encodeURIComponent(lines.join("\n"))}`;
  function request(list) {
    const en = Look.lang === "en";
    return chat([en ? "Hello, I would like an activation code for Ampere." : "مرحبا، بدي كود تفعيل لتطبيق الأمبير.", ...list.map(line)]);
  }
  function draw() {
    const [t, p] = words(), all = listed(), mine = shown();
    el("acT").textContent = t; el("acP").textContent = p; el("acSn").textContent = L.sn || "—";
    el("acAsk").href = request([mine]);
    el("acAll").hidden = all.length < 2; el("acAll").href = request(all); el("acAll").textContent = `اطلب لكل إنفرتراتي (${all.length})`;
  }
  function open() {
    const now = document.querySelector(".tab.active").id.slice(4); if (now !== "activate") from = now;
    el("acErr").hidden = true; showTab("activate"); draw();
  }
  const back = () => showTab(from);
  async function send() {
    const b = el("acGo"), er = el("acErr"); er.hidden = true; b.disabled = true;
    try {
      const j = await api("/api/activate", { text: el("acCode").value });
      el("acCode").value = ""; show(j.lic); refreshLive();
      toast(j.done.length > 1 ? `تفعّل ${j.done.length} إنفرترات` : "تفعّل البرنامج", 4000);
    } catch (e) { er.textContent = e.message === "Failed to fetch" ? "البرنامج مو شغّال عالكمبيوتر" : e.message; er.hidden = false; }
    b.disabled = false;
  }
  function copy() {
    const r = document.createRange(), s = getSelection(); r.selectNodeContents(el("acSn")); s.removeAllRanges(); s.addRange(r);
    if (document.execCommand("copy")) toast("انتسخ الرقم");  // also where the newer way is closed: a phone on http
    s.removeAllRanges();
  }
  document.querySelectorAll("[data-lock]").forEach((d) => {
    d.className = "card lock"; d.innerHTML = `<svg class="ic" aria-hidden="true"><use href="#i-lock"/></svg><div><b></b><p>خلصت المدة. بترجع بعد التفعيل.</p></div><button type="button" class="btn to-activate">فعّل البرنامج</button>`;
    d.querySelector("b").textContent = d.dataset.lock;
  });
  document.querySelectorAll(".to-activate").forEach((b) => { b.onclick = open; });
  // on a computer WhatsApp opens beside the program, not in its place
  addEventListener("click", (e) => { const a = e.target.closest?.('a[href^="https://wa.me/"]'); if (a && !IN_APP) a.target = "_blank"; }, true);
  el("acBack").onclick = back; el("acGo").onclick = send; el("acCopy").onclick = copy;
  /* asking the maker about a fault: what it is, which inverter, which version */
  function help(fault) {
    const en = Look.lang === "en", d = shown();
    return chat([en ? "Hello, I need help with my inverter." : "مرحبا، بدي مساعدة بالإنفرتر.", ...(fault ? [`${en ? "Fault" : "العطل"}: ${fault}`] : []), ...(d.sn ? [line(d)] : []), `${en ? "Ampere version" : "نسخة الأمبير"}: ${el("appVer").textContent}`]);
  }
  return { show, open, back, over, help };
})();
