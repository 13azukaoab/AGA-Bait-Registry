/**
 * นัดบริการด่วนจากชิป "รอนัด" (ตัวช่วย pure function — เทสได้ ไม่แตะ DB)
 *
 * Logic summary:
 *   * ผู้ใช้กดชิป "รอนัด" ของสัญญาที่บันทึกแล้ว → ใส่ วัน/เวลา/ทีม → บันทึกทันทีโดยไม่ต้องกด "แก้" ทั้งแถว
 *   * การบันทึกใช้ทางเดียวกับการแก้สัญญา (saveDraft + `p_contract_id` + `p_expected_updated_at`) — จึงได้ครบทั้ง
 *     RLS · audit_log trigger · AG008 (มีคนแก้ไปก่อน) · ตัวตรวจ checkDraft โหมดแก้
 *   * ตัวสร้างแถวร่าง (`buildQuickAppointmentDraft`) เริ่มจาก `draftFromSaved` แล้วเปลี่ยนแค่ 3 ช่อง:
 *     วันที่บริการ · เวลาบริการ · ทีม — ช่องอื่นเท่าเดิมทุกตัว (เทสยืนยันใน quickAppointment.test.ts)
 *   * ข้อมูลติดต่อ (ที่อยู่/ชื่อผู้ติดต่อ/เบอร์) ไม่ส่ง เหมือนกฎของโหมดแก้ (`buildContactParams`)
 *   * กฎล็อกเดียวกับปุ่ม "แก้": สัญญา closed/cancelled ที่ไม่ใช่ host แก้ไม่ได้ · และถ้ามีแถวอื่นกำลังแก้อยู่ก็กดไม่ได้
 */
import type { UserRole } from "@/lib/db/types";

import { applyDraftPatch } from "./draftRow";
import { contractEditBlockReason, draftFromSaved } from "./editRow";
import type { ContractStatus, DraftRow, MasterData, SavedContract } from "./types";

/** ผลการบันทึกนัด (ตรงกับผลของ saveDraft ที่หน้าจอใช้) · `conflict` = AG008 มีคนแก้สัญญานี้ไปก่อน */
export type QuickAppointmentResult = { ok: true } | { ok: false; error: string; conflict?: boolean };

/** ข้อความ (title) ของปุ่ม/ชิปที่ถูกปิดเพราะมีอีกแถวกำลังแก้อยู่ */
export const ANOTHER_ROW_EDITING_REASON = "บันทึกหรือยกเลิกแถวที่กำลังแก้ก่อน";

/** title ของชิป "รอนัด" ตอนกดได้ */
export const QUICK_APPOINTMENT_TITLE = "คลิกเพื่อนัดบริการ";

/** ข้อความ error ของช่องวันที่ในกล่องนัดบริการ */
export const QUICK_APPOINTMENT_DATE_ERROR = "กรุณาเลือกวันที่บริการ";

/**
 * เหตุผลที่นัดบริการด่วนไม่ได้ (null = ทำได้)
 * ใช้กฎเดียวกับปุ่ม "แก้" (`contractEditBlockReason`) + ปิดเมื่อมีแถวอื่นกำลังแก้ (แก้ได้ทีละแถว)
 */
export function quickAppointmentBlockReason(opts: {
  status: ContractStatus;
  role: UserRole;
  anotherRowEditing: boolean;
}): string | null {
  const locked = contractEditBlockReason(opts.status, opts.role);
  if (locked) return locked;
  if (opts.anotherRowEditing) return ANOTHER_ROW_EDITING_REASON;
  return null;
}

/** เหตุผลที่ปุ่ม "แก้" / ✕ ของแถวที่บันทึกแล้วต้องปิดเพราะมีอีกแถวกำลังแก้ (null = ไม่ปิดเพราะเหตุนี้) */
export function otherRowEditBlockReason(anotherRowEditing: boolean): string | null {
  return anotherRowEditing ? ANOTHER_ROW_EDITING_REASON : null;
}

export interface QuickAppointmentInput {
  /** วันที่บริการ ISO `YYYY-MM-DD` ("" = ยังไม่เลือก) */
  date: string;
  /** DateInput แจ้งว่าข้อความในช่อง "ไม่ว่างแต่ใช้ไม่ได้" */
  dateInvalid: boolean;
  /** เวลา "HH:MM" ("" = ไม่ระบุ) */
  time: string;
  teamIds: readonly string[];
}

/** ตรวจกล่องนัดบริการ — คืนข้อความ error (null = ผ่าน): วันที่ว่างหรือผิดรูปแบบ → ต้องเลือกวันที่ */
export function validateQuickAppointment(input: Pick<QuickAppointmentInput, "date" | "dateInvalid">): string | null {
  return input.date === "" || input.dateInvalid ? QUICK_APPOINTMENT_DATE_ERROR : null;
}

/**
 * แถวร่างสำหรับบันทึกนัด: ค่าจากสัญญาเดิมทั้งหมด (`draftFromSaved`) เปลี่ยนแค่ วันที่/เวลา/ทีม
 * เวลาถูกล้างเมื่อไม่มีวันที่ (constraint ของ DB) · ผ่าน applyDraftPatch เหมือนการแก้ช่องทั่วไป
 */
export function buildQuickAppointmentDraft(
  s: SavedContract,
  master: Pick<MasterData, "branches">,
  input: Pick<QuickAppointmentInput, "date" | "time" | "teamIds">,
): DraftRow {
  return applyDraftPatch(draftFromSaved(s, master), {
    firstServiceDate: input.date,
    firstServiceTime: input.date ? input.time : "",
    teamIds: [...input.teamIds],
  });
}
