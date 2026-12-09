/**
 * ข้อความและหน่วยของ "เลขจุดตามการ์ดงานระบบเหยื่อ" (หน้า /service + หน้าลูกค้า) — pure function ล้วน
 *
 * Logic summary (แบบง่าย — เจ้าของตัดสิน 9 ธ.ค. 2026 · data contract docs/2026-12-09_service-point-numbering-contract.md):
 *   * เลขจุด = ตัวระบุสถานี IG/IC ของสัญญา (ตั้ง IG 2 + IC 5 = จุด 1–7 ทันที) · กรอกจุด p = สถานี p
 *   * แสดงสถานี IG/IC เป็น "จุด 4 (IG)" · ห้ามแสดงเลขต่อชนิดเดิม (IG-1/IC-3) · กล่อง AG ใช้เลขกล่องเดิม
 *   * ไม่มีการ "ผูกจุด" / "ชนิดที่ระบบจำ" / คำเตือนชนิดไม่ตรง — ชนิด IG/IC ตามที่เลือกในแถวทุกครั้ง
 *   * เปลี่ยนไม้ "ไม่ทราบจุด" กรอกเป็น **ชิ้น** (IG / IC) — หน่วยอยู่ที่ `TIMBER_UNKNOWN_UNIT` ค่าเดียว
 *     (เผื่อเปลี่ยนกลับเป็น "จุด": ข้อความหน้าจอ + ตัวคูณชิ้นอยู่ในไฟล์นี้ทั้งหมด)
 */

export type PointType = "IG" | "IC";

// ───────────────────────── ป้ายสถานี ─────────────────────────

/** "จุด 4 (IG)" */
export function pointLabel(pointNo: number, type: PointType): string {
  return `จุด ${pointNo} (${type})`;
}

/** สถานี IG/IC ที่ไม่มีเลขจุด (ไม่ควรเกิด — migration ให้เลขจุดทุกสถานี IG/IC แล้ว · กันค่าว่างไว้เฉยๆ) */
export function unboundLabel(type: PointType): string {
  return `${type} ยังไม่ระบุจุด`;
}

// ───────────────────────── ไม้ "ไม่ทราบจุด" ─────────────────────────

export type TimberUnknownUnit = "point" | "piece";

/** หน่วยของช่องเปลี่ยนไม้ไม่ทราบจุด — เจ้าของตัดสินให้กรอกเป็น "ชิ้น" (9 ธ.ค. 2026) */
export const TIMBER_UNKNOWN_UNIT: TimberUnknownUnit = "piece";

/** ไม้ต่อ 1 จุด (สูตรเดิมของหน้า: IG = 2 ชิ้น · IC = 1 ชิ้น) */
export const TIMBER_PIECES_PER_POINT: Record<PointType, number> = { IG: 2, IC: 1 };

/** จำนวนชิ้นไม้ของค่าที่กรอกในช่องไม่ทราบจุด ตามหน่วยที่ตั้งไว้ */
export function timberUnknownPieces(type: PointType, value: number, unit: TimberUnknownUnit = TIMBER_UNKNOWN_UNIT): number {
  return unit === "point" ? value * TIMBER_PIECES_PER_POINT[type] : value;
}

/** จำนวน "จุด" ของค่าที่กรอก (หน่วยชิ้น = ไม่รู้จำนวนจุด → null) */
export function timberUnknownPoints(value: number, unit: TimberUnknownUnit = TIMBER_UNKNOWN_UNIT): number | null {
  return unit === "point" ? value : null;
}

/** คำหน่วยที่แสดงข้างช่องกรอก */
export function timberUnknownUnitWord(unit: TimberUnknownUnit = TIMBER_UNKNOWN_UNIT): string {
  return unit === "point" ? "จุด" : "ชิ้น";
}

/** คำอธิบายใต้หัวข้อช่องไม่ทราบจุด */
export function timberUnknownHint(unit: TimberUnknownUnit = TIMBER_UNKNOWN_UNIT): string {
  return unit === "point"
    ? "ใช้เมื่อรู้ว่าเปลี่ยนไม้กี่จุดแต่ไม่รู้เลขจุด — กรอกจำนวนจุด (IG 1 จุด = 2 ชิ้น · IC 1 จุด = 1 ชิ้น) · ไม่นับรอบ F"
    : "ใช้เมื่อเปลี่ยนไม้แต่ไม่รู้เลขจุด — กรอกจำนวนชิ้นไม้ของ IG / IC ตรงๆ · ไม่นับรอบ F";
}

/** ช่วงที่ฐานข้อมูลรับ (visits.timber_unknown_*_pcs 0–1000) */
export const TIMBER_UNKNOWN_MAX = 1000;

/** ช่องว่าง = 0 · จำนวนเต็ม 0–1000 · ผิดรูปแบบ = null */
export function parseTimberUnknown(text: string | undefined): number | null {
  const t = (text ?? "").trim();
  if (t === "") return 0;
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n > TIMBER_UNKNOWN_MAX ? null : n;
}

// ───────────────────────── จำนวนสถานีที่ฝังเพิ่ม ─────────────────────────

export const MAX_ADDED_PER_ROW = 500;

/** ฝังเพิ่ม IG/IC กรอกแค่ "จำนวน" (ระบบให้เลขจุดต่อท้าย N+1 เอง) · จำนวนเต็ม 1–500 · ผิด = null */
export function parseAddedCount(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_ADDED_PER_ROW ? n : null;
}
