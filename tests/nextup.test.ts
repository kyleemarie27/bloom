import { describe, expect, it } from "vitest";
import { kindOf, nextUp } from "../shared/nextup";
import type { Pregnancy } from "../shared/types";

const preg = (appointments: Pregnancy["appointments"] = []): Pregnancy => ({
  positiveTestDate: "2026-12-11", lmp: "2026-11-07", dueDate: "2027-08-14", dueDateSource: "lmp",
  questions: [], appointments,
});
// LMP Nov 7: week 8 starts Jan 2, so the first-visit window is Jan 2 – Jan 22.

describe("nextUp", () => {
  it("counts down to the first-visit window when nothing is booked", () => {
    const n = nextUp(preg(), "2026-12-11")!;
    expect(n).toMatchObject({ state: "window", id: "first-visit", title: "First visit", from: "2027-01-02", days: 22 });
  });

  it("a booked first visit replaces the window, even outside it", () => {
    const n = nextUp(preg([{ id: "a", date: "2026-12-28", title: "First OB appointment", time: "09:30" }]), "2026-12-11")!;
    expect(n).toMatchObject({ state: "booked", title: "First visit", date: "2026-12-28", days: 17, time: "09:30" });
    const late = nextUp(preg([{ id: "a", date: "2027-01-27", title: "Intake", kind: "first-visit" }]), "2026-12-11")!;
    // Booked at week 11: no first-visit window any more, so the next thing is the booked date.
    expect(late).toMatchObject({ state: "booked", date: "2027-01-27" });
  });

  it("on the day it says today", () => {
    const n = nextUp(preg([{ id: "a", date: "2026-12-28", title: "Dating ultrasound" }]), "2026-12-28")!;
    expect(n.state).toBe("today");
  });

  it("an open, unbooked window shows as now", () => {
    expect(nextUp(preg(), "2027-01-05")).toMatchObject({ state: "now", id: "first-visit" });
  });

  it("after the visit it moves on to the next item", () => {
    const p = preg([{ id: "a", date: "2027-01-06", title: "First visit" }]);
    const n = nextUp(p, "2027-01-07")!;
    // Next: second trimester (week 14, Feb 13) is before the anatomy window (week 18).
    expect(n).toMatchObject({ state: "milestone", id: "t2", date: "2027-02-13" });
  });

  it("matches typed titles to schedule items", () => {
    expect(kindOf({ title: "Panorama blood draw" })).toBe("nipt");
    expect(kindOf({ title: "Nuchal scan" })).toBe("nt");
    expect(kindOf({ title: "20 week ultrasound" })).toBe("anatomy");
    expect(kindOf({ title: "Dentist" })).toBeNull();
  });
});
