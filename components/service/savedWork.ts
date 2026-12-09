/**
 * งานซ่อมที่โหลดจากฐานข้อมูล (แก้การเข้าเดิม) — pure function
 *
 * แถวที่ผู้ใช้ "ไม่ได้แก้" (ชนิดงาน/ชนิดสถานี/ข้อความเลขเหมือนตอนโหลด หรือแถวล็อก) ต้องส่ง station_nos เดิมเป๊ะ
 * (ส่งซ้ำแล้วฐานข้อมูลไม่ย้อนผลทำใหม่ · กัน SV005) — ใช้ร่วมกันระหว่าง buildPayload / pointPayload / validate
 */
import type { WorkRow } from "./types";

/** station_nos เดิมถ้าแถวไม่ถูกแก้ · แก้แล้ว/แถวใหม่ = null */
export function unchangedSavedNos(w: WorkRow): number[] | null {
  const s = w.saved;
  if (!s) return null;
  if (s.locked) return [...s.stationNos];
  if (w.kind === s.kind && w.type === s.type && w.noText.trim() === s.noText.trim()) return [...s.stationNos];
  return null;
}

export function unchangedSaved(w: WorkRow): boolean {
  return unchangedSavedNos(w) !== null;
}
