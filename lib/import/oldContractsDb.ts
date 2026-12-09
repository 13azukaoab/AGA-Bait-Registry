/**
 * ชั้น DB ของการนำเข้าสัญญาเก่า 66 (oldContracts.ts) — service_role ผ่าน PostgREST เท่านั้น (ห้าม role postgres)
 *
 * Logic summary — loadOldSystem (อ่านอย่างเดียว):
 *   ลูกค้าทุกรายของสาขาเป้าหมาย (id, branch, name_key) + สัญญาของลูกค้าเหล่านั้น + สัญญาตามเลข (สัญญาเก่า/สัญญาต่อในไฟล์/pair/NEVER_LINK)
 *
 * Logic summary — importOldPlan:
 *   1. batch old-… ต้องยังไม่มีสัญญา · แผนต้องไม่มีคู่ไม่ชัด · เลขในแผนต้องยังไม่มีใน DB
 *   2. ลูกค้าที่ใช้ซ้ำต้องยังอยู่และอยู่สาขาเดียวกัน · ประเภทลูกค้า (label → code · เฉพาะลูกค้าใหม่) · ทีม (สาขาก่อน แล้วทีมกลาง ·
 *      ไม่พบ/หัวหน้างาน/ปิดใช้ = ไม่ผูก + รายงาน)
 *   3. เขียน customers (ใหม่) → contracts → contract_teams · พัง = ลบคืน (สัญญา → ลูกค้าที่สร้างรอบนี้) แล้ว throw
 *   4. อ่านกลับเทียบทุกช่อง
 *   service_role ข้าม trigger ฝั่งผู้ใช้ (AG012 ฯลฯ) → ค่าที่เขียนผ่านกฎเดียวกันใน oldContracts.ts แล้ว
 *   (สัญญาเก่าที่เป็น Renew ใส่ renew_unlinked_reason · CHECK ใน DB ยังทำงาน)
 *
 * Logic summary — ผูก Renew (ทาง (ก) สคริปต์ · ทางเดียวกับ link_renewal_contract แต่ตรวจกฎเอง):
 *   link_renewal_contract เรียกด้วย service_role ไม่ได้ (ต้อง is_host/admin ที่ล็อกอิน → 42501)
 *   และ trigger AG009/AG010/AG011/AG012 ยกเว้น role ที่ไม่ใช่ authenticated → checkLinks ตรวจเองทุกข้อ:
 *     สัญญาเก่าอยู่ใน batch นี้ · ลูกค้าเดียวกัน · สัญญาต่อเป็น renew (AG011) · ยังไม่ผูก (AG014) · ไม่ยกเลิก/ไม่ปิด
 *     · renewal_gap_ok ของ DB (RPC · AG010) — ข้อไหนไม่ผ่าน = ไม่ผูกตัวนั้น + รายงาน
 *   applyLinks: UPDATE แบบมีเงื่อนไข (id + renewed_from IS NULL + sale_type renew) ต้องได้ 1 แถว
 *     ล้าง renew_unlinked_reason + unlinked_closed_* ในคำสั่งเดียว (CHECK) · ค่าเดิมคืนใน log (ใช้ถอย)
 *   unlinkFromLog: คืนค่าเดิม (renewed_from = NULL + เหตุผล/สถานะปิดเดิม) เฉพาะแถวที่ยังผูกกับสัญญาเก่าของ batch
 *   ทาง (ข) SQL ให้เจ้าของรันใน SQL Editor: linkSql() — ตรวจกฎเดียวกันใน DO block ก่อน UPDATE
 *
 * PDPA: อ่าน name_key ในหน่วยความจำเท่านั้น · error = code + message ของ PostgREST (safeDbError)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { closedAtFor, NEVER_LINK, OLD66, assertOldBatch, type OldImportPlan, type OldSystem, type PlannedOld, type SysContract } from "./oldContracts";
import { monthKey, serviceMonthsForTerm, type TierRule } from "@/lib/rules";

import { TIER_RULE_COLUMNS, toTierRules, type TierRuleRow } from "../tierRules";
import { safeDbError } from "./registryDbImport";

type Row = Record<string, unknown>;
const CHUNK = 200;
const PAGE = 1000;
const toCents = (v: number) => Math.round(v * 100);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

function chunks<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function selectAll(client: SupabaseClient, table: string, columns: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from(table).select(columns).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`สัญญาเก่า: อ่าน ${table} ไม่สำเร็จ: ${safeDbError(error)}`);
    const rows = (data ?? []) as unknown as Row[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

async function selectIn(client: SupabaseClient, table: string, columns: string, col: string, values: readonly string[], orderBy: readonly string[] = ["id"]): Promise<Row[]> {
  const out: Row[] = [];
  for (const part of chunks([...new Set(values)])) {
    for (let from = 0; ; from += PAGE) {
      let q = client.from(table).select(columns).in(col, part);
      for (const o of orderBy) q = q.order(o);
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error) throw new Error(`สัญญาเก่า: อ่าน ${table} ไม่สำเร็จ: ${safeDbError(error)}`);
      const rows = (data ?? []) as unknown as Row[];
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
  }
  return out;
}

const CONTRACT_SYS_COLS = "id, contract_no, customer_id, start_date, end_date, term_months, sale_type, renewed_from_contract_id, status, cancelled_at, import_batch, renew_unlinked_reason";

// ---------------------------------------------------------------------
// ภาพในระบบ
// ---------------------------------------------------------------------

export async function loadOldSystem(client: SupabaseClient, extraNos: readonly string[] = []): Promise<OldSystem> {
  const branches = await selectAll(client, "branches", "id, name");
  const nameOf = new Map(branches.map((b) => [String(b.id), String(b.name)]));
  const targetNames = new Set(OLD66.map((o) => o.branch));
  const targetIds = branches.filter((b) => targetNames.has(String(b.name))).map((b) => String(b.id));
  const custRows = targetIds.length ? await selectIn(client, "customers", "id, branch_id, name_key", "branch_id", targetIds) : [];
  const nos = [...OLD66.flatMap((o) => [o.contractNo, ...o.renewalsInFile]), ...NEVER_LINK, ...extraNos];
  const byNo = await selectIn(client, "contracts", CONTRACT_SYS_COLS, "contract_no", nos);
  const onCust = custRows.length ? await selectIn(client, "contracts", CONTRACT_SYS_COLS, "customer_id", custRows.map((c) => String(c.id))) : [];
  const contractRows = new Map<string, Row>();
  for (const r of [...onCust, ...byNo]) contractRows.set(String(r.id), r);
  // ลูกค้าของสัญญาตามเลขที่อยู่นอกสาขาเป้าหมาย → อ่านสาขาเพิ่ม
  const knownCust = new Map(custRows.map((c) => [String(c.id), c]));
  const missingCust = [...contractRows.values()].map((r) => String(r.customer_id)).filter((id) => !knownCust.has(id));
  const extraCust = missingCust.length ? await selectIn(client, "customers", "id, branch_id, name_key", "id", missingCust) : [];
  const custBranch = new Map([...custRows, ...extraCust].map((c) => [String(c.id), nameOf.get(String(c.branch_id)) ?? "?"]));
  const contracts: SysContract[] = [...contractRows.values()].map((r) => ({
    id: String(r.id),
    contractNo: String(r.contract_no),
    customerId: String(r.customer_id),
    branch: custBranch.get(String(r.customer_id)) ?? "?",
    startDate: String(r.start_date),
    endDate: str(r.end_date),
    termMonths: Number(r.term_months),
    saleType: str(r.sale_type),
    renewedFromId: str(r.renewed_from_contract_id),
    status: String(r.status),
    cancelledAt: str(r.cancelled_at),
    importBatch: str(r.import_batch),
    renewUnlinkedReason: str(r.renew_unlinked_reason),
  }));
  return {
    contracts,
    customers: custRows.map((c) => ({ id: String(c.id), branch: nameOf.get(String(c.branch_id)) ?? "?", nameKey: String(c.name_key ?? "") })),
  };
}

// ---------------------------------------------------------------------
// นำเข้า
// ---------------------------------------------------------------------

export interface OldDbImportResult {
  dryRun: boolean;
  batch: string;
  planned: { contracts: number; newCustomers: number; reusedCustomers: number; contractTeams: number };
  written: { customers: number; contracts: number; contractTeams: number };
  teamDrops: string[];
  contractIds: string[];
  createdCustomerIds: string[];
  reusedCustomerIds: string[];
}

interface Built {
  customers: Row[];
  contracts: Row[];
  contractTeams: Row[];
  teamDrops: string[];
  reused: string[];
}

function contractRow(p: PlannedOld, id: string, customerId: string, batch: string): Row {
  const r = p.row;
  return {
    id,
    customer_id: customerId,
    contract_no: r.contractNo,
    start_date: r.startDate,
    end_date: r.endDate,
    term_months: r.termMonths,
    value_total: (toCents(r.valueTotal) / 100).toFixed(2),
    sale_type: r.saleType,
    sale_name: null, // ไฟล์ 2568 ไม่มีคอลัมน์ผู้ขาย
    am_name: null,
    is_urgent: r.isUrgent,
    renewed_from_contract_id: null,
    renew_unlinked_reason: p.renewUnlinkedReason,
    mail_received_date: r.mailReceivedDate,
    first_service_date: r.firstServiceDate,
    first_service_time: r.firstServiceDate ? r.firstServiceTime : null,
    note: r.note,
    status: p.status,
    closed_at: closedAtFor(p),
    import_batch: batch,
  };
}

async function buildRows(client: SupabaseClient, plan: OldImportPlan, batch: string, newId: () => string): Promise<Built> {
  const [branches, types, teams] = await Promise.all([
    selectAll(client, "branches", "id, name"),
    client.from("customer_types").select("code, label, is_active"),
    selectAll(client, "teams", "id, code, branch_id, kind, is_active"),
  ]);
  if (types.error) throw new Error(`สัญญาเก่า: อ่าน customer_types ไม่สำเร็จ: ${safeDbError(types.error)}`);
  const branchId = new Map(branches.map((b) => [String(b.name), String(b.id)]));
  const missing = [...new Set(plan.ready.map((p) => p.row.branch))].filter((b) => !branchId.has(b));
  if (missing.length) throw new Error(`สัญญาเก่า: ตาราง branches ไม่มีสาขา: ${missing.join(", ")}`);
  const typeCode = new Map<string, string>();
  for (const t of (types.data ?? []) as unknown as Row[]) if (t.is_active !== false) typeCode.set(String(t.label), String(t.code));
  const badTypes = [...new Set(plan.ready.filter((p) => p.customer.kind === "new").map((p) => p.row.customerTypeLabel).filter((l): l is string => l !== null && !typeCode.has(l)))];
  if (badTypes.length) throw new Error(`สัญญาเก่า: ประเภทลูกค้าไม่อยู่ใน master หรือปิดใช้: ${badTypes.join(", ")}`);

  const existing = await selectIn(client, "contracts", "id, contract_no", "contract_no", plan.ready.map((p) => p.row.contractNo));
  if (existing.length) throw new Error(`สัญญาเก่า: เลขในแผนมีใน DB แล้ว ${existing.length} ฉบับ — หยุด วางแผนใหม่`);
  const reuseIds = plan.ready.flatMap((p) => (p.customer.kind === "reuse" ? [p.customer.id] : []));
  const reuseRows = reuseIds.length ? await selectIn(client, "customers", "id, branch_id", "id", reuseIds) : [];
  const reuseBranch = new Map(reuseRows.map((c) => [String(c.id), String(c.branch_id)]));

  const out: Built = { customers: [], contracts: [], contractTeams: [], teamDrops: [], reused: [] };
  const problems: string[] = [];
  for (const p of plan.ready) {
    const bid = branchId.get(p.row.branch)!;
    let customerId: string;
    if (p.customer.kind === "reuse") {
      if (reuseBranch.get(p.customer.id) !== bid) {
        problems.push(`${p.row.contractNo}: ลูกค้าที่จะใช้ซ้ำไม่อยู่แล้ว/คนละสาขา`);
        continue;
      }
      customerId = p.customer.id;
      out.reused.push(customerId);
    } else {
      customerId = newId();
      out.customers.push({
        id: customerId,
        branch_id: bid,
        name: p.row.customerName.trim(),
        customer_type: p.row.customerTypeLabel ? typeCode.get(p.row.customerTypeLabel)! : null,
      });
    }
    const contractId = newId();
    out.contracts.push(contractRow(p, contractId, customerId, batch));
    for (const code of p.row.teamCodes) {
      const team = teams.find((t) => t.code === code && t.branch_id === bid) ?? teams.find((t) => t.code === code && (t.branch_id === null || t.branch_id === undefined));
      if (!team) out.teamDrops.push(`${p.row.contractNo}: ไม่พบทีม ${code} → ไม่ผูกทีม`);
      else if (team.kind === "supervisor") out.teamDrops.push(`${p.row.contractNo}: ทีม ${code} เป็นทีมหัวหน้างาน → ไม่ผูกทีม`);
      else if (team.is_active === false) out.teamDrops.push(`${p.row.contractNo}: ทีม ${code} ปิดใช้งาน → ไม่ผูกทีม`);
      else out.contractTeams.push({ contract_id: contractId, team_id: String(team.id) });
    }
  }
  if (problems.length) throw new Error(`สัญญาเก่า: ${problems.join(" · ")} — หยุด`);
  return out;
}

async function deleteByIds(client: SupabaseClient, table: string, ids: string[]): Promise<string | null> {
  for (const part of chunks(ids)) {
    const { error } = await client.from(table).delete().in("id", part);
    if (error) return `${table}: ${safeDbError(error)}`;
  }
  return null;
}

export async function importOldPlan(client: SupabaseClient, plan: OldImportPlan, opts: { batch: string; dryRun?: boolean; newId?: () => string }): Promise<OldDbImportResult> {
  const batch = assertOldBatch(opts.batch);
  const dryRun = opts.dryRun ?? false;
  if (plan.ambiguous.length) throw new Error(`สัญญาเก่า: มีคู่ไม่ชัด ${plan.ambiguous.length} รายการ — ระบุ --pair / --skip ก่อน`);
  if (plan.ready.length === 0) throw new Error("สัญญาเก่า: ไม่มีแถวที่จะนำเข้า");
  const head = await client.from("contracts").select("id", { count: "exact", head: true }).eq("import_batch", batch);
  if (head.error) throw new Error(`สัญญาเก่า: ตรวจ batch เดิมไม่สำเร็จ: ${safeDbError(head.error)}`);
  if ((head.count ?? 0) > 0) throw new Error(`สัญญาเก่า: batch ${batch} มีสัญญาอยู่แล้ว ${head.count} ฉบับ — หยุด (1 รอบ = 1 batch)`);

  const rows = await buildRows(client, plan, batch, opts.newId ?? (() => crypto.randomUUID()));
  const planned = { contracts: rows.contracts.length, newCustomers: rows.customers.length, reusedCustomers: rows.reused.length, contractTeams: rows.contractTeams.length };
  const base = { batch, planned, teamDrops: rows.teamDrops, reusedCustomerIds: [...new Set(rows.reused)] };
  if (dryRun) return { dryRun, ...base, written: { customers: 0, contracts: 0, contractTeams: 0 }, contractIds: [], createdCustomerIds: [] };

  const written = { customers: 0, contracts: 0, contractTeams: 0 };
  const steps: [keyof typeof written, string, Row[]][] = [
    ["customers", "customers", rows.customers],
    ["contracts", "contracts", rows.contracts],
    ["contractTeams", "contract_teams", rows.contractTeams],
  ];
  for (const [key, table, list] of steps) {
    for (const part of chunks(list)) {
      const { error } = await client.from(table).insert(part);
      if (error) {
        const undo = [
          await deleteByIds(client, "contracts", rows.contracts.map((r) => String(r.id))),
          await deleteByIds(client, "customers", rows.customers.map((r) => String(r.id))),
        ].filter(Boolean);
        throw new Error(
          `สัญญาเก่า: เขียน ${table} ไม่สำเร็จ: ${safeDbError(error)} — ` + (undo.length ? `⚠ ลบคืนไม่ครบ (${undo.join(" · ")}) → ถอยตาม batch ${batch}` : "ลบที่เขียนไปแล้วคืนครบ"),
        );
      }
      written[key] += part.length;
    }
  }
  const v = await verifyRows(client, rows);
  if (v.length) throw new Error(`สัญญาเก่า: อ่านกลับไม่ตรง (${v.slice(0, 10).join(" · ")}) — ข้อมูลอยู่ใน DB แล้ว ตรวจแล้วถอยตาม batch`);
  return { dryRun, ...base, written, contractIds: rows.contracts.map((r) => String(r.id)), createdCustomerIds: rows.customers.map((r) => String(r.id)) };
}

const CONTRACT_COLS =
  "id, customer_id, contract_no, start_date, end_date, term_months, value_total, sale_type, sale_name, am_name, is_urgent, renewed_from_contract_id, renew_unlinked_reason, mail_received_date, first_service_date, first_service_time, note, status, closed_at, import_batch, stations_initialized_at";
const EXACT = ["customer_id", "contract_no", "start_date", "end_date", "sale_type", "sale_name", "am_name", "is_urgent", "renew_unlinked_reason", "mail_received_date", "first_service_date", "note", "status", "import_batch"];

async function verifyRows(client: SupabaseClient, rows: Built): Promise<string[]> {
  const want = new Map(rows.contracts.map((r) => [String(r.id), r]));
  const got = await selectIn(client, "contracts", CONTRACT_COLS, "id", [...want.keys()]);
  const bad: string[] = [];
  if (got.length !== want.size) bad.push(`สัญญา ${got.length}/${want.size}`);
  for (const g of got) {
    const w = want.get(String(g.id))!;
    const k = EXACT.filter((c) => (g[c] ?? null) !== (w[c] ?? null));
    if (Number(g.term_months) !== Number(w.term_months)) k.push("term_months");
    if (toCents(Number(g.value_total)) !== toCents(Number(w.value_total))) k.push("value_total");
    if ((str(g.first_service_time)?.slice(0, 5) ?? null) !== (w.first_service_time ?? null)) k.push("first_service_time");
    if ((g.closed_at === null) !== (w.closed_at === null) || (w.closed_at !== null && Date.parse(String(g.closed_at)) !== Date.parse(String(w.closed_at)))) k.push("closed_at");
    if (g.stations_initialized_at !== null) k.push("stations_initialized_at");
    if (g.renewed_from_contract_id !== null) k.push("renewed_from_contract_id");
    if (k.length) bad.push(`${String(g.contract_no)}: ${k.join(",")}`);
  }
  const wantCust = new Map(rows.customers.map((r) => [String(r.id), r]));
  const gotCust = wantCust.size ? await selectIn(client, "customers", "id, branch_id, name, customer_type", "id", [...wantCust.keys()]) : [];
  if (gotCust.length !== wantCust.size) bad.push(`ลูกค้าใหม่ ${gotCust.length}/${wantCust.size}`);
  for (const g of gotCust) {
    const w = wantCust.get(String(g.id))!;
    if (["branch_id", "name", "customer_type"].some((c) => (g[c] ?? null) !== (w[c] ?? null))) bad.push(`ลูกค้า ${String(g.id)}`);
  }
  const teams = want.size ? await selectIn(client, "contract_teams", "contract_id, team_id", "contract_id", [...want.keys()], ["contract_id", "team_id"]) : [];
  if (teams.length !== rows.contractTeams.length) bad.push(`ทีม ${teams.length}/${rows.contractTeams.length}`);
  return bad;
}

/** ตรวจ batch ที่เขียนแล้ว (อ่านอย่างเดียว) เทียบแผน — จำนวน · ยอดสตางค์ · สาขา · สถานะ · ลูกค้าที่ใช้ซ้ำ */
export async function verifyOldBatch(client: SupabaseClient, plan: OldImportPlan, batch: string): Promise<{ ok: boolean; contracts: number; value: number; mismatches: string[] }> {
  assertOldBatch(batch);
  const got: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from("contracts").select(CONTRACT_COLS).eq("import_batch", batch).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`ตรวจ: อ่านสัญญาของ batch ไม่สำเร็จ: ${safeDbError(error)}`);
    const rows = (data ?? []) as unknown as Row[];
    got.push(...rows);
    if (rows.length < PAGE) break;
  }
  const byNo = new Map(got.map((g) => [String(g.contract_no), g]));
  const mismatches: string[] = [];
  let cents = 0;
  for (const g of got) cents += toCents(Number(g.value_total));
  let planCents = 0;
  for (const p of plan.ready) {
    planCents += toCents(p.row.valueTotal);
    const g = byNo.get(p.row.contractNo);
    if (!g) {
      mismatches.push(`${p.row.contractNo}: ไม่พบใน batch`);
      continue;
    }
    const bad: string[] = [];
    if (String(g.start_date) !== p.row.startDate || str(g.end_date) !== p.row.endDate) bad.push("วันที่");
    if (g.status !== p.status) bad.push("status");
    if (p.customer.kind === "reuse" && g.customer_id !== p.customer.id) bad.push("ลูกค้าที่ใช้ซ้ำ");
    if (g.stations_initialized_at !== null) bad.push("stations_initialized_at");
    if (bad.length) mismatches.push(`${p.row.contractNo}: ${bad.join(",")}`);
  }
  for (const no of byNo.keys()) if (!plan.ready.some((p) => p.row.contractNo === no)) mismatches.push(`${no}: อยู่ใน batch แต่ไม่อยู่ในแผน`);
  if (cents !== planCents) mismatches.push(`ยอดรวม แผน ${(planCents / 100).toFixed(2)} / DB ${(cents / 100).toFixed(2)}`);
  return { ok: mismatches.length === 0 && got.length === plan.ready.length, contracts: got.length, value: cents / 100, mismatches };
}

// ---------------------------------------------------------------------
// ผูก Renew
// ---------------------------------------------------------------------

export interface LinkCheck {
  oldNo: string;
  renewalNo: string;
  oldId: string | null;
  renewalId: string | null;
  ok: boolean;
  reasons: string[];
  /** ค่าเดิมของสัญญาต่อ (ใช้ถอย) */
  before: { renew_unlinked_reason: string | null; unlinked_closed_at: string | null; unlinked_closed_by: string | null; unlinked_closed_note: string | null } | null;
}

/** ตรวจคู่ที่จะผูกกับ DB ปัจจุบัน (อ่านอย่างเดียว) — กฎเดียวกับ link_renewal_contract + trigger */
export async function checkLinks(client: SupabaseClient, plan: OldImportPlan, batch: string): Promise<LinkCheck[]> {
  assertOldBatch(batch);
  const pairs = plan.ready.flatMap((p) => (p.link.kind === "link" ? [{ oldNo: p.row.contractNo, renewalNo: p.link.renewalNo }] : []));
  if (pairs.length === 0) return [];
  const cols = "id, contract_no, customer_id, start_date, end_date, term_months, sale_type, renewed_from_contract_id, status, cancelled_at, import_batch, renew_unlinked_reason, unlinked_closed_at, unlinked_closed_by, unlinked_closed_note";
  const rows = await selectIn(client, "contracts", cols, "contract_no", pairs.flatMap((x) => [x.oldNo, x.renewalNo]));
  const byNo = new Map(rows.map((r) => [String(r.contract_no), r]));
  const out: LinkCheck[] = [];
  for (const { oldNo, renewalNo } of pairs) {
    const o = byNo.get(oldNo);
    const r = byNo.get(renewalNo);
    const reasons: string[] = [];
    if (!o) reasons.push("ไม่พบสัญญาเก่า");
    else if (o.import_batch !== batch) reasons.push("สัญญาเก่าไม่อยู่ใน batch นี้");
    if (!r) reasons.push("ไม่พบสัญญาต่อ");
    if (NEVER_LINK.includes(renewalNo)) reasons.push("อยู่ในรายการห้ามผูก");
    if (o && r) {
      if (o.customer_id !== r.customer_id) reasons.push("คนละลูกค้า (contracts_renewal_same_customer)");
      if (r.sale_type !== "renew") reasons.push("สัญญาต่อไม่ใช่ Renew (AG011)");
      if (r.renewed_from_contract_id !== null) reasons.push("สัญญาต่อผูกอยู่แล้ว (AG014)");
      if (r.status === "cancelled" || r.cancelled_at !== null) reasons.push("สัญญาต่อถูกยกเลิก");
      if (r.status === "closed") reasons.push("สัญญาต่อปิดแล้ว");
      const gap = await client.rpc("renewal_gap_ok", {
        p_old_start: o.start_date,
        p_old_end: o.end_date,
        p_old_term_months: o.term_months,
        p_new_start: r.start_date,
      });
      if (gap.error) reasons.push(`ตรวจช่วง 2 เดือนไม่ได้: ${safeDbError(gap.error)}`);
      else if (gap.data !== true) reasons.push("เกินช่วง 2 เดือน (AG010 · renewal_gap_ok)");
    }
    out.push({
      oldNo,
      renewalNo,
      oldId: o ? String(o.id) : null,
      renewalId: r ? String(r.id) : null,
      ok: reasons.length === 0,
      reasons,
      before: r
        ? {
            renew_unlinked_reason: str(r.renew_unlinked_reason),
            unlinked_closed_at: str(r.unlinked_closed_at),
            unlinked_closed_by: str(r.unlinked_closed_by),
            unlinked_closed_note: str(r.unlinked_closed_note),
          }
        : null,
    });
  }
  return out;
}

/** ทาง (ก): ผูกด้วย service_role (เฉพาะคู่ที่ ok) · ต้องได้ 1 แถวต่อคู่ ไม่งั้นหยุด */
export async function applyLinks(client: SupabaseClient, checks: readonly LinkCheck[]): Promise<{ linked: LinkCheck[] }> {
  const linked: LinkCheck[] = [];
  for (const c of checks.filter((x) => x.ok)) {
    const { data, error } = await client
      .from("contracts")
      .update({ renewed_from_contract_id: c.oldId, renew_unlinked_reason: null, unlinked_closed_at: null, unlinked_closed_by: null, unlinked_closed_note: null })
      .eq("id", c.renewalId!)
      .is("renewed_from_contract_id", null)
      .eq("sale_type", "renew")
      .select("id");
    if (error || (data ?? []).length !== 1) {
      throw new Error(
        `ผูก ${c.renewalNo} → ${c.oldNo} ไม่สำเร็จ: ${error ? safeDbError(error) : `ได้ ${(data ?? []).length} แถว`} — ผูกไปแล้ว ${linked.length} คู่ (ดู log · ถอยด้วย --unlink)`,
      );
    }
    linked.push(c);
  }
  return { linked };
}

/** ถอยการผูก: คืนค่าเดิมเฉพาะสัญญาต่อที่ยังชี้สัญญาเก่าของคู่นั้น */
export async function unlinkFromLog(client: SupabaseClient, linked: readonly LinkCheck[]): Promise<{ unlinked: number; skipped: string[] }> {
  let unlinked = 0;
  const skipped: string[] = [];
  for (const c of linked) {
    if (!c.renewalId || !c.oldId || !c.before) continue;
    const { data, error } = await client
      .from("contracts")
      .update({ renewed_from_contract_id: null, ...c.before })
      .eq("id", c.renewalId)
      .eq("renewed_from_contract_id", c.oldId)
      .select("id");
    if (error) throw new Error(`ถอยการผูก ${c.renewalNo} ไม่สำเร็จ: ${safeDbError(error)} — ถอยแล้ว ${unlinked}`);
    if ((data ?? []).length === 1) unlinked++;
    else skipped.push(c.renewalNo);
  }
  return { unlinked, skipped };
}

/** ทาง (ข): SQL ให้เจ้าของรันใน SQL Editor (postgres) — ตรวจกฎเดียวกันก่อน UPDATE · มีแต่เลขสัญญา */
export function linkSql(pairs: readonly { oldNo: string; renewalNo: string }[], batch: string): string {
  assertOldBatch(batch);
  const values = pairs.map((p) => `    ('${p.renewalNo}', '${p.oldNo}')`).join(",\n");
  return `-- ผูก Renew → สัญญาเก่า (batch ${batch}) · ${pairs.length} คู่ · สร้างโดย scripts/import-old-contracts.ts
-- รันใน SQL Editor ทั้งบล็อก (BEGIN … COMMIT) · ข้อไหนไม่ผ่าน = RAISE → ROLLBACK ทั้งก้อน (ไม่ผูกสักคู่)
-- ทางเดียวกับ link_renewal_contract: set_config('aga.renewal_link') + UPDATE · ตรวจ AG010 (renewal_gap_ok) · AG011 · AG014 · ลูกค้าเดียวกัน
BEGIN;
DO $$
DECLARE
  p record; o record; r record; n int := 0;
BEGIN
  FOR p IN SELECT * FROM (VALUES
${values}
  ) v(renewal_no, old_no) LOOP
    SELECT * INTO o FROM public.contracts WHERE contract_no = p.old_no;
    SELECT * INTO r FROM public.contracts WHERE contract_no = p.renewal_no FOR UPDATE;
    IF o.id IS NULL OR o.import_batch IS DISTINCT FROM '${batch}' THEN RAISE EXCEPTION '% : old contract missing / not in batch', p.old_no; END IF;
    IF r.id IS NULL THEN RAISE EXCEPTION '% : renewal missing', p.renewal_no; END IF;
    IF r.customer_id <> o.customer_id THEN RAISE EXCEPTION '% : different customer', p.renewal_no; END IF;
    IF r.sale_type IS DISTINCT FROM 'renew' THEN RAISE EXCEPTION '% : not renew (AG011)', p.renewal_no; END IF;
    IF r.renewed_from_contract_id IS NOT NULL THEN RAISE EXCEPTION '% : already linked (AG014)', p.renewal_no; END IF;
    IF r.status IN ('cancelled', 'closed') OR r.cancelled_at IS NOT NULL THEN RAISE EXCEPTION '% : cancelled/closed', p.renewal_no; END IF;
    IF NOT public.renewal_gap_ok(o.start_date, o.end_date, o.term_months, r.start_date) THEN RAISE EXCEPTION '% : outside 2-month window (AG010)', p.renewal_no; END IF;
    PERFORM set_config('aga.renewal_link', r.id::text, true);
    UPDATE public.contracts c
       SET renewed_from_contract_id = o.id, renew_unlinked_reason = NULL,
           unlinked_closed_at = NULL, unlinked_closed_by = NULL, unlinked_closed_note = NULL
     WHERE c.id = r.id AND c.renewed_from_contract_id IS NULL;
    PERFORM set_config('aga.renewal_link', '', true);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'linked % pairs', n;
END $$;
COMMIT;
`;
}

// ---------------------------------------------------------------------
// โหมด no-pair: บริบทสำหรับรายงาน dry-run (อ่านอย่างเดียว)
//   go_live_month() (RPC · จุดอ่านเดียว ห้าม hardcode) · tier_rules (ป้าย Tier ตัวอย่าง · กฎ 3)
//   เดือน legacy ใน monthly_branch_snapshots (month_key 'MMM.YY' หรือ 'YYYY-MM') — Dashboard เดือน < go-live ใช้ legacy
//   (buildDashboardData.limitSources) จึงสัญญาที่เดือนบริการสุดท้าย < go-live ไม่กระทบ Dashboard
// ---------------------------------------------------------------------

export interface NoPairContext {
  /** 'YYYY-MM' */
  goLiveMonth: string;
  rules: TierRule[];
  /** เดือน 'MMM.YY' ที่มีแถว legacy (ไม่ซ้ำ · ไม่มีข้อมูลสาขา) */
  legacyMonthKeys: string[];
}

export async function loadNoPairContext(client: SupabaseClient): Promise<NoPairContext> {
  const gl = await client.rpc("go_live_month");
  if (gl.error) throw new Error(`สัญญาเก่า: อ่าน go_live_month ไม่สำเร็จ: ${safeDbError(gl.error)}`);
  const goLiveMonth = String(gl.data ?? "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(goLiveMonth)) throw new Error("สัญญาเก่า: go_live_month อ่านได้ไม่ถูกรูป");
  const tr = await client.from("tier_rules").select(TIER_RULE_COLUMNS);
  if (tr.error) throw new Error(`สัญญาเก่า: อ่าน tier_rules ไม่สำเร็จ: ${safeDbError(tr.error)}`);
  const keys = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from("monthly_branch_snapshots").select("month_key").eq("source", "legacy").order("month_key").order("branch_id").range(from, from + PAGE - 1);
    if (error) throw new Error(`สัญญาเก่า: อ่าน monthly_branch_snapshots ไม่สำเร็จ: ${safeDbError(error)}`);
    const rows = (data ?? []) as unknown as Row[];
    for (const r of rows) {
      const k = String(r.month_key);
      keys.add(/^\d{4}-\d{2}$/.test(k) ? monthKey(k) : k);
    }
    if (rows.length < PAGE) break;
  }
  return { goLiveMonth, rules: toTierRules((tr.data ?? []) as unknown as TierRuleRow[]), legacyMonthKeys: [...keys] };
}

/** ผลกระทบ Dashboard (pure): ใบที่มีเดือนบริการ ≥ go-live (ต้อง 0) + เดือนบริการก่อน go-live ที่ไม่มีแถว legacy */
export function dashboardImpact(plan: OldImportPlan, ctx: NoPairContext): { goLiveMonth: string; touchingGoLive: string[]; monthsWithoutLegacy: string[] } {
  const legacy = new Set(ctx.legacyMonthKeys);
  const touching: string[] = [];
  const missing = new Set<string>();
  for (const p of plan.ready) {
    const months = serviceMonthsForTerm(p.row.startDate, p.row.termMonths);
    if (months.some((m) => m >= ctx.goLiveMonth)) touching.push(p.row.contractNo);
    for (const m of months) if (m < ctx.goLiveMonth && !legacy.has(monthKey(m))) missing.add(m);
  }
  return { goLiveMonth: ctx.goLiveMonth, touchingGoLive: touching.sort(), monthsWithoutLegacy: [...missing].sort() };
}
