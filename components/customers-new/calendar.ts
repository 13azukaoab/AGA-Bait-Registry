/**
 * ตรรกะปฏิทินงานรายวันของหน้าเปิดงาน (/customers/new) — pure function ไม่ผูก UI/DB เพื่อทดสอบง่าย
 *
 * Logic summary:
 *   * งานตั้งบนวันที่ตาม "วันที่นัดบริการครั้งแรก" (`firstServiceDate`) ตามหัวข้อ mockup "ปฏิทินงานรายวัน (ตามวันที่บริการ)"
 *   * ไม่มีวันนัด = "รอนัดบริการ" (นับแยก ไม่ขึ้นปฏิทิน) · วันนัดที่ตกนอกเดือนที่เลือก = นับแยก (ไม่ขึ้นปฏิทินของเดือนนี้)
 *   * สัญญานำเข้า (importBatch ไม่ว่าง) นับเหมือนสัญญาปกติ — ติดป้าย `imported` ให้ popup แสดงเท่านั้น
 *   * ตารางสัปดาห์เริ่มวันอาทิตย์ (ตาม mockup: อา จ อ พ พฤ ศ ส) · วันของเดือนเป็นวันที่ในปฏิทิน (ไม่มีเวลา)
 *     จึงคำนวณด้วย UTC ล้วน ไม่พึ่งเขตเวลาของเครื่อง — ตรงกับ Asia/Bangkok เสมอ
 *   * ภายในวันเรียงตามเวลา (ว่าง = ท้ายสุด) แล้วตามเลขที่สัญญา
 */
import type { Tier } from "@/lib/rules";

import type { SaleType } from "./types";

/** กลุ่มสี Tier ของป้าย (XXL ใช้กลุ่ม XL — Dashboard นับ XXL รวม XL · DECISIONS 2.112) */
export type TierGroup = "s" | "m" | "l" | "xl";

/** งานหนึ่งรายการบนปฏิทิน */
export interface CalendarJob {
  id: string;
  contractNo: string;
  customerName: string;
  branchName: string;
  /** สาขา/เขตของสัญญา ("" = ไม่ทราบ) — ใช้กรองด้วย `calendarFilters.ts` */
  branchId: string;
  zoneId: string;
  /** ทีมที่ผูกกับงาน (contract_teams) · ว่างได้ */
  teamIds: string[];
  saleType: SaleType;
  /** วันที่นัดบริการ 'YYYY-MM-DD' (ว่าง = รอนัด) */
  date: string;
  /** 'HH:MM' หรือว่าง */
  time: string;
  /** Tier ที่คำนวณได้ (null = ข้อมูลไม่ครบ) */
  tier: Tier | null;
  termMonths: number;
  imported: boolean;
}

export interface CalendarFilter {
  sale: "all" | SaleType;
  tier: "all" | TierGroup;
}

export interface MonthGroups {
  /** key = 'YYYY-MM-DD' ของวันในเดือน · เรียงงานตามเวลาแล้ว */
  byDay: Map<string, CalendarJob[]>;
  /** จำนวนงานที่ขึ้นปฏิทิน (วันนัดอยู่ในเดือนนี้) */
  inMonth: number;
  /** รอนัดบริการ (ไม่มีวันนัด/วันนัดไม่ใช่วันจริง) */
  pending: number;
  /** มีวันนัดแต่ตกนอกเดือนที่เลือก */
  outside: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** จำนวนวันของเดือน 'YYYY-MM' (28/29/30/31) */
export function daysInMonth(month: string): number {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 'YYYY-MM-DD' ของวันที่ `day` ในเดือน */
export function isoOfDay(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** วันจริงในปฏิทิน (กัน 2026-02-31) */
export function isRealDate(iso: string): boolean {
  if (!ISO_DATE.test(iso)) return false;
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * ตารางสัปดาห์ของเดือน (เริ่มวันอาทิตย์) — แต่ละสัปดาห์ยาว 7 ช่อง · `null` = ช่องว่างหัว/ท้ายเดือน
 * ค่าในช่อง = 'YYYY-MM-DD'
 */
export function buildMonthWeeks(month: string): (string | null)[][] {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 = อาทิตย์
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= daysInMonth(month); d++) cells.push(isoOfDay(month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** เรียงตามเวลา (ว่างท้ายสุด) แล้วเลขที่สัญญา */
export function compareJobs(a: CalendarJob, b: CalendarJob): number {
  if (a.time !== b.time) {
    if (!a.time) return 1;
    if (!b.time) return -1;
    return a.time < b.time ? -1 : 1;
  }
  return a.contractNo.localeCompare(b.contractNo, "th");
}

/** จัดงานลงวัน (เดือนที่เลือก) · แยกนับรอนัด / นอกเดือน */
export function groupJobsByDay(jobs: CalendarJob[], month: string): MonthGroups {
  const byDay = new Map<string, CalendarJob[]>();
  let inMonth = 0;
  let pending = 0;
  let outside = 0;
  for (const job of jobs) {
    if (!isRealDate(job.date)) {
      pending++;
      continue;
    }
    if (job.date.slice(0, 7) !== month) {
      outside++;
      continue;
    }
    inMonth++;
    const list = byDay.get(job.date);
    if (list) list.push(job);
    else byDay.set(job.date, [job]);
  }
  for (const list of byDay.values()) list.sort(compareJobs);
  return { byDay, inMonth, pending, outside };
}

export function tierGroupOf(tier: Tier | null): TierGroup | null {
  if (tier === null) return null;
  if (tier === "XXL") return "xl";
  return tier.toLowerCase() as TierGroup;
}

/** ตัวกรองปฏิทิน (ประเภทงาน + กลุ่ม Tier) · งานที่ Tier ไม่ทราบจะหายเมื่อเลือกกลุ่ม Tier เฉพาะ */
export function filterJobs(jobs: CalendarJob[], filter: CalendarFilter): CalendarJob[] {
  return jobs.filter(
    (j) =>
      (filter.sale === "all" || j.saleType === filter.sale) &&
      (filter.tier === "all" || tierGroupOf(j.tier) === filter.tier),
  );
}

/** ระดับความหนาแน่น 0–4 (เกณฑ์เดียวกับ mockup: 0 · 1–2 · 3–4 · 5–7 · 8+) */
export function heatLevel(n: number): 0 | 1 | 2 | 3 | 4 {
  if (n <= 0) return 0;
  if (n <= 2) return 1;
  if (n <= 4) return 2;
  if (n <= 7) return 3;
  return 4;
}
