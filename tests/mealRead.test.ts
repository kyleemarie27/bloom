import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** "Dictation, photo and combo logging each produce a reviewable meal; nothing saves without a tap." */
let role: "me" | "partner" = "me";
const queries: string[] = [];
vi.mock("../api/_lib/db", () => ({
  HttpError: class extends Error { constructor(public status: number, m: string) { super(m); } },
  getPool: () => ({}),
  q: async (text: string) => {
    queries.push(text);
    if (text.includes("UPDATE sessions")) return { rows: [{ id_hash: "h", role }] };
    return { rows: [] };
  },
}));

function call(handler: (req: any, res: any) => unknown, body: unknown) {
  const req = { method: "POST", query: {}, body, url: "/api/import-extract", headers: { cookie: "bloom_session=abcdefghijklmnopqrstuvwxyz" } };
  const out: { status: number; body: any } = { status: 0, body: null };
  const res: any = { headersSent: false, setHeader() {}, status(c: number) { out.status = c; return res; }, json(b: unknown) { out.body = b; res.headersSent = true; return res; } };
  return Promise.resolve(handler(req, res)).then(() => out);
}

beforeAll(() => { process.env.BLOOM_FAKE_AI = "1"; });
afterAll(() => { delete process.env.BLOOM_FAKE_AI; });

describe("reading a meal", () => {
  it("returns reviewable items from dictation and from a photo, and writes nothing", async () => {
    const { default: extract } = await import("../api/import-extract");
    role = "me";
    const said = await call(extract, { source: "meal", fileName: "dictation", text: "two eggs, sourdough toast with butter, half an avocado" });
    expect(said.status).toBe(200);
    expect(said.body.items.map((i: any) => i.name)).toEqual(["Egg", "Sourdough toast", "Butter", "Avocado"]);
    // The unsure item carries its one question.
    expect(said.body.items.find((i: any) => i.name === "Butter")).toMatchObject({ confidence: 0.5, question: expect.stringMatching(/butter/) });
    const snapped = await call(extract, { source: "meal", fileName: "plate.jpg", mediaType: "image/jpeg", data: "aGVsbG8=" });
    expect(snapped.status).toBe(200);
    expect(snapped.body.items.length).toBeGreaterThan(0);
    expect(queries.some((x) => /INSERT|UPDATE (?!sessions)|DELETE/.test(x))).toBe(false);
  });

  it("holds Claude's numbers to sane ranges", async () => {
    const { mealFromAi } = await import("../api/import-extract");
    const out = mealFromAi({ slot: "brunch", warnings: [], items: [{ name: "Mystery", kcal: 99999, proteinG: -5, confidence: 3 }, { kcal: 10 }] });
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toMatchObject({ kcal: 3000, proteinG: 0, confidence: 1 });
    expect(out.slot).toBeNull();
  });

  it("is the main account's only", async () => {
    const { default: extract } = await import("../api/import-extract");
    role = "partner";
    expect((await call(extract, { source: "meal", text: "toast" })).status).toBe(403);
  });
});
