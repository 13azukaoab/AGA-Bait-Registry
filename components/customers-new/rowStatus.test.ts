/**
 * ชิปสถานะของแถว: คำเตือน (เช่น ระยะ 181 วัน) ต้องไม่บังชิป "รอนัดบริการ"
 * (เจ้าของเจอ 2 ธ.ค. 2026: แถวที่มีคำเตือนไม่เห็นปุ่มนัด แอดมินอาจลืมนัด)
 */
import { describe, expect, it } from "vitest";

import { draftStatusChips, savedStatusChips } from "./rowStatus";

const base = { status: "active" as const, missing: false, warn: null as string | null, pendingService: false };

describe("savedStatusChips", () => {
  it("ปิด/ยกเลิก/ขาดผู้ขาย ยังมาก่อนและแสดงชิปเดียวเหมือนเดิม", () => {
    expect(savedStatusChips({ ...base, status: "closed", warn: "ระยะ 181 วัน", pendingService: true })).toEqual(["closed"]);
    expect(savedStatusChips({ ...base, status: "cancelled", pendingService: true })).toEqual(["cancelled"]);
    expect(savedStatusChips({ ...base, missing: true, warn: "x", pendingService: true })).toEqual(["missing"]);
  });
  it("มีคำเตือน + ยังไม่นัด → แสดงทั้งสองชิป", () => {
    expect(savedStatusChips({ ...base, warn: "ระยะ 181 วัน", pendingService: true })).toEqual(["warn", "pending"]);
  });
  it("มีเฉพาะคำเตือน / เฉพาะรอนัด / ไม่มีอะไร", () => {
    expect(savedStatusChips({ ...base, warn: "ระยะ 181 วัน" })).toEqual(["warn"]);
    expect(savedStatusChips({ ...base, pendingService: true })).toEqual(["pending"]);
    expect(savedStatusChips(base)).toEqual(["ok"]);
  });
});

describe("draftStatusChips", () => {
  it("ข้อมูลไม่ครบมาก่อน", () => {
    expect(draftStatusChips({ hasErrors: true, warn: "x", pendingService: true })).toEqual(["missing"]);
  });
  it("มีคำเตือน + ยังไม่นัด → ทั้งสองชิป", () => {
    expect(draftStatusChips({ hasErrors: false, warn: "ระยะ 181 วัน", pendingService: true })).toEqual(["warn", "pending"]);
  });
  it("เฉพาะคำเตือน / เฉพาะรอนัด / ครบ", () => {
    expect(draftStatusChips({ hasErrors: false, warn: "x", pendingService: false })).toEqual(["warn"]);
    expect(draftStatusChips({ hasErrors: false, warn: null, pendingService: true })).toEqual(["pending"]);
    expect(draftStatusChips({ hasErrors: false, warn: null, pendingService: false })).toEqual(["ok"]);
  });
});
