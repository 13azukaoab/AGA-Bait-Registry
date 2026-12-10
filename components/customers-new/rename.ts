/**
 * แก้ชื่อลูกค้า (v0.14.6 Renew ที่ผูกสัญญาเก่า → v0.14.7 "แก้ได้ทุกสัญญา" · เจ้าของตัดสิน 10 ธ.ค. 2026)
 * contract `docs/2026-12-10_renew-rename-customer-contract.md` §2–6 · RPC `rename_customer_for_contract` (ใช้ได้ทุกสัญญา: New · Renew ผูก · Renew ไม่ผูก)
 *
 * Logic summary:
 *   * ชื่อเป็นของลูกค้า → แก้ชื่อ = เปลี่ยนชื่อลูกค้ารายนี้ทุกสัญญา (ชื่อเดิมค้นหาได้ — customer_name_history)
 *   * หน้าจอ: แถวแก้ของทุกสัญญา + แถวเปิดงานใหม่ของ Renew ที่ผูกสัญญาเก่า แก้ชื่อได้ (host/admin) · แถวร่างที่เลือก "ใช้รายเดิม" ล็อก (แก้หลังบันทึกที่ปุ่มดินสอ)
 *     ปุ่มบันทึก = `save_job_opening` (ส่งชื่อเดิมกลับ ไม่ปนกับการแก้ชื่อ) แล้วค่อยเรียก RPC นี้
 *     2 ขั้นไม่อยู่ใน transaction เดียว: ขั้นแก้ชื่อล้ม = สัญญาบันทึกแล้วด้วยชื่อเดิม → แจ้งให้แก้ที่ปุ่ม "แก้" ของแถว
 *   * CN002 (ชื่อชนลูกค้าอื่นในสาขา · details = JSON เหมือน AG001) → ถามยืนยัน แล้วเรียกซ้ำด้วย `p_confirm_duplicate: true`
 *   * สิทธิ์: host ทุกสาขา · admin เฉพาะสาขาในขอบเขต (สัญญาปิด/ยกเลิก = host เท่านั้น → AG007) · recorder/viewer แก้ไม่ได้ (`canRenameCustomer`)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { parseDuplicateMatches, type DuplicateCustomerMatch } from "./duplicateCustomer";
import { describeDbError } from "./errors";

/** บทบาทที่แก้ชื่อลูกค้าตอน Renew ได้ (DB บังคับอีกชั้น) */
export function canRenameCustomer(role: string): boolean {
  return role === "host" || role === "admin";
}

/** ชื่อใหม่ต่างจากชื่อเดิมไหม (ตัดช่องว่างหัวท้าย · ช่องว่างล้วนไม่นับ — ไปติดตรวจ "ใส่ชื่อลูกค้า" เอง) */
export function isRenamed(originalName: string, typedName: string): boolean {
  const t = typedName.trim();
  return t !== "" && t !== originalName.trim();
}

export type RenameResult =
  | { ok: true; changed: boolean; name: string }
  | { ok: false; error: string; duplicates?: DuplicateCustomerMatch[] };

export async function renameCustomerForRenewal(
  supabase: SupabaseClient,
  contractId: string,
  name: string,
  confirmDuplicate = false,
): Promise<RenameResult> {
  const { data, error } = await supabase.rpc("rename_customer_for_contract", {
    p_contract_id: contractId,
    p_name: name,
    p_confirm_duplicate: confirmDuplicate,
  });
  if (error) {
    if (error.code === "CN002") {
      const duplicates = parseDuplicateMatches(error.details);
      if (duplicates.length > 0) return { ok: false, error: describeDbError(error), duplicates };
    }
    return { ok: false, error: describeDbError(error) };
  }
  const row = (Array.isArray(data) ? data[0] : data) as { name?: string; changed?: boolean } | null;
  return { ok: true, changed: row?.changed !== false, name: row?.name ?? name.trim() };
}

/** ข้อความถามยืนยันตอนชื่อใหม่ชนลูกค้าอื่น (CN002) */
export function buildRenameDuplicateText(newName: string, matches: readonly DuplicateCustomerMatch[]): string {
  const lines = matches.slice(0, 5).map((m) => `• ${m.name}${m.latestContractNo ? ` (สัญญาล่าสุด ${m.latestContractNo})` : ""}`);
  return `มีลูกค้าชื่อ “${newName}” อยู่ในสาขานี้แล้ว:\n${lines.join("\n")}\n\nต้องการใช้ชื่อนี้ซ้ำกับลูกค้าอีกรายใช่ไหม?`;
}
