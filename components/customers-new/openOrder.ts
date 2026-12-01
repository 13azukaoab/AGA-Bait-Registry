/**
 * ลำดับแถวในตารางหน้าเปิดงาน = "ลำดับที่เปิดงาน" (เจ้าของขอ 1 ธ.ค. 2026)
 *
 * - เรียงตามเวลาที่สร้างสัญญา (`contracts.created_at`) เก่า → ใหม่ แถวที่เพิ่งบันทึกจึงอยู่ล่างสุด ใกล้ปุ่ม "เพิ่มแถว"
 * - แถวที่นำเข้าพร้อมกันเป็นชุด (import) มี created_at เท่ากัน → ตัดสินด้วยเลขที่สัญญา (เรียงแบบตัวเลข: CT26-9 ก่อน CT26-10)
 * - เวลาที่อ่านไม่ออกถือว่าเก่าสุด (ไม่ทำให้หน้าพัง) แล้วเรียงด้วยเลขที่สัญญาต่อ
 * - ฐานข้อมูลเรียงแบบเดียวกันอยู่แล้ว (data.ts) · ฝั่งหน้าจอเรียงซ้ำเพื่อให้แถวที่โหลดใหม่ (AG008) อยู่ที่เดิม
 */

export type OpenOrderRow = { createdAt: string; contractNo: string };

const contractNoCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function timeOf(iso: string): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

export function compareOpenOrder(a: OpenOrderRow, b: OpenOrderRow): number {
  const ta = timeOf(a.createdAt);
  const tb = timeOf(b.createdAt);
  if (ta !== tb) return ta < tb ? -1 : 1;
  return contractNoCollator.compare(a.contractNo, b.contractNo);
}

/** คืน array ใหม่ที่เรียงตามลำดับเปิดงาน (ไม่แก้ array เดิม) */
export function sortByOpenOrder<T extends OpenOrderRow>(rows: readonly T[]): T[] {
  return [...rows].sort(compareOpenOrder);
}
