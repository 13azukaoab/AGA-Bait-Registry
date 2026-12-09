/**
 * ค้นหาสัญญา "ทุกเขต" ของหน้า /service (v0.13.3)
 *
 * Logic summary:
 *   * ช่องค้นหาของหน้ากรอกผลค้นทุกเขตเสมอ ไม่ว่ากำลังเลือกเขตไหน — ค้นที่ฐานข้อมูล ไม่โหลดทะเบียนทั้งก้อนมาค้นในเครื่อง
 *   * ใช้ Supabase client ของผู้ใช้จริง → RLS ตัดสินว่าเห็นแถวไหน (ไม่ใช้ service role)
 *   * ยิง 2 คำขอ (เลขที่สัญญา · ชื่อลูกค้า) เพราะ PostgREST รวมเงื่อนไข "หรือ" ข้ามตารางในคำขอเดียวไม่ได้
 *   * เปิดกรอกได้เฉพาะสัญญาที่อยู่ในช่วงบริการของเดือนที่เลือก (กฎเดียวกับรายชื่อ) · ที่เหลือนับเป็น `outOfMonth`
 *     เพื่อบอกผู้ใช้ว่า "มีสัญญานี้ แต่ไม่อยู่ในเดือนนี้" แทนคำว่าไม่พบ
 *   * คำค้นไม่ถูกใส่ใน URL ของหน้าและไม่ถูก log (อาจเป็นชื่อลูกค้า)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { serviceMonthsForTerm } from "@/lib/rules";
import { termMonthsOf } from "@/lib/service/termMonths";

/** ค่า `?zone=` ของตัวเลือก "ทุกเขต" */
export const ALL_ZONES = "all";

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_HITS = 30;
const FETCH_LIMIT = 100;

export interface ZoneSearchHit {
  contractId: string;
  contractNo: string;
  customerName: string;
  branchId: string;
}

export interface ZoneSearchResult {
  hits: ZoneSearchHit[];
  /** พบสัญญาแต่ไม่อยู่ในช่วงบริการของเดือนที่เลือก (จำนวน) */
  outOfMonth: number;
  /** มีมากกว่าที่แสดง — ให้พิมพ์เพิ่ม */
  more: boolean;
  error: string | null;
}

/** คำค้น → รูปแบบ ilike: ช่องว่าง/จุด/ขีด = "อะไรก็ได้" · สั้นเกินไป = null (ไม่ค้น) */
export function ilikePattern(raw: string): string | null {
  const parts = raw.trim().split(/[\s.\-_/]+/).filter(Boolean);
  if (parts.join("").length < SEARCH_MIN_CHARS) return null;
  return `%${parts.map((p) => p.replace(/[\\%_*]/g, "\\$&")).join("%")}%`;
}

type Row = {
  id: string;
  contract_no: string;
  start_date: string;
  term_months: number;
  customers: { name: string; branch_id: string } | null;
};

export async function searchAllZones(supabase: SupabaseClient, raw: string, month: string): Promise<ZoneSearchResult> {
  const empty: ZoneSearchResult = { hits: [], outOfMonth: 0, more: false, error: null };
  const pattern = ilikePattern(raw);
  if (!pattern) return empty;

  const base = (column: "contract_no" | "customers.name") =>
    supabase
      .from("contracts")
      .select("id, contract_no, start_date, term_months, customers!inner ( name, branch_id )")
      .in("status", ["active", "expired_pending_collection"])
      .ilike(column, pattern)
      .order("contract_no", { ascending: false })
      .limit(FETCH_LIMIT);

  const [byNo, byName] = await Promise.all([base("contract_no"), base("customers.name")]);
  const failed = byNo.error ?? byName.error;
  if (failed) return { ...empty, error: failed.message };

  const rows = new Map<string, Row>();
  for (const r of [...(byNo.data ?? []), ...(byName.data ?? [])] as unknown as Row[]) {
    if (r.customers) rows.set(r.id, r);
  }

  const inMonth: ZoneSearchHit[] = [];
  let outOfMonth = 0;
  for (const r of rows.values()) {
    if (!serviceMonthsForTerm(r.start_date, termMonthsOf(r.term_months)).includes(month)) {
      outOfMonth += 1;
      continue;
    }
    inMonth.push({
      contractId: r.id,
      contractNo: r.contract_no,
      customerName: r.customers?.name ?? "",
      branchId: r.customers?.branch_id ?? "",
    });
  }
  inMonth.sort((a, b) => a.contractNo.localeCompare(b.contractNo));

  const more =
    inMonth.length > SEARCH_MAX_HITS || (byNo.data?.length ?? 0) >= FETCH_LIMIT || (byName.data?.length ?? 0) >= FETCH_LIMIT;
  return { hits: inMonth.slice(0, SEARCH_MAX_HITS), outOfMonth, more, error: null };
}
