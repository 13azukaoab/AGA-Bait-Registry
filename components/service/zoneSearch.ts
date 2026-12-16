/**
 * ค้นหาสัญญาจากฐานข้อมูล (ช่องค้นหาของหน้า /service และ /bait · v0.13.3 · ค้นหาสัญญาจบแล้ว HQ#3 15 ธ.ค. 2026)
 *
 * Logic summary:
 *   * ค้นทุกเขต ไม่ว่ากำลังเลือกเขตไหน — ค้นที่ฐานข้อมูล ไม่โหลดทะเบียนทั้งก้อนมาค้นในเครื่อง
 *   * ใช้ Supabase client ของผู้ใช้จริง → RLS ตัดสินว่าเห็นแถวไหน (ไม่ใช้ service role · viewer อ่าน contracts ไม่ได้อยู่แล้ว)
 *   * ยิง 2 คำขอ (เลขที่สัญญา · ชื่อลูกค้า) เพราะ PostgREST รวมเงื่อนไข "หรือ" ข้ามตารางในคำขอเดียวไม่ได้
 *   * **ค้นได้ทุกสถานะ** (เฉพาะช่องค้นหา · รายชื่อประจำเดือนยังกรองเหมือนเดิม) แล้วติดสถานะ + ทางไปต่อให้ทุกผล
 *     (`contractServiceState` ผ่าน searchHits.ts) แทนการนับ "ไม่อยู่ในเดือนนี้" แบบเดิม
 *   * เรียงผลที่ทำต่อได้ก่อน → ตัดเหลือ SEARCH_MAX_HITS → อ่านข้อมูลเสริมเฉพาะผลที่แสดง (คำขอละ 1 ครั้ง ด้วย `in`):
 *       - จำนวนกล่อง AG ที่ยังอยู่หน้างาน (active / eliminated / pending_removal — กฎเดียวกับ includeAgOutsideMonth)
 *       - สัญญาที่ต่ออายุจากรายนี้ (renewed_from_contract_id = รายนี้ และไม่ถูกยกเลิก)
 *       - สิทธิ์บริการหลังหมดสัญญา (M71 · view post_term_grant_balances · RLS: host/admin/recorder)
 *     อ่านข้อมูลเสริมพลาด = ไม่รู้ (ไม่แสดงหมายเหตุ/ป้าย/ปุ่มบันทึกหลังหมดสัญญา) ไม่ทำให้ผลค้นหาทั้งหมดพัง
 *     · ข้อมูลเสริมไม่เปลี่ยนลำดับ (สิทธิ์หลังหมดสัญญาเพิ่มปุ่มได้เฉพาะการ์ด "จบสัญญาแล้ว" ซึ่งมีปุ่มอยู่แล้ว = กลุ่มลำดับเดิม)
 *   * คำค้นไม่ถูกใส่ใน URL ของหน้าและไม่ถูก log (อาจเป็นชื่อลูกค้า)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { POST_TERM_BALANCE_COLUMNS, grantsOfContract, type PostTermBalanceRow } from "./postTerm";
import { orderHits, toHit, type HitExtras, type SearchRow, type ZoneSearchHit } from "./searchHits";

export type { ZoneSearchHit } from "./searchHits";

/** ค่า `?zone=` ของตัวเลือก "ทุกเขต" */
export const ALL_ZONES = "all";

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_HITS = 30;
const FETCH_LIMIT = 100;
/** กล่อง AG ของ 30 สัญญาเกินนี้ = ถือว่านับไม่ครบ (ไม่แสดงหมายเหตุ "ไม่มีกล่อง AG") */
const AG_ROW_LIMIT = 1000;

export const SEARCH_COLUMNS =
  "id, contract_no, start_date, end_date, term_months, value_total, status, cancelled_at, stations_initialized_at, " +
  "customers!inner ( name, branch_id ), contract_pauses ( paused_from, resumed_at )";

/** สถานะกล่อง AG ที่ยังอยู่หน้างาน (ตรงกับ loadContractList / loadContractCounts) */
const LIVE_AG_STATUSES = ["active", "eliminated", "pending_removal"];

export interface ZoneSearchResult {
  /** เรียงแล้ว (ทำต่อได้ก่อน) · สูงสุด SEARCH_MAX_HITS */
  hits: ZoneSearchHit[];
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

/** ข้อมูลเสริมของผลที่แสดง · อ่านพลาด = ไม่ใส่ค่านั้น */
async function loadExtras(supabase: SupabaseClient, ids: readonly string[]): Promise<Map<string, HitExtras>> {
  const out = new Map<string, HitExtras>(ids.map((id) => [id, {}]));
  if (ids.length === 0) return out;
  const list = [...ids];
  const [ag, renewals, grants] = await Promise.all([
    supabase.from("stations").select("contract_id").in("contract_id", list).eq("type", "AG").in("status", LIVE_AG_STATUSES),
    supabase.from("contracts").select("renewed_from_contract_id, contract_no").in("renewed_from_contract_id", list).neq("status", "cancelled"),
    supabase.from("post_term_grant_balances").select(POST_TERM_BALANCE_COLUMNS).in("contract_id", list).order("granted_at"),
  ]);

  const agRows = (ag.data ?? []) as { contract_id: string }[];
  if (!ag.error && agRows.length < AG_ROW_LIMIT) {
    for (const id of ids) out.set(id, { ...out.get(id), liveAgCount: 0 });
    for (const r of agRows) {
      const cur = out.get(r.contract_id);
      if (cur) out.set(r.contract_id, { ...cur, liveAgCount: (cur.liveAgCount ?? 0) + 1 });
    }
  }
  if (!renewals.error) {
    const rows = ((renewals.data ?? []) as { renewed_from_contract_id: string; contract_no: string }[]).sort((a, b) =>
      a.contract_no.localeCompare(b.contract_no),
    );
    for (const r of rows) {
      const cur = out.get(r.renewed_from_contract_id);
      if (cur && !cur.renewedByContractNo) out.set(r.renewed_from_contract_id, { ...cur, renewedByContractNo: r.contract_no });
    }
  }
  if (!grants.error) {
    const rows = (grants.data ?? []) as unknown as PostTermBalanceRow[];
    for (const id of ids) out.set(id, { ...out.get(id), postTermGrants: grantsOfContract(rows, id) });
  }
  return out;
}

/**
 * ค้นสัญญาทุกสถานะ · `month` = เดือนที่เลือกในหน้า ('YYYY-MM') · `today` = วันนี้เวลาไทย ('YYYY-MM-DD' จาก todayBangkok)
 */
export async function searchAllZones(
  supabase: SupabaseClient,
  raw: string,
  month: string,
  today: string,
): Promise<ZoneSearchResult> {
  const empty: ZoneSearchResult = { hits: [], more: false, error: null };
  const pattern = ilikePattern(raw);
  if (!pattern) return empty;

  const base = (column: "contract_no" | "customers.name") =>
    supabase
      .from("contracts")
      .select(SEARCH_COLUMNS)
      .ilike(column, pattern)
      .order("contract_no", { ascending: false })
      .limit(FETCH_LIMIT);

  const [byNo, byName] = await Promise.all([base("contract_no"), base("customers.name")]);
  const failed = byNo.error ?? byName.error;
  if (failed) return { ...empty, error: failed.message };

  const rows = new Map<string, SearchRow>();
  for (const r of [...(byNo.data ?? []), ...(byName.data ?? [])] as unknown as SearchRow[]) {
    if (r.customers) rows.set(r.id, r);
  }

  // ลำดับ/ปุ่มไม่ขึ้นกับข้อมูลเสริม → เรียงก่อน ตัดก่อน แล้วค่อยอ่านข้อมูลเสริมเฉพาะผลที่แสดง
  const ordered = orderHits([...rows.values()].map((r) => ({ row: r, contractNo: r.contract_no, state: toHit(r, month, today).state })));
  const shown = ordered.slice(0, SEARCH_MAX_HITS);
  const extras = await loadExtras(
    supabase,
    shown.map((x) => x.row.id),
  );
  const hits = shown.map((x) => toHit(x.row, month, today, extras.get(x.row.id)));

  const more =
    ordered.length > SEARCH_MAX_HITS || (byNo.data?.length ?? 0) >= FETCH_LIMIT || (byName.data?.length ?? 0) >= FETCH_LIMIT;
  return { hits, more, error: null };
}
