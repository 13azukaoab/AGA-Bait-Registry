/**
 * ตรรกะปุ่มสลับ "การเข้าครั้งนี้" ในฟอร์ม /service (v0.14.2 · เจ้าของอนุมัติแบบ ก · 10 ธ.ค. 2026) — pure function ทดสอบได้
 *
 * Logic summary:
 *   * `visitType` ของฟอร์มใหม่เลือกได้ 2 แบบ: routine (บริการประจำเดือน · ค่าตั้งต้น) / follow_up (ติดตามผล AG อย่างเดียว)
 *   * follow_up = ซ่อนส่วน IG/IC ทั้งหมด (ปกติทั้งหมด/พบปลวก/เปลี่ยนไม้/งานซ่อม/ตรวจภายใน) เหลือกล่อง AG · วันที่/ทีม/เวลาคงเดิม
 *     บันทึกแบบเดียวกับหน้า /bait (`buildBaitPayload` + `save_service_visit` ประเภท follow_up) ไม่แก้ schema
 *   * สลับเฉพาะการเข้าใหม่ — แก้การเข้าเดิมคงประเภทเดิม (ไม่เปิดสลับ)
 *   * ปิดปุ่ม follow_up เมื่อ: ยังไม่ตั้งสถานี (ตั้งในบริการประจำเดือนก่อน) · ไม่มีกล่อง AG ค้างติดตาม (ไม่มีอะไรให้ติดตาม —
 *     ติดกล่องใหม่ในบริการประจำเดือน หรือกล่องนอกรอบใช้หน้า /bait)
 *   * สลับ routine → follow_up ตอนมีข้อมูล IG/IC กรอกไว้ → ต้องยืนยัน (ข้อมูล IG/IC จะถูกล้าง ไม่ถูกบันทึก)
 *   * เดือนนี้ยังไม่มีบริการประจำเดือน + เลือก follow_up → แถบเตือนส้ม (เลือกผิด = ตกบริการ)
 */
import { parseTimberUnknown } from "./pointText";
import type { FormState, WorkRow } from "./types";

export type EntryMode = "routine" | "follow_up";

/** โหมดติดตามผล AG อย่างเดียวของฟอร์มนี้ (เฉพาะการเข้าใหม่ · ชดเชยไม่มีปุ่มสลับ) */
export function isFollowUpMode(form: Pick<FormState, "visitType" | "isExisting">, makeup: boolean): boolean {
  return !makeup && !form.isExisting && form.visitType === "follow_up";
}

/** แสดงปุ่มสลับไหม: การเข้าใหม่ที่ไม่ใช่ชดเชย */
export function showsEntrySwitch(form: Pick<FormState, "isExisting">, makeup: boolean): boolean {
  return !makeup && !form.isExisting;
}

/** มีข้อมูล IG/IC กรอกไว้ในฟอร์มไหม (สลับเป็นติดตามผล AG แล้วจะถูกล้าง) */
export function hasIgIcData(form: FormState): boolean {
  return (
    form.normal ||
    form.findings.length > 0 ||
    form.timbers.length > 0 ||
    (parseTimberUnknown(form.timberUnknownIg) ?? 1) > 0 ||
    (parseTimberUnknown(form.timberUnknownIc) ?? 1) > 0 ||
    form.works.some((w) => w.type !== "AG") ||
    (form.internalInspection ?? null) !== null
  );
}

/** ฟอร์มหลังสลับเป็น follow_up: ล้างข้อมูล IG/IC · เก็บ AG/วันที่/ทีม/เวลา */
export function toFollowUpPatch(form: FormState): Partial<FormState> {
  const works: WorkRow[] = form.works.filter((w) => w.type === "AG");
  return {
    visitType: "follow_up",
    normal: false,
    findings: [],
    timbers: [],
    works,
    internalInspection: null,
    internalInspectionReason: "",
    timberUnknownIg: form.timberUnknownIg === undefined ? undefined : "",
    timberUnknownIc: form.timberUnknownIc === undefined ? undefined : "",
  };
}

/** เหตุผลที่ปุ่ม "ติดตามผล AG อย่างเดียว" ปิด (null = เปิดได้) */
export function followUpDisabledReason(opts: { needsSetup: boolean; pendingAgCount: number }): string | null {
  if (opts.needsSetup) return "สัญญานี้ยังไม่ได้ตั้งสถานี — ตั้งจำนวนสถานีในบริการประจำเดือนก่อน";
  if (opts.pendingAgCount === 0) return "ไม่มีกล่อง AG ค้างติดตาม — ไม่มีอะไรให้ติดตามผล";
  return null;
}

/** แถบเตือนส้ม: เลือกติดตามผล AG ทั้งที่เดือนนี้ยังไม่มีบริการประจำเดือน */
export function showsNoRoutineWarning(mode: EntryMode, routineCountInMonth: number): boolean {
  return mode === "follow_up" && routineCountInMonth === 0;
}
