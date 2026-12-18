/**
 * หน้าต่างแก้ไขข้อมูลบริการของหัวหน้างาน (recorder) — M72 · เจ้าของตัดสิน 16 ธ.ค. 2026 · pure function (ไม่มี I/O)
 *
 * Logic summary:
 *   * ฐานข้อมูลเป็นด่านจริง (migration 20261217110000_recorder_edit_window · error RW001) — ไฟล์นี้แค่ให้หน้าจอ
 *     ไม่เสนอสิ่งที่จะถูกปฏิเสธ และบอกเหตุผลก่อนกดบันทึก · กติกาต้องตรงกับ `recorder_edit_window_ok()`
 *   * หน้าต่าง = [เดือนปัจจุบัน − 2, เดือนปัจจุบัน] (เดือนปัจจุบันตามเวลาไทย · `currentBangkokMonth`) — ธ.ค. 2026 → ต.ค./พ.ย./ธ.ค.
 *     · เดือนอนาคตอยู่นอกหน้าต่าง · วันอนาคตในเดือนปัจจุบันยังอยู่ในหน้าต่าง (ด่านอื่นของฐานข้อมูลตัดสินเอง)
 *     · 1 ม.ค. 2027 00:00 เวลาไทย (= 31 ธ.ค. 2026 17:00 UTC) ต.ค. 2026 หลุดหน้าต่างทันที
 *   * ใช้กับ role `recorder` เท่านั้น · host ไม่จำกัด · admin/viewer ไม่มีทางเขียนข้อมูลบริการอยู่แล้ว (ไม่เปลี่ยน)
 *   * ฐานข้อมูลตัดสินด้วยวันที่ต่อไปนี้ (หน้าจอใช้ตัวเดียวกัน):
 *       - การเข้าบริการ (+ ผลตรวจ/ทีม/งานซ่อม/ถอดกล่อง/พบปลวกนอกสถานี) = เดือนของ visit_date · แก้ = ตรวจทั้งวันที่เดิมและวันที่ใหม่
 *         → การเข้าเดิมที่วันที่เดิมนอกหน้าต่าง = ดูอย่างเดียว · วันที่ใหม่นอกหน้าต่าง = บันทึกไม่ได้
 *       - ไม่ชดเชย / เปิดเรื่องกลับ / หมายเหตุเดือนที่ตก = missed_month (เดือนที่ตก)
 *       - การเข้าชดเชย = วันที่ของการเข้าเท่านั้น (เดือนที่ตกไม่ถูกตรวจด้วย RW001 · เพดานชดเชยเดิม MS008 ยังใช้)
 *       - บริการหลังหมดสัญญา = วันที่ของการเข้า (การเข้าใหม่ลงวันนี้ = ผ่าน) · ให้สิทธิ์ / แก้สถานีตรง ไม่ติดหน้าต่าง
 *   * ห้ามแก้ `monthChoices` / `resolveMonth` (หน้าอื่นใช้ร่วม) — หน้าที่ต้องจำกัดเรียก `monthOptionsFor` / `resolveMonthForRole`
 */
import type { UserRole } from "@/lib/db/types";

import { isMonthKey, monthChoices, monthLabel, shiftMonth } from "./months";

/** จำนวนเดือนที่ย้อนได้ (นอกจากเดือนปัจจุบัน) — ตรงกับ migration (`- interval '2 months'`) */
export const RECORDER_WINDOW_BACK = 2;

/** ข้อความของ RW001 (ตรงกับ HINT ของฐานข้อมูล) — ใช้ทั้งตรวจก่อนบันทึกและแปล error */
export const RW001_MESSAGE = "หัวหน้างานแก้ไขย้อนหลังได้ไม่เกิน 3 เดือน (เดือนนี้และ 2 เดือนก่อน) · ติดต่อ PM/OM";

/** บทบาทนี้ถูกจำกัดด้วยหน้าต่างแก้ไขไหม (recorder เท่านั้น) */
export function isWindowRestricted(role: UserRole): boolean {
  return role === "recorder";
}

/** เดือนในหน้าต่าง 'YYYY-MM' เรียงใหม่→เก่า (เดือนปัจจุบัน, −1, −2) */
export function recorderWindowMonths(currentMonth: string): string[] {
  const out: string[] = [];
  for (let d = 0; d >= -RECORDER_WINDOW_BACK; d--) out.push(shiftMonth(currentMonth, d));
  return out;
}

/**
 * วันที่ 'YYYY-MM-DD' หรือเดือน 'YYYY-MM' อยู่ในหน้าต่างไหม (เทียบที่ระดับเดือน)
 * · ค่าว่าง = true (ช่องวันที่ว่างมีข้อความ "ยังขาด" ของมันเองอยู่แล้ว) · รูปแบบผิด = false
 */
export function isInRecorderWindow(dateOrMonth: string, currentMonth: string): boolean {
  if (dateOrMonth === "") return true;
  const month = dateOrMonth.slice(0, 7);
  if (!isMonthKey(month)) return false;
  return month >= shiftMonth(currentMonth, -RECORDER_WINDOW_BACK) && month <= currentMonth;
}

/** บทบาทนี้แก้ข้อมูลของวันที่/เดือนนี้ได้ไหม (host ไม่จำกัด) */
export function canEditDated(role: UserRole, dateOrMonth: string, currentMonth: string): boolean {
  return !isWindowRestricted(role) || isInRecorderWindow(dateOrMonth, currentMonth);
}

/** ตัวเลือกช่องเดือนของหน้า /service และ /bait: หัวหน้างาน = 3 เดือนในหน้าต่าง · อื่นๆ = ชุดเดิม (`monthChoices`) */
export function monthOptionsFor(role: UserRole, currentMonth: string): string[] {
  return isWindowRestricted(role) ? recorderWindowMonths(currentMonth) : monthChoices(currentMonth);
}

export interface ResolvedMonth {
  /** เดือนที่หน้าใช้จริง 'YYYY-MM' */
  month: string;
  /** หัวหน้างานขอเดือนนอกหน้าต่างมา (ผ่าน URL) → ใช้เดือนปัจจุบันแทน · ค่า = เดือนที่ขอมา · null = ไม่ได้ปัด */
  clampedFrom: string | null;
}

/**
 * อ่าน `?month=` ตามบทบาท — host/อื่นๆ = เหมือน `resolveMonth` เดิมทุกอย่าง (ผิดรูปแบบ/นอกช่วง = เดือนปัจจุบัน)
 * · หัวหน้างาน: เดือนที่อยู่ในรูปแบบถูกต้องแต่นอกหน้าต่าง → เดือนปัจจุบัน + `clampedFrom` (หน้าแจ้งเหตุผล · ไม่เปิดฟอร์มที่แก้ได้ของเดือนนั้น)
 */
export function resolveMonthForRole(raw: string | undefined, currentMonth: string, role: UserRole): ResolvedMonth {
  if (!raw || !isMonthKey(raw)) return { month: currentMonth, clampedFrom: null };
  const options = monthOptionsFor(role, currentMonth);
  if (options.includes(raw)) return { month: raw, clampedFrom: null };
  return { month: currentMonth, clampedFrom: isWindowRestricted(role) ? raw : null };
}

/** ช่วงหน้าต่างเป็นข้อความ เช่น "ตุลาคม 2026 – ธันวาคม 2026" */
export function recorderWindowLabel(currentMonth: string): string {
  return `${monthLabel(shiftMonth(currentMonth, -RECORDER_WINDOW_BACK))} – ${monthLabel(currentMonth)}`;
}

/** ข้อความแจ้งเมื่อปัดเดือนจาก URL (หัวหน้างาน) */
export function clampNotice(requested: string, currentMonth: string): { title: string; body: string } {
  return {
    title: `เปิดเดือน ${monthLabel(requested)} ไม่ได้ — แสดงเดือน ${monthLabel(currentMonth)} แทน`,
    body: `หัวหน้างานกรอก/แก้ข้อมูลบริการได้เฉพาะ ${recorderWindowLabel(currentMonth)} (เดือนนี้และ 2 เดือนก่อน) · ดูข้อมูลเดือนเก่าได้ที่หน้ารายละเอียดลูกค้า · ต้องการแก้ ติดต่อ PM/OM`,
  };
}

/** ข้อความแจ้งเมื่อเปิดการเข้าเดิมที่วันที่อยู่นอกหน้าต่าง (ดูอย่างเดียว) */
export const READ_ONLY_VISIT_TITLE = "การเข้านี้ดูได้อย่างเดียว";
export function readOnlyVisitBody(currentMonth: string): string {
  return `วันที่เข้าอยู่นอกช่วงที่หัวหน้างานแก้ไขได้ (${recorderWindowLabel(currentMonth)}) — ${RW001_MESSAGE}`;
}

/** ข้อความใต้ช่องวันที่ / รายการ "ยังขาด" เมื่อวันที่ที่กรอกอยู่นอกหน้าต่าง */
export function dateOutsideWindowMessage(currentMonth: string): string {
  return `วันที่เข้าต้องอยู่ใน ${recorderWindowLabel(currentMonth)} — ${RW001_MESSAGE}`;
}
