import { describe, expect, it } from "vitest";
import { duelNow } from "../shared/duelNow";

const info = (over: object) => ({ date: "2026-12-07", cycleDay: 30, ovulation: "2026-11-24", ovulationConfirmed: true, fertileStart: "2026-11-19", fertileEnd: "2026-11-25", nextPeriod: "2026-12-08", ...over }) as any;
const pred = (over: object) => ({ ovulation: "confirmed", ovulationDate: "2026-11-24", likely: { start: "2026-11-23", end: "2026-11-25" }, period: { start: "2026-12-08", end: "2026-12-12" }, ...over }) as any;

describe("the duel's line on today", () => {
  it("says the window has passed on day 30 after a confirmed ovulation", () => {
    const s = duelNow(info({}), pred({}));
    expect(s).toMatch(/Cycle day 30/);
    expect(s).toMatch(/confirmed on Nov 24 \(13 days past ovulation\)/);
    expect(s).toMatch(/already passed/);
    expect(s).not.toMatch(/open now|expected to open/);
    expect(s).toMatch(/next period expected around Dec 8/);
  });
  it("says the window is ahead before it opens", () => {
    const s = duelNow(info({ date: "2026-11-10", cycleDay: 4 }), pred({ ovulation: "not_yet", ovulationDate: null }));
    expect(s).toMatch(/not open yet; expected to open around Nov 18/);
  });
  it("says a test would be accurate once the period is due", () => {
    expect(duelNow(info({ date: "2026-12-09", cycleDay: 32 }), pred({}))).toMatch(/period was due Dec 8/);
  });
  it("works from the engine alone", () => {
    expect(duelNow(info({}), null)).toMatch(/already passed/);
  });
});
