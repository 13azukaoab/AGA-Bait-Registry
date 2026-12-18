/**
 * ตรวจฟอร์มก่อนบันทึก (ทำงานฝั่งหน้าจอ · ฐานข้อมูลตรวจซ้ำอีกชั้นเสมอ) — pure function
 *
 * Logic summary (SPEC v1.8 §8.1 "กันลืมกล่อง D10" + "ช่วยผู้ใช้"):
 *   * บังคับ: วันที่ · ทีมอย่างน้อย 1 · เวลาเข้า–ออก (24 ชม. ออกหลังเข้า) · (ลูกค้ายังไม่ตั้งสถานี) จำนวนสถานี
 *   * ไม่บังคับระบุผล IG/IC (เจ้าของตัดสิน 10 พ.ย. — บันทึกได้แม้ไม่พบอะไร) แต่แถวที่เพิ่มต้องครบถูกต้อง
 *   * IG/IC ใช้ "เลขจุดตามการ์ดงาน" = ตัวระบุสถานี (แบบง่าย · เจ้าของตัดสิน 9 ธ.ค. 2026):
 *       - พบปลวก/เปลี่ยนไม้/งานซ่อม: เลขจุดต้องอยู่ใน 1..รวม และสถานีของจุดนั้นยังใช้งาน (pointIndex.ts)
 *       - พบปลวก: 1 แถว = ชนิดเดียว (IG หรือ IC) แต่ใส่ได้หลายจุด "12, 14, 20-22" — ทุกจุดในแถวได้ค่าเดียวกัน
 *         (ชนิดปลวก/เหยื่อ/เคมีผง) · ตอนบันทึกแตกเป็นผลตรวจแถวต่อจุด (pointPayload.ts)
 *       - ชนิด IG/IC ตามที่เลือกในแถว ไม่ตรวจกับข้อมูลเดิม · จุดเดียวกันกรอกคนละชนิดในฟอร์มเดียว = บล็อก (รวมแถวไม่ได้)
 *       - ฝังเพิ่ม: กรอกแค่ "จำนวน" (ระบบให้เลขจุดต่อท้าย N+1 เอง)
 *       - งานเดิมที่ล็อก (เลขต่อชนิดเดิม / ฝังเพิ่มของการเข้านี้) ไม่ตรวจเลข — ส่งกลับเหมือนเดิม ฐานข้อมูลตรวจเอง
 *   * เลขกล่อง AG ตรวจกับ "ชุดเลขที่ใช้งานอยู่" (DECISIONS 2.20 ไม่ใช่ 1..max · ฝังใหม่ใช้เลขเดิมของกล่องที่ถอดได้)
 *   * กล่อง AG ที่ใช้งานทุกจุด: กรอกผลครบ (เหยื่อ + สัดส่วนปลวก) หรือ "ไม่ได้ตรวจจุดนี้" หรือ "ข้ามทุกจุด"
 *   * กันชนกับกติกาฐานข้อมูล (ไม่งั้นได้ SV001/SV002 ตอนบันทึก):
 *       - ผลตรวจสถานีที่ฟอร์มเดียวกันสั่ง "หาย/ถอนออก" หรือ "ฝังใหม่" ไม่ได้ (สถานีฝังใหม่ตรวจรอบหน้า)
 *       - เลขซ้ำระหว่างแถวงานซ่อมชนิดเดียวกันไม่ได้
 *   * M72 หน้าต่างแก้ไขของหัวหน้างาน (`ctx.recorderWindow` = เดือนปัจจุบัน · ส่งเมื่อผู้ใช้เป็น recorder): วันที่เข้านอก
 *     "เดือนนี้ + 2 เดือนก่อน" = รายการ "ยังขาด" (บล็อกก่อนเรียก RPC ใดๆ รวมถึงตั้งสถานีครั้งแรก) + กรอบแดงช่องวันที่ · ข้อความ RW001
 *   * ผลคือ `missing` (รายการ "ยังขาด" กดเลื่อนไปที่ช่อง) + `issues` (ข้อความใต้ช่องรายแถว)
 */
import { dateOutsideWindowMessage, isInRecorderWindow } from "@/lib/service/recorderWindow";
import { parseStationNumbers } from "@/lib/service/stationNumbers";

import { BAIT_CUSTOM_HINT, resolveBait, resolvePowder } from "./bait";
import { isAgPointOff } from "./formState";
import { isOffstation, validateOffstationRow } from "./offstation";
import { baselineStations, buildPointModel, type PointModel } from "./pointIndex";
import { MAX_ADDED_PER_ROW, parseAddedCount, parseTimberUnknown, TIMBER_UNKNOWN_MAX, type PointType } from "./pointText";
import type { InitPlan } from "./setup";
import { baselineIndex, type NumberIndex } from "./stationIndex";
import { isValidTime, workTime } from "./timeInput";
import type { FormState, MissingItem, StationRow, WorkRowDb } from "./types";

/** ดัชนีเลขจุดเมื่อผู้เรียกไม่ส่งมา: สถานีจริง (ย้อนงานซ่อมของการเข้านี้) · ตั้งสถานีครั้งแรก = จุด 1..จำนวนที่จะสร้าง */
function fallbackPointModel(ctx: ValidationContext): PointModel {
  if (ctx.needsSetup && ctx.plan) {
    const n = ctx.plan.igNos.length + ctx.plan.icNos.length;
    return { total: n, inUse: new Set(Array.from({ length: n }, (_, i) => i + 1)) };
  }
  return buildPointModel(ctx.stations, baselineStations(ctx.stations, ctx.savedWorks));
}

export interface ValidationContext {
  stations: readonly StationRow[];
  /** งานซ่อมของการเข้านี้ที่บันทึกไว้แล้ว (แก้การเข้าเดิม) */
  savedWorks: readonly WorkRowDb[];
  /** สัญญายังไม่ตั้งสถานี → ใช้ `plan` แทนสถานีที่โหลดมา */
  needsSetup: boolean;
  plan: InitPlan | null;
  /** เดือนที่เลือกในตัวกรอง 'YYYY-MM' */
  month: string;
  /** สถานีที่มีผลตรวจอยู่แล้วในการเข้านี้ แม้ตอนนี้ไม่ใช่ "ใช้งาน" แล้ว (เช่น "AG-3") — แก้ผลเดิมได้ (หน้า /bait) */
  savedCheckKeys?: ReadonlySet<string>;
  /**
   * ดัชนีเลขจุดตามการ์ดงาน "ก่อนการเข้านี้" (IG/IC) — หน้า /service ส่งมา (pointIndex.ts)
   * ไม่ส่ง = คำนวณจาก `stations` + `savedWorks`
   */
  points?: PointModel;
  /** เลขจุดของสถานีที่มีผลตรวจในการเข้านี้อยู่แล้ว (แก้ผลเดิมได้แม้สถานีหาย/ถอนออกแล้ว) */
  savedCheckPoints?: ReadonlySet<number>;
  /** M72: เดือนปัจจุบัน 'YYYY-MM' เมื่อผู้ใช้เป็นหัวหน้างาน → วันที่เข้าต้องอยู่ในเดือนนี้ + 2 เดือนก่อน · ไม่ส่ง = ไม่จำกัด (host) */
  recorderWindow?: string | null;
}

export interface FindingIssue {
  no?: string;
  group?: string;
  bait?: string;
  powder?: string;
  /** นอกสถานี: ตำแหน่ง / หมายเหตุ */
  spot?: string;
  note?: string;
}
export interface WorkIssue {
  no?: string;
  detail?: string;
  /** กล่อง AG ใหม่ (S) ที่ยังไม่ได้เลือกเหยื่อที่ใส่ — ใช้เฉพาะหน้า /bait (mockup บังคับ · /service ไม่บังคับ) */
  bait?: string;
}
export interface AgIssue {
  bait?: string;
  caste?: string;
}

export interface FormIssues {
  missing: MissingItem[];
  findings: Record<string, FindingIssue>;
  timbers: Record<string, string>;
  works: Record<string, WorkIssue>;
  ag: Record<string, AgIssue>;
  /** ช่องเปลี่ยนไม้ไม่ทราบจุดที่ผิด (ไม่มี = ถูก/ไม่มีช่อง) */
  timberUnknown?: { ig?: string; ic?: string };
  /** คำเตือนที่ไม่บล็อกการบันทึก */
  warnings: string[];
  /** ช่องหัวฟอร์มที่ผิด (ไว้ใส่กรอบแดง) */
  header: { date: boolean; teams: boolean; timeIn: boolean; timeOut: boolean };
  /** ตรวจภายใน (บริการประจำเดือน): ข้อความที่ผิด (ไม่มี = ถูก/ไม่แสดงช่อง) */
  inspection?: { choice?: string; reason?: string };
}

export const INSPECTION_REASON_MAX = 200;

/**
 * ตรวจช่อง "ตรวจภายใน" (v0.14.3 · เจ้าของสั่ง 10 ธ.ค. 2026 · DB M62): เฉพาะ routine
 *   * การเข้าใหม่: ต้องเลือก · ไม่ได้เข้าตรวจ ต้องมีสาเหตุ (≤ 200)
 *   * การเข้าเก่า: บังคับเฉพาะเมื่อผู้ใช้เปลี่ยนค่าช่องนี้ (เทียบ savedInspection) — ที่ยังไม่เคยระบุ/ไม่มีสาเหตุ แก้เรื่องอื่นได้
 */
export function validateInspection(
  form: Pick<FormState, "visitType" | "isExisting" | "internalInspection" | "internalInspectionReason" | "savedInspection">,
): { choice?: string; reason?: string } | null {
  if (form.visitType !== "routine") return null;
  const sel = form.internalInspection ?? null;
  const saved = form.isExisting ? (form.savedInspection ?? null) : null;
  if (sel === true) return null;
  if (sel === null) {
    // การเข้าเก่าที่ไม่เคยระบุและยังไม่ได้เลือก = ไม่บังคับ (ไม่ใช่การเปลี่ยนค่า)
    if (saved && saved.value === null) return null;
    return { choice: "เลือกตรวจภายใน: เข้าตรวจ หรือ ไม่ได้เข้าตรวจ" };
  }
  const reason = (form.internalInspectionReason ?? "").trim();
  if (reason.length > INSPECTION_REASON_MAX) return { reason: `สาเหตุยาวเกิน ${INSPECTION_REASON_MAX} ตัวอักษร` };
  if (reason !== "") return null;
  // ไม่ได้เข้าตรวจ + ไม่มีสาเหตุ: การเข้าเก่าที่ "ไม่ได้เข้าตรวจ ไม่มีสาเหตุ" อยู่แล้วและไม่ได้เปลี่ยนค่า = ผ่าน
  if (saved && saved.value === false && saved.reason.trim() === "") return null;
  return { reason: "ระบุสาเหตุที่ไม่ได้เข้าตรวจภายใน" };
}

/** เลขสถานีเดี่ยว (พบปลวก) — จำนวนเต็มบวก */
export function parseSingleNumber(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}

/** ชุดเลขของงานซ่อมแต่ละแถวที่ผ่านการอ่าน (แถวอ่านไม่ได้ = ไม่นับ) */
function workNumbers(noText: string): number[] | null {
  const r = parseStationNumbers(noText);
  return r.ok && r.numbers.length > 0 ? r.numbers : null;
}

export function validateForm(form: FormState, ctx: ValidationContext): FormIssues {
  const out: FormIssues = {
    missing: [],
    findings: {},
    timbers: {},
    works: {},
    ag: {},
    warnings: [],
    header: { date: false, teams: false, timeIn: false, timeOut: false },
  };
  const add = (message: string, field: string) => out.missing.push({ message, field });

  // ---------- หัวฟอร์ม ----------
  if (!form.visitDate) {
    out.header.date = true;
    add("วันที่เข้า", "date");
  } else if (form.visitDate.slice(0, 7) !== ctx.month) {
    out.warnings.push(
      "วันที่เข้าไม่อยู่ในเดือนที่เลือกทางซ้าย — บันทึกได้ แต่รายนี้จะยังขึ้น “ยังไม่กรอก” ของเดือนที่เลือก",
    );
  }
  if (form.visitDate && ctx.recorderWindow && !isInRecorderWindow(form.visitDate, ctx.recorderWindow)) {
    out.header.date = true;
    add(dateOutsideWindowMessage(ctx.recorderWindow), "date");
  }
  if (form.teamIds.length === 0) {
    out.header.teams = true;
    add("ทีมที่เข้า (เลือกอย่างน้อย 1 ทีม)", "teams");
  }
  if (!form.timeIn) {
    out.header.timeIn = true;
    add("เวลาเข้า", "timeIn");
  }
  if (!form.timeOut) {
    out.header.timeOut = true;
    add("เวลาออก", "timeOut");
  }
  if (form.timeIn && form.timeOut) {
    const wt = workTime(form.timeIn, form.timeOut);
    if (wt.status === "badFormat") {
      if (!isValidTime(form.timeIn)) out.header.timeIn = true;
      if (!isValidTime(form.timeOut)) out.header.timeOut = true;
      add("เวลาเข้า/ออกต้องเป็นรูปแบบ 24 ชม. เช่น 09:30", "timeIn");
    } else if (wt.status === "notAfter") {
      out.header.timeOut = true;
      add("เวลาออกต้องหลังเวลาเข้า", "timeOut");
    }
  } else {
    if (form.timeIn && !isValidTime(form.timeIn)) out.header.timeIn = true;
    if (form.timeOut && !isValidTime(form.timeOut)) out.header.timeOut = true;
  }

  // ---------- ตรวจภายใน (เฉพาะบริการประจำเดือน) ----------
  const inspection = validateInspection(form);
  if (inspection) {
    out.inspection = inspection;
    add(inspection.choice ?? inspection.reason ?? "ตรวจภายใน", "inspection");
  }

  // ---------- ตั้งสถานีครั้งแรก ----------
  if (ctx.needsSetup) {
    for (const e of ctx.plan?.errors ?? ["ยังไม่ได้ระบุจำนวนสถานี"]) add(e, "setup");
  }

  // กล่อง AG ยังใช้เลขกล่อง (ต่อชนิด) · IG/IC ใช้เลขจุดตามการ์ดงาน (ดัชนี "ก่อนการเข้านี้")
  const baseline: NumberIndex =
    ctx.needsSetup && ctx.plan ? ctx.plan.index : baselineIndex(ctx.stations, ctx.savedWorks);
  const pm: PointModel = ctx.points ?? fallbackPointModel(ctx);
  const total = pm.total;
  const list = (xs: number[]) => xs.slice(0, 8).join(", ");

  // ---------- งานซ่อม / ฝังเพิ่ม (ตรวจก่อน เพราะผลตรวจต้องรู้ว่าเลขไหนหาย) ----------
  const removedAg = new Set<number>();
  const removedPts = new Set<number>();
  for (const w of form.works) {
    if (w.saved?.locked || w.kind !== "lost" && w.kind !== "withdrawn") continue;
    const nums = workNumbers(w.noText);
    if (!nums) continue;
    for (const n of nums) (w.type === "AG" ? removedAg : removedPts).add(n);
  }

  /** เลขจุดที่ลงผล/งานซ่อมได้: 1..รวม และสถานียังใช้งาน (ผล/งานเดิมของการเข้านี้ที่ยังเลขเดิม แก้ได้แม้สถานีไม่ใช้งานแล้ว) */
  const pointProblem = (p: number, alreadySaved: boolean): string | null => {
    if (p > total) return `เลขจุดเกินจำนวนจุดบนการ์ด (มี ${total} จุด)`;
    if (!pm.inUse.has(p) && !alreadySaved) return "จุดนี้ไม่ได้ใช้งานแล้ว (หาย/ถอนออก)";
    return null;
  };

  let worksBad = 0;
  const seen: Record<string, Set<number>> = {};
  for (const w of form.works) {
    const issue: WorkIssue = {};
    const isPoint = w.type !== "AG";
    if (w.saved?.locked) {
      // งานเดิมที่ล็อก — ส่งเลขเดิม ฐานข้อมูลตรวจเอง
    } else if (isPoint && w.kind === "added") {
      // ฝังเพิ่ม IG/IC: กรอกแค่จำนวน ระบบให้เลขจุดต่อท้าย (N+1) เอง
      if (parseAddedCount(w.noText) === null) issue.no = `พิมพ์จำนวนสถานีที่ฝังเพิ่ม (1–${MAX_ADDED_PER_ROW})`;
    } else {
      const parsed = parseStationNumbers(w.noText);
      const word = isPoint ? "เลขจุด" : "เลขสถานี";
      if (w.noText.trim() === "") issue.no = `พิมพ์${word}`;
      else if (!parsed.ok) issue.no = parsed.error;
      else if (parsed.numbers.length === 0) issue.no = `พิมพ์${word}`;
      else {
        const isAdd = w.kind === "added";
        const clash: number[] = [];
        const missingNos: number[] = [];
        let pointMsg: string | null = null;
        for (const n of parsed.numbers) {
          if (!isPoint) {
            if (isAdd) {
              // ฝังใหม่ใช้เลขเดิมของกล่องที่ถอดได้ (2.20) แต่ห้ามชนกล่องที่ยังใช้งาน
              if (baseline.AG.has(n) && !removedAg.has(n)) clash.push(n);
            } else if (!baseline.AG.has(n)) missingNos.push(n);
          } else if (!pointMsg) {
            // v0.13.7: เลขที่งานเดิมของการเข้านี้บันทึกไว้อยู่แล้ว (ยังเหมือนตอนโหลด) ไม่ตรวจสถานะปัจจุบันซ้ำ
            // — จุดอาจถูกบันทึกหาย/ถอนในการเข้าครั้งหลัง แต่การแก้การเข้าเก่าต้องบันทึกได้ (ยังตรวจช่วง 1..รวมอยู่)
            const b = pointProblem(n, w.saved?.byPoint === true && w.saved.stationNos.includes(n));
            if (b) pointMsg = `จุด ${n}: ${b}`;
          }
        }
        if (clash.length) issue.no = `ซ้ำกับสถานีที่ใช้งานอยู่: ${list(clash)}`;
        if (missingNos.length) issue.no = `ไม่พบสถานี ${w.type} เลขนี้ที่ใช้งานอยู่: ${list(missingNos)}`;
        if (pointMsg) issue.no = pointMsg;
        // เลขซ้ำระหว่างแถว (IG/IC: เลขจุดไม่ซ้ำข้ามชนิด · AG: ต่อชนิด) เช่น หายซ้ำ 2 แถว
        const group = w.kind === "added" ? "add" : w.kind === "lost" || w.kind === "withdrawn" ? "rm" : w.kind;
        const set = (seen[`${isPoint ? "PT" : "AG"}:${group}`] ??= new Set());
        const dup = parsed.numbers.filter((n) => set.has(n));
        if (dup.length && !issue.no) issue.no = `เลขซ้ำกับแถวอื่น: ${list(dup)}`;
        parsed.numbers.forEach((n) => set.add(n));
      }
    }
    if ((w.kind === "lost" || w.kind === "other") && w.detail.trim() === "") {
      issue.detail = w.kind === "lost" ? "ระบุรายละเอียด เช่น อุปกรณ์ไม่พอซ่อมรอบนี้" : "ระบุว่าเกิดอะไรขึ้น";
    }
    if (issue.no || issue.detail) {
      out.works[w.id] = issue;
      worksBad += 1;
    }
  }
  if (worksBad) add(`งานซ่อม/ฝังเพิ่ม: ${worksBad} แถวยังไม่ครบ/ไม่ถูกต้อง`, "works");

  // ---------- พบปลวก (เลขจุดตามการ์ดงาน) ----------
  const blocked = (p: number): string | null => {
    if (removedPts.has(p)) return "จุดนี้ถูกบันทึกว่าหาย/ถอนออกในฟอร์มเดียวกัน — ลงผลตรวจไม่ได้";
    return pointProblem(p, ctx.savedCheckPoints?.has(p) === true);
  };
  /** ชนิดของแต่ละจุดในฟอร์มนี้ (พบปลวก + เปลี่ยนไม้ของจุดเดียวกันรวมเป็นผลตรวจแถวเดียว ชนิดต้องตรงกัน) */
  const formType = new Map<number, PointType>();
  const conflictOf = (p: number, type: PointType): string | null => {
    const prev = formType.get(p);
    if (prev && prev !== type) return `จุด ${p} กรอกเป็นทั้ง ${prev} และ ${type} ในฟอร์มนี้ — แก้ให้เป็นชนิดเดียวกัน`;
    formType.set(p, type);
    return null;
  };

  let findingsBad = 0;
  const seenFinding = new Set<number>();
  for (const f of form.findings) {
    // นอกสถานี (ในอาคาร/นอกอาคาร): ไม่มีเลขจุด/เหยื่อ — ตรวจตำแหน่ง/ชนิดปลวก/เคมีผง (offstation.ts)
    if (isOffstation(f)) {
      const off = validateOffstationRow(f);
      if (off) {
        out.findings[f.key] = off;
        findingsBad += 1;
      }
      continue;
    }
    const issue: FindingIssue = {};
    const parsed = parseStationNumbers(f.noText);
    if (f.noText.trim() === "" || (parsed.ok && parsed.numbers.length === 0)) {
      issue.no = "พิมพ์เลขจุดตามการ์ดงาน (หลายจุดคั่นด้วย , หรือช่วงด้วย - เช่น 12, 14, 20-22)";
    } else if (!parsed.ok) issue.no = parsed.error;
    else {
      const many = parsed.numbers.length > 1;
      for (const n of parsed.numbers) {
        const b = blocked(n) ?? conflictOf(n, f.type);
        if (b) {
          issue.no = many ? `จุด ${n}: ${b}` : b;
          break;
        }
        if (seenFinding.has(n)) {
          issue.no = many ? `จุด ${n} อยู่ในรายการแล้ว` : "จุดนี้อยู่ในรายการแล้ว";
          break;
        }
      }
      for (const n of parsed.numbers) seenFinding.add(n);
    }
    if (f.group === "") issue.group = "เลือกชนิดปลวก";
    else if (f.group === "subterranean") {
      const bait = resolveBait(f.baitSelect, f.baitCustom);
      if (bait.status === "unset") issue.bait = "เลือกปริมาณเหยื่อ";
      else if (bait.status === "invalid") issue.bait = bait.message;
    } else {
      const powder = resolvePowder(f.powderText);
      if (powder.status !== "ok") issue.powder = "ใส่จำนวนจุดเคมีผง (อย่างน้อย 1 จุด)";
    }
    if (Object.keys(issue).length) {
      out.findings[f.key] = issue;
      findingsBad += 1;
    }
  }
  if (findingsBad) add(`พบปลวก: ${findingsBad} แถวยังไม่ครบ/ไม่ถูกต้อง`, "findings");

  // ---------- เปลี่ยนไม้ (เลขจุดตามการ์ดงาน) ----------
  let timbersBad = 0;
  for (const t of form.timbers) {
    const parsed = parseStationNumbers(t.noText);
    let msg: string | undefined;
    if (t.noText.trim() === "" || (parsed.ok && parsed.numbers.length === 0)) msg = "พิมพ์เลขจุดตามการ์ดงาน";
    else if (!parsed.ok) msg = parsed.error;
    else {
      for (const n of parsed.numbers) {
        const b = blocked(n) ?? conflictOf(n, t.type);
        if (b) {
          msg = `จุด ${n}: ${b}`;
          break;
        }
      }
    }
    if (msg) {
      out.timbers[t.key] = msg;
      timbersBad += 1;
    }
  }
  if (timbersBad) add(`เปลี่ยนไม้: ${timbersBad} แถวยังไม่ครบ/ไม่ถูกต้อง`, "timbers");

  // ---------- เปลี่ยนไม้ไม่ทราบจุด (มีเฉพาะฟอร์มที่มีช่องนี้) ----------
  const unknownIssue: { ig?: string; ic?: string } = {};
  if (form.timberUnknownIg !== undefined && parseTimberUnknown(form.timberUnknownIg) === null) {
    unknownIssue.ig = `จำนวนเต็ม 0–${TIMBER_UNKNOWN_MAX}`;
  }
  if (form.timberUnknownIc !== undefined && parseTimberUnknown(form.timberUnknownIc) === null) {
    unknownIssue.ic = `จำนวนเต็ม 0–${TIMBER_UNKNOWN_MAX}`;
  }
  if (unknownIssue.ig || unknownIssue.ic) {
    out.timberUnknown = unknownIssue;
    add(`เปลี่ยนไม้ไม่ทราบจุด: ต้องเป็นจำนวนเต็ม 0–${TIMBER_UNKNOWN_MAX}`, "timbers");
  }

  // ---------- กล่อง AG (กันลืมกล่อง D10) ----------
  const agMissingNos: number[] = [];
  for (const p of form.ag) {
    if (isAgPointOff(p, form.skipAllAg)) continue;
    const issue: AgIssue = {};
    const bait = resolveBait(p.baitSelect, p.baitCustom);
    if (bait.status === "unset") issue.bait = "เลือกปริมาณเหยื่อ";
    else if (bait.status === "invalid") issue.bait = bait.message || BAIT_CUSTOM_HINT;
    if (p.caste === "") issue.caste = "เลือกสัดส่วนปลวก";
    if (issue.bait || issue.caste) {
      out.ag[p.stationId] = issue;
      agMissingNos.push(p.no ?? 0);
    }
  }
  if (agMissingNos.length) {
    add(
      `กล่อง AG จุดที่ ${agMissingNos.join(", ")} ยังไม่กรอก (หรือติ๊ก “ไม่ได้ตรวจจุดนี้”)`,
      "ag",
    );
  }

  return out;
}
