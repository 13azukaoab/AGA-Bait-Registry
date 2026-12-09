import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { SEARCH_MAX_HITS, ilikePattern, searchAllZones } from "./zoneSearch";

/** ข้อมูลทั้งหมดเป็นของสมมติ */
const row = (id: string, no: string, name: string, start: string, term = 12, branch = "branch-13") => ({
  id,
  contract_no: no,
  start_date: start,
  term_months: term,
  customers: { name, branch_id: branch },
});

type FakeRow = ReturnType<typeof row>;

function fakeSupabase(byColumn: Record<string, FakeRow[]>, error: { message: string } | null = null) {
  const calls: { column: string; pattern: string }[] = [];
  const client = {
    from() {
      let column = "";
      const q = {
        select: () => q,
        in: () => q,
        ilike: (c: string, p: string) => {
          column = c;
          calls.push({ column: c, pattern: p });
          return q;
        },
        order: () => q,
        limit: () => Promise.resolve({ data: error ? null : (byColumn[column] ?? []), error }),
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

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
  it("ค้นทั้งเลขสัญญาและชื่อ รวมผลโดยไม่ซ้ำ และไม่กรองเขต", async () => {
    const a = row("a", "CT26-0013460", "ลูกค้าสมมติ ก", "2026-03-01");
    const b = row("b", "CT26-0013461", "ลูกค้าสมมติ ข", "2026-05-01", 12, "branch-1");
    const { client, calls } = fakeSupabase({ contract_no: [a], "customers.name": [a, b] });
    const r = await searchAllZones(client, "1346", "2026-12");
    expect(r.hits.map((h) => h.contractId)).toEqual(["a", "b"]);
    expect(r.hits[0]?.branchId).toBe("branch-13");
    expect(calls.map((c) => c.column).sort()).toEqual(["contract_no", "customers.name"]);
  });

  it("สัญญาที่ไม่อยู่ในช่วงบริการของเดือนนับเป็น outOfMonth", async () => {
    const old = row("o", "CT25-0000001", "ลูกค้าสมมติ เก่า", "2025-01-01");
    const { client } = fakeSupabase({ contract_no: [old] });
    const r = await searchAllZones(client, "CT25", "2026-12");
    expect(r.hits).toEqual([]);
    expect(r.outOfMonth).toBe(1);
  });

  it("จำกัดจำนวนผลและบอกว่ายังมีอีก", async () => {
    const many = Array.from({ length: SEARCH_MAX_HITS + 5 }, (_, i) =>
      row(`id${i}`, `CT26-${String(i).padStart(7, "0")}`, "ลูกค้าสมมติ", "2026-06-01"),
    );
    const { client } = fakeSupabase({ contract_no: many });
    const r = await searchAllZones(client, "CT26", "2026-12");
    expect(r.hits).toHaveLength(SEARCH_MAX_HITS);
    expect(r.more).toBe(true);
  });

  it("อ่านพลาด = คืน error ไม่ใช่ผลว่าง", async () => {
    const { client } = fakeSupabase({}, { message: "boom" });
    expect((await searchAllZones(client, "13460", "2026-12")).error).toBe("boom");
  });

  it("คำสั้นเกินไปไม่ยิงฐานข้อมูล", async () => {
    const { client, calls } = fakeSupabase({});
    await searchAllZones(client, "1", "2026-12");
    expect(calls).toEqual([]);
  });
});
