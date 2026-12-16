/**
 * ยืนยัน "IG / IC ปกติทั้งหมด" (M72 · แบบ ค · เจ้าของอนุมัติ 16 ธ.ค. 2026) — pure function ล้วน
 * เอกสารออกแบบ: docs/superpowers/specs/2026-12-16-ig-ic-normal-confirm-design.md
 * แหล่งความจริงของด่าน: supabase/migrations/20261217100000_ig_ic_all_normal.sql (IG001)
 *
 * Logic summary:
 *   * `hasIgIcActivity(form)` = การเข้านี้มีรายการ IG/IC อย่างใดอย่างหนึ่ง — ตรงกับด่าน IG001 ทีละเงื่อนไข:
 *       - แถวพบปลวก (สถานี) → DB: ผลตรวจ IG/IC ที่มี พบปลวก / ใส่เหยื่อ > 0 / เคมีผง (แถวพบปลวกมีชนิดปลวกเสมอ)
 *       - แถวพบปลวกนอกสถานี → DB: visit_offstation_findings
 *       - แถวเปลี่ยนไม้ → DB: timber_replaced
 *       - ไม้ไม่ทราบจุด IG/IC > 0 (พิมพ์ค่าที่อ่านไม่ได้ = ถือว่ามี) → DB: timber_unknown_*_pcs > 0
 *       - งานซ่อม/ฝังเพิ่ม IG/IC ทุกชนิด (รวมแถวล็อกเดิม) → DB: station_works IG/IC
 *     ตรงกันได้เพราะหน้า /service ส่ง point_checks / works / offstation_findings / timber_unknown "ชุดเต็ม" ทุกครั้ง
 *     → สิ่งที่เหลือในฐานข้อมูลหลังบันทึก = สิ่งที่อยู่ในฟอร์มพอดี (ใช้ตัวเดียวกันล็อกปุ่ม "ปกติทั้งหมด")
 *   * `payloadHasIgIcActivity(payload)` = เงื่อนไขเดียวกันแต่อ่านจาก payload (เขียนตาม SQL ตรงๆ ไว้ทดสอบว่าตรงกับฟอร์ม)
 *   * ค่าที่ส่ง `ig_ic_all_normal` (ส่งทุกครั้งทุกทางบันทึกของ /service — DB ตรวจ "ค่าสุดท้าย" ไม่ใช่ค่าที่ส่ง):
 *       follow_up (ติดตามผล AG อย่างเดียว) = null · อื่น = กดปกติแล้ว และ ไม่มีรายการ IG/IC
 *       → มีรายการ = false เสมอ (เปิดรายที่เก็บ true แล้วเพิ่มพบปลวก → ส่ง false ไม่ติด IG001)
 *   * `needsNormalConfirm`: ไม่ใช่ follow_up + ยังไม่กดปกติ + ไม่มีรายการ IG/IC → ถาม "ทุกจุดปกติใช่ไหม" ก่อนบันทึก
 *   * สรุปหลังบันทึก (`igIcSaveSummary` · ต่อท้ายข้อความ "บันทึกแล้ว"):
 *       N "ปกติ N จุด" = จุด IG/IC ที่ใช้งาน (ก่อนการเข้านี้) − จุดที่มีรายการในการเข้านี้
 *         (เลขจุดใน point_checks = พบปลวก/เหยื่อ/เคมีผง/เปลี่ยนไม้ · เลขจุดในงาน IG/IC แบบเลขจุด ยกเว้นฝังเพิ่ม)
 *         จุดฝังเพิ่มใหม่ไม่นับ · พบปลวกนอกสถานีไม่ลด N · งานเลขต่อชนิดแบบเก่า (ล็อก) ไม่ลด N (ไม่รู้เลขจุด)
 *       X "พบปลวก X" = จำนวนจุด IG/IC ที่มีชนิดปลวก (ไม่ซ้ำ) + จำนวนรายการพบปลวกนอกสถานี
 */
import { parseTimberUnknown } from "./pointText";
import type { FormState } from "./types";

/** ส่วนของ payload ที่ด่าน IG001 ดู (โครงเดียวกับ PointSavePayload — แยก type ไว้กัน import วน) */
export interface IgIcPayloadView {
  point_checks: readonly {
    point_no: number;
    termite_group: string | null;
    termite_caste: string | null;
    bait_added_g: number | null;
    powder_points: number | null;
    timber_replaced: boolean;
  }[];
  works: readonly { kind: string; station_type: string; point_nos?: readonly number[] }[];
  offstation_findings: readonly unknown[];
  timber_unknown?: { ig_pcs: number; ic_pcs: number };
}

type ActivityForm = Pick<FormState, "findings" | "timbers" | "works" | "timberUnknownIg" | "timberUnknownIc">;

/** ไม้ไม่ทราบจุด > 0 (ค่าที่อ่านไม่ได้ถือว่ามี — ฟอร์มจะฟ้องเองก่อนบันทึก) */
export function hasTimberUnknown(form: Pick<FormState, "timberUnknownIg" | "timberUnknownIc">): boolean {
  return (parseTimberUnknown(form.timberUnknownIg) ?? 1) > 0 || (parseTimberUnknown(form.timberUnknownIc) ?? 1) > 0;
}

/** การเข้านี้มีพบปลวก / เปลี่ยนไม้ (รวมไม่ทราบจุด) / งานซ่อม IG-IC อยู่ไหม (= ด่าน IG001) */
export function hasIgIcActivity(form: ActivityForm): boolean {
  return (
    form.findings.length > 0 ||
    form.timbers.length > 0 ||
    hasTimberUnknown(form) ||
    form.works.some((w) => w.type !== "AG")
  );
}

/** เงื่อนไขด่าน IG001 อ่านจาก payload (ตาม SQL ทีละข้อ) */
export function payloadHasIgIcActivity(p: IgIcPayloadView): boolean {
  return (
    p.point_checks.some(
      (c) =>
        c.termite_group !== null ||
        c.termite_caste !== null ||
        (c.bait_added_g ?? 0) > 0 ||
        c.powder_points !== null ||
        c.timber_replaced,
    ) ||
    (p.timber_unknown !== undefined && (p.timber_unknown.ig_pcs > 0 || p.timber_unknown.ic_pcs > 0)) ||
    p.works.some((w) => w.station_type === "IG" || w.station_type === "IC") ||
    p.offstation_findings.length > 0
  );
}

/** ค่า `ig_ic_all_normal` ที่ส่ง: follow_up = null · อื่น = กดปกติแล้ว และไม่มีรายการ IG/IC */
export function igIcNormalToSend(form: ActivityForm & Pick<FormState, "normal" | "visitType">): boolean | null {
  if (form.visitType === "follow_up") return null;
  return form.normal === true && !hasIgIcActivity(form);
}

/** ต้องถาม "ทุกจุดปกติใช่ไหม" ก่อนบันทึกไหม */
export function needsNormalConfirm(form: ActivityForm & Pick<FormState, "normal">, followUp: boolean): boolean {
  return !followUp && !form.normal && !hasIgIcActivity(form);
}

export interface IgIcSaveSummary {
  /** N — จุด IG/IC ที่ปกติ */
  normal: number;
  /** X — จุดที่พบปลวก + รายการพบปลวกนอกสถานี */
  termite: number;
}

/** สรุปหลังบันทึก จาก payload ที่ส่งจริง + เลขจุดที่ใช้งานก่อนการเข้านี้ */
export function igIcSaveSummary(p: IgIcPayloadView, inUse: ReadonlySet<number>): IgIcSaveSummary {
  const touched = new Set<number>();
  const termite = new Set<number>();
  for (const c of p.point_checks) {
    const hasResult =
      c.termite_group !== null || c.termite_caste !== null || (c.bait_added_g ?? 0) > 0 || c.powder_points !== null || c.timber_replaced;
    if (hasResult) touched.add(c.point_no);
    if (c.termite_group !== null) termite.add(c.point_no);
  }
  for (const w of p.works) {
    if (w.kind === "added" || !w.point_nos) continue;
    for (const n of w.point_nos) touched.add(n);
  }
  let normal = 0;
  for (const n of inUse) if (!touched.has(n)) normal += 1;
  return { normal, termite: termite.size + p.offstation_findings.length };
}

/** ข้อความต่อท้าย "บันทึกแล้ว" — " · ปกติ N จุด · พบปลวก X" */
export function summaryText(s: IgIcSaveSummary): string {
  return ` · ปกติ ${s.normal} จุด · พบปลวก ${s.termite}`;
}

/** ข้อความในกล่องถาม (ลูกค้า · สัญญา · N) */
export function confirmNormalMessage(customerName: string, contractNo: string, points: number): string {
  return (
    `ลูกค้า ${customerName || "-"} · สัญญา ${contractNo || "-"} — ยังไม่ได้กรอกพบปลวก เปลี่ยนไม้ หรืองานซ่อม IG/IC ` +
    `และยังไม่ได้กด “IG / IC ปกติทั้งหมด” · ถ้ากด “ใช่” ระบบจะบันทึกว่า ${points} จุดปกติ`
  );
}
