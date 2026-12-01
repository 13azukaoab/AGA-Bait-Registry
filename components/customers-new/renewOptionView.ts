/**
 * ข้อมูลที่แสดงในรายการเลือกสัญญาเก่า (Renew) — pure ใช้ร่วมกันทั้ง 2 กล่อง
 * (RenewalDialog = เลือกตอนเปิดแถว Renew · UnlinkedReviewDialog = เชื่อมสัญญาเก่าย้อนหลัง) ให้หน้าตาเหมือนกัน
 *
 * Logic summary:
 *   * ชื่อลูกค้า: ยุบช่องว่างซ้ำเหลือเว้นวรรคเดียว (แสดงอย่างเดียว — ไม่แก้ค่าที่เก็บ/คำค้น)
 *   * Tier: `tierFor` ตัวเดียวกับตาราง (เกณฑ์จาก tier_rules ที่โหลดมา · Custom = กลุ่มสี 1 ปี) · ข้อมูลไม่ครบ = null
 *   * ช่วงสัญญา DD/MM/YYYY – DD/MM/YYYY (formatDmy) · มูลค่า formatMoney เหมือนตาราง
 *   * ที่อยู่: ยุบช่องว่าง · ว่าง = null (ไม่แสดงบรรทัด)
 */
import { formatDmy } from "@/lib/dates/dmy";
import type { TierRule } from "@/lib/rules";

import { formatMoney, tierFor, type TierResult } from "./rowCalc";
import type { RenewalLink } from "./types";

/** ยุบช่องว่าง/แท็บ/NBSP ที่ซ้ำเหลือเว้นวรรคเดียว + ตัดหัวท้าย */
export function collapseSpaces(s: string | null | undefined): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}

export interface RenewOptionView {
  contractNo: string;
  customerName: string;
  tier: TierResult | null;
  /** ระยะสัญญา (เดือน) ของสัญญาเก่า · ไม่รู้ = null */
  termMonths: number | null;
  /** "01/01/2026 – 31/12/2026" · ไม่รู้ = "" */
  period: string;
  /** "33,426.80" · ไม่รู้ = "" */
  value: string;
  branchName: string;
  /** null = ไม่มีที่อยู่ (ไม่แสดงบรรทัด) */
  address: string | null;
}

export function renewOptionView(
  link: RenewalLink,
  tierRules: TierRule[],
  branchName: string,
  now?: Date,
): RenewOptionView {
  const termMonths = link.oldDates?.termMonths ?? null;
  const valueTotal = link.valueTotal ?? null;
  const start = link.oldDates ? formatDmy(link.oldDates.startDate) : "";
  const end = link.oldDates?.endDate ? formatDmy(link.oldDates.endDate) : "";
  const period = start && end ? `${start} – ${end}` : start;
  return {
    contractNo: link.contractNo,
    customerName: collapseSpaces(link.customerName),
    tier: tierFor(valueTotal, termMonths, tierRules, now),
    termMonths,
    period,
    value: valueTotal === null || Number.isNaN(valueTotal) ? "" : formatMoney(valueTotal),
    branchName,
    address: collapseSpaces(link.address) || null,
  };
}
