/* Activation codes. A code belongs to one inverter and is signed with the owner's private key, which is never in this program;
   here is only the public half, which can check a code but not make one. Same rules as license.py.
   A code is 111 letters and digits: version (1 byte), last day (2, days since 1970, 0 = for ever), hint of the inverter (2), signature (64). */
const License = (() => {
  const PUB = "04054002c9197b2344a6654a325318078ee30d4f4e8b366fa54f2ee5357508dc9112889884c05f31abe8b7c149c41df169715a44593de7e80bece63cdbf11347e2";
  const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ", SIZE = 69, LEN = 111, FREE = 90, SOON = 7;
  const today = () => Math.floor(Date.now() / 864e5);
  const clean = (sn) => String(sn ?? "").trim().toUpperCase();
  const utf8 = (s) => new TextEncoder().encode(s);
  const hex = (s) => new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16)));
  const iso = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
  const message = (sn, end) => utf8(`ampere|1|${end}|${clean(sn)}`);
  const hint = async (sn) => new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(clean(sn)))).slice(0, 2);

  function pack(bytes) {
    let bits = 0, n = 0, out = "";
    for (const b of bytes) { bits = (bits << 8) | b; n += 8; while (n >= 5) { n -= 5; out += ABC[(bits >> n) & 31]; } bits &= 31; }
    return n ? out + ABC[(bits << (5 - n)) & 31] : out;
  }
  function unpack(code) {
    const out = []; let bits = 0, n = 0;
    for (const c of code) { bits = (bits << 5) | ABC.indexOf(c); n += 5; if (n >= 8) { n -= 8; out.push((bits >> n) & 255); } bits &= 255; }
    return new Uint8Array(out);
  }
  /* every whole code in a text, so that the message it came in can be pasted as it is */
  const find = (text) => [...new Set(String(text ?? "").toUpperCase().split(/[^0-9A-Z]+/).filter((w) => w.length === LEN && [...w].every((c) => ABC.includes(c))))];

  let key = null;
  /* the last day of this code for this inverter, 0 = for ever; "other" = of another inverter, "bad" = not a true code */
  async function read(code, sn) {
    const b = unpack(code), h = await hint(sn), end = b[1] * 256 + b[2];
    if (b.length !== SIZE || b[0] !== 1) return "bad";
    if (b[3] !== h[0] || b[4] !== h[1]) return "other";
    key ||= crypto.subtle.importKey("raw", hex(PUB), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, await key, b.slice(5), message(sn, end))) ? end : "bad";
  }
  /* start: day the free period began. end: what read() gave, or null without a code */
  function status(start, end, day = today()) {
    if (end === 0) return { state: "on", left: null, until: "", code: true };
    if (end != null && end >= day) return { state: "on", left: end - day + 1, until: iso(end), code: true };
    const left = Math.min(FREE, start + FREE - day);
    return left > 0 ? { state: "trial", left, until: iso(day + left - 1), code: end != null } : { state: "over", left: 0, until: "", code: end != null };
  }
  /* the longer of two codes for the same inverter */
  const better = (a, b) => a === 0 || (b !== 0 && a > b);
  return { SOON, today, clean, message, hint, pack, find, read, status, better, iso };
})();
