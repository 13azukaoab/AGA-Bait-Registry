/**
 * สีพื้นแถวของตารางเปิดงาน
 *
 * Logic summary:
 *   * แถวปกติ (ที่บันทึกแล้ว / แถวกรอกที่ไม่มีสถานะพิเศษ) ไฮไลต์ทั้งแถวตอนชี้เมาส์ และตอนมีโฟกัสในแถว (`focus-within` — จอสัมผัสแตะแล้วค้างไว้)
 *     ใช้ token `--surface-3` (เข้มกว่าหัวตาราง `--surface-2` ที่ชัดทั้งโหมดสว่าง/มืด) — ตารางนี้ไม่มีคอลัมน์ sticky
 *   * แถวที่มีสถานะ (กำลังแก้ = ฟ้า · ขาดข้อมูลตอนกดบันทึก = แดง · เตือน = เหลือง) คงสีสถานะไว้ ไม่ทับด้วยไฮไลต์
 *   * ขอบแดงของช่องที่ขาดอยู่ที่ตัว input เอง (border-danger) จึงไม่หายตอนไฮไลต์แถว
 */

export const ROW_HOVER_CLASS = "hover:bg-surface-3 focus-within:bg-surface-3";

export function rowBgClass(state: { isEdit?: boolean; showError?: boolean; warn?: boolean }): string {
  if (state.isEdit) return "bg-accent-soft";
  if (state.showError) return "bg-danger-soft";
  if (state.warn) return "bg-warn-soft";
  return ROW_HOVER_CLASS;
}
