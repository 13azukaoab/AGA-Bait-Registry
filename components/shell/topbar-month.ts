/**
 * ช่องเลือกเดือนบนแถบหัว: ซ่อนเฉพาะหน้าที่มีตัวกรองเดือนของตัวเองและไม่ใช้ค่าบนแถบหัว
 *   * /customers/new ใช้ "เดือนเปิดงาน" ของหน้าเอง (มีสองช่องแล้วสับสน)
 */
const MONTH_HIDDEN_PATHS: readonly string[] = ["/customers/new"];

export function showTopbarMonth(pathname: string): boolean {
  return !MONTH_HIDDEN_PATHS.includes(pathname.replace(/\/+$/, "") || "/");
}
