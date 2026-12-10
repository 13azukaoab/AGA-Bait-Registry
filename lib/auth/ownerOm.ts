/**
 * เจ้าของ / OM = ตำแหน่งที่จัดการผู้ใช้ + บันทึกเกณฑ์ Tier ได้ (v0.15.0 · เจ้าของสั่ง 10 ธ.ค. 2026 · migration M66 `is_owner_or_om`)
 *
 * Logic summary:
 *   * PM (host อื่น) ทำงาน host อื่นได้ทั้งหมด แต่ "จัดการบัญชีผู้ใช้ / ตำแหน่ง / บันทึกเกณฑ์ Tier" ไม่ได้
 *   * ตัดสินจากโปรไฟล์: role = host + ตำแหน่ง owner หรือ om (ใช้ซ่อนเมนู/ปุ่มและด่านหน้าจอ) · ด่านจริงฝั่ง server = RPC `is_owner_or_om()`
 *     (components/admin/hostGuard.ts) และฐานข้อมูล (RLS) — การซ่อนเป็นแค่ UX
 */
export const OWNER_OM_POSITIONS: readonly string[] = ["owner", "om"];

export function isOwnerOrOmProfile(p: { role: string; positionCode: string | null | undefined }): boolean {
  return p.role === "host" && p.positionCode != null && OWNER_OM_POSITIONS.includes(p.positionCode);
}
