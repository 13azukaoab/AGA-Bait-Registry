/**
 * เทสนัดบริการด่วน (ชิป "รอนัด") — payload ต้องเปลี่ยนแค่ วัน/เวลา/ทีม · กฎล็อกเท่าปุ่ม "แก้"
 */
import { describe, expect, it } from "vitest";

import type { BranchOption } from "./branchMatch";
import { checkDraft } from "./draftRow";
import { draftFromSaved } from "./editRow";
import {
  ANOTHER_ROW_EDITING_REASON,
  QUICK_APPOINTMENT_DATE_ERROR,
  buildQuickAppointmentDraft,
  otherRowEditBlockReason,
  quickAppointmentBlockReason,
  validateQuickAppointment,
} from "./quickAppointment";
import { buildSaveParams } from "./savePayload";
import type { SavedContract } from "./types";

const EXPECTED = "2026-11-12T10:00:00.123456+00:00";
const branches: BranchOption[] = [{ id: "b1", name: "นครปฐม", zoneId: "z1", zoneName: "เขต 1" }];
const master = { branches };

function pending(over: Partial<SavedContract> = {}): SavedContract {
  return {
    contractId: "c1",
    customerId: "u1",
    contractNo: "CT26-0000001",
    customerName: "บจก. ตัวอย่าง",
    customerTypeCode: "B",
    branchId: "b1",
    saleType: "new",
    status: "active",
    sellerName: "พนักงานขาย",
    sellerRole: "sale",
    keptAmName: "",
    isUrgent: true,
    renewedFrom: null,
    renewUnlinkedReason: null,
    mailReceivedDate: "2026-10-01",
    firstServiceDate: "",
    firstServiceTime: "",
    note: "หมายเหตุ",
    startDate: "2026-10-01",
    endDate: "2027-09-30",
    termMonths: 12,
    valueTotal: 99510,
    teamIds: ["t2"],
    files: [],
    auditCount: 1,
    createdAt: "2026-11-01T00:00:00+00:00",
    updatedAt: EXPECTED,
    auditCountFailed: false,
    ...over,
  };
}

describe("buildQuickAppointmentDraft", () => {
  it("เปลี่ยนแค่ วันที่/เวลา/ทีม — ช่องอื่นเท่าเดิมทุกตัว", () => {
    const s = pending();
    const base = draftFromSaved(s, master);
    const d = buildQuickAppointmentDraft(s, master, { date: "2026-12-05", time: "09:30", teamIds: ["t1", "t3"] });
    expect(d).toEqual({
      ...base,
      firstServiceDate: "2026-12-05",
      firstServiceTime: "09:30",
      teamIds: ["t1", "t3"],
    });
  });
  it("วันสิ้นสุดที่ตั้งเอง (ต่างจากสูตร) คงเดิม", () => {
    const s = pending({ endDate: "2027-08-15" });
    const d = buildQuickAppointmentDraft(s, master, { date: "2026-12-05", time: "", teamIds: [] });
    expect(d.endDate).toBe("2027-08-15");
    expect(d.endTouched).toBe(true);
  });
  it("ไม่ระบุเวลา = เวลาว่าง · ไม่มีวันที่ = เวลาถูกล้างเสมอ", () => {
    const s = pending();
    expect(buildQuickAppointmentDraft(s, master, { date: "2026-12-05", time: "", teamIds: [] }).firstServiceTime).toBe("");
    expect(buildQuickAppointmentDraft(s, master, { date: "", time: "10:00", teamIds: [] }).firstServiceTime).toBe("");
  });
  it("ไม่แชร์อาร์เรย์ทีมกับ input", () => {
    const teams = ["t1"];
    const d = buildQuickAppointmentDraft(pending(), master, { date: "2026-12-05", time: "", teamIds: teams });
    d.teamIds.push("t9");
    expect(teams).toEqual(["t1"]);
  });
  it("ผ่าน checkDraft โหมดแก้ และ RPC params ต่างจากเดิมแค่ 3 ช่อง · ไม่ส่งข้อมูลติดต่อ", () => {
    const s = pending();
    const opts = { contractId: s.contractId, expectedUpdatedAt: s.updatedAt, renewedFromContractId: null };
    const run = (d: ReturnType<typeof draftFromSaved>) => {
      const c = checkDraft(d, branches, undefined, { isEdit: true });
      expect(c.branch).not.toBeNull();
      return buildSaveParams(
        d,
        { branchId: c.branch!.id, termMonths: c.termMonths!, valueTotal: c.valueTotal!, endDate: c.endDate },
        opts,
      );
    };
    const before = run(draftFromSaved(s, master));
    const after = run(buildQuickAppointmentDraft(s, master, { date: "2026-12-05", time: "13:00", teamIds: ["t1"] }));
    expect(after.p_contract_id).toBe("c1");
    expect(after.p_expected_updated_at).toBe(EXPECTED);
    expect(after).not.toHaveProperty("p_address");
    expect(after).not.toHaveProperty("p_contact_name");
    expect(after).not.toHaveProperty("p_phones");
    const changed = Object.keys(after).filter(
      (k) => JSON.stringify(after[k as keyof typeof after]) !== JSON.stringify(before[k as keyof typeof before]),
    );
    expect(changed.sort()).toEqual(["p_first_service_date", "p_first_service_time", "p_team_ids"]);
  });
});

describe("validateQuickAppointment", () => {
  it("วันที่ว่างหรือผิดรูปแบบ → กรุณาเลือกวันที่บริการ", () => {
    expect(validateQuickAppointment({ date: "", dateInvalid: false })).toBe(QUICK_APPOINTMENT_DATE_ERROR);
    expect(validateQuickAppointment({ date: "2026-12-05", dateInvalid: true })).toBe(QUICK_APPOINTMENT_DATE_ERROR);
    expect(validateQuickAppointment({ date: "", dateInvalid: true })).toBe("กรุณาเลือกวันที่บริการ");
  });
  it("วันที่ถูกต้อง → ผ่าน", () => {
    expect(validateQuickAppointment({ date: "2026-12-05", dateInvalid: false })).toBeNull();
  });
});

describe("quickAppointmentBlockReason — กฎล็อกเท่าปุ่ม แก้", () => {
  const ok = { status: "active", role: "admin", anotherRowEditing: false } as const;
  it("สัญญาปกติ ไม่มีแถวอื่นกำลังแก้ → กดได้", () => {
    expect(quickAppointmentBlockReason(ok)).toBeNull();
  });
  it("closed/cancelled: ไม่ใช่ host กดไม่ได้ · host กดได้", () => {
    expect(quickAppointmentBlockReason({ ...ok, status: "closed" })).toContain("สัญญาปิดแล้ว");
    expect(quickAppointmentBlockReason({ ...ok, status: "cancelled" })).toContain("ยกเลิก");
    expect(quickAppointmentBlockReason({ ...ok, status: "closed", role: "host" })).toBeNull();
  });
  it("มีแถวอื่นกำลังแก้ → ปิด พร้อมข้อความให้บันทึกหรือยกเลิกก่อน", () => {
    expect(quickAppointmentBlockReason({ ...ok, anotherRowEditing: true })).toBe(
      "บันทึกหรือยกเลิกแถวที่กำลังแก้ก่อน",
    );
    expect(otherRowEditBlockReason(true)).toBe(ANOTHER_ROW_EDITING_REASON);
    expect(otherRowEditBlockReason(false)).toBeNull();
  });
  it("เหตุผลล็อกของสัญญา มาก่อนเหตุผลแถวอื่นกำลังแก้", () => {
    expect(quickAppointmentBlockReason({ ...ok, status: "closed", anotherRowEditing: true })).toContain("สัญญาปิดแล้ว");
  });
});
