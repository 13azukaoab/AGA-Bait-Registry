/**
 * ชั้นอ่านข้อมูลของหน้ากรอกข้อมูลทำบริการ (/service)
 *
 * Logic summary:
 *   * รับ Supabase client ของผู้ใช้จริง — **ไม่ใช้ service role** · RLS ทำงานตามสิทธิ์ · ทุก select ระบุคอลัมน์ ไม่ใช้ `select('*')`
 *   * ฝั่ง server (page.tsx): master (เขต/สาขา/ทีมบริการ+ติดตั้งตาม teams.kind/เกณฑ์ Tier) + รายชื่อสัญญาของ "เดือนที่เลือก" ตามสาขา
 *       - รายชื่อ = สัญญา active / รอเก็บสถานี ที่ `serviceMonths` ครอบเดือนนั้น (ปิดแล้ว/ยกเลิก = ซ่อน — AG007)
 *       - Tier คำนวณด้วย `tierOf` + `tier_rules` (ห้าม hardcode)
 *       - "กรอกแล้ว" = มีการเข้าแบบบริการประจำเดือน (`routine`) ในเดือนนั้นอย่างน้อย 1 ครั้ง (DECISIONS 2.23 · ตรงกฎตกบริการ
 *         SPEC §7.4 — งานซ่อม/ติดตามผล/ติดกล่องนอกรอบไม่ทำให้ขึ้น "กรอกแล้ว") · AG n = จำนวนกล่อง AG ที่ยังใช้งาน
 *       - `saves` = การเข้าแบบบริการประจำเดือน (routine · ไม่ใช่ชดเชย) ของเดือน (created_at / created_by) · แท็บ "กรอกแล้ว" เรียง/แสดงจากค่านี้ (savedEntries.ts)
 *         หลังบันทึกอ่านใหม่ด้วย `loadContractSaves` · ชื่อผู้บันทึก `loadSaverNames`
 *       - ป้าย New/Renew เดือนนี้ = สัญญาเริ่มในเดือนที่เลือก (`start_date`) + `renewed_from_contract_id` (2.38 ค)
 *       - แถวสัญญา → รายการ ใช้ `toContractListItem` ตัวเดียว (รายชื่อ · โหมดชดเชย · `loadContractItem`)
 *   * `loadContractItem` (หน้า /bait `?open=`): อ่านสัญญา 1 รายตาม id (active / รอเก็บสถานี · ต้องอยู่ในสาขาที่หน้ากำลังแสดง)
 *     ไว้ใส่รายชื่อเมื่อรายนั้นไม่อยู่ในรายชื่อของเดือน (เช่น จบสัญญาแล้วและไม่มีกล่อง AG ค้าง แต่ต้องบันทึกกล่อง AG นอกรอบ)
 *   * ฝั่ง client (เลือกรายแล้วโหลดรายละเอียด): สถานี · การเข้าในเดือน · ทีมจากการเข้าครั้งล่าสุด · ประวัติ F ของ AG ·
 *     สถานีสัญญาเก่า (Renew ที่ยังไม่ตั้งสถานี) · และรายละเอียดของการเข้าที่จะแก้
 *   * M71 โหมดบันทึกบริการหลังหมดสัญญา (`loadPostTermTarget` · server): อ่านสัญญา 1 รายตาม id **ทุกสถานะ** (ไม่ผ่านรายชื่อเดือน)
 *     แล้วตรวจซ้ำแบบเดียวกับด่านฐานข้อมูล: ยกเลิก → ปิด → ต่ออายุ → ยังอยู่ในเดือนบริการ → ยังไม่ตั้งสถานี → ไม่มีสิทธิ์ที่ใช้ได้
 *     ไม่ผ่านข้อไหน = เหตุผล (หน้าแจ้ง ไม่เปิดรายอื่นแทน) · สิทธิ์ที่ใช้ = `pickGrantRow` (usable เก่าสุด = ตัวที่ RPC เลือกเอง)
 *     `loadPostTermGrant` / `loadPostTermVisits` (client): ยอดคงเหลือล่าสุด + การเข้าหลังหมดสัญญาที่บันทึกแล้ว (เปิดแก้ได้)
 *   * อ่านพลาด = คืน error ให้หน้าจอบอกชัด ไม่แสดงตัวเลขสมมติ
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { serviceMonthsForTerm, type TierRule } from "@/lib/rules";
import { fetchAllKeyset, KEYSET_PAGE_SIZE } from "@/lib/supabase/fetchAll";
import { TIER_RULE_COLUMNS, contractTierForMonth, toTierRules, type TierRuleRow } from "@/lib/tierRules";

import { contractMonthTag } from "./contractTag";
import {
  POST_TERM_BALANCE_COLUMNS,
  isGrantUsable,
  isUuid,
  pickGrantRow,
  type PostTermBalanceRow,
  type PostTermBlockReason,
} from "./postTerm";
import type { VisitSave } from "./savedEntries";
import type { UserRole } from "@/lib/db/types";
import { monthRange, serviceTeams } from "@/lib/service/months";
import type { TeamKind } from "@/lib/service/teamKind";
import { termMonthsOf } from "@/lib/service/termMonths";
import { trimDbTime } from "./timeInput";
import type {
  AgHistory,
  BranchOption,
  CheckRow,
  ContractDetail,
  ContractListItem,
  ContractStatus,
  LoadedVisit,
  StationRow,
  StationStatus,
  StationType,
  TeamOption,
  TermiteGroup,
  VisitSummary,
  VisitType,
  WorkKind,
  WorkRowDb,
  ZoneOption,
} from "./types";

const CHUNK = 80;
const STATION_LIMIT = 1000;

export interface ServiceMaster {
  zones: ZoneOption[];
  branches: BranchOption[];
  teams: TeamOption[];
  tierRules: TierRule[];
}

export async function loadServiceMaster(
  supabase: SupabaseClient,
): Promise<{ master: ServiceMaster | null; error: string | null }> {
  const [zones, branches, teams, tiers] = await Promise.all([
    supabase.from("zones").select("id, name, sort_order").order("sort_order"),
    supabase.from("branches").select("id, name, zone_id, is_active").eq("is_active", true).order("name"),
    supabase.from("teams").select("id, code, kind, is_active, branch_id").is("branch_id", null).order("code"),
    supabase.from("tier_rules").select(TIER_RULE_COLUMNS).order("effective_month").order("min_annual"),
  ]);
  const failed = [zones, branches, teams, tiers].find((r) => r.error);
  if (failed?.error) return { master: null, error: failed.error.message };

  return {
    master: {
      zones: ((zones.data ?? []) as { id: string; name: string }[]).map((z) => ({ id: z.id, name: z.name })),
      branches: ((branches.data ?? []) as { id: string; name: string; zone_id: string }[]).map((b) => ({
        id: b.id,
        name: b.name,
        zoneId: b.zone_id,
      })),
      // เฉพาะทีมประเภท service / install (อ่านจาก teams.kind — M22) · รวมทีมที่ปิดใช้งานด้วย (การเข้าเก่ายังโชว์ชื่อ)
      // ตัวเลือกของการเข้าใหม่ซ่อนทีมปิดที่ TeamSelect (isTeamAssignableToVisit)
      teams: serviceTeams(
        ((teams.data ?? []) as { id: string; code: string; kind: TeamKind; is_active: boolean }[]).map((t) => ({
          id: t.id,
          code: t.code,
          kind: t.kind,
          isActive: t.is_active,
        })),
      ),
      tierRules: toTierRules((tiers.data ?? []) as TierRuleRow[]),
    },
    error: null,
  };
}

const CONTRACT_LIST_COLUMNS = `id, contract_no, customer_id, start_date, term_months, value_total, status, renewed_from_contract_id,
       stations_initialized_at, customers!inner ( name, branch_id )`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ContractDb = {
  id: string;
  contract_no: string;
  customer_id: string;
  start_date: string;
  term_months: number;
  value_total: number | string;
  status: ContractStatus;
  renewed_from_contract_id: string | null;
  stations_initialized_at: string | null;
  customers: { name: string; branch_id: string } | null;
};

/** แถวสัญญา (ต้องมี customers) + ตัวเลขของเดือน → รายการฝั่งซ้าย · Tier ตามเกณฑ์ของเดือนที่เลือก (2.119) */
function toContractListItem(
  c: ContractDb & { customers: { name: string; branch_id: string } },
  counts: { agCount: number; routineCount: number; stationsInitialized: boolean },
  tierRules: readonly TierRule[],
  month: string,
): ContractListItem {
  const termMonths = termMonthsOf(c.term_months);
  return {
    contractId: c.id,
    contractNo: c.contract_no,
    customerId: c.customer_id,
    customerName: c.customers.name,
    branchId: c.customers.branch_id,
    status: c.status,
    tier: contractTierForMonth(Number(c.value_total), termMonths, tierRules, month),
    termMonths,
    renewedFromContractId: c.renewed_from_contract_id,
    stationsInitialized: counts.stationsInitialized,
    agCount: counts.agCount,
    routineCountInMonth: counts.routineCount,
    monthTag: contractMonthTag(c.start_date, c.renewed_from_contract_id, month),
  };
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * ตัวเลขสดของสัญญาเดียว (AG n + จำนวน routine ของเดือน) — เรียกหลังบันทึก/ลบเพื่อรีเฟรชรายชื่อทันที
 * (นับจากฐานข้อมูลจริง ไม่ใช้การบวก/ลบเอง เพราะการบันทึก 1 ครั้งเปลี่ยน AG ได้หลายจุด: ติดใหม่/ถอด)
 */
export async function loadContractCounts(
  supabase: SupabaseClient,
  contractId: string,
  month: string,
): Promise<{ agCount: number; routineCount: number; stationsInitialized: boolean } | null> {
  const { from, toExclusive } = monthRange(month);
  const [ag, routine, contract] = await Promise.all([
    supabase
      .from("stations")
      .select("id", { count: "exact", head: true })
      .eq("contract_id", contractId)
      .eq("type", "AG")
      .in("status", ["active", "eliminated", "pending_removal"]),
    supabase
      .from("visits")
      .select("id", { count: "exact", head: true })
      .eq("contract_id", contractId)
      .eq("visit_type", "routine")
      .is("makeup_for_month", null) // การเข้าชดเชยไม่นับเป็นรอบประจำเดือนของเดือนที่ไปทำ (DECISIONS 2.45/2.96)
      .gte("visit_date", from)
      .lt("visit_date", toExclusive),
    supabase.from("contracts").select("stations_initialized_at").eq("id", contractId).maybeSingle(),
  ]);
  if (ag.error || routine.error || contract.error || !contract.data) return null;
  return {
    agCount: ag.count ?? 0,
    routineCount: routine.count ?? 0,
    stationsInitialized: (contract.data as { stations_initialized_at: string | null }).stations_initialized_at !== null,
  };
}

/**
 * รายชื่อสัญญาของสาขาที่เลือกในเดือนที่เลือก (รับได้หลายสาขาในคำขอเดียว — /todo ส่งทุกสาขาครั้งเดียว)
 * อ่านสัญญาด้วย keyset (fetchAllKeyset) เรียงตาม contract_no → ไม่ติดเพดาน 1,000 แถว · ถ้าเกินเพดานจำนวนก้อนจริง `truncated` = true
 * `includeAgOutsideMonth` (หน้า /bait): เพิ่มสัญญาที่ "ไม่อยู่ในช่วงบริการของเดือนนี้" แต่ยังมีกล่อง AG ใช้งานค้างอยู่
 * (เช่น สัญญาหมดแล้วรอเก็บสถานี แต่กล่องยัง "รอถอด") — งานนอกรอบต้องเข้าถึงได้
 */
export async function loadContractList(
  supabase: SupabaseClient,
  month: string,
  branchIds: readonly string[],
  tierRules: readonly TierRule[],
  options: { includeAgOutsideMonth?: boolean } = {},
): Promise<{ items: ContractListItem[]; truncated: boolean; error: string | null }> {
  if (branchIds.length === 0) return { items: [], truncated: false, error: null };
  const { from, toExclusive } = monthRange(month);

  // ดึงครบทุกแถวด้วย keyset ตาม contract_no (unique) — PostgREST ตัดเงียบที่ max_rows 1,000 ต่อคำขอ
  // (เดิม .limit(1000) ครั้งเดียว → /todo ต้องแยกยิงรายสาขา ซึ่งช้ามากเพราะ RLS ทำงานต่อแถวทุกรอบ)
  const branchList = [...branchIds];
  const fetched = await fetchAllKeyset<ContractDb>(
    async (after) => {
      let q = supabase
        .from("contracts")
        .select(CONTRACT_LIST_COLUMNS)
        .in("customers.branch_id", branchList)
        .in("status", ["active", "expired_pending_collection"])
        .lt("start_date", toExclusive)
        .order("contract_no", { ascending: true })
        .limit(KEYSET_PAGE_SIZE);
      if (after !== null) q = q.gt("contract_no", after);
      const res = await q;
      return { data: (res.data ?? null) as unknown as ContractDb[] | null, error: res.error };
    },
    (row) => row.contract_no,
  );
  if (fetched.error) return { items: [], truncated: false, error: fetched.error };

  const withCustomer = fetched.rows.filter((c) => c.customers);
  const coversMonth = (c: ContractDb) => serviceMonthsForTerm(c.start_date, termMonthsOf(c.term_months)).includes(month);
  const raw = options.includeAgOutsideMonth ? withCustomer : withCustomer.filter(coversMonth);
  const ids = raw.map((c) => c.id);

  const visitCount = new Map<string, number>();
  const saves = new Map<string, VisitSave[]>();
  const agCount = new Map<string, number>();
  const results = await Promise.all(
    chunks(ids, CHUNK).map(async (part) => {
      const [v, a] = await Promise.all([
        supabase
          .from("visits")
          .select("contract_id, created_at, created_by")
          .in("contract_id", part)
          .eq("visit_type", "routine")
          .is("makeup_for_month", null) // การเข้าชดเชยไม่นับเป็นรอบประจำเดือนของเดือนที่ไปทำ (DECISIONS 2.45/2.96)
          .gte("visit_date", from)
          .lt("visit_date", toExclusive),
        supabase
          .from("stations")
          .select("contract_id")
          .in("contract_id", part)
          .eq("type", "AG")
          .in("status", ["active", "eliminated", "pending_removal"]),
      ]);
      return { v, a };
    }),
  );
  for (const r of results) {
    if (r.v.error) return { items: [], truncated: false, error: r.v.error.message };
    if (r.a.error) return { items: [], truncated: false, error: r.a.error.message };
    for (const x of (r.v.data ?? []) as (SaveDb & { contract_id: string })[]) {
      const list = saves.get(x.contract_id) ?? [];
      list.push(toSave(x));
      saves.set(x.contract_id, list);
      visitCount.set(x.contract_id, (visitCount.get(x.contract_id) ?? 0) + 1);
    }
    for (const x of (r.a.data ?? []) as { contract_id: string }[]) {
      agCount.set(x.contract_id, (agCount.get(x.contract_id) ?? 0) + 1);
    }
  }

  const kept = options.includeAgOutsideMonth ? raw.filter((c) => coversMonth(c) || (agCount.get(c.id) ?? 0) > 0) : raw;
  const items: ContractListItem[] = kept.map((c) => ({
    saves: saves.get(c.id) ?? [],
    ...toContractListItem(
      { ...c, customers: c.customers ?? { name: "", branch_id: "" } },
      {
        agCount: agCount.get(c.id) ?? 0,
        routineCount: visitCount.get(c.id) ?? 0,
        stationsInitialized: c.stations_initialized_at !== null,
      },
      tierRules,
      month,
    ),
  }));
  return { items, truncated: fetched.truncated, error: null };
}

type SaveDb = { created_at: string; created_by: string | null };
const toSave = (v: SaveDb): VisitSave => ({ at: v.created_at, by: v.created_by });

/** เวลา/ผู้บันทึกของการเข้า routine (ไม่ใช่ชดเชย) ในเดือนของสัญญาเดียว (อ่านใหม่หลังบันทึก/ลบ) · อ่านพลาด = null */
export async function loadContractSaves(
  supabase: SupabaseClient,
  contractId: string,
  month: string,
): Promise<VisitSave[] | null> {
  const { from, toExclusive } = monthRange(month);
  const { data, error } = await supabase
    .from("visits")
    .select("created_at, created_by")
    .eq("contract_id", contractId)
    .eq("visit_type", "routine")
    .is("makeup_for_month", null)
    .gte("visit_date", from)
    .lt("visit_date", toExclusive);
  if (error) return null;
  return ((data ?? []) as unknown as SaveDb[]).map(toSave);
}

/**
 * ชื่อผู้บันทึกตาม id ด้วยฟังก์ชันที่บทบาทนั้นมีสิทธิ์เรียกอยู่แล้ว (ไม่ใช้ service role):
 * host/admin = `audit_actor_names` · recorder = `org_chart_nodes` (RLS ของ profiles ให้อ่านได้แค่ของตัวเอง ·
 * คนที่ตำแหน่งไม่อยู่ในผังองค์กรจะไม่มีชื่อ) · อ่านพลาด = null
 */
export async function loadSaverNames(
  supabase: SupabaseClient,
  role: UserRole,
  userIds: readonly string[],
): Promise<Record<string, string> | null> {
  const names: Record<string, string> = {};
  if (role === "recorder") {
    const { data, error } = await supabase.rpc("org_chart_nodes");
    if (error) return null;
    for (const r of (data ?? []) as { node_type: string; node_id: string; name: string | null }[]) {
      if (r.node_type === "person" && r.name && userIds.includes(r.node_id)) names[r.node_id] = r.name;
    }
    return names;
  }
  const { data, error } = await supabase.rpc("audit_actor_names", { p_user_ids: [...userIds] });
  if (error) return null;
  for (const r of (data ?? []) as { user_id: string; display_name: string | null }[]) {
    if (r.display_name) names[r.user_id] = r.display_name;
  }
  return names;
}

/**
 * สัญญา 1 รายตาม id สำหรับใส่รายชื่อของหน้า /bait (`?open=`) — ใช้ client ของผู้ใช้ (RLS ตัดสินว่าเห็นไหม)
 * · รับเฉพาะ active / รอเก็บสถานี (กล่อง AG นอกรอบทำได้แค่ 2 สถานะนี้ · ปิด/ยกเลิก/พัก = null)
 * · ต้องอยู่ในสาขาที่หน้ากำลังแสดง (`branchIds`) ไม่งั้น null — รายชื่อกับตัวกรองต้องตรงกัน
 * · id ไม่ใช่ UUID / ไม่พบ / ไม่ผ่านเงื่อนไข = item null (error null) · อ่านพลาด = error
 */
export async function loadContractItem(
  supabase: SupabaseClient,
  contractId: string,
  month: string,
  branchIds: readonly string[],
  tierRules: readonly TierRule[],
): Promise<{ item: ContractListItem | null; error: string | null }> {
  if (!UUID_RE.test(contractId)) return { item: null, error: null };
  const { data, error } = await supabase
    .from("contracts")
    .select(CONTRACT_LIST_COLUMNS)
    .eq("id", contractId)
    .in("status", ["active", "expired_pending_collection"])
    .maybeSingle();
  if (error) return { item: null, error: error.message };
  const c = data as unknown as ContractDb | null;
  if (!c || !c.customers || !branchIds.includes(c.customers.branch_id)) return { item: null, error: null };
  const counts = await loadContractCounts(supabase, contractId, month);
  if (!counts) return { item: null, error: "อ่านตัวเลขของสัญญาไม่สำเร็จ" };
  return { item: toContractListItem({ ...c, customers: c.customers }, counts, tierRules, month), error: null };
}

type StationDb = {
  id: string;
  type: StationType;
  station_no: number | null;
  status: StationStatus;
  point_label: string | null;
  install_bait_g: number | null;
  installed_at: string | null;
  collected_at: string | null;
  /** เลขจุดตามการ์ดงาน (IG/IC · AG = null) — migration 20261209120000 */
  point_no: number | null;
  /** กล่อง AG เดิม — migration 20261210120000 */
  pre_existing?: boolean | null;
  registered_visit_id?: string | null;
};

const toStation = (s: StationDb): StationRow => ({
  id: s.id,
  type: s.type,
  no: s.station_no,
  status: s.status,
  pointLabel: s.point_label ?? "",
  installBaitG: s.install_bait_g,
  installedAt: s.installed_at,
  collectedAt: s.collected_at,
  pointNo: s.point_no ?? null,
  preExisting: s.pre_existing === true,
  registeredVisitId: s.registered_visit_id ?? null,
});

const STATION_COLUMNS = "id, type, station_no, status, point_label, install_bait_g, installed_at, collected_at, point_no, pre_existing, registered_visit_id";

export async function loadStations(
  supabase: SupabaseClient,
  contractId: string,
): Promise<{ stations: StationRow[]; truncated: boolean; error: string | null }> {
  const { data, error } = await supabase
    .from("stations")
    .select(STATION_COLUMNS)
    .eq("contract_id", contractId)
    .order("type")
    .order("station_no", { ascending: true })
    .limit(STATION_LIMIT);
  if (error) return { stations: [], truncated: false, error: error.message };
  const rows = (data ?? []) as unknown as StationDb[];
  return { stations: rows.map(toStation), truncated: rows.length >= STATION_LIMIT, error: null };
}

type VisitDb = { id: string; visit_date: string; visit_type: VisitType; start_time: string; end_time: string; makeup_for_month?: string | null };
const toVisit = (v: VisitDb): VisitSummary => ({
  id: v.id,
  visitDate: v.visit_date,
  visitType: v.visit_type,
  startTime: trimDbTime(v.start_time),
  endTime: trimDbTime(v.end_time),
  makeupForMonth: v.makeup_for_month ? v.makeup_for_month.slice(0, 7) : null,
});

/** รายละเอียดสัญญาที่เลือก (สถานี · การเข้าในเดือน · ทีมล่าสุด · ประวัติ F · สถานีสัญญาเก่า) */
export async function loadContractDetail(
  supabase: SupabaseClient,
  item: ContractListItem,
  month: string,
): Promise<{ detail: ContractDetail | null; error: string | null }> {
  const { from, toExclusive } = monthRange(month);
  const needsOld = !item.stationsInitialized && item.renewedFromContractId !== null;

  const [st, visits, last, old] = await Promise.all([
    loadStations(supabase, item.contractId),
    supabase
      .from("visits")
      .select("id, visit_date, visit_type, start_time, end_time, makeup_for_month")
      .eq("contract_id", item.contractId)
      .neq("visit_type", "follow_up") // ติดตามผลนอกรอบอยู่ที่หน้า "กล่อง AG นอกรอบประจำเดือน" (/bait)
      .gte("visit_date", from)
      .lt("visit_date", toExclusive)
      .order("visit_date", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("visits")
      .select("visit_date, visit_teams ( team_id )")
      .eq("contract_id", item.contractId)
      .order("visit_date", { ascending: false })
      .limit(1),
    needsOld
      ? supabase
          .from("stations")
          .select(STATION_COLUMNS)
          .eq("contract_id", item.renewedFromContractId as string)
          .in("status", ["active", "eliminated", "pending_removal"])
          .order("type")
          .order("station_no", { ascending: true })
          .limit(STATION_LIMIT)
      : Promise.resolve({ data: [] as unknown[], error: null }),
  ]);
  if (st.error) return { detail: null, error: st.error };
  if (visits.error) return { detail: null, error: visits.error.message };
  if (last.error) return { detail: null, error: last.error.message };
  if (old.error) return { detail: null, error: old.error.message };

  const oldStations = ((old.data ?? []) as StationDb[]).map(toStation);
  // ประวัติ F ของกล่อง AG ของสัญญานี้ + ของสัญญาเก่าที่จะย้ายมา (Renew)
  const agIds = [...st.stations, ...oldStations].filter((s) => s.type === "AG").map((s) => s.id);
  const agHistory: AgHistory[] = [];
  if (agIds.length > 0) {
    const hist = await supabase
      .from("station_checks")
      .select("station_id, follow_up_no, visits!inner ( visit_date )")
      .in("station_id", agIds)
      .eq("checked", true);
    if (hist.error) return { detail: null, error: hist.error.message };
    const by = new Map<string, AgHistory>();
    for (const r of (hist.data ?? []) as unknown as {
      station_id: string;
      follow_up_no: number | null;
      visits: { visit_date: string } | null;
    }[]) {
      if (r.follow_up_no === null || !r.visits) continue;
      const h = by.get(r.station_id) ?? { stationId: r.station_id, checks: [] };
      h.checks.push({ visitDate: r.visits.visit_date, followUpNo: r.follow_up_no });
      by.set(r.station_id, h);
    }
    agHistory.push(...by.values());
  }

  const lastRow = ((last.data ?? []) as unknown as { visit_teams: { team_id: string }[] | null }[])[0];

  return {
    detail: {
      contractId: item.contractId,
      stations: st.stations,
      stationsTruncated: st.truncated,
      oldStations,
      visitsInMonth: ((visits.data ?? []) as unknown as VisitDb[]).map(toVisit),
      lastTeamIds: (lastRow?.visit_teams ?? []).map((t) => t.team_id),
      agHistory,
    },
    error: null,
  };
}

/** โหลดการเข้า 1 ครั้งเพื่อแก้ (ทีม · ผลตรวจ · งานซ่อม) */
export async function loadVisit(
  supabase: SupabaseClient,
  visitId: string,
): Promise<{ visit: LoadedVisit | null; error: string | null }> {
  const [v, teams, checks, works, removals, offstation] = await Promise.all([
    supabase
      .from("visits")
      .select("id, visit_date, visit_type, start_time, end_time, internal_inspection, internal_inspection_skip_reason, timber_unknown_ig_pcs, timber_unknown_ic_pcs, ig_ic_all_normal")
      .eq("id", visitId)
      .maybeSingle(),
    supabase.from("visit_teams").select("team_id").eq("visit_id", visitId),
    supabase
      .from("station_checks")
      .select(
        "station_id, checked, termite_group, termite_caste, bait_added_g, bait_eaten_pct, powder_points, timber_replaced, follow_up_no, entered_type",
      )
      .eq("visit_id", visitId)
      .limit(2000),
    supabase.from("station_works").select("id, kind, station_type, station_nos, detail, created_at, by_point").eq("visit_id", visitId).order("created_at"),
    supabase.from("station_ag_removals").select("station_id").eq("visit_id", visitId),
    supabase
      .from("visit_offstation_findings")
      .select("id, location_kind, location_spot, location_note, termite_group, powder_points, ag_work_id")
      .eq("visit_id", visitId)
      .order("created_at"),
  ]);
  const failed = [v, teams, checks, works, removals, offstation].find((r) => r.error);
  if (failed?.error) return { visit: null, error: failed.error.message };
  if (!v.data) return { visit: null, error: "ไม่พบการเข้าบริการนี้ (อาจถูกลบไปแล้ว)" };

  return {
    visit: {
      ...toVisit(v.data as unknown as VisitDb),
      internalInspection: (v.data as unknown as { internal_inspection: boolean | null }).internal_inspection ?? null,
      internalInspectionSkipReason: (v.data as unknown as { internal_inspection_skip_reason: string | null }).internal_inspection_skip_reason ?? null,
      timberUnknownIg: (v.data as unknown as { timber_unknown_ig_pcs: number | null }).timber_unknown_ig_pcs ?? 0,
      timberUnknownIc: (v.data as unknown as { timber_unknown_ic_pcs: number | null }).timber_unknown_ic_pcs ?? 0,
      // M72: ค่าที่เก็บไว้ตามจริง (null = รายเก่า/ไม่ทราบ) — ห้ามเดาจากผลตรวจ
      igIcAllNormal: (v.data as unknown as { ig_ic_all_normal: boolean | null }).ig_ic_all_normal ?? null,
      offstationFindings: ((offstation.data ?? []) as unknown as {
        id: string;
        location_kind: "indoor" | "outdoor";
        location_spot: "tree" | "fence_wood" | "wall_frame" | "other";
        location_note: string | null;
        termite_group: TermiteGroup;
        powder_points: number | null;
        ag_work_id: string | null;
      }[]).map((r) => ({
        id: r.id,
        locationKind: r.location_kind,
        locationSpot: r.location_spot,
        locationNote: r.location_note,
        termiteGroup: r.termite_group,
        powderPoints: r.powder_points,
        agWorkId: r.ag_work_id,
      })),
      teamIds: ((teams.data ?? []) as { team_id: string }[]).map((t) => t.team_id),
      removedStationIds: ((removals.data ?? []) as { station_id: string }[]).map((r) => r.station_id),
      checks: ((checks.data ?? []) as unknown as {
        station_id: string;
        checked: boolean;
        termite_group: TermiteGroup | null;
        termite_caste: string | null;
        bait_added_g: number | null;
        bait_eaten_pct: number | null;
        powder_points: number | null;
        timber_replaced: boolean;
        follow_up_no: number | null;
        entered_type: "IG" | "IC" | null;
      }[]).map(
        (c): CheckRow => ({
          stationId: c.station_id,
          checked: c.checked,
          termiteGroup: c.termite_group,
          termiteCaste: c.termite_caste,
          baitAddedG: c.bait_added_g,
          baitEatenPct: c.bait_eaten_pct,
          powderPoints: c.powder_points,
          timberReplaced: c.timber_replaced,
          followUpNo: c.follow_up_no,
          enteredType: c.entered_type ?? null,
        }),
      ),
      works: ((works.data ?? []) as unknown as {
        id: string;
        kind: WorkKind;
        station_type: StationType;
        station_nos: number[];
        detail: string | null;
        by_point: boolean | null;
      }[]).map(
        (w): WorkRowDb => ({
          id: w.id,
          kind: w.kind,
          stationType: w.station_type,
          stationNos: [...w.station_nos].sort((a, b) => a - b),
          detail: w.detail ?? "",
          byPoint: w.by_point === true,
        }),
      ),
    },
    error: null,
  };
}

// ───────────────────────── โหมดบันทึกบริการชดเชย (DECISIONS 2.96) ─────────────────────────

/** ผลโหลดสัญญาเป้าหมายของโหมดชดเชย */
export type MakeupTargetResult =
  | {
      ok: true;
      item: ContractListItem;
      zoneId: string;
      /** 'YYYY-MM' เดือนสุดท้ายที่หัวหน้างานชดเชยได้ */
      deadlineMonth: string;
      pastDeadline: boolean;
    }
  | { ok: false; reason: "not_found" | "not_pending" | "load_error" };

type PendingRowDb = { contract_id: string; missed_month: string; makeup_deadline_month: string; past_deadline: boolean };

/**
 * โหลดสัญญาที่จะบันทึกชดเชย + ตรวจว่า "เดือนที่ตก" ยังค้างอยู่จริง (list_pending_missed_services — สูตรตก/เพดานอยู่ที่ฐานข้อมูล)
 * · รวมสัญญาที่จบ/ปิดแล้ว (รายการค้างรวมสัญญากลุ่มนี้) จึงอ่านสัญญาตรงๆ ไม่ผ่านรายชื่อของเดือน
 * · ใช้ client ของผู้ใช้ (RLS) · error คืนแค่เหตุผล ไม่คืนข้อความดิบ
 */
export async function loadMakeupTarget(
  supabase: SupabaseClient,
  contractId: string,
  missedMonth: string,
  currentMonth: string,
  zones: readonly ZoneOption[],
  branches: readonly BranchOption[],
  tierRules: readonly TierRule[],
): Promise<MakeupTargetResult> {
  const { data, error } = await supabase
    .from("contracts")
    .select(CONTRACT_LIST_COLUMNS)
    .eq("id", contractId)
    .maybeSingle();
  if (error) return { ok: false, reason: "load_error" };
  const c = data as unknown as ContractDb | null;
  if (!c || !c.customers) return { ok: false, reason: "not_found" };

  const branchId = c.customers.branch_id;
  const zoneId = branches.find((b) => b.id === branchId)?.zoneId ?? zones[0]?.id ?? "";

  const pend = await supabase.rpc("list_pending_missed_services", { p_branch_id: branchId, p_month: `${currentMonth}-01` });
  if (pend.error) return { ok: false, reason: "load_error" };
  const row = ((pend.data ?? []) as PendingRowDb[]).find((r) => r.contract_id === contractId && r.missed_month.slice(0, 7) === missedMonth);
  if (!row) return { ok: false, reason: "not_pending" };

  const counts = await loadContractCounts(supabase, contractId, currentMonth);
  if (!counts) return { ok: false, reason: "load_error" };

  const item = toContractListItem({ ...c, customers: c.customers }, counts, tierRules, currentMonth);
  return { ok: true, item, zoneId, deadlineMonth: row.makeup_deadline_month.slice(0, 7), pastDeadline: row.past_deadline };
}

// ───────────────────────── M71 บริการหลังหมดสัญญา ─────────────────────────

export type PostTermTargetResult =
  | {
      ok: true;
      item: ContractListItem;
      zoneId: string;
      /** สิทธิ์ที่จะใช้ (usable เก่าสุด) */
      grant: PostTermBalanceRow;
      /** 'YYYY-MM' เดือนบริการสุดท้าย */
      lastServiceMonth: string;
    }
  | { ok: false; reason: PostTermBlockReason };

/** สิทธิ์ทุกแถวของสัญญา → แถวที่ใช้ (pickGrantRow) · อ่านพลาด = error */
export async function loadPostTermGrant(
  supabase: SupabaseClient,
  contractId: string,
): Promise<{ grant: PostTermBalanceRow | null; error: string | null }> {
  const { data, error } = await supabase
    .from("post_term_grant_balances")
    .select(POST_TERM_BALANCE_COLUMNS)
    .eq("contract_id", contractId)
    .order("granted_at");
  if (error) return { grant: null, error: error.message };
  return { grant: pickGrantRow((data ?? []) as unknown as PostTermBalanceRow[]), error: null };
}

/**
 * เป้าหมายของโหมดบันทึกบริการหลังหมดสัญญา (`/service?post_term=<uuid>`) — ฝั่ง server · client ของผู้ใช้ (RLS)
 * ตรวจครบก่อนเปิดฟอร์ม · ไม่ผ่าน = เหตุผล (ไม่ตกไปเปิดรายชื่อปกติ / รายอื่น)
 */
export async function loadPostTermTarget(
  supabase: SupabaseClient,
  contractId: string,
  currentMonth: string,
  zones: readonly ZoneOption[],
  branches: readonly BranchOption[],
  tierRules: readonly TierRule[],
): Promise<PostTermTargetResult> {
  if (!isUuid(contractId)) return { ok: false, reason: "not_found" };
  const { data, error } = await supabase
    .from("contracts")
    .select(`${CONTRACT_LIST_COLUMNS}, cancelled_at`)
    .eq("id", contractId)
    .maybeSingle();
  if (error) return { ok: false, reason: "load_error" };
  const c = data as unknown as (ContractDb & { cancelled_at: string | null }) | null;
  if (!c || !c.customers) return { ok: false, reason: "not_found" };
  const status = c.status as string;
  if (status === "cancelled" || c.cancelled_at !== null) return { ok: false, reason: "cancelled" };
  if (status === "closed") return { ok: false, reason: "closed" };

  const renewal = await supabase
    .from("contracts")
    .select("id")
    .eq("renewed_from_contract_id", contractId)
    .neq("status", "cancelled")
    .limit(1);
  if (renewal.error) return { ok: false, reason: "load_error" };
  if ((renewal.data ?? []).length > 0) return { ok: false, reason: "renewed" };

  const months = serviceMonthsForTerm(c.start_date, termMonthsOf(c.term_months));
  const lastServiceMonth = months[months.length - 1] ?? "";
  if (lastServiceMonth >= currentMonth) return { ok: false, reason: "in_term" };
  if (c.stations_initialized_at === null) return { ok: false, reason: "no_stations" };

  const g = await loadPostTermGrant(supabase, contractId);
  if (g.error) return { ok: false, reason: "load_error" };
  if (!isGrantUsable(g.grant)) return { ok: false, reason: "no_grant" };

  const counts = await loadContractCounts(supabase, contractId, currentMonth);
  if (!counts) return { ok: false, reason: "load_error" };
  const branchId = c.customers.branch_id;
  const zoneId = branches.find((b) => b.id === branchId)?.zoneId ?? zones[0]?.id ?? "";
  const item = toContractListItem({ ...c, customers: c.customers }, counts, tierRules, currentMonth);
  return { ok: true, item, zoneId, grant: g.grant, lastServiceMonth };
}

/** การเข้าหลังหมดสัญญาที่บันทึกแล้วของสัญญา (เก่า→ใหม่) — ให้เลือกเปิดแก้ในโหมดหลังหมดสัญญา */
export async function loadPostTermVisits(
  supabase: SupabaseClient,
  contractId: string,
): Promise<{ visits: VisitSummary[]; error: string | null }> {
  const { data, error } = await supabase
    .from("visits")
    .select("id, visit_date, visit_type, start_time, end_time, makeup_for_month")
    .eq("contract_id", contractId)
    .not("post_term_grant_id", "is", null)
    .order("visit_date", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) return { visits: [], error: error.message };
  return { visits: ((data ?? []) as unknown as VisitDb[]).map(toVisit), error: null };
}
