/**
 * แถวสัญญาที่โหลดใหม่จากฐานข้อมูล (หลังบันทึก / หลัง AG008) ก่อนที่ router.refresh จะมาถึง
 *
 * กติกาสำคัญ: `updatedAt` ต้องเดินทางไปพร้อมค่า "ทั้งแถว" เสมอ
 *   ถ้าเปลี่ยนแค่เวลาแก้ล่าสุด แต่ค่าอื่นยังเก่า การบันทึกครั้งต่อไป (เช่น นัดด่วน) จะส่งค่าเก่าพร้อมเวลาใหม่
 *   → ระบบกันชน (AG008) ไม่ทำงาน และค่าที่เพิ่งแก้ถูกทับเงียบๆ
 *   ถ้าโหลดแถวใหม่ไม่สำเร็จ ให้คงแถวเดิมไว้ทั้งแถว (บันทึกต่อจะเจอ AG008 ให้โหลดใหม่)
 */
import type { SavedContract } from "./types";

export function isNewer(a: string, b: string): boolean {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return !Number.isNaN(ta) && (Number.isNaN(tb) || ta > tb);
}

/** รวมแถวจาก server กับแถวที่โหลดใหม่: ใช้แถวที่โหลดใหม่ทั้งแถวเมื่อใหม่กว่าเท่านั้น */
export function mergeReloadedRows(
  rows: readonly SavedContract[],
  reloaded: Readonly<Record<string, SavedContract>>,
): SavedContract[] {
  return rows.map((s) => {
    const fresh = reloaded[s.contractId];
    return fresh && isNewer(fresh.updatedAt, s.updatedAt) ? fresh : s;
  });
}

/** อ่านแถวใหม่แล้วส่งให้ `apply` · อ่านไม่ได้/ไม่พบ/เครือข่ายล้ม = ไม่ทำอะไร (ไม่โยน error) */
export async function reloadSavedRow(
  load: () => Promise<{ row: SavedContract | null; error: string | null }>,
  apply: (row: SavedContract) => void,
): Promise<void> {
  try {
    const res = await load();
    if (res.row) apply(res.row);
  } catch {
    // คงแถวเดิมไว้ — router.refresh จะดึงข้อมูลชุดใหม่ ถ้าบันทึกต่อก่อนหน้านั้นจะเจอ AG008
  }
}
