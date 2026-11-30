/**
 * เขียนแผนนำเข้างานเปิดใหม่ (jobOpeningImport.ts) ลง DB แบบ append เป็น batch เดียว + ตรวจหลังเขียน
 * (DECISIONS 2.135 / 2.136 · ทาง (ข): RPC save_job_opening ใช้กับ service_role ไม่ได้ — GRANT authenticated เท่านั้น,
 *  เรียก is_host()/branch_in_scope() ที่ต้องมีผู้ใช้จริง และไม่มีพารามิเตอร์ import_batch)
 *
 * Logic summary — loadDbJobContext (อ่านอย่างเดียว):
 *   สัญญาในระบบ (เลขสัญญาในชุด + เลขสัญญาเดิมที่จะผูก) · ชื่อลูกค้า (name_key) ของสาขาเป้าหมาย · unlinked_renew_open()
 *   (เรียกไม่ได้/ไม่ใช่ true = ปิด · fail-closed เหมือนหน้าเว็บ)
 *
 * Logic summary — importJobPlan:
 *   1. batch ต้องเป็น jobs-<…> · batch นี้ต้องยังไม่มีสัญญา (1 รอบ = 1 batch → ถอยตาม batch ได้)
 *   2. ตารางอ้างอิง: branches (ชื่อ → id) · customer_types (ป้าย → code · ต้อง is_active) · teams (ทีมสาขาก่อน แล้วทีมกลาง)
 *      ทีมที่หาไม่เจอ/หัวหน้างาน/ปิดใช้ = ไม่ผูกทีมนั้น + รายงานใน teamDrops (หน้าเว็บก็ผูกไม่ได้: TM004/TM005)
 *   3. ด่านสุดท้าย: เลขสัญญาในแผนมีใน DB แล้ว = หยุด · Renew ผูก: สัญญาเดิมต้องมี และลูกค้าอยู่สาขาเดียวกัน (AG002)
 *      service_role ข้าม trigger ฝั่งผู้ใช้ (AG010/AG012/AG013) → กฎเหล่านี้ตรวจแล้วใน planJobOpeningImport
 *      แต่ trigger contracts_renewal_same_customer (SECURITY DEFINER) ยังทำงาน → Renew ผูกต้องใช้ลูกค้าของสัญญาเดิม
 *   4. dryRun = จบตรงนี้
 *   5. เขียน customers (เฉพาะลูกค้าใหม่) → contracts → contract_teams (ชุดละ CHUNK · id สร้างฝั่งนี้)
 *      คำขอไหนพัง = ลบที่เขียนไปแล้วคืน (สัญญา → ลูกค้าที่สร้างในรอบนี้เท่านั้น · ไม่แตะลูกค้าเดิม) แล้ว throw
 *   6. อ่านกลับเทียบทุกช่อง ไม่ตรง = throw
 *
 * Logic summary — verifyJobBatch (อ่านอย่างเดียว): สัญญาของ batch ใน DB = ชุดในแผนพอดี · ทุกช่องตรง · ยอดรวมสตางค์ตรง
 *   · ทีมครบ · Renew ผูกใช้ลูกค้าของสัญญาเดิม · ลูกค้าใหม่อยู่สาขาถูก
 *
 * ถอย: scripts/rollback-registry-import.ts --batch jobs-… (โหมดเก็บลูกค้าที่ใช้ร่วมกับ batch นำเข้าอื่น — importRollback.ts)
 * สิทธิ์: client service_role ผ่าน PostgREST เท่านั้น (ห้าม role postgres) · ไฟล์นี้ไม่สร้าง client
 * PDPA: error ใช้ code + message ของ PostgREST (safeDbError) · ไม่พิมพ์ชื่อลูกค้า/ผู้ขาย
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { assertJobBatch, type JobImportPlan, type PlannedJob, type SystemContract } from "./jobOpeningImport";
import { safeDbError } from "./registryDbImport";

type Row = Record<string, unknown>;
const CHUNK = 200;
const PAGE = 1000;
const toCents = (v: number) => Math.round(v * 100);

function chunks<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function selectAll(client: SupabaseClient, table: string, columns: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from(table).select(columns).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`งานเปิดใหม่: อ่าน ${table} ไม่สำเร็จ: ${safeDbError(error)}`);
    const rows = (data ?? []) as unknown as Row[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** contract_teams ไม่มีคอลัมน์ id (PK = contract_id + team_id) → ส่ง orderBy เอง */
async function selectIn(
  client: SupabaseClient,
  table: string,
  columns: string,
  col: string,
  values: readonly string[],
  orderBy: readonly string[] = ["id"],
): Promise<Row[]> {
  const out: Row[] = [];
  for (const part of chunks([...new Set(values)])) {
    for (let from = 0; ; from += PAGE) {
      let q = client.from(table).select(columns).in(col, part);
      for (const o of orderBy) q = q.order(o);
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error) throw new Error(`งานเปิดใหม่: อ่าน ${table} ไม่สำเร็จ: ${safeDbError(error)}`);
      const rows = (data ?? []) as unknown as Row[];
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
  }
  return out;
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

// ---------------------------------------------------------------------
// บริบทจาก DB
// ---------------------------------------------------------------------

/** สัญญาตามเลข (พร้อมสาขาของลูกค้า) */
export async function findContractsByNo(client: SupabaseClient, contractNos: readonly string[]): Promise<Map<string, SystemContract>> {
  const out = new Map<string, SystemContract>();
  if (contractNos.length === 0) return out;
  const rows = await selectIn(client, "contracts", "id, contract_no, customer_id, start_date, end_date, term_months, import_batch", "contract_no", contractNos);
  const customers = rows.length ? await selectIn(client, "customers", "id, branch_id", "id", rows.map((r) => String(r.customer_id))) : [];
  const branches = await selectAll(client, "branches", "id, name");
  const branchName = new Map(branches.map((b) => [String(b.id), String(b.name)]));
  const custBranch = new Map(customers.map((c) => [String(c.id), branchName.get(String(c.branch_id)) ?? "?"]));
  for (const r of rows) {
    out.set(String(r.contract_no), {
      contractNo: String(r.contract_no),
      branch: custBranch.get(String(r.customer_id)) ?? "?",
      startDate: String(r.start_date),
      endDate: str(r.end_date),
      termMonths: Number(r.term_months),
      id: String(r.id),
      customerId: String(r.customer_id),
      importBatch: str(r.import_batch),
    });
  }
  return out;
}

export interface DbJobContext {
  system: Map<string, SystemContract>;
  systemNameKeys: Map<string, Map<string, number>>;
  unlinkedOpen: boolean;
}

/** อ่านบริบทสำหรับ planJobOpeningImport (เลขที่ต้องรู้ = เลขในชุด + เลขสัญญาเดิมที่จะผูก) */
export async function loadDbJobContext(client: SupabaseClient, contractNos: readonly string[], branchNames: readonly string[]): Promise<DbJobContext> {
  const system = await findContractsByNo(client, contractNos);
  const branches = await selectAll(client, "branches", "id, name");
  const ids = branches.filter((b) => branchNames.includes(String(b.name)));
  const nameById = new Map(ids.map((b) => [String(b.id), String(b.name)]));
  // name_key อ่านเพื่อนับชื่อซ้ำในหน่วยความจำเท่านั้น (ไม่พิมพ์)
  const custs = ids.length ? await selectIn(client, "customers", "id, branch_id, name_key", "branch_id", [...nameById.keys()]) : [];
  const systemNameKeys = new Map<string, Map<string, number>>();
  for (const c of custs) {
    const br = nameById.get(String(c.branch_id))!;
    const m = systemNameKeys.get(br) ?? new Map<string, number>();
    const k = String(c.name_key ?? "");
    m.set(k, (m.get(k) ?? 0) + 1);
    systemNameKeys.set(br, m);
  }
  const open = await client.rpc("unlinked_renew_open");
  return { system, systemNameKeys, unlinkedOpen: !open.error && open.data === true };
}

// ---------------------------------------------------------------------
// นำเข้า
// ---------------------------------------------------------------------

export interface JobDbImportResult {
  dryRun: boolean;
  batch: string;
  planned: { customers: number; contracts: number; contractTeams: number; linkedRenewals: number; reusedCustomers: number };
  written: { customers: number; contracts: number; contractTeams: number };
  /** ทีมที่ผูกไม่ได้ (ไม่ผูก) — เลขสัญญา: เหตุผล */
  teamDrops: string[];
  /** การเลือกลูกค้า (ใช้รายเดิม / สร้างใหม่) — เลขสัญญาเท่านั้น */
  customerNotes: string[];
  /** (apply) id สำหรับ log/ถอย — uuid ไม่ใช่ข้อมูลส่วนบุคคล */
  contractIds: string[];
  createdCustomerIds: string[];
  reusedCustomerIds: string[];
}

export interface JobDbImportOptions {
  batch: string;
  dryRun?: boolean;
  newId?: () => string;
}

interface Built {
  customers: Row[];
  contracts: Row[];
  contractTeams: Row[];
  teamDrops: string[];
  /** การเลือกลูกค้า (ใช้รายเดิม / สร้างใหม่เพราะตัวเลือกไม่ใช่รายเดียวกัน) */
  customerNotes: string[];
  reusedCustomerIds: string[];
}

/** ลูกค้ารายเดียวของสัญญาใน reuseCustomerOf (สาขาเดียวกับแถว) · ไม่ครบ/คนละราย = null */
function sharedCustomerOf(p: PlannedJob, olds: Map<string, SystemContract>): string | null {
  if (p.reuseCustomerOf.length === 0) return null;
  const found = p.reuseCustomerOf.map((no) => olds.get(no));
  if (found.some((o) => !o?.customerId || o.branch !== p.branch)) return null;
  const ids = new Set(found.map((o) => o!.customerId!));
  return ids.size === 1 ? [...ids][0]! : null;
}

async function buildRows(client: SupabaseClient, plan: JobImportPlan, batch: string, newId: () => string): Promise<Built> {
  const [branches, types, teams] = await Promise.all([
    selectAll(client, "branches", "id, name"),
    client.from("customer_types").select("code, label, is_active"),
    selectAll(client, "teams", "id, code, branch_id, kind, is_active"),
  ]);
  if (types.error) throw new Error(`งานเปิดใหม่: อ่าน customer_types ไม่สำเร็จ: ${safeDbError(types.error)}`);
  const branchId = new Map(branches.map((b) => [String(b.name), String(b.id)]));
  const missingBranches = [...new Set(plan.ready.map((p) => p.branch))].filter((b) => !branchId.has(b));
  if (missingBranches.length) throw new Error(`งานเปิดใหม่: ตาราง branches ไม่มีสาขา: ${missingBranches.join(", ")}`);
  const typeCode = new Map<string, string>();
  for (const t of (types.data ?? []) as unknown as Row[]) if (t.is_active !== false) typeCode.set(String(t.label), String(t.code));
  const badTypes = [...new Set(plan.ready.map((p) => p.customerTypeLabel).filter((l): l is string => l !== null && !typeCode.has(l)))];
  if (badTypes.length) throw new Error(`งานเปิดใหม่: ประเภทลูกค้าไม่อยู่ใน master หรือปิดใช้: ${badTypes.join(", ")}`);

  // ด่าน: เลขในแผนต้องยังไม่มี · สัญญาเดิมของ Renew ผูกต้องมีและอยู่สาขาเดียวกัน
  const existing = await findContractsByNo(client, plan.ready.map((p) => p.contractNo));
  if (existing.size) throw new Error(`งานเปิดใหม่: เลขสัญญาในแผนมีใน DB แล้ว ${existing.size} ฉบับ (${[...existing.keys()].join(", ")}) — หยุด วางแผนใหม่`);
  const olds = await findContractsByNo(
    client,
    plan.ready.flatMap((p) => [...(p.renewedFromContractNo ? [p.renewedFromContractNo] : []), ...p.reuseCustomerOf]),
  );

  const out: Built = { customers: [], contracts: [], contractTeams: [], teamDrops: [], customerNotes: [], reusedCustomerIds: [] };
  const problems: string[] = [];
  for (const p of plan.ready) {
    const bid = branchId.get(p.branch)!;
    let customerId: string;
    let renewedFromId: string | null = null;
    if (p.renewedFromContractNo) {
      const old = olds.get(p.renewedFromContractNo);
      if (!old?.id || !old.customerId) {
        problems.push(`${p.contractNo}: ไม่พบสัญญาเดิม ${p.renewedFromContractNo}`);
        continue;
      }
      if (old.branch !== p.branch) {
        problems.push(`${p.contractNo}: สัญญาเดิม ${p.renewedFromContractNo} อยู่สาขา ${old.branch}`);
        continue;
      }
      customerId = old.customerId;
      renewedFromId = old.id;
      out.reusedCustomerIds.push(customerId);
    } else if (sharedCustomerOf(p, olds)) {
      customerId = sharedCustomerOf(p, olds)!;
      out.reusedCustomerIds.push(customerId);
      out.customerNotes.push(`${p.contractNo}: ใช้ลูกค้ารายเดิมของ ${p.reuseCustomerOf.join(" / ")}`);
    } else {
      if (p.reuseCustomerOf.length) {
        out.customerNotes.push(`${p.contractNo}: ${p.reuseCustomerOf.join(" / ")} ไม่ใช่ลูกค้ารายเดียวกันในสาขานี้ → สร้างลูกค้าใหม่`);
      }
      customerId = newId();
      out.customers.push({
        id: customerId,
        branch_id: bid,
        name: p.customerName.trim(),
        customer_type: p.customerTypeLabel ? typeCode.get(p.customerTypeLabel)! : null,
      });
    }
    const contractId = newId();
    out.contracts.push(contractRow(p, contractId, customerId, renewedFromId, batch));
    for (const code of p.teamCodes) {
      const team =
        teams.find((t) => t.code === code && t.branch_id === bid) ?? teams.find((t) => t.code === code && (t.branch_id === null || t.branch_id === undefined));
      if (!team) out.teamDrops.push(`${p.contractNo}: ไม่พบทีม ${code} → ไม่ผูกทีม`);
      else if (team.kind === "supervisor") out.teamDrops.push(`${p.contractNo}: ทีม ${code} เป็นทีมหัวหน้างาน → ไม่ผูกทีม`);
      else if (team.is_active === false) out.teamDrops.push(`${p.contractNo}: ทีม ${code} ปิดใช้งาน → ไม่ผูกทีม`);
      else out.contractTeams.push({ contract_id: contractId, team_id: String(team.id) });
    }
  }
  if (problems.length) throw new Error(`งานเปิดใหม่: Renew ผูกไม่ได้ — ${problems.join(" · ")}`);
  return out;
}

function contractRow(p: PlannedJob, id: string, customerId: string, renewedFromId: string | null, batch: string): Row {
  return {
    id,
    customer_id: customerId,
    contract_no: p.contractNo,
    start_date: p.startDate,
    end_date: p.endDate,
    term_months: p.termMonths,
    value_total: (toCents(p.valueTotal) / 100).toFixed(2),
    sale_type: p.saleType,
    sale_name: p.saleName,
    am_name: p.amName,
    is_urgent: p.isUrgent,
    renewed_from_contract_id: renewedFromId,
    renew_unlinked_reason: p.saleType === "renew" && !renewedFromId ? p.renewUnlinkedReason : null,
    mail_received_date: p.mailReceivedDate,
    first_service_date: p.firstServiceDate,
    first_service_time: p.firstServiceDate ? p.firstServiceTime : null,
    note: p.note,
    import_batch: batch, // DECISIONS 2.86 / 2.120 · /sales นับสัญญานำเข้าตามวันเริ่ม
  };
}

async function deleteByIds(client: SupabaseClient, table: string, ids: string[]): Promise<string | null> {
  for (const part of chunks(ids)) {
    const { error } = await client.from(table).delete().in("id", part);
    if (error) return `${table}: ${safeDbError(error)}`;
  }
  return null;
}

/** นำเข้า (หรือตรวจอย่างเดียวเมื่อ dryRun) — ดู Logic summary */
export async function importJobPlan(client: SupabaseClient, plan: JobImportPlan, opts: JobDbImportOptions): Promise<JobDbImportResult> {
  const batch = assertJobBatch(opts.batch);
  const dryRun = opts.dryRun ?? false;
  if (plan.rejected.length) throw new Error(`งานเปิดใหม่: แผนมีแถวไม่ผ่าน ${plan.rejected.length} แถว — แก้/ตัดสินก่อน`);
  if (plan.ready.length === 0) throw new Error("งานเปิดใหม่: ไม่มีแถวที่จะนำเข้า");

  const head = await client.from("contracts").select("id", { count: "exact", head: true }).eq("import_batch", batch);
  if (head.error) throw new Error(`งานเปิดใหม่: ตรวจ batch เดิมไม่สำเร็จ: ${safeDbError(head.error)}`);
  if ((head.count ?? 0) > 0) throw new Error(`งานเปิดใหม่: batch ${batch} มีสัญญาอยู่แล้ว ${head.count} ฉบับ — หยุด (1 รอบ = 1 batch)`);

  const rows = await buildRows(client, plan, batch, opts.newId ?? (() => crypto.randomUUID()));
  const planned = {
    customers: rows.customers.length,
    contracts: rows.contracts.length,
    contractTeams: rows.contractTeams.length,
    linkedRenewals: plan.ready.filter((p) => p.renewedFromContractNo).length,
    /** แถวที่ใช้ลูกค้ารายเดิม (Renew ผูก + reuse) */
    reusedCustomers: rows.reusedCustomerIds.length,
  };
  const base = { batch, planned, teamDrops: rows.teamDrops, customerNotes: rows.customerNotes, reusedCustomerIds: [...new Set(rows.reusedCustomerIds)] };
  if (dryRun) {
    return { dryRun, ...base, written: { customers: 0, contracts: 0, contractTeams: 0 }, contractIds: [], createdCustomerIds: [] };
  }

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
        // ลบคืน: สัญญาก่อน (contract_teams หายตาม cascade) → ลูกค้าที่สร้างรอบนี้เท่านั้น
        const undo = [
          await deleteByIds(client, "contracts", rows.contracts.map((r) => String(r.id))),
          await deleteByIds(client, "customers", rows.customers.map((r) => String(r.id))),
        ].filter(Boolean);
        throw new Error(
          `งานเปิดใหม่: เขียน ${table} ไม่สำเร็จ: ${safeDbError(error)} — ` +
            (undo.length ? `⚠ ลบคืนไม่ครบ (${undo.join(" · ")}) → ใช้ rollback ตาม batch ${batch}` : "ลบที่เขียนไปแล้วคืนครบ"),
        );
      }
      written[key] += part.length;
    }
  }
  await readBack(client, rows);
  return {
    dryRun,
    ...base,
    written,
    contractIds: rows.contracts.map((r) => String(r.id)),
    createdCustomerIds: rows.customers.map((r) => String(r.id)),
  };
}

const TEAM_ORDER = ["contract_id", "team_id"] as const;

const CONTRACT_COLS =
  "id, customer_id, contract_no, start_date, end_date, term_months, value_total, sale_type, sale_name, am_name, is_urgent, renewed_from_contract_id, renew_unlinked_reason, mail_received_date, first_service_date, first_service_time, note, import_batch";
const EXACT_KEYS = [
  "customer_id",
  "contract_no",
  "start_date",
  "end_date",
  "sale_type",
  "sale_name",
  "am_name",
  "is_urgent",
  "renewed_from_contract_id",
  "renew_unlinked_reason",
  "mail_received_date",
  "first_service_date",
  "note",
  "import_batch",
];

/** เวลา DB คืน HH:MM:SS */
const hhmm = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v.slice(0, 5) : null);

/** เทียบแถวสัญญาที่อ่านกลับกับที่ตั้งใจเขียน → จำนวนช่องที่ไม่ตรง */
function contractMismatches(got: Row, want: Row): number {
  let n = 0;
  for (const k of EXACT_KEYS) if ((got[k] ?? null) !== (want[k] ?? null)) n++;
  if (Number(got.term_months) !== Number(want.term_months)) n++;
  if (toCents(Number(got.value_total)) !== toCents(Number(want.value_total))) n++;
  if (hhmm(got.first_service_time) !== hhmm(want.first_service_time)) n++;
  return n;
}

async function readBack(client: SupabaseClient, rows: Built): Promise<void> {
  const want = new Map(rows.contracts.map((r) => [String(r.id), r]));
  const got = await selectIn(client, "contracts", CONTRACT_COLS, "id", [...want.keys()]);
  let mismatches = 0;
  for (const g of got) mismatches += contractMismatches(g, want.get(String(g.id))!);
  const wantCust = new Map(rows.customers.map((r) => [String(r.id), r]));
  const gotCust = wantCust.size ? await selectIn(client, "customers", "id, branch_id, name, customer_type", "id", [...wantCust.keys()]) : [];
  for (const g of gotCust) {
    const w = wantCust.get(String(g.id))!;
    for (const k of ["branch_id", "name", "customer_type"]) if ((g[k] ?? null) !== (w[k] ?? null)) mismatches++;
  }
  const teams = want.size ? await selectIn(client, "contract_teams", "contract_id, team_id", "contract_id", [...want.keys()], TEAM_ORDER) : [];
  if (got.length !== want.size || gotCust.length !== wantCust.size || teams.length !== rows.contractTeams.length || mismatches > 0) {
    throw new Error(
      `งานเปิดใหม่: อ่านกลับไม่ตรง (สัญญา ${got.length}/${want.size} · ลูกค้าใหม่ ${gotCust.length}/${wantCust.size}` +
        ` · ทีม ${teams.length}/${rows.contractTeams.length} · ช่องไม่ตรง ${mismatches}) — ข้อมูลอยู่ใน DB แล้ว ตรวจแล้วถอยตาม batch`,
    );
  }
}

// ---------------------------------------------------------------------
// ตรวจหลังนำเข้า (อ่านอย่างเดียว)
// ---------------------------------------------------------------------

export interface JobBatchVerification {
  ok: boolean;
  batch: string;
  planned: { contracts: number; value: number };
  db: { contracts: number; value: number };
  /** รายการที่ไม่ตรง (เลขสัญญา + ชื่อช่อง · ไม่มีค่า) */
  mismatches: string[];
}

export async function verifyJobBatch(client: SupabaseClient, plan: JobImportPlan, batch: string): Promise<JobBatchVerification> {
  assertJobBatch(batch);
  const contracts: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from("contracts").select(CONTRACT_COLS).eq("import_batch", batch).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`ตรวจ: อ่านสัญญาของ batch ไม่สำเร็จ: ${safeDbError(error)}`);
    const rows = (data ?? []) as unknown as Row[];
    contracts.push(...rows);
    if (rows.length < PAGE) break;
  }
  const mismatches: string[] = [];
  const byNo = new Map(contracts.map((c) => [String(c.contract_no), c]));
  const planNos = new Set(plan.ready.map((p) => p.contractNo));
  for (const no of byNo.keys()) if (!planNos.has(no)) mismatches.push(`${no}: อยู่ใน batch แต่ไม่อยู่ในแผน`);

  const branches = await selectAll(client, "branches", "id, name");
  const branchName = new Map(branches.map((b) => [String(b.id), String(b.name)]));
  const custIds = contracts.map((c) => String(c.customer_id));
  const custs = custIds.length ? await selectIn(client, "customers", "id, branch_id", "id", custIds) : [];
  const custBranch = new Map(custs.map((c) => [String(c.id), branchName.get(String(c.branch_id)) ?? "?"]));
  const olds = await findContractsByNo(client, plan.ready.flatMap((p) => (p.renewedFromContractNo ? [p.renewedFromContractNo] : [])));
  const teams = contracts.length ? await selectIn(client, "contract_teams", "contract_id, team_id", "contract_id", contracts.map((c) => String(c.id)), TEAM_ORDER) : [];
  const teamCount = new Map<string, number>();
  for (const t of teams) teamCount.set(String(t.contract_id), (teamCount.get(String(t.contract_id)) ?? 0) + 1);

  let plannedCents = 0;
  let dbCents = 0;
  for (const c of contracts) dbCents += toCents(Number(c.value_total));
  for (const p of plan.ready) {
    plannedCents += toCents(p.valueTotal);
    const g = byNo.get(p.contractNo);
    if (!g) {
      mismatches.push(`${p.contractNo}: ไม่พบใน batch`);
      continue;
    }
    const bad: string[] = [];
    if (String(g.start_date) !== p.startDate) bad.push("start_date");
    if (str(g.end_date) !== p.endDate) bad.push("end_date");
    if (Number(g.term_months) !== p.termMonths) bad.push("term_months");
    if (toCents(Number(g.value_total)) !== toCents(p.valueTotal)) bad.push("value_total");
    if (g.sale_type !== p.saleType) bad.push("sale_type");
    if ((g.sale_name ?? null) !== p.saleName || (g.am_name ?? null) !== p.amName) bad.push("ผู้ขาย");
    if (g.is_urgent !== p.isUrgent) bad.push("is_urgent");
    if (str(g.mail_received_date) !== p.mailReceivedDate) bad.push("mail_received_date");
    if (str(g.first_service_date) !== p.firstServiceDate) bad.push("first_service_date");
    if (hhmm(g.first_service_time) !== p.firstServiceTime) bad.push("first_service_time");
    if (custBranch.get(String(g.customer_id)) !== p.branch) bad.push("สาขาลูกค้า");
    if (p.renewedFromContractNo) {
      const old = olds.get(p.renewedFromContractNo);
      if (!old || g.renewed_from_contract_id !== old.id) bad.push("renewed_from_contract_id");
      if (!old || g.customer_id !== old.customerId) bad.push("ลูกค้าของ Renew ผูก");
      if (g.renew_unlinked_reason !== null && g.renew_unlinked_reason !== undefined) bad.push("renew_unlinked_reason");
    } else {
      if (g.renewed_from_contract_id) bad.push("renewed_from_contract_id");
      if ((g.renew_unlinked_reason ?? null) !== (p.saleType === "renew" ? p.renewUnlinkedReason : null)) bad.push("renew_unlinked_reason");
    }
    if ((teamCount.get(String(g.id)) ?? 0) > p.teamCodes.length) bad.push("ทีม");
    if (bad.length) mismatches.push(`${p.contractNo}: ${bad.join(", ")}`);
  }
  if (plannedCents !== dbCents) mismatches.push(`ยอดรวม: แผน ${(plannedCents / 100).toFixed(2)} / DB ${(dbCents / 100).toFixed(2)}`);
  return {
    ok: mismatches.length === 0 && contracts.length === plan.ready.length,
    batch,
    planned: { contracts: plan.ready.length, value: plannedCents / 100 },
    db: { contracts: contracts.length, value: dbCents / 100 },
    mismatches,
  };
}
