/**
 * ค้นสัญญาเก่าสำหรับ Renew ("ลูกค้าเดิม")
 *
 * Logic summary:
 *   * ค้นด้วยเลขที่สัญญา หรือชื่อลูกค้า (ไม่สนตัวพิมพ์) · อ่านผ่าน RLS ของผู้ใช้ (host/admin อ่านได้ทุกสาขา)
 *   * ผลลัพธ์ 1 แถว = 1 สัญญาเก่า → ใช้ลูกค้าของสัญญานั้นเป็นลูกค้าของสัญญาใหม่ (ไม่สร้างลูกค้าใหม่)
 *     UI จึงเลือกสัญญาเก่าของลูกค้าคนละคนไม่ได้ (DB บังคับซ้ำด้วย trigger — M9)
 *   * อ่านวันเริ่ม/สิ้นสุด/ระยะของสัญญาเก่ามาด้วย (`oldDates`) ให้กล่องค้นล็อกใบที่เกินช่วง Renew 2 เดือน (M28)
 *   * ตัดอักขระพิเศษของตัวกรอง PostgREST/LIKE (% , ( ) *) ออกจากคำค้น กันตัวกรองเพี้ยน
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { findFormerNameMatches, mergeCustomerMatches } from "@/lib/customers/nameHistory";
import { termMonthsOf } from "@/lib/service/termMonths";

import type { RenewalLink } from "./types";

const MAX_RESULTS = 25;

/** คำค้นที่ปลอดภัยต่อ `ilike` + ตัวกรองของ PostgREST · สั้นกว่า 2 ตัว = ไม่ค้น */
export function sanitizeSearch(raw: string): string {
  return raw.replace(/[%_,()*\\]/g, " ").replace(/\s+/g, " ").trim();
}

type ContractWithCustomer = {
  id: string;
  contract_no: string;
  customer_id: string;
  start_date: string;
  end_date: string | null;
  term_months: number;
  value_total: number | string | null;
  customers: { name: string; branch_id: string; address: string | null } | null;
};

const COLUMNS = "id, contract_no, customer_id, start_date, end_date, term_months, value_total, customers ( name, branch_id, address )";

function toLink(r: ContractWithCustomer): RenewalLink | null {
  if (!r.customers) return null;
  return {
    contractId: r.id,
    contractNo: r.contract_no,
    customerId: r.customer_id,
    customerName: r.customers.name,
    branchId: r.customers.branch_id,
    // M28: วันที่ของสัญญาเก่า — ใช้ตรวจกฎช่องว่าง 2 เดือนฝั่งหน้าจอ (ตัวตัดสินจริงคือ DB)
    oldDates: {
      startDate: r.start_date,
      endDate: r.end_date ?? undefined,
      termMonths: termMonthsOf(r.term_months),
    },
    address: r.customers.address,
    valueTotal: r.value_total === null || r.value_total === "" ? null : Number(r.value_total),
  };
}

export async function searchRenewalCandidates(
  supabase: SupabaseClient,
  rawQuery: string,
): Promise<{ results: RenewalLink[]; error: string | null }> {
  const q = sanitizeSearch(rawQuery);
  if (q.length < 2) return { results: [], error: null };

  const [byNo, byName] = await Promise.all([
    supabase
      .from("contracts")
      .select(COLUMNS)
      .ilike("contract_no", `%${q}%`)
      .order("start_date", { ascending: false })
      .limit(MAX_RESULTS),
    supabase.from("customers").select("id").ilike("name", `%${q}%`).limit(MAX_RESULTS),
  ]);
  if (byNo.error || byName.error) {
    return { results: [], error: "ค้นหาไม่สำเร็จ ลองอีกครั้ง" };
  }

  // ค้นด้วยชื่อเดิม (customer_name_history · v0.14.8) — ลูกค้าที่เปลี่ยนชื่อแล้วยังเจอด้วยชื่อเก่า + ป้าย "เดิมชื่อ …"
  const merged = mergeCustomerMatches(
    ((byName.data ?? []) as { id: string }[]).map((c) => c.id),
    await findFormerNameMatches(supabase, q, MAX_RESULTS),
  );
  const customerIds = merged.ids.slice(0, MAX_RESULTS);
  let byCustomer: ContractWithCustomer[] = [];
  if (customerIds.length > 0) {
    const res = await supabase
      .from("contracts")
      .select(COLUMNS)
      .in("customer_id", customerIds)
      .order("start_date", { ascending: false })
      .limit(MAX_RESULTS);
    if (res.error) return { results: [], error: "ค้นหาไม่สำเร็จ ลองอีกครั้ง" };
    byCustomer = (res.data ?? []) as unknown as ContractWithCustomer[];
  }

  const seen = new Set<string>();
  const results: RenewalLink[] = [];
  for (const r of [...((byNo.data ?? []) as unknown as ContractWithCustomer[]), ...byCustomer]) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const link = toLink(r);
    if (link) {
      const former = merged.former.get(link.customerId);
      results.push(former ? { ...link, formerName: former } : link);
    }
    if (results.length >= MAX_RESULTS) break;
  }
  return { results, error: null };
}

/**
 * สัญญาอื่นทั้งหมดของลูกค้า "คนเดียว" (ใช้ในกล่องเชื่อมสัญญาเก่า M28b) · ไม่ค้นด้วยข้อความ
 * (ชื่อที่มีวงเล็บถูก sanitizeSearch ตัดจนค้นไม่เจอ) · ตัดสัญญาปัจจุบันออก
 */
export async function loadCustomerOtherContracts(
  supabase: SupabaseClient,
  customerId: string,
  contractId: string,
): Promise<{ results: RenewalLink[]; error: string | null }> {
  const res = await supabase
    .from("contracts")
    .select(COLUMNS)
    .eq("customer_id", customerId)
    .neq("id", contractId)
    .order("start_date", { ascending: false })
    .limit(MAX_RESULTS);
  if (res.error) return { results: [], error: "ค้นหาไม่สำเร็จ ลองอีกครั้ง" };
  const results: RenewalLink[] = [];
  for (const r of (res.data ?? []) as unknown as ContractWithCustomer[]) {
    const link = toLink(r);
    if (link) results.push(link);
  }
  return { results, error: null };
}
