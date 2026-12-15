import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { SEARCH_MAX_HITS, ilikePattern, searchAllZones } from "./zoneSearch";

/** ข้อมูลทั้งหมดเป็นของสมมติ */
const TODAY = "2026-12-15";
const row = (id: string, no: string, name: string, start: string, over: Record<string, unknown> = {}) => ({
  id,
  contract_no: no,
  start_date: start,
  end_date: null,
  term_months: 12,
  value_total: 20000,
  status: "active",
  cancelled_at: null,
  stations_initialized_at: "2026-01-01T00:00:00+00:00",
  customers: { name, branch_id: "branch-13" },
  contract_pauses: [],
  ...over,
});

type FakeRow = ReturnType<typeof row>;
type Call = { table: string; filters: [string, string, unknown][] };

/**
 * Supabase ปลอม: ค้นสัญญา (มี ilike) ตอบตาม byColumn · คำขอข้อมูลเสริม (stations / สัญญาต่ออายุ) ตอบตาม extra
 * บันทึกทุกคำขอไว้ตรวจว่าไม่มีตัวกรองสถานะในการค้น และข้อมูลเสริมยิงครั้งเดียวด้วย `in`
 */
function fakeSupabase(
  byColumn: Record<string, FakeRow[]>,
  opts: {
    error?: { message: string } | null;
    stations?: { contract_id: string }[];
    renewals?: { renewed_from_contract_id: string; contract_no: string }[];
    extraError?: boolean;
  } = {},
) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, filters: [] };
      calls.push(call);
      let column = "";
      const result = () => {
        if (column) return { data: opts.error ? null : (byColumn[column] ?? []), error: opts.error ?? null };
        if (opts.extraError) return { data: null, error: { message: "extra boom" } };
        return { data: table === "stations" ? (opts.stations ?? []) : (opts.renewals ?? []), error: null };
      };
      const q = {
        select: () => q,
        in: (c: string, v: unknown) => (call.filters.push(["in", c, v]), q),
        eq: (c: string, v: unknown) => (call.filters.push(["eq", c, v]), q),
        neq: (c: string, v: unknown) => (call.filters.push(["neq", c, v]), q),
        ilike: (c: string, p: string) => {
          column = c;
          call.filters.push(["ilike", c, p]);
          return q;
        },
        order: () => q,
        limit: () => Promise.resolve(result()),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const searches = (calls: Call[]) => calls.filter((c) => c.filters.some((f) => f[0] === "ilike"));

describe("ilikePattern", () => {
  it("ครอบด้วย % และถือช่องว่าง/ขีดเป็นอะไรก็ได้", () => {
    expect(ilikePattern("13460")).toBe("%13460%");
    expect(ilikePattern(" CT26-13460 ")).toBe("%CT26%13460%");
    expect(ilikePattern("บ้าน สมมติ")).toBe("%บ้าน%สมมติ%");
  });

  it("สั้นกว่า 2 ตัวอักษรไม่ค้น", () => {
    expect(ilikePattern("")).toBeNull();
    expect(ilikePattern(" 1 ")).toBeNull();
    expect(ilikePattern(" - . ")).toBeNull();
  });

  it("เครื่องหมายพิเศษของ ilike ถูก escape", () => {
    expect(ilikePattern("50%")).toBe("%50\\%%");
  });
});

describe("searchAllZones", () => {
  it("ค้นทั้งเลขสัญญาและชื่อ รวมผลโดยไม่ซ้ำ ไม่กรองเขต และไม่กรองสถานะ", async () => {
    const a = row("a", "CT26-0013460", "ลูกค้าสมมติ ก", "2026-03-01");
    const b = row("b", "CT26-0013461", "ลูกค้าสมมติ ข", "2026-05-01", { customers: { name: "ลูกค้าสมมติ ข", branch_id: "branch-1" } });
    const { client, calls } = fakeSupabase({ contract_no: [a], "customers.name": [a, b] });
    const r = await searchAllZones(client, "1346", "2026-12", TODAY);
    expect(r.hits.map((h) => h.contractId)).toEqual(["a", "b"]);
    expect(r.hits[0]?.branchId).toBe("branch-13");
    const s = searches(calls);
    expect(s.map((c) => c.filters.find((f) => f[0] === "ilike")?.[1]).sort()).toEqual(["contract_no", "customers.name"]);
    for (const c of s) expect(c.filters.some((f) => f[1] === "status")).toBe(false);
  });

  it("สัญญาที่ไม่อยู่ในเดือนนี้ (จบ/ปิด/ยกเลิก) เป็นผลค้นหาพร้อมสถานะ · ทำต่อได้เรียงก่อน", async () => {
    const closed = row("c", "CT24-0000001", "ลูกค้าสมมติ ปิด", "2024-01-01", { status: "closed" });
    const ended = row("e", "CT25-0000001", "ลูกค้าสมมติ จบ", "2025-12-09");
    const inTerm = row("i", "CT26-0000001", "ลูกค้าสมมติ ใน", "2026-06-01");
    const { client } = fakeSupabase({ contract_no: [closed, ended, inTerm] });
    const r = await searchAllZones(client, "CT2", "2026-12", TODAY);
    expect(r.hits.map((h) => [h.contractId, h.state.code])).toEqual([
      ["i", "in_term"],
      ["e", "ended"],
      ["c", "closed"],
    ]);
  });

  it("ข้อมูลเสริม: นับกล่อง AG + สัญญาต่ออายุ ด้วยคำขอ `in` ครั้งเดียวต่อเรื่อง (ไม่นับสัญญาต่ออายุที่ยกเลิก)", async () => {
    const ended = row("e", "CT25-0000001", "ลูกค้าสมมติ จบ", "2025-12-09");
    const other = row("o", "CT25-0000002", "ลูกค้าสมมติ จบ 2", "2025-12-09");
    const { client, calls } = fakeSupabase(
      { contract_no: [ended, other] },
      { stations: [{ contract_id: "o" }, { contract_id: "o" }], renewals: [{ renewed_from_contract_id: "e", contract_no: "CT26-0000777" }] },
    );
    const r = await searchAllZones(client, "CT25", "2026-12", TODAY);
    const e = r.hits.find((h) => h.contractId === "e")!;
    const o = r.hits.find((h) => h.contractId === "o")!;
    expect(e.state.label).toBe("จบสัญญา 08/12/2026 · ไม่มีกล่อง AG ในระบบ · ต่ออายุแล้ว (CT26-0000777)");
    expect(o.state.notes).toEqual([]);

    const st = calls.filter((c) => c.table === "stations");
    expect(st).toHaveLength(1);
    expect(st[0]!.filters).toEqual(
      expect.arrayContaining([
        ["in", "contract_id", ["e", "o"]],
        ["eq", "type", "AG"],
        ["in", "status", ["active", "eliminated", "pending_removal"]],
      ]),
    );
    const ren = calls.filter((c) => c.table === "contracts" && !c.filters.some((f) => f[0] === "ilike"));
    expect(ren).toHaveLength(1);
    expect(ren[0]!.filters).toEqual(
      expect.arrayContaining([
        ["in", "renewed_from_contract_id", ["e", "o"]],
        ["neq", "status", "cancelled"],
      ]),
    );
  });

  it("อ่านข้อมูลเสริมพลาด = ไม่รู้ (ไม่แสดงหมายเหตุ) แต่ผลค้นหายังอยู่", async () => {
    const ended = row("e", "CT25-0000001", "ลูกค้าสมมติ จบ", "2025-12-09");
    const { client } = fakeSupabase({ contract_no: [ended] }, { extraError: true });
    const r = await searchAllZones(client, "CT25", "2026-12", TODAY);
    expect(r.error).toBeNull();
    expect(r.hits[0]?.state.notes).toEqual([]);
    expect(r.hits[0]?.state.actions).toEqual(["open_last_month", "ag_follow_up"]);
  });

  it("จำกัดจำนวนผลและบอกว่ายังมีอีก · อ่านข้อมูลเสริมเฉพาะผลที่แสดง", async () => {
    const many = Array.from({ length: SEARCH_MAX_HITS + 5 }, (_, i) =>
      row(`id${i}`, `CT26-${String(i).padStart(7, "0")}`, "ลูกค้าสมมติ", "2026-06-01"),
    );
    const { client, calls } = fakeSupabase({ contract_no: many });
    const r = await searchAllZones(client, "CT26", "2026-12", TODAY);
    expect(r.hits).toHaveLength(SEARCH_MAX_HITS);
    expect(r.more).toBe(true);
    const ids = calls.find((c) => c.table === "stations")?.filters.find((f) => f[1] === "contract_id")?.[2] as string[];
    expect(ids).toHaveLength(SEARCH_MAX_HITS);
  });

  it("อ่านพลาด = คืน error ไม่ใช่ผลว่าง", async () => {
    const { client } = fakeSupabase({}, { error: { message: "boom" } });
    expect((await searchAllZones(client, "13460", "2026-12", TODAY)).error).toBe("boom");
  });

  it("คำสั้นเกินไปไม่ยิงฐานข้อมูล", async () => {
    const { client, calls } = fakeSupabase({});
    await searchAllZones(client, "1", "2026-12", TODAY);
    expect(calls).toEqual([]);
  });
});
