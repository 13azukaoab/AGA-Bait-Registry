import { describe, expect, it } from "vitest";

import { NO_PDF_EXPLAIN, sitePlanGate } from "./fileDialogHints";

const base = { hasPdf: true, reason: "แก้ตอนติดตั้ง", locked: false, busy: false };

describe("sitePlanGate", () => {
  it("ไม่มี PDF → ปิด + บอกให้แนบ PDF ก่อน", () => {
    const g = sitePlanGate({ ...base, hasPdf: false });
    expect(g.disabled).toBe(true);
    expect(g.label).toContain("แนบ PDF สัญญาก่อน");
  });
  it("มี PDF แต่ยังไม่กรอกเหตุผล (หรือมีแต่ช่องว่าง) → ปิด + บอกให้กรอกเหตุผล", () => {
    for (const reason of ["", "   "]) {
      const g = sitePlanGate({ ...base, reason });
      expect(g).toEqual({ disabled: true, label: expect.stringContaining("กรอกเหตุผลก่อน") });
    }
  });
  it("ครบเงื่อนไข → เปิด · กำลังทำงานหรือล็อก → ปิด", () => {
    expect(sitePlanGate(base)).toEqual({ disabled: false, label: expect.stringContaining("เลือกไฟล์ Site plan") });
    expect(sitePlanGate({ ...base, busy: true }).disabled).toBe(true);
    expect(sitePlanGate({ ...base, locked: true }).disabled).toBe(true);
  });
  it("คำอธิบายแยกไฟล์แรก (สัญญา+Site plan) กับไฟล์ถัดไป (อัปเดต)", () => {
    expect(NO_PDF_EXPLAIN).toContain("สัญญา + Site plan");
    expect(NO_PDF_EXPLAIN).toContain("อัปเดต Site plan");
  });
});
