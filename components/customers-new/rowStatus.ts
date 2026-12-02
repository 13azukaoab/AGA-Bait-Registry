/**
 * ชิปสถานะของแถวในตารางเปิดงาน — ตรรกะล้วน
 *
 * Logic summary:
 *   * ปิดสัญญา / ยกเลิก / ข้อมูลไม่ครบ = ชิปเดียวตามลำดับความสำคัญเดิม
 *   * คำเตือน (เช่น "ระยะ 181 วัน") กับ "รอนัดบริการ" เป็นคนละเรื่อง → แสดงคู่กันได้
 *     (เดิมคำเตือนบังชิปรอนัด ทำให้แอดมินไม่เห็นปุ่มนัดแล้วลืมนัด · เจ้าของเจอ 2 ธ.ค. 2026)
 *   * ไม่มีอะไรเลย = "ครบ"
 */
import type { ContractStatus } from "./types";

export type StatusChipKind = "closed" | "cancelled" | "missing" | "warn" | "pending" | "ok";

export function savedStatusChips(a: {
  status: ContractStatus;
  missing: boolean;
  warn: string | null;
  pendingService: boolean;
}): StatusChipKind[] {
  if (a.status === "closed") return ["closed"];
  if (a.status === "cancelled") return ["cancelled"];
  if (a.missing) return ["missing"];
  const chips: StatusChipKind[] = [];
  if (a.warn) chips.push("warn");
  if (a.pendingService) chips.push("pending");
  return chips.length > 0 ? chips : ["ok"];
}

export function draftStatusChips(a: {
  hasErrors: boolean;
  warn: string | null;
  pendingService: boolean;
}): StatusChipKind[] {
  if (a.hasErrors) return ["missing"];
  const chips: StatusChipKind[] = [];
  if (a.warn) chips.push("warn");
  if (a.pendingService) chips.push("pending");
  return chips.length > 0 ? chips : ["ok"];
}
