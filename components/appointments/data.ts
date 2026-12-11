/**
 * ชั้นเรียกฐานข้อมูลของหน้า "นัดหมาย" (/appointments) เฟส 1 — ทุกคำเรียกผ่าน Supabase client ของผู้ใช้จริง
 * (RLS ทำงาน · ไม่ใช้ service role) · ไม่ดักจับ error เงียบๆ: คืน `{ error }` ให้หน้าจอแสดงข้อความไทย
 *
 * Logic summary:
 *   * รายชื่อเดือน: RPC `list_month_appointments` ดึงทีละหน้า `.range(from, from+999)` วนจนได้น้อยกว่า 1,000 แถว
 *     (PostgREST ตัดเงียบที่ 1,000 · ลำดับจาก RPC คงที่ จึงไม่ข้าม/ซ้ำระหว่างหน้า) · มีเพดานจำนวนหน้ากันวนไม่รู้จบ
 *   * ชื่อ Planner: RPC `audit_actor_names` (host/admin เรียกได้ · คืนเฉพาะชื่อตาม id ที่ถาม) เพราะ admin อ่านตาราง profiles ของคนอื่นไม่ได้
 *     ถ้าเรียกไม่สำเร็จ คืนแผนที่ว่าง (หน้าจอแสดง "ไม่ทราบชื่อ" ไม่แต่งชื่อเอง)
 *   * บันทึกครั้งแรกของแถวประจำเดือน: `ensure_routine_appointment` → ได้ id → `record_appointment_call` (ส่งทั้งฟอร์ม)
 *   * ทำเสร็จ/ยกเลิก: `set_appointment_done(id, bool)` · งานพิเศษ: INSERT ตรงลง `appointments`
 *   * ปฏิทิน (อ่านอย่างเดียว): select ตรงจากตาราง `appointments` กรอง `appt_date` ในเดือน แบ่งหน้าด้วย `.range` + ลำดับคงที่
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { monthRange } from "@/lib/service/months";
import { ilikePattern } from "@/components/service/zoneSearch";

import { buildSpecialInsert } from "./rules";
import type {
  AppointmentDbRow,
  AppointmentKind,
  AppointmentRow,
  CalendarItem,
  DbError,
  RecordCallArgs,
  TeamOption,
} from "./types";

const PAGE = 1000;
/** เพดานจำนวนหน้า (50 หน้า = 50,000 แถว) กันวนไม่รู้จบ · เกินแล้วแจ้งว่าไม่ครบ */
const MAX_PAGES = 50;

type Failure = { ok: false; error: DbError };
type Success<T> = { ok: true } & T;

const toError = (e: { code?: string | null; message?: string | null }): Failure => ({
  ok: false,
  error: { code: e.code ?? "", message: e.message ?? "" },
});

// ---------- รายชื่อประจำเดือน ----------

export async function fetchMonthList(
  supabase: SupabaseClient,
  month: string,
): Promise<Success<{ rows: AppointmentRow[]; truncated: boolean }> | Failure> {
  const rows: AppointmentRow[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE;
    const { data, error } = await supabase.rpc("list_month_appointments", { p_month: `${month}-01` }).range(from, from + PAGE - 1);
    if (error) return toError(error);
    const batch = (data ?? []) as AppointmentRow[];
    rows.push(...batch);
    if (batch.length < PAGE) return { ok: true, rows, truncated: false };
  }
  return { ok: true, rows, truncated: true };
}

/** ชื่อ Planner ตาม id (ว่างถ้าอ่านไม่ได้) */
export async function fetchPlannerNames(supabase: SupabaseClient, ids: readonly string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (ids.length === 0) return names;
  const { data, error } = await supabase.rpc("audit_actor_names", { p_user_ids: [...ids] });
  if (error) return names;
  for (const r of (data ?? []) as { user_id: string; display_name: string | null }[]) {
    if (r.display_name) names.set(r.user_id, r.display_name);
  }
  return names;
}

// ---------- บันทึก ----------

export async function ensureRoutine(
  supabase: SupabaseClient,
  contractId: string,
  month: string,
): Promise<Success<{ id: string }> | Failure> {
  const { data, error } = await supabase.rpc("ensure_routine_appointment", { p_contract_id: contractId, p_month: `${month}-01` });
  if (error) return toError(error);
  const id = (data as { id?: string } | null)?.id;
  if (!id) return toError({ code: "AP007", message: "" });
  return { ok: true, id };
}

export async function recordCall(supabase: SupabaseClient, args: RecordCallArgs): Promise<Success<{ row: AppointmentDbRow }> | Failure> {
  const { data, error } = await supabase.rpc("record_appointment_call", args);
  if (error) return toError(error);
  return { ok: true, row: data as AppointmentDbRow };
}

// ---------- งานพิเศษ ----------

export interface ContractHit {
  contractId: string;
  contractNo: string;
  customerName: string;
  branchName: string;
}

type ContractSearchRow = {
  id: string;
  contract_no: string;
  customers: { name: string; branches: { name: string } | null } | null;
};

/** ค้นสัญญาที่มีอยู่แล้วด้วยเลขที่สัญญา/ชื่อลูกค้า (M4: งานพิเศษต้องผูกสัญญาที่มีอยู่) */
export async function searchContractsForSpecial(
  supabase: SupabaseClient,
  rawQuery: string,
): Promise<Success<{ hits: ContractHit[]; more: boolean }> | Failure> {
  const pattern = ilikePattern(rawQuery);
  if (!pattern) return { ok: true, hits: [], more: false };
  const LIMIT = 20;
  const base = (column: "contract_no" | "customers.name") =>
    supabase
      .from("contracts")
      .select("id, contract_no, customers!inner ( name, branches ( name ) )")
      .in("status", ["active", "expired_pending_collection"])
      .ilike(column, pattern)
      .order("contract_no", { ascending: false })
      .limit(LIMIT);
  const [byNo, byName] = await Promise.all([base("contract_no"), base("customers.name")]);
  const failed = byNo.error ?? byName.error;
  if (failed) return toError(failed);

  const map = new Map<string, ContractHit>();
  for (const r of [...(byNo.data ?? []), ...(byName.data ?? [])] as unknown as ContractSearchRow[]) {
    if (!r.customers) continue;
    map.set(r.id, {
      contractId: r.id,
      contractNo: r.contract_no,
      customerName: r.customers.name,
      branchName: r.customers.branches?.name ?? "",
    });
  }
  const hits = [...map.values()].sort((a, b) => a.contractNo.localeCompare(b.contractNo)).slice(0, LIMIT);
  return { ok: true, hits, more: map.size > LIMIT || (byNo.data?.length ?? 0) >= LIMIT || (byName.data?.length ?? 0) >= LIMIT };
}

export async function insertSpecial(
  supabase: SupabaseClient,
  args: { contractId: string; kind: Exclude<AppointmentKind, "routine">; month: string; note: string },
): Promise<Success<{ id: string }> | Failure> {
  const { data, error } = await supabase.from("appointments").insert(buildSpecialInsert(args)).select("id").single();
  if (error) return toError(error);
  return { ok: true, id: (data as { id: string }).id };
}

// ---------- ทีม (ใช้ในฟอร์มนัด + ปฏิทิน) ----------

export async function fetchTeams(supabase: SupabaseClient): Promise<Success<{ teams: TeamOption[] }> | Failure> {
  const { data, error } = await supabase.from("teams").select("id, code, is_active").is("branch_id", null).order("code");
  if (error) return toError(error);
  return {
    ok: true,
    teams: ((data ?? []) as { id: string; code: string; is_active: boolean }[]).map((t) => ({ id: t.id, code: t.code, isActive: t.is_active })),
  };
}

// ---------- ปฏิทิน (อ่านอย่างเดียว) ----------

type CalendarDbRow = {
  id: string;
  appt_date: string;
  appt_time: string | null;
  team_id: string | null;
  call_status: CalendarItem["call_status"];
  contract_id: string;
  service_month: string;
  kind: AppointmentKind;
  contracts: { contract_no: string; customers: { name: string } | null } | null;
};

/**
 * ปฏิทิน: เติม "ทำบริการแล้ว" (v0.15.1) = วันที่เข้าแรกของสัญญาในเดือนบริการของนัด (ผลที่หัวหน้างานกรอก · visits ประจำเดือน ไม่นับชดเชย)
 * อ่านไม่ได้ = ไม่เติม (แสดงตามสถานะการโทรเดิม ไม่ทำให้ปฏิทินพัง)
 */
async function fillServiceDone(
  supabase: SupabaseClient,
  items: CalendarItem[],
  keyOf: ReadonlyMap<string, { contractId: string; serviceMonth: string }>,
): Promise<void> {
  const byMonth = new Map<string, Set<string>>();
  for (const it of items) {
    const k = keyOf.get(it.id);
    if (!k || it.kind !== "routine") continue;
    const set = byMonth.get(k.serviceMonth.slice(0, 7)) ?? new Set<string>();
    set.add(k.contractId);
    byMonth.set(k.serviceMonth.slice(0, 7), set);
  }
  const firstVisit = new Map<string, string>();
  for (const [month, ids] of byMonth) {
    const { from, toExclusive } = monthRange(month);
    const list = [...ids];
    for (let i = 0; i < list.length; i += 150) {
      const { data, error } = await supabase
        .from("visits")
        .select("contract_id, visit_date")
        .in("contract_id", list.slice(i, i + 150))
        .eq("visit_type", "routine")
        .is("makeup_for_month", null)
        .gte("visit_date", from)
        .lt("visit_date", toExclusive)
        .order("visit_date");
      if (error) return;
      for (const v of (data ?? []) as { contract_id: string; visit_date: string }[]) {
        const key = `${v.contract_id}|${month}`;
        if (!firstVisit.has(key)) firstVisit.set(key, v.visit_date);
      }
    }
  }
  for (const it of items) {
    const k = keyOf.get(it.id);
    const d = k ? firstVisit.get(`${k.contractId}|${k.serviceMonth.slice(0, 7)}`) : undefined;
    if (d) it.service_done_on = d;
  }
}

export async function fetchCalendar(
  supabase: SupabaseClient,
  month: string,
): Promise<Success<{ items: CalendarItem[]; truncated: boolean }> | Failure> {
  const { from, toExclusive } = monthRange(month);
  const items: CalendarItem[] = [];
  const keyOf = new Map<string, { contractId: string; serviceMonth: string }>();
  let truncated = false;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const start = page * PAGE;
    const { data, error } = await supabase
      .from("appointments")
      .select("id, appt_date, appt_time, team_id, call_status, kind, contract_id, service_month, contracts ( contract_no, customers ( name ) )")
      .gte("appt_date", from)
      .lt("appt_date", toExclusive)
      .order("appt_date")
      .order("appt_time", { nullsFirst: true })
      .order("id")
      .range(start, start + PAGE - 1);
    if (error) return toError(error);
    const batch = (data ?? []) as unknown as CalendarDbRow[];
    for (const r of batch) {
      items.push({
        id: r.id,
        appt_date: r.appt_date,
        appt_time: r.appt_time,
        team_id: r.team_id,
        call_status: r.call_status,
        kind: r.kind,
        contract_no: r.contracts?.contract_no ?? "",
        customer_name: r.contracts?.customers?.name ?? "",
      });
      keyOf.set(r.id, { contractId: r.contract_id, serviceMonth: r.service_month });
    }
    if (batch.length < PAGE) break;
    if (page === MAX_PAGES - 1) truncated = true;
  }
  await fillServiceDone(supabase, items, keyOf);
  return { ok: true, items, truncated };
}
