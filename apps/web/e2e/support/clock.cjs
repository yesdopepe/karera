// Loaded into the web server for the visual tests only, so dates on the page stay the same every day.
// The clock starts at KARERA_E2E_CLOCK and keeps running, because sessions and timeouts need time to pass.
const start = Date.parse(process.env.KARERA_E2E_CLOCK ?? "");
if (Number.isFinite(start) && /[\\/]next[\\/]/.test(process.argv[1] ?? "")) {
  const RealDate = Date;
  const shift = start - RealDate.now();
  globalThis.Date = class Date extends RealDate {
    constructor(...given) {
      if (given.length) super(...given);
      else super(RealDate.now() + shift);
    }
    static now() { return RealDate.now() + shift; }
    // Next.js copies only what the class itself has, not what it inherits.
    static parse(text) { return RealDate.parse(text); }
    static UTC(...parts) { return RealDate.UTC(...parts); }
  };
}
