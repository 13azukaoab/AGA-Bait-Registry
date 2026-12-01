/**
 * แผน + ชั้นเขียนนำเข้าผู้ขาย (client ปลอม · ไม่ต่อ DB) — ชื่อในเทสเป็นชื่อสมมติ
 */
import { describe, expect, it } from "vitest";

import {
  parseSellerSpec,
  planSellerImport,
  sellerPlanBlockers,
  splitSellerList,
  summarizeSellerPlan,
  writeSellerPlan,
  type SellerInsertRow,
  type SellerWriter,
} from "./sellerImport";
import { parseSellerList, sellerNameKey } from "./sellerList";

const r = (name: string | null, pos: string | null, branch: string | null) => [null, name, pos, branch];

const BRANCH_IDS = new Map([
  ["พัฒนาการ", "b-pat"],
  ["สาทร", "b-sat"],
  ["เชียงใหม่", "b-cm"],
]);

const FILE = parseSellerList([
  r("สมมติ ก", "Sale", "Sale Pattanakarn Branch"), // 1
  r("สมมติ ข", "AM", "AM. Satorn Branch"), // 2
  r("สมมติ ค", "Sale", "Sale Chiangmai Branch"), // 3
  r("สมมติ ค", "AM", "AM. Satorn Branch"), // 4 ชื่อซ้ำคนละสาขา
  r("สมมติ ง", "AM", "AM. Bangna Branch"), // 5 สาขาไม่รู้จัก
  r("สมมติ จ", "Manager", "AM. Unknown Branch"), // 6 ผิด 2 เรื่อง
]);

/** DB ปลอม: เก็บแถว + บังคับ unique (ชื่อ normalize + branch_id) เหมือน index จริง */
class FakeSellers implements SellerWriter {
  rows: SellerInsertRow[] = [];
  failOn: string | null = null;
  async insert(row: SellerInsertRow) {
    if (this.failOn && row.name === this.failOn) return { error: { code: "42501", message: "permission denied" } };
    const k = `${sellerNameKey(row.name)}|${row.branch_id ?? ""}`;
    if (this.rows.some((x) => `${sellerNameKey(x.name)}|${x.branch_id ?? ""}` === k)) {
      return { error: { code: "23505", message: "duplicate key" } };
    }
    this.rows.push(row);
    return { error: null };
  }
}

describe("parseSellerSpec / splitSellerList", () => {
  it("แยกชื่อ / ชื่อ@แถว", () => {
    expect(parseSellerSpec(" สมมติ  ก ")).toEqual({ name: "สมมติ ก", row: null });
    expect(parseSellerSpec("สมมติ ค@4")).toEqual({ name: "สมมติ ค", row: 4 });
  });
  it("แยก comma ตัดค่าว่าง", () => {
    expect(splitSellerList("a, b ,,c")).toEqual(["a", "b", "c"]);
    expect(splitSellerList(undefined)).toEqual([]);
  });
});

describe("planSellerImport", () => {
  it("ไม่มี flag: แถวที่ map ได้เข้าแผน · แถว map ไม่ได้ = blocked (ไม่ใส่ null เอง)", () => {
    const plan = planSellerImport({ parsed: FILE, branchIds: BRANCH_IDS, existing: [] });
    expect(plan.toInsert.map((p) => p.row)).toEqual([1, 2, 3, 4]);
    expect(plan.toInsert[0]!.insert).toEqual({ name: "สมมติ ก", position: "Sale", branch_id: "b-pat", source: "import" });
    expect(plan.blocked.map((b) => b.row)).toEqual([5, 6]);
    expect(plan.toInsert.some((p) => p.insert.branch_id === null)).toBe(false);
    expect(sellerPlanBlockers(plan)).toHaveLength(1);
  });

  it("--allow-null-branch: แถวที่ระบุลง branch_id null", () => {
    const plan = planSellerImport({
      parsed: FILE,
      branchIds: BRANCH_IDS,
      existing: [],
      allowNullBranch: ["สมมติ ง"],
      excludeSeller: ["สมมติ จ"],
    });
    expect(plan.toInsert.find((p) => p.row === 5)?.insert).toEqual({ name: "สมมติ ง", position: "AM", branch_id: null, source: "import" });
    expect(plan.excluded).toEqual([{ row: 6, name: "สมมติ จ" }]);
    expect(plan.blocked).toEqual([]);
    expect(sellerPlanBlockers(plan)).toEqual([]);
    expect(summarizeSellerPlan(plan)).toMatchObject({ toInsert: 5, toInsertNullBranch: 1, excludedRows: [6] });
  });

  it("--allow-null-branch ชื่อที่ map สาขาได้อยู่แล้ว / ไม่อยู่ในไฟล์ / ผิดเรื่องอื่นด้วย = หยุด", () => {
    const plan = planSellerImport({
      parsed: FILE,
      branchIds: BRANCH_IDS,
      existing: [],
      allowNullBranch: ["สมมติ ก", "ไม่มีในไฟล์", "สมมติ จ"],
    });
    expect(plan.flagErrors).toHaveLength(3);
    expect(plan.flagErrors[0]).toContain("map สาขาได้อยู่แล้ว");
    expect(plan.flagErrors[1]).toContain("ไม่พบ");
    expect(plan.flagErrors[2]).toContain("ผิดเรื่องอื่นด้วย");
  });

  it("--exclude-seller: ชื่อซ้ำหลายแถวต้องระบุ @แถว · ระบุแล้วตัดแถวเดียว · ไม่อยู่ในไฟล์ = หยุด", () => {
    const amb = planSellerImport({ parsed: FILE, branchIds: BRANCH_IDS, existing: [], excludeSeller: ["สมมติ ค"] });
    expect(amb.flagErrors[0]).toContain("ชื่อ@แถว");

    const one = planSellerImport({ parsed: FILE, branchIds: BRANCH_IDS, existing: [], excludeSeller: ["สมมติ ค@4"] });
    expect(one.flagErrors).toEqual([]);
    expect(one.excluded).toEqual([{ row: 4, name: "สมมติ ค" }]);
    expect(one.toInsert.map((p) => p.row)).toEqual([1, 2, 3]);

    const missing = planSellerImport({ parsed: FILE, branchIds: BRANCH_IDS, existing: [], excludeSeller: ["ไม่มี"] });
    expect(missing.flagErrors[0]).toContain("ไม่พบ");
  });

  it("ชื่อเดียวกันอยู่ทั้ง exclude และ allow-null-branch = หยุด", () => {
    const plan = planSellerImport({ parsed: FILE, branchIds: BRANCH_IDS, existing: [], excludeSeller: ["สมมติ ง"], allowNullBranch: ["สมมติ ง"] });
    expect(plan.flagErrors[0]).toContain("--exclude-seller ด้วย");
  });

  it("idempotent: มีใน DB แล้ว (เทียบชื่อ normalize + branch_id) = existing ไม่เขียน", () => {
    const plan = planSellerImport({
      parsed: FILE,
      branchIds: BRANCH_IDS,
      existing: [
        { name: " สมมติ  ก", branch_id: "b-pat" }, // ช่องว่างต่าง = คนเดิม
        { name: "สมมติ ข", branch_id: "b-cm" }, // คนละสาขา = ไม่นับ
      ],
      excludeSeller: ["สมมติ ง", "สมมติ จ"],
    });
    expect(plan.existing.map((p) => p.row)).toEqual([1]);
    expect(plan.toInsert.map((p) => p.row)).toEqual([2, 3, 4]);
  });

  it("สาขาที่ map ได้แต่ไม่มีในตาราง branches = หยุด", () => {
    const plan = planSellerImport({ parsed: FILE, branchIds: new Map([["พัฒนาการ", "b-pat"]]), existing: [], excludeSeller: ["สมมติ ง", "สมมติ จ"] });
    expect(plan.flagErrors.some((e) => e.includes("ไม่พบสาขา"))).toBe(true);
  });
});

describe("writeSellerPlan (client ปลอม)", () => {
  const opts = { branchIds: BRANCH_IDS, excludeSeller: ["สมมติ จ"], allowNullBranch: ["สมมติ ง"] };

  it("เขียนครบ · รันซ้ำ (อ่าน DB ใหม่) = 0 แถวใหม่", async () => {
    const db = new FakeSellers();
    const plan1 = planSellerImport({ parsed: FILE, existing: db.rows, ...opts });
    expect(await writeSellerPlan(db, plan1)).toEqual({ inserted: 5, conflictExisting: [] });
    expect(db.rows).toHaveLength(5);

    const plan2 = planSellerImport({ parsed: FILE, existing: db.rows, ...opts });
    expect(plan2.toInsert).toEqual([]);
    expect(plan2.existing).toHaveLength(5);
    expect(await writeSellerPlan(db, plan2)).toEqual({ inserted: 0, conflictExisting: [] });
    expect(db.rows).toHaveLength(5);
  });

  it("แผนเก่า (มีคนเพิ่มระหว่างรัน) ชน 23505 = นับเป็นมีอยู่แล้ว ไม่ล้ม", async () => {
    const db = new FakeSellers();
    const stale = planSellerImport({ parsed: FILE, existing: [], ...opts });
    await db.insert({ name: "สมมติ ข", position: "AM", branch_id: "b-sat", source: "import" });
    expect(await writeSellerPlan(db, stale)).toEqual({ inserted: 4, conflictExisting: [2] });
  });

  it("error อื่น = หยุดพร้อมบอกจำนวนที่เขียนแล้ว", async () => {
    const db = new FakeSellers();
    db.failOn = "สมมติ ค";
    const plan = planSellerImport({ parsed: FILE, existing: [], ...opts });
    await expect(writeSellerPlan(db, plan)).rejects.toThrow(/42501.*เขียนไปแล้ว 2 แถว/);
  });

  it("ยังมีแถวค้างตัดสิน / flag ผิด = ไม่เขียนเลย", async () => {
    const db = new FakeSellers();
    const plan = planSellerImport({ parsed: FILE, branchIds: BRANCH_IDS, existing: [] });
    await expect(writeSellerPlan(db, plan)).rejects.toThrow(/ยังไม่มีคำตัดสิน/);
    expect(db.rows).toEqual([]);
  });
});
