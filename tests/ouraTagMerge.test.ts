import { describe, expect, it, vi } from "vitest";

/** A tag she adds in Oura and the same label she tapped in Bloom that day are one label. */
const rows: any[] = [{ id: 1, date: "2026-12-05", at: null, name: "Alcohol", amount: 2, source: "manual", externalId: null }];
vi.mock("../api/_lib/db", () => ({
  HttpError: class extends Error {},
  q: async (text: string, p: any[] = []) => {
    if (text.startsWith("SELECT") && text.includes("oura") === false && p[0]?.startsWith?.("oura:tag:")) {
      return { rows: rows.filter((r) => r.externalId === p[0] || (r.date === p[1] && r.name === p[2])) };
    }
    if (text.startsWith("UPDATE")) {
      const r = rows.find((x) => x.id === p[2]);
      r.externalId ??= p[0];
      r.at ??= p[1];
      return { rows: [r] };
    }
    if (text.startsWith("INSERT")) {
      const r = { id: rows.length + 1, date: p[0], at: p[1], name: p[2], amount: p[3], source: p[4], externalId: p[5] };
      rows.push(r);
      return { rows: [r] };
    }
    return { rows: [] };
  },
}));

describe("Oura tags join her own labels", () => {
  it("merges into the label she logged that day, keeps her amount, and stays one on resync", async () => {
    const { saveTag } = await import("../api/_lib/tags");
    const oura = { date: "2026-12-05", at: "2026-12-06T03:30:00.000Z", name: "Alcohol", amount: null, source: "oura", externalId: "oura:tag:t1" };
    expect((await saveTag(oura)).merged).toBe(true);
    expect((await saveTag(oura)).merged).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: 2, externalId: "oura:tag:t1", at: "2026-12-06T03:30:00.000Z" });
    await saveTag({ ...oura, name: "Sauna", externalId: "oura:tag:t2" });
    expect(rows.map((r) => r.name)).toEqual(["Alcohol", "Sauna"]);
  });
});
