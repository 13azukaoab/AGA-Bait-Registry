/**
 * สถานะสัญญาในผลค้นหา — "ค้นหาสัญญาจบแล้ว" (/bait + ช่องค้นหา /service · HQ#3 15 ธ.ค. 2026)
 *
 * Logic summary:
 *   * ผลค้นหาแสดงสัญญาทุกสถานะ (RLS ตัดสินว่าเห็นแถวไหน) แล้วบอก "เหตุผล" + "ทางไปต่อ" แทนการซ่อน
 *   * ลำดับตัดสิน: ยกเลิก → ปิดแล้ว → พักสัญญา → ยังไม่เริ่ม → อยู่ในเดือนบริการ → จบสัญญาแล้ว
 *   * เดือนบริการ = เดือนเริ่ม + term_months (กฎข้อ 5) · end_date ใช้แสดงในป้ายเท่านั้น
 *   * ปิดแล้ว / ยกเลิก / พัก / ยังไม่เริ่ม = ดูอย่างเดียว (actions ว่าง) — Q7 (a): หลัง closed ดูอย่างเดียว
 *   * จบสัญญาแล้ว:
 *       - ยังไม่ตั้งสถานี → setup_stations (ตั้งก่อน แล้วค่อยกรอกเดือนบริการสุดท้าย)
 *       - ตั้งแล้ว → open_last_month (Q8 a: host + recorder ในขอบเขต · ด่านกำหนดเวลาเดิมอยู่ที่ฐานข้อมูล)
 *       - กล่อง AG: ag_follow_up ได้เมื่อสถานะ active / expired_pending_collection (Q7 a)
 *       - สิทธิ์บริการหลังหมดสัญญา (ฟีเจอร์ 1): ใช้ได้เมื่อไม่ถูกเพิกถอน · เหลือ > 0 · ไม่เลยวันหมดสิทธิ์
 *         · สัญญายังไม่ถูกต่ออายุ (Q5 a)
 *   * ฟังก์ชันนี้แค่ "แนะนำ" ปุ่มให้หน้าจอ — สิทธิ์จริงบังคับที่ฐานข้อมูล (RLS / RPC) เสมอ
 */
import type { Contract } from "./types";
import { monthOf } from "./date";
import { defaultEndDateForTerm, serviceMonthsForTerm } from "./term";
import { isPausedMonth } from "./pauseMonth";

export type ContractStatus = "active" | "expired_pending_collection" | "closed" | "cancelled" | "paused";

/** สิทธิ์บริการหลังหมดสัญญา (ฟีเจอร์ 1 · ตาราง contract_post_term_grants) */
export interface PostTermGrantSummary {
  /** จำนวนครั้งที่ยังเหลือ (ให้ − ใช้ไปแล้ว) */
  remaining: number;
  /** 'YYYY-MM-DD' · ว่าง = ไม่มีวันหมดสิทธิ์ */
  validUntil?: string;
  revoked: boolean;
}

export interface ServiceStateInput {
  contract: Contract & { status: ContractStatus };
  /** เดือนที่ผู้ใช้เลือก 'YYYY-MM' หรือ 'YYYY-MM-01' */
  month: string;
  /** วันนี้ (เวลาไทย) 'YYYY-MM-DD' — ใช้ตรวจวันหมดสิทธิ์ */
  today: string;
  /** contracts.stations_initialized_at มีค่า */
  stationsInitialized: boolean;
  /** จำนวนกล่อง AG ที่ยังอยู่หน้างาน · ไม่ส่ง = ไม่รู้ (ไม่แสดงหมายเหตุ) */
  liveAgCount?: number;
  /** มีสัญญาต่ออายุที่ยังไม่ยกเลิก → เลขที่สัญญาใหม่ */
  renewedByContractNo?: string;
  postTermGrant?: PostTermGrantSummary | null;
}

export type ServiceStateCode = "in_term" | "not_started" | "ended" | "paused" | "closed" | "cancelled";
export type ServiceStateNote = "no_stations" | "no_ag" | "renewed" | "post_term_grant";
export type ServiceStateAction =
  | "open_month" // กรอกผลบริการเดือนที่เลือก
  | "open_last_month" // ไปกรอกเดือนบริการสุดท้าย (ย้อนหลัง)
  | "setup_stations" // ตั้งค่าสถานี (initialize_contract_stations)
  | "ag_follow_up" // บันทึกกล่อง AG นอกรอบ (/bait)
  | "record_post_term"; // บันทึกบริการหลังหมดสัญญา (ฟีเจอร์ 1)

export interface ServiceState {
  code: ServiceStateCode;
  notes: ServiceStateNote[];
  /** เรียงตามความสำคัญ — ตัวแรก = ปุ่มหลัก */
  actions: ServiceStateAction[];
  /** 'YYYY-MM-DD' (contracts.end_date หรือ วันเริ่ม + N เดือน − 1 วัน) */
  endDate: string;
  /** 'YYYY-MM' */
  lastServiceMonth: string;
  /** ป้ายภาษาไทย เช่น "จบสัญญา 08/12/2026 · ไม่มีกล่อง AG ในระบบ" */
  label: string;
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY' (ค.ศ.) */
function dmy(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function grantUsable(input: ServiceStateInput): boolean {
  const g = input.postTermGrant;
  if (!g || g.revoked || g.remaining <= 0) return false;
  if (g.validUntil && g.validUntil < input.today) return false;
  return !input.renewedByContractNo;
}

export function contractServiceState(input: ServiceStateInput): ServiceState {
  const { contract, stationsInitialized } = input;
  const month = monthOf(input.month);
  const months = serviceMonthsForTerm(contract.startDate, contract.termMonths);
  // term_months ≥ 1 เสมอ (CHECK 1..36) → มีอย่างน้อย 1 เดือน
  const firstServiceMonth = months[0] as string;
  const lastServiceMonth = months[months.length - 1] as string;
  const endDate = contract.endDate ?? defaultEndDateForTerm(contract.startDate, contract.termMonths);
  const viewOnly = (code: ServiceStateCode, label: string): ServiceState => ({
    code,
    notes: [],
    actions: [],
    endDate,
    lastServiceMonth,
    label,
  });

  if (contract.status === "cancelled") {
    return viewOnly("cancelled", contract.cancelledAt ? `ยกเลิกสัญญา ${dmy(contract.cancelledAt)}` : "ยกเลิกสัญญาแล้ว");
  }
  if (contract.status === "closed") return viewOnly("closed", `ปิดสัญญาแล้ว · จบ ${dmy(endDate)}`);
  if (contract.status === "paused" || isPausedMonth(contract, month)) return viewOnly("paused", "พักสัญญาอยู่");
  if (month < firstServiceMonth) return viewOnly("not_started", `เริ่มสัญญา ${dmy(contract.startDate)}`);

  const agAllowed = contract.status === "active" || contract.status === "expired_pending_collection";
  const notes: ServiceStateNote[] = [];
  const actions: ServiceStateAction[] = [];
  const parts: string[] = [];

  if (month <= lastServiceMonth) {
    if (!stationsInitialized) {
      notes.push("no_stations");
      actions.push("setup_stations");
      parts.push("ยังไม่ได้ตั้งสถานีในระบบ");
    } else {
      actions.push("open_month");
      if (agAllowed) actions.push("ag_follow_up");
      if (input.liveAgCount === 0) {
        notes.push("no_ag");
        parts.push("ไม่มีกล่อง AG ในระบบ");
      }
    }
    return { code: "in_term", notes, actions, endDate, lastServiceMonth, label: parts.join(" · ") };
  }

  // จบสัญญาแล้ว (เดือนที่เลือกเลยเดือนบริการสุดท้าย)
  parts.push(`จบสัญญา ${dmy(endDate)}`);
  if (grantUsable(input)) {
    notes.push("post_term_grant");
    // ยังไม่ตั้งสถานี → บันทึกไม่ผ่าน (SV003) · ให้ setup_stations เป็นปุ่มเดียวจนกว่าจะตั้งเสร็จ
    if (stationsInitialized) actions.push("record_post_term");
    parts.push(`สิทธิ์บริการหลังหมดสัญญาเหลือ ${input.postTermGrant!.remaining} ครั้ง`);
  }
  if (!stationsInitialized) {
    notes.push("no_stations");
    actions.push("setup_stations");
    parts.push("ยังไม่ได้ตั้งสถานีในระบบ");
  } else {
    actions.push("open_last_month");
    if (agAllowed) actions.push("ag_follow_up");
    if (input.liveAgCount === 0) {
      notes.push("no_ag");
      parts.push("ไม่มีกล่อง AG ในระบบ");
    }
  }
  if (input.renewedByContractNo) {
    notes.push("renewed");
    parts.push(`ต่ออายุแล้ว (${input.renewedByContractNo})`);
  }
  return { code: "ended", notes, actions, endDate, lastServiceMonth, label: parts.join(" · ") };
}
