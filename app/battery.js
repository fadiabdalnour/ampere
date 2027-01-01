/* The battery's system, 12, 24 or 48 volts: how long it lasts is counted from it.
   Same rules as battery_system and battery_volts in sources.py. */
const Battery = {
  SYSTEMS: [12, 24, 48],
  /* the system these volts belong to: 25.6 on a label and 27.1 measured are both 24. 0: none of them */
  system: (v) => (v > 8 && v < 70 ? (v < 17 ? 12 : v < 34 ? 24 : 48) : 0),
  /* what its energy is counted with: the inverter's own rating, else what the customer chose, unless the battery measures another system */
  volts(cfg, rated, measured) {
    const own = +cfg.battery_v || 0, seen = this.system(measured);
    return +rated || (seen && this.system(own) !== seen ? seen : own);
  },
};
