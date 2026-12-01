/**
 * สีพื้นแถวของตารางเปิดงาน
 *
 * Logic summary:
 *   * แถวปกติ (ที่บันทึกแล้ว / แถวกรอกที่ไม่มีสถานะพิเศษ) ไฮไลต์ทั้งแถวตอนชี้เมาส์ และตอนมีโฟกัสในแถว (`focus-within` — จอสัมผัสแตะแล้วค้างไว้)
 *     ใช้ token `--row-hover` (เข้ม/สว่างกว่าพื้นแถวสลับสี `--surface-2` ชัดทั้งโหมดสว่าง/มืด) — ตารางนี้ไม่มีคอลัมน์ sticky
 *   * แถวสลับสี (zebra) = แถวที่บันทึกแล้วเว้นแถว พื้น `--surface-2` · hover/focus ยังทับได้ (variant มาหลัง class พื้น)
 *   * แถวที่กำลังแก้ (isEdit) = แบบเด่น: พื้น `--edit-row-bg` + แถบทึบซ้าย 5px + กรอบ 2px สี `--accent`
 *     (วาดด้วย inset box-shadow ที่ `td` เพราะ box-shadow บน `tr` ไม่เสถียรในตาราง border-collapse)
 *     สถานะนี้แยกจาก hover — ไม่มีไฮไลต์ตอนชี้เมาส์ทับ
 *   * แถวที่บันทึกแล้วอื่นๆ ระหว่างมีแถวกำลังแก้ (dimmed) = จางลง (opacity .6) และ **ไม่** กลับมาชัดตอนชี้เมาส์
 *     (แถวร่างไม่ถูกจาง — ไม่ส่ง dimmed)
 *   * แถวที่มีสถานะ (ขาดข้อมูลตอนกดบันทึก = แดง · เตือน = เหลือง) คงสีสถานะไว้ ไม่ทับด้วยไฮไลต์
 *   * ลำดับความสำคัญ: isEdit > dimmed > showError > warn > hover > zebra
 *   * ขอบแดงของช่องที่ขาดอยู่ที่ตัว input เอง (border-danger) จึงไม่หายตอนไฮไลต์แถว
 */

export const ROW_HOVER_CLASS = "hover:bg-row-hover focus-within:bg-row-hover";

/** พื้นแถวสลับสีของแถวที่บันทึกแล้ว */
export const ZEBRA_ROW_CLASS = "bg-surface-2";

/**
 * กรอบ + แถบซ้ายของแถวที่กำลังแก้ — ขอบบน/ล่างทุกเซลล์ · แถบซ้าย 5px ที่เซลล์แรก · ขอบขวาที่เซลล์สุดท้าย
 * เขียน class เต็มเป็นข้อความตรงๆ (ห้ามประกอบสตริง) เพราะ Tailwind สแกนหา class จากตัวอักษรในไฟล์
 */
export const EDIT_ROW_CLASS = [
  "bg-[var(--edit-row-bg)]",
  "[&>td]:shadow-[inset_0_2px_0_var(--accent),inset_0_-2px_0_var(--accent)]",
  "[&>td:first-child]:shadow-[inset_5px_0_0_var(--accent),inset_0_2px_0_var(--accent),inset_0_-2px_0_var(--accent)]",
  "[&>td:last-child]:shadow-[inset_-2px_0_0_var(--accent),inset_0_2px_0_var(--accent),inset_0_-2px_0_var(--accent)]",
].join(" ");

/** แถวที่บันทึกแล้วอื่นๆ ตอนมีแถวกำลังแก้ — จางลง ไม่มี hover */
export const DIMMED_ROW_CLASS = "opacity-60";

export function rowBgClass(state: {
  isEdit?: boolean;
  dimmed?: boolean;
  showError?: boolean;
  warn?: boolean;
  zebra?: boolean;
}): string {
  if (state.isEdit) return EDIT_ROW_CLASS;
  if (state.dimmed) return DIMMED_ROW_CLASS;
  if (state.showError) return "bg-danger-soft";
  if (state.warn) return "bg-warn-soft";
  return state.zebra ? `${ZEBRA_ROW_CLASS} ${ROW_HOVER_CLASS}` : ROW_HOVER_CLASS;
}
