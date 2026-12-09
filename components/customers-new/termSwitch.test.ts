import { describe, expect, it } from "vitest";

import { applyDraftPatch, termFromValues, termSwitchEndNotice, termSwitchPatch } from "./draftRow";
import { draftFromSaved } from "./editRow";
import type { SavedContract } from "./types";

const saved = (over: Partial<SavedContract>) =>
  ({
    contractId: "c1", contractNo: "CT26-0028450", customerId: "u1", customerName: "ธิงค์ เอ็ม", branchId: "b1",
    saleType: "new", sellerRole: "sale", sellerName: "ส", keptAmName: null, isUrgent: false, renewedFrom: null,
    renewUnlinkedReason: null, mailReceivedDate: "", firstServiceDate: "", firstServiceTime: "", note: "",
    customerTypeCode: "A", teamIds: [], startDate: "2026-10-12", endDate: "2029-10-11", termMonths: 36, valueTotal: 65380.3,
    ...over,
  }) as unknown as SavedContract;
const master = { branches: [{ id: "b1", name: "สุขุมวิท" }] } as never;

describe("ปุ่มสลับระยะสัญญา", () => {
  it("3 ปี → 1 ปี: ล้างช่อง 3 ปี แล้วใส่ช่อง 1 ปี = 12 เดือน วันสิ้นสุดคำนวณใหม่", () => {
    let d = draftFromSaved(saved({}), master);
    expect(termFromValues(d.value1y, d.value3y, d.customTermMonths)).toBe(36);
    d = applyDraftPatch(d, termSwitchPatch("short"));
    expect(d.value3y).toBe("");
    expect(termFromValues(d.value1y, d.value3y, d.customTermMonths)).toBeNull();
    d = applyDraftPatch(d, { value1y: "30,000.00" });
    expect(termFromValues(d.value1y, d.value3y, d.customTermMonths)).toBe(12);
    expect(d.endDate).toBe("2027-10-11");
  });

  it("3 ปี → Custom 6 เดือนได้ทันทีหลังสลับ", () => {
    let d = applyDraftPatch(draftFromSaved(saved({}), master), termSwitchPatch("short"));
    d = applyDraftPatch(d, { value1y: "20000", customTermMonths: 6 });
    expect(termFromValues(d.value1y, d.value3y, d.customTermMonths)).toBe(6);
    expect(d.endDate).toBe("2027-04-11");
  });

  it("1 ปี / Custom → 3 ปี: ล้างช่อง 1 ปีและเลิก Custom", () => {
    let d = draftFromSaved(saved({ termMonths: 6, endDate: "2027-04-11" }), master);
    expect(d.customTermMonths).toBe(6);
    d = applyDraftPatch(d, termSwitchPatch("long"));
    expect(d.value1y).toBe("");
    expect(d.customTermMonths).toBeNull();
    d = applyDraftPatch(d, { value3y: "90,000.00" });
    expect(termFromValues(d.value1y, d.value3y, d.customTermMonths)).toBe(36);
    expect(d.endDate).toBe("2029-10-11");
  });

  it("วันสิ้นสุดที่ตั้งเอง (endTouched) ไม่ถูกคำนวณใหม่ → มีข้อความเตือนให้แก้เอง", () => {
    const d = draftFromSaved(saved({ endDate: "2029-12-31" }), master);
    expect(d.endTouched).toBe(true);
    expect(applyDraftPatch(d, termSwitchPatch("short")).endDate).toBe("2029-12-31");
    expect(termSwitchEndNotice(d)).toContain("ตรวจ/แก้วันสิ้นสุดเอง");
    expect(termSwitchEndNotice(draftFromSaved(saved({}), master))).toBeNull();
  });
});
