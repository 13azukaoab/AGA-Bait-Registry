/**
 * กันข้อมูลผู้ขายหายตอนแก้สัญญา
 *   หน้าจอมีช่องผู้ขายช่องเดียว แต่ฐานข้อมูลมี 2 คอลัมน์ (sale_name / am_name)
 *   สัญญาที่มีทั้งสองคอลัมน์ เมื่อแก้แล้วบันทึก ต้องไม่ลบ am_name ที่หน้าจอไม่ได้แสดง
 */
import { describe, expect, it } from "vitest";

import { draftFromSaved } from "./editRow";
import { buildQuickAppointmentDraft } from "./quickAppointment";
import { buildSaveParams, keptAmNameOf, type ValidDraftValues } from "./savePayload";
import type { SavedContract } from "./types";

const BRANCHES = [{ id: "b1", name: "นครปฐม", zoneId: "z1", zoneName: "เขต 1" }];
const VALUES: ValidDraftValues = { branchId: "b1", endDate: "2027-11-19", termMonths: 12, valueTotal: 20000 };

function saved(over: Partial<SavedContract>): SavedContract {
  return {
    contractId: "c1",
    customerId: "cu1",
    contractNo: "CT26-0000001",
    customerName: "ลูกค้าสมมติ",
    customerTypeCode: "house",
    branchId: "b1",
    saleType: "new",
    status: "active",
    sellerName: "เซลสมมติ",
    sellerRole: "sale",
    keptAmName: "เอเอ็มสมมติ",
    isUrgent: false,
    renewedFrom: null,
    renewUnlinkedReason: null,
    unlinkedClosedAt: null,
    importBatch: null,
    mailReceivedDate: "",
    firstServiceDate: "",
    firstServiceTime: "",
    note: "",
    startDate: "2026-11-20",
    endDate: "2027-11-19",
    termMonths: 12,
    valueTotal: 20000,
    teamIds: [],
    createdAt: "2026-11-20T00:00:00+00:00",
    updatedAt: "2026-11-20T00:00:00+00:00",
    files: [],
    auditCount: null,
    auditCountFailed: false,
    ...over,
  };
}

const draftOf = (s: SavedContract) => draftFromSaved(s, { branches: BRANCHES });
const edit = { contractId: "c1", expectedUpdatedAt: "2026-11-20T00:00:00+00:00" };

describe("keptAmNameOf — am_name ที่หน้าจอไม่ได้แสดง", () => {
  it("มีทั้ง sale และ am → เก็บ am ไว้", () => {
    expect(keptAmNameOf("เซล", "เอเอ็ม")).toBe("เอเอ็ม");
  });
  it("มีช่องเดียวหรือว่าง → ไม่ต้องเก็บ", () => {
    expect(keptAmNameOf("เซล", null)).toBe("");
    expect(keptAmNameOf(null, "เอเอ็ม")).toBe("");
    expect(keptAmNameOf("  ", "เอเอ็ม")).toBe("");
    expect(keptAmNameOf("เซล", "  ")).toBe("");
  });
});

describe("แก้สัญญาแล้วชื่อผู้ขายทั้งสองคอลัมน์ไม่หาย", () => {
  it("แก้ช่องอื่น (ไม่แตะผู้ขาย) → ส่ง sale และ am เดิมทั้งคู่", () => {
    const d = { ...draftOf(saved({})), note: "แก้หมายเหตุ" };
    const p = buildSaveParams(d, VALUES, edit);
    expect(p.p_sale_name).toBe("เซลสมมติ");
    expect(p.p_am_name).toBe("เอเอ็มสมมติ");
  });

  it("เปลี่ยนชื่อผู้ขาย (ตำแหน่ง Sale เดิม) → เปลี่ยนเฉพาะ sale · am คงเดิม", () => {
    const d = { ...draftOf(saved({})), saleName: "เซลคนใหม่" };
    const p = buildSaveParams(d, VALUES, edit);
    expect(p.p_sale_name).toBe("เซลคนใหม่");
    expect(p.p_am_name).toBe("เอเอ็มสมมติ");
  });

  it("สลับตำแหน่งเป็น AM → ชื่อในช่องย้ายไป am · sale ว่าง (ผู้ใช้เลือกเอง)", () => {
    const d = { ...draftOf(saved({})), sellerRole: "am" as const };
    const p = buildSaveParams(d, VALUES, edit);
    expect(p.p_sale_name).toBeNull();
    expect(p.p_am_name).toBe("เซลสมมติ");
  });

  it("สัญญาที่มีแต่ AM → เหมือนเดิม", () => {
    const d = draftOf(saved({ sellerName: "เอเอ็มเดี่ยว", sellerRole: "am", keptAmName: "" }));
    const p = buildSaveParams(d, VALUES, edit);
    expect(p.p_sale_name).toBeNull();
    expect(p.p_am_name).toBe("เอเอ็มเดี่ยว");
  });

  it("สัญญาที่มีแต่ Sale → เหมือนเดิม", () => {
    const d = draftOf(saved({ keptAmName: "" }));
    const p = buildSaveParams(d, VALUES, edit);
    expect(p.p_sale_name).toBe("เซลสมมติ");
    expect(p.p_am_name).toBeNull();
  });

  it("สัญญาที่มีแต่ AM แล้วเปลี่ยนชื่อ → เปลี่ยนเฉพาะ am", () => {
    const d = { ...draftOf(saved({ sellerName: "เอเอ็มเดี่ยว", sellerRole: "am", keptAmName: "" })), saleName: "เอเอ็มคนใหม่" };
    const p = buildSaveParams(d, VALUES, edit);
    expect(p.p_sale_name).toBeNull();
    expect(p.p_am_name).toBe("เอเอ็มคนใหม่");
  });

  it("สลับตำแหน่ง AM → Sale → ชื่อย้ายไป sale · am ว่าง", () => {
    const d = {
      ...draftOf(saved({ sellerName: "เอเอ็มเดี่ยว", sellerRole: "am", keptAmName: "" })),
      sellerRole: "sale" as const,
    };
    const p = buildSaveParams(d, VALUES, edit);
    expect(p.p_sale_name).toBe("เอเอ็มเดี่ยว");
    expect(p.p_am_name).toBeNull();
  });

  it("นัดบริการด่วน → ส่ง sale และ am เดิมทั้งคู่", () => {
    const d = buildQuickAppointmentDraft(
      saved({}),
      { branches: BRANCHES },
      { date: "2026-11-25", time: "09:30", teamIds: [] },
    );
    const p = buildSaveParams(d, VALUES, edit);
    expect(p.p_sale_name).toBe("เซลสมมติ");
    expect(p.p_am_name).toBe("เอเอ็มสมมติ");
  });

  it("แถวใหม่ (ไม่ใช่โหมดแก้) ไม่เอา am ที่เก็บไว้มาส่ง", () => {
    const d = draftOf(saved({}));
    const p = buildSaveParams(d, VALUES);
    expect(p.p_am_name).toBeNull();
  });
});
