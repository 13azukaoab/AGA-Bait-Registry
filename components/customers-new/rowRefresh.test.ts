/**
 * กัน "นัดด่วนทับการแก้ที่เพิ่งบันทึก"
 *   updatedAt (ใช้เช็ก AG008) ต้องเดินทางไปพร้อมค่าทั้งแถวเสมอ ห้ามเปลี่ยนแค่เวลาแล้วค่าอื่นยังเก่า
 */
import { describe, expect, it, vi } from "vitest";

import { buildQuickAppointmentDraft } from "./quickAppointment";
import { mergeReloadedRows, reloadSavedRow } from "./rowRefresh";
import { buildSaveParams, type ValidDraftValues } from "./savePayload";
import type { SavedContract } from "./types";

const OLD = "2026-11-20T00:00:00.000000+00:00";
const NEW = "2026-11-21T00:00:00.000000+00:00";
const BRANCHES = [{ id: "b1", name: "นครปฐม", zoneId: "z1", zoneName: "เขต 1" }];
const VALUES: ValidDraftValues = { branchId: "b1", endDate: "2027-11-19", termMonths: 12, valueTotal: 20000 };

const row = (over: Partial<SavedContract>): SavedContract => ({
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
  keptAmName: "",
  isUrgent: false,
  renewedFrom: null,
  renewUnlinkedReason: null,
  unlinkedClosedAt: null,
  importBatch: null,
  mailReceivedDate: "",
  firstServiceDate: "",
  firstServiceTime: "",
  note: "หมายเหตุเก่า",
  startDate: "2026-11-20",
  endDate: "2027-11-19",
  termMonths: 12,
  valueTotal: 20000,
  teamIds: [],
  createdAt: OLD,
  updatedAt: OLD,
  files: [],
  auditCount: null,
  auditCountFailed: false,
  ...over,
});

function quickParams(s: SavedContract) {
  const d = buildQuickAppointmentDraft(s, { branches: BRANCHES }, { date: "2026-11-25", time: "09:30", teamIds: [] });
  return buildSaveParams(d, VALUES, { contractId: s.contractId, expectedUpdatedAt: s.updatedAt });
}

describe("mergeReloadedRows", () => {
  it("แถวที่โหลดใหม่ใหม่กว่า → ใช้ทั้งแถว: นัดด่วนต่อจากการแก้ใช้ค่าใหม่คู่กับเวลาใหม่", () => {
    const fresh = row({ note: "หมายเหตุใหม่", valueTotal: 35000, updatedAt: NEW });
    const [merged] = mergeReloadedRows([row({})], { c1: fresh });
    const p = quickParams(merged!);
    expect(p.p_note).toBe("หมายเหตุใหม่");
    expect(p.p_expected_updated_at).toBe(NEW);
  });

  it("โหลดแถวใหม่ไม่สำเร็จ → แถวคงเวลาเดิม (บันทึกต่อจะเจอ AG008 ไม่ทับเงียบ)", () => {
    const [merged] = mergeReloadedRows([row({})], {});
    const p = quickParams(merged!);
    expect(p.p_note).toBe("หมายเหตุเก่า");
    expect(p.p_expected_updated_at).toBe(OLD);
  });

  it("ข้อมูลจาก server ใหม่กว่าแถวที่เคยโหลด → ใช้ของ server", () => {
    const [merged] = mergeReloadedRows([row({ note: "จาก server", updatedAt: NEW })], { c1: row({}) });
    expect(merged!.note).toBe("จาก server");
  });
});

describe("reloadSavedRow", () => {
  it("สำเร็จ → ส่งแถวใหม่ให้ apply", async () => {
    const fresh = row({ updatedAt: NEW });
    const apply = vi.fn();
    await reloadSavedRow(async () => ({ row: fresh, error: null }), apply);
    expect(apply).toHaveBeenCalledWith(fresh);
  });

  it("อ่านไม่ได้ / ไม่พบ / throw → ไม่ apply และไม่โยน error", async () => {
    const apply = vi.fn();
    await reloadSavedRow(async () => ({ row: null, error: "เน็ตหลุด" }), apply);
    await reloadSavedRow(async () => ({ row: null, error: null }), apply);
    await reloadSavedRow(async () => {
      throw new Error("fetch failed");
    }, apply);
    expect(apply).not.toHaveBeenCalled();
  });
});

describe("NewContractsClient ไม่เปลี่ยน updatedAt แยกจากค่าของแถว", () => {
  it("ไม่มี knownUpdatedAt แล้ว · saveEdit และ quickAppoint โหลดแถวใหม่หลังบันทึก", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const src = readFileSync(join(__dirname, "NewContractsClient.tsx"), "utf8");
    expect(src).not.toContain("knownUpdatedAt");
    for (const fn of ["async function saveEdit", "async function quickAppoint"]) {
      const body = src.slice(src.indexOf(fn), src.indexOf("\n  }\n", src.indexOf(fn)));
      expect(body).toContain("await refreshRow(s.contractId)");
    }
  });
});
