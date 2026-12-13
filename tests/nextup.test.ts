import { describe, expect, it } from "vitest";
import { cleanAppointment, kindOf, nextUp, upsertAppointment, whatsComing } from "../shared/nextup";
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

describe("whatsComing", () => {
  it("leaves out a visit dated before this pregnancy's positive test", () => {
    const old = { id: "a0", title: "OB visit", date: "2026-11-12", time: null, place: null, kind: "first-visit", notes: null };
    const now = { id: "a1", title: "First prenatal visit", date: "2027-01-06", time: null, place: null, kind: "first-visit", notes: null };
    const items = whatsComing(preg([old, now] as Pregnancy["appointments"]), "2026-12-13");
    expect(items.some((i) => i.from === "2026-11-12")).toBe(false);
    expect(items.find((i) => i.sched === "first-visit")?.from).toBe("2027-01-06");
  });

  it("a booked first visit replaces its window; unmatched appointments still show", () => {
    const list = whatsComing(preg([
      { id: "a", date: "2026-12-28", title: "First OB visit", time: "09:30", place: "Dr. Lee" },
      { id: "b", date: "2027-01-05", title: "Dentist" },
    ]), "2026-12-11");
    expect(list.filter((i) => i.sched === "first-visit")).toHaveLength(1);
    expect(list.find((i) => i.sched === "first-visit")).toMatchObject({ kind: "booked", from: "2026-12-28", time: "09:30", place: "Dr. Lee", title: "First visit" });
    expect(list.find((i) => i.id === "b")).toMatchObject({ kind: "booked", title: "Dentist" });
    expect(list.some((i) => i.id === "call-ob")).toBe(false);
  });
  it("is in date order and marks what's past", () => {
    const list = whatsComing(preg(), "2027-03-01");
    const dates = list.map((i) => i.from);
    expect([...dates].sort()).toEqual(dates);
    expect(list.find((i) => i.id === "first-visit")!.past).toBe(true);
    expect(list.find((i) => i.id === "due")).toMatchObject({ from: "2027-08-14", past: false });
  });
});

describe("cleanAppointment", () => {
  it("keeps time, place and a known kind; drops junk", () => {
    expect(cleanAppointment({ date: "2027-01-06", title: " First visit ", time: "09:30", place: "Dr. Lee", kind: "first-visit" }, "x"))
      .toEqual({ id: "x", date: "2027-01-06", title: "First visit", notes: null, time: "09:30", place: "Dr. Lee", kind: "first-visit" });
    expect(cleanAppointment({ date: "2027-01-06", title: "X", time: "25:00", kind: "spa" }, "x")).toMatchObject({ time: null, kind: null });
    expect(cleanAppointment({ date: "soon", title: "X" }, "x")).toBeNull();
  });
});

describe("upsertAppointment", () => {
  const first = { id: "a", date: "2027-01-06", title: "First OB visit", time: "09:30", place: "Dr. Lee" };
  it("moves the existing first visit instead of adding a second", () => {
    const r = upsertAppointment([first], { date: "2027-01-13", title: "First prenatal visit" }, "new");
    expect(r.list).toHaveLength(1);
    expect(r.list[0]).toMatchObject({ id: "a", date: "2027-01-13", time: "09:30", place: "Dr. Lee", title: "First OB visit" });
    expect(r.moved?.date).toBe("2027-01-06");
  });
  it("adds anything else", () => {
    const r = upsertAppointment([first], { date: "2027-01-20", title: "Dentist" }, "new");
    expect(r.list).toHaveLength(2);
    expect(r.moved).toBeNull();
  });
});
