/* Web bridge for the hosted PWA (iPhone Safari, any browser).
   The Android app injects window.AmpereNative natively; on the web we provide the same
   shape here so local.js (the cloud engine) runs in a normal browser.
   - get(): a plain browser fetch to the WatchPower cloud (CORS is open, so it works).
   - notifications: Web Notifications API, FOREGROUND only. iOS/browsers cannot run the
     Android-style background watch, so watch()/askBattery() are no-ops. This file ships
     ONLY in the hosted /app/ copy, never inside the APK. */
(function () {
  if (window.AmpereNative) return;               // a real native bridge wins
  var hasN = ("Notification" in window);
  var granted = function () { return hasN && Notification.permission === "granted"; };
  function show(title, text) {
    try { if (granted()) new Notification(title || "الأمبير", { body: text || "", icon: "icon-192.png" }); } catch (e) {}
  }
  window.AmpereNative = {
    // HTTP: run the request and hand the body back the way the native bridge does
    get: function (id, url) {
      fetch(url, { credentials: "omit", cache: "no-store" })
        .then(function (r) { return r.text().then(function (t) { window.AmpereNet(id, r.status, t); }); })
        .catch(function () { window.AmpereNet(id, 0, ""); });
    },
    // notifications — foreground only
    canNotify: granted,
    askNotify: function () {
      if (!hasN) { (window.AmpereAllowed || function () {})(); return; }
      Notification.requestPermission().then(function () { (window.AmpereAllowed || function () {})(); })
        .catch(function () { (window.AmpereAllowed || function () {})(); });
    },
    notify: function (tag, title, text /*, level */) { show(title, text); },
    testSoon: function () { show("الأمبير", "تجربة تنبيه"); },
    watch: function () {},                          // no background service on the web
    freeOfBatteryLimit: function () { return true; },
    askBattery: function () { (window.AmpereAllowed || function () {})(); },
    done: function () {},
  };
})();
