import { describe, expect, it } from "vitest";
import { bookingContact, callsToMake, cleanContact, phoneDigits, prettyPhone, telHref, type CareContact } from "../shared/care";
import type { Pregnancy } from "../shared/types";

const preg = (appointments: Pregnancy["appointments"] = []): Pregnancy => ({
  positiveTestDate: "2026-12-11", lmp: "2026-11-07", dueDate: "2027-08-14", dueDateSource: "lmp",
  questions: [], appointments,
});
const c = (x: Partial<CareContact>): CareContact => ({ name: "X", role: "other", practice: null, phone: null, email: null, portalUrl: null, notes: null, ...x });

describe("cleanContact", () => {
  it("keeps the fields, drops bad email and unsafe links, needs a name", () => {
    expect(cleanContact({ name: "  Dr. Lee ", role: "ob", phone: "(415) 555-0123", email: "nope", portalUrl: "mychart.example.org" })).toMatchObject({
      name: "Dr. Lee", role: "ob", phone: "(415) 555-0123", email: null, portalUrl: "https://mychart.example.org/",
    });
    expect(cleanContact({ name: "A", portalUrl: "javascript:alert(1)" })!.portalUrl).toBeNull();
    expect(cleanContact({ name: "A", role: "boss" })!.role).toBe("other");
    expect(cleanContact({ role: "ob" })).toBeNull();
  });
});

describe("phones", () => {
  it("dials digits and shows US numbers nicely", () => {
    expect(phoneDigits("(415) 555-0123")).toBe("4155550123");
    expect(phoneDigits("+1 415 555 0123")).toBe("+14155550123");
    expect(phoneDigits("ext")).toBeNull();
    expect(telHref("415.555.0123")).toBe("tel:4155550123");
    expect(prettyPhone("14155550123")).toBe("(415) 555-0123");
    expect(prettyPhone("+44 20 7946 0000")).toBe("+44 20 7946 0000");
  });
});

describe("callsToMake", () => {
  const team = [c({ name: "Dr. Lee", role: "ob", phone: "415 555 0100" }), c({ name: "Front desk", role: "office", phone: "415 555 0123" })];

  it("lists the first visit three weeks before its window, with the front desk to call", () => {
    // The first-visit window opens Jan 2; Dec 11 is 22 days out, Dec 12 is 21.
    expect(callsToMake(preg(), team, "2026-12-11")).toHaveLength(0);
    const calls = callsToMake(preg(), team, "2026-12-12");
    expect(calls.map((x) => x.id)).toEqual(["first-visit"]);
    expect(calls[0]).toMatchObject({ title: "Book the first visit", when: "soon" });
    expect(calls[0].contact?.name).toBe("Front desk");
  });

  it("is cleared by booking, and says now once the window is open", () => {
    expect(callsToMake(preg([{ id: "a", date: "2027-01-06", title: "First visit", kind: "first-visit" }]), team, "2026-12-20")).toHaveLength(0);
    expect(callsToMake(preg(), team, "2027-01-05")[0]).toMatchObject({ id: "first-visit", when: "now" });
  });

  it("falls back to the OB, or to no one, for the number", () => {
    expect(bookingContact([team[0]])?.name).toBe("Dr. Lee");
    expect(bookingContact([c({ name: "No phone", role: "office" })])).toBeNull();
    expect(callsToMake(preg(), [], "2027-01-05")[0].contact).toBeNull();
  });
});
