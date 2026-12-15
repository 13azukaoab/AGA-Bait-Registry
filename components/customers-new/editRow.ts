/**
 * แก้แถวที่บันทึกแล้ว (รอบ 1.3) — ตัวช่วยแบบ pure function (เทสได้ ไม่แตะ DB)
 *
 * Logic summary:
 *   * กดปุ่ม "แก้" → แปลงสัญญาที่บันทึกแล้ว (`SavedContract`) เป็นแถวร่าง (`DraftRow`) เพื่อใช้ช่องกรอก/ตัวตรวจ/
 *     ตัวคำนวณ Tier ชุดเดียวกับแถวใหม่ · กดบันทึก → `saveDraft(..., { contractId })` = RPC `save_job_opening` โหมดแก้
 *   * แก้ได้: เลขที่สัญญา · ผู้ขาย/ตำแหน่ง · วันที่รับ Mail · วัน/เวลานัดบริการ · ทีม · ระยะ/มูลค่า ·
 *     วันเริ่ม/สิ้นสุด · เบิกด่วน · หมายเหตุ
 *   * สาขา (M70): เจ้าของ/OM (ทุกสาขา) และแอดมิน (ในขอบเขต) แก้ช่องสาขาได้ = "ย้ายสาขาลูกค้า" (RPC move_customer_branch
 *     ย้ายทั้งลูกค้า ทุกสัญญาตาม · ต้องใส่เหตุผล · ดู branchGuard.ts) · บัญชีอื่นล็อก (AG006 — save_job_opening ไม่ยอมเปลี่ยนสาขา)
 *   * ล็อก: ชื่อลูกค้า (ลูกค้า 1 คนมีหลายสัญญา) ·
 *     ประเภทลูกค้า (เป็นของลูกค้า RPC ไม่เขียนทับ) · ประเภทงาน New/Renew และสัญญาเก่าที่ผูก (M23 / AG009 —
 *     DB ล็อก `renewed_from_contract_id` หลังสร้าง · ตอนบันทึกส่งค่าเดิมกลับเสมอ ดู `buildSaveParams`)
 *   * สัญญา `closed` / `cancelled` → admin/role อื่นปิดปุ่มแก้ · host แก้ได้ (DECISIONS 3.11 · DB บังคับใน M12)
 *   * วันสิ้นสุด: ถ้าค่าที่บันทึกไว้ตรงสูตร (วันเริ่ม + N เดือน − 1 วัน) → ให้คำนวณใหม่ตามวันเริ่ม/ระยะต่อ
 *     ถ้าเคยตั้งเองต่างจากสูตร → คงค่าเดิม (endTouched)
 */
import type { UserRole } from "@/lib/db/types";

import { isCustomTerm } from "@/lib/rules";

import { autoEndDate, formatMoney } from "./rowCalc";
import type { ContractStatus, DraftRow, MasterData, RenewalLink, SavedContract } from "./types";

/**
 * เหตุผลที่แก้สัญญานี้ไม่ได้ (null = แก้ได้)
 * เจ้าของตัดสิน (DECISIONS 3.11): สัญญา closed/cancelled — host แก้ได้ · admin / role อื่นแก้ไม่ได้
 * (ฝั่ง DB บังคับซ้ำใน M12 โดยหมวด 2 — ที่นี่เป็นแค่ปิดปุ่ม)
 */
export function contractEditBlockReason(status: ContractStatus, role: UserRole): string | null {
  if (role === "host") return null;
  if (status === "closed") return "แก้ไม่ได้ — สัญญาปิดแล้ว (เก็บไว้เป็นประวัติ · แก้ได้เฉพาะ host)";
  if (status === "cancelled") {
    return "แก้ไม่ได้ — สัญญายกเลิกแล้ว เก็บไว้เป็นประวัติ (แก้ได้เฉพาะ host)";
  }
  return null;
}

/**
 * เหตุผลที่แนบ/เปลี่ยน/ลบไฟล์ของสัญญานี้ไม่ได้ (null = ทำได้) — ตรงกับ DB (M12 `contract_files_writable`):
 *   * `closed` → ล็อกทุกคน (รวม host) · `cancelled` → host เท่านั้น (admin/role อื่น AG007)
 * เปิดดูไฟล์ทำได้เสมอ (อ่านอย่างเดียว)
 */
export function contractFileBlockReason(status: ContractStatus, role: UserRole): string | null {
  if (status === "closed") return "สัญญาปิดแล้ว ไฟล์ถูกล็อก เปิดดูได้อย่างเดียว";
  if (status === "cancelled" && role !== "host") {
    return "สัญญายกเลิกแล้ว แก้ไฟล์ได้เฉพาะผู้ดูแลระบบ (Host) เปิดดูได้อย่างเดียว";
  }
  return null;
}

/** ข้อความอธิบายช่องที่ล็อกตอนแก้ (ใช้เป็น tooltip) */
export const EDIT_LOCK_REASONS = {
  branch: "แก้สาขาไม่ได้ — ย้ายสาขาลูกค้าได้เฉพาะเจ้าของ/OM และแอดมิน (ถ้าลงผิดสาขาให้แจ้งคนเหล่านี้ หรือลบสัญญานี้แล้วเปิดงานใหม่)",
  branchMovable: "ช่องนี้ย้ายสาขาของลูกค้า — ทุกสัญญาของลูกค้ารายนี้จะเปลี่ยนสาขาตาม และต้องใส่เหตุผลตอนกดบันทึก",
  // v0.14.7: host/admin แก้ชื่อได้ทุกสัญญา (rename.ts) — ข้อความนี้ขึ้นเฉพาะบัญชีที่แก้ไม่ได้
  customerName:
    "แก้ชื่อลูกค้าได้เฉพาะ Host/แอดมิน — ชื่อเป็นของลูกค้า การแก้จะเปลี่ยนชื่อทุกสัญญาของลูกค้าคนนี้",
  customerType: "ประเภทลูกค้าเป็นของลูกค้า ไม่ใช่ของสัญญา — แก้ในหน้านี้ไม่ได้",
  saleType:
    "สลับ New/Renew ไม่ได้หลังบันทึก — ถ้าลงผิดประเภท ให้ลบสัญญานี้แล้วเปิดงานใหม่ (หรือแจ้งผู้ดูแลระบบ)",
  renewal:
    'แก้ช่อง "ต่อมาจากสัญญาไหน" ไม่ได้หลังบันทึก — ถ้าผูกผิด ให้แจ้งผู้ดูแลระบบ',
} as const;

/** สร้างแถวร่างสำหรับแก้จากสัญญาที่บันทึกแล้ว (ค่าตรงกับที่ผู้ใช้เห็นในตาราง) */
export function draftFromSaved(s: SavedContract, master: Pick<MasterData, "branches">): DraftRow {
  const branch = master.branches.find((b) => b.id === s.branchId) ?? null;
  const has3 = s.termMonths === 36;
  // M30: Custom (ไม่ใช่ 12/36) คงจำนวนเดือนไว้ในแถวแก้ — ไม่งั้นบันทึกแล้วระยะกลายเป็น 12 เงียบๆ (AG017 กันฝั่ง DB)
  const customTermMonths = isCustomTerm(s.termMonths) ? s.termMonths : null;
  const money = formatMoney(s.valueTotal);

  const renewal: RenewalLink | null = s.renewedFrom
    ? {
        contractId: s.renewedFrom.contractId,
        contractNo: s.renewedFrom.contractNo ?? "",
        // Renew = ลูกค้าคนเดียวกันเสมอ (trigger M9) จึงใช้ลูกค้าของสัญญานี้
        customerId: s.customerId,
        customerName: s.customerName,
        branchId: s.branchId,
      }
    : null;

  const auto = s.endDate ? autoEndDate(s.startDate, s.termMonths) : null;
  return {
    key: `edit-${s.contractId}`,
    contractNo: s.contractNo,
    customerName: s.customerName,
    saleType: s.saleType,
    sellerRole: s.sellerRole,
    saleName: s.sellerName,
    keptAmName: s.keptAmName,
    isUrgent: s.isUrgent,
    renewal,
    renewUnlinkedReason: s.renewUnlinkedReason ?? "",
    mailReceivedDate: s.mailReceivedDate,
    firstServiceDate: s.firstServiceDate,
    firstServiceTime: s.firstServiceTime,
    note: s.note,
    branchText: branch?.name ?? "",
    customerTypeCode: s.customerTypeCode ?? "",
    teamIds: [...s.teamIds],
    startDate: s.startDate,
    endDate: s.endDate,
    // วันสิ้นสุดที่ผู้ใช้เคยตั้งต่างจากสูตร = คงไว้ · ตรงสูตร/ว่าง = คำนวณใหม่ตามวันเริ่ม/ระยะ
    endTouched: s.endDate !== "" && auto !== s.endDate,
    value1y: has3 ? "" : money,
    value3y: has3 ? money : "",
    customTermMonths,
    pendingPdf: null,
    saveError: null,
    // แถวแก้ไม่แสดง/ไม่ส่งข้อมูลติดต่อ (แก้ที่หน้ารายละเอียดลูกค้า)
    address: "",
    contactName: "",
    phones: [],
  };
}

/** ค่าที่ผู้ใช้แก้ได้ (ใช้เทียบว่าแก้อะไรไปหรือยัง) — ไม่รวม key / saveError / ไฟล์รอแนบ */
function editableSnapshot(d: DraftRow, withBranch = true): string {
  return JSON.stringify([
    withBranch ? d.branchText.trim() : null,
    d.contractNo.trim(),
    d.saleType,
    d.sellerRole,
    d.saleName.trim(),
    d.isUrgent,
    d.renewal?.contractId ?? null,
    // host/admin แก้ชื่อลูกค้าได้ทุกสัญญา (v0.14.7) — นับชื่อเป็นช่องที่แก้
    d.customerName.trim(),
    d.mailReceivedDate,
    d.firstServiceDate,
    d.firstServiceTime,
    d.note.trim(),
    [...d.teamIds].sort(),
    d.startDate,
    d.endDate,
    d.value1y.trim(),
    d.value3y.trim(),
    d.customTermMonths,
  ]);
}

/** แถวที่แก้ยังเหมือนค่าเดิมทุกช่อง รวมช่องสาขา (ไม่มีอะไรให้บันทึก) */
export function isEditUnchanged(original: DraftRow, current: DraftRow): boolean {
  return editableSnapshot(original) === editableSnapshot(current);
}

/** เหมือนเดิมทุกช่อง "ยกเว้นสาขา" — ใช้ตัดสินว่าหลังย้ายสาขาแล้วยังต้องเรียก save_job_opening อีกไหม */
export function isEditUnchangedExceptBranch(original: DraftRow, current: DraftRow): boolean {
  return editableSnapshot(original, false) === editableSnapshot(current, false);
}

/** เดือน 'YYYY-MM' ของวันที่ 'YYYY-MM-DD' (ใช้บอกว่าแก้วันเริ่มแล้วสัญญาย้ายไปเดือนอื่น) */
export function monthOfDate(isoDate: string): string {
  return isoDate.slice(0, 7);
}
