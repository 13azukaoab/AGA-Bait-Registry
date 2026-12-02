/**
 * historyAccess — ใครเปิดดู "ประวัติการแก้ไข" ของสัญญาในหน้าเปิดงานได้
 *
 * Logic summary:
 *   * host = ทุกตาราง · admin = เฉพาะ contracts / customers / contract_teams (M50 · RLS ของ audit_log บังคับที่ฐานข้อมูล)
 *   * role อื่นอ่าน audit_log ไม่ได้ → ไม่แสดงปุ่ม (ซ่อนปุ่มอย่างเดียวไม่พอ แต่ RLS กันที่ฐานข้อมูลอยู่แล้ว)
 */
import type { UserRole } from "@/lib/db/types";

export function canViewHistory(role: UserRole): boolean {
  return role === "host" || role === "admin";
}
