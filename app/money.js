/* What electricity costs, and what the panels saved. Same rule as bill() in app.py.
   Home: the first 300 kWh of a two-month bill are cheap and the rest is not. Shop: one price for every kWh.
   A shorter time gets its share of the 300, so a day, a month and a full bill are all counted alike. */
const Money = (() => {
  const CYCLE_DAYS = 60;
  const DEFAULTS = { home: { price_low: 600, tier_kwh: 300, price_per_kwh: 1400, currency: "ل.س" }, shop: { price_per_kwh: 1700, currency: "ل.س" } };
  const on = (c) => +c.price_per_kwh > 0;
  function cost(c, kwh, days) {
    const p = +c.price_per_kwh || 0;
    if (c.user_type !== "home") return kwh * p;
    const low = Math.min(kwh, (+c.tier_kwh || 0) * days / CYCLE_DAYS);
    return low * (+c.price_low || 0) + (kwh - low) * p;
  }
  const saved = (c, load, grid, days) => Math.max(0, cost(c, load, days) - cost(c, Math.min(load, grid), days));
  return { DEFAULTS, on, cost, saved };
})();
