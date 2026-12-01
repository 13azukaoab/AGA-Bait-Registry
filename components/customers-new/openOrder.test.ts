import { describe, expect, it } from "vitest";
import { compareOpenOrder, sortByOpenOrder } from "./openOrder";

const row = (contractNo: string, createdAt: string) => ({ contractNo, createdAt });

describe("sortByOpenOrder — ลำดับที่เปิดงาน", () => {
  it("เรียงตามเวลาสร้าง เก่า → ใหม่ (ไม่ใช่ตามเลขที่สัญญา)", () => {
    const rows = [
      row("CT26-0001", "2026-12-01T09:00:00+07:00"),
      row("CT26-0500", "2026-11-30T08:00:00+07:00"),
      row("CT26-0100", "2026-12-01T08:30:00+07:00"),
    ];
    expect(sortByOpenOrder(rows).map((r) => r.contractNo)).toEqual(["CT26-0500", "CT26-0100", "CT26-0001"]);
  });

  it("แถวที่เพิ่งบันทึก (สร้างล่าสุด) อยู่ล่างสุด", () => {
    const rows = [row("CT26-9999", "2026-12-01T10:00:00Z"), row("CT26-0002", "2026-11-01T00:00:00Z")];
    expect(sortByOpenOrder(rows).at(-1)?.contractNo).toBe("CT26-9999");
  });

  it("นำเข้าชุดเดียวกัน (created_at เท่ากัน) → เรียงด้วยเลขที่สัญญาแบบตัวเลข", () => {
    const t = "2026-11-27T03:00:00.123456+00:00";
    const rows = [row("CT26-10", t), row("CT26-9", t), row("CT26-100", t)];
    expect(sortByOpenOrder(rows).map((r) => r.contractNo)).toEqual(["CT26-9", "CT26-10", "CT26-100"]);
  });

  it("เวลาเดียวกันต่างรูปแบบ timezone ถือว่าเท่ากัน", () => {
    expect(
      compareOpenOrder(row("A", "2026-12-01T07:00:00+07:00"), row("A", "2026-12-01T00:00:00Z")),
    ).toBe(0);
  });

  it("เวลาอ่านไม่ออกไปอยู่บนสุด ไม่ทำให้พัง", () => {
    const rows = [row("CT26-0002", "2026-12-01T00:00:00Z"), row("CT26-0001", "")];
    expect(sortByOpenOrder(rows).map((r) => r.contractNo)).toEqual(["CT26-0001", "CT26-0002"]);
  });

  it("ไม่แก้ array เดิม", () => {
    const rows = [row("B", "2026-12-02T00:00:00Z"), row("A", "2026-12-01T00:00:00Z")];
    sortByOpenOrder(rows);
    expect(rows[0]?.contractNo).toBe("B");
  });
});
