import { describe, expect, it } from "vitest";

import { mergeCustomerMatches, nameAt } from "./nameHistory";

const ch = (oldName: string, changedAt: string) => ({ oldName, changedAt });

describe("nameAt — ชื่อตอนเปิดสัญญา", () => {
  const changes = [ch("ชื่อ ก", "2026-10-01T00:00:00Z"), ch("ชื่อ ข", "2026-12-01T00:00:00Z")];
  it("เปิดก่อนเปลี่ยนครั้งแรก = ชื่อเดิมสุด · ระหว่างทาง = ชื่อช่วงนั้น · หลังเปลี่ยนครั้งสุดท้าย = ชื่อปัจจุบัน", () => {
    expect(nameAt("ชื่อ ค", changes, "2026-09-01T00:00:00Z")).toBe("ชื่อ ก");
    expect(nameAt("ชื่อ ค", changes, "2026-11-01T00:00:00Z")).toBe("ชื่อ ข");
    expect(nameAt("ชื่อ ค", changes, "2026-12-05T00:00:00Z")).toBe("ชื่อ ค");
  });
  it("ไม่มีประวัติ = ชื่อปัจจุบัน · ลำดับในอาเรย์ไม่สำคัญ", () => {
    expect(nameAt("ชื่อ ค", [], "2026-01-01T00:00:00Z")).toBe("ชื่อ ค");
    expect(nameAt("ชื่อ ค", [...changes].reverse(), "2026-09-01T00:00:00Z")).toBe("ชื่อ ก");
  });
});

describe("mergeCustomerMatches", () => {
  it("ชื่อปัจจุบันมาก่อน · ไม่ซ้ำ · former เฉพาะรายที่เจอจากชื่อเดิมอย่างเดียว", () => {
    const m = mergeCustomerMatches(["a", "b"], [
      { customerId: "b", oldName: "ชื่อเก่า ข" },
      { customerId: "c", oldName: "ชื่อเก่า ค" },
    ]);
    expect(m.ids).toEqual(["a", "b", "c"]);
    expect([...m.former]).toEqual([["c", "ชื่อเก่า ค"]]);
  });
});
