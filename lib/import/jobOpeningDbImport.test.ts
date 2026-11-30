/**
 * เทสชั้นเขียน DB ของการนำเข้างานเปิดใหม่ ด้วย client ปลอม (ไม่แตะฐานข้อมูลจริง · ข้อมูลสมมติทั้งหมด)
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { importJobPlan, loadDbJobContext, verifyJobBatch } from "./jobOpeningDbImport";
import type { JobImportPlan, PlannedJob } from "./jobOpeningImport";

type Row = Record<string, unknown>;
type Db = Record<string, Row[]>;

/** PostgREST จำลอง: select(count/head) · eq · in · order · range · insert · delete · rpc */
function fakeClient(db: Db, opts: { failInsert?: string; rpc?: Record<string, unknown> } = {}) {
  const calls = { inserts: [] as string[] };
  const client = {
    rpc(name: string) {
      return Promise.resolve(name in (opts.rpc ?? {}) ? { data: opts.rpc![name], error: null } : { data: null, error: { message: "not found" } });
    },
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      let mode: "select" | "delete" | "insert" = "select";
      let head = false;
      let range: [number, number] | null = null;
      let payload: Row[] = [];
      let cols = "";
      const orders: string[] = [];
      const exec = () => {
        if (mode === "insert") {
          calls.inserts.push(table);
          if (opts.failInsert === table) return { data: null, error: { code: "23514", message: "check violation" } };
          db[table] = [...(db[table] ?? []), ...payload.map((r) => ({ ...r, ...(table === "contracts" && r.first_service_time ? { first_service_time: `${String(r.first_service_time)}:00` } : {}) }))];
          return { data: null, error: null };
        }
        // ตาราง contract_teams จริงไม่มีคอลัมน์ id (PK = contract_id + team_id) — ขอ id = error แบบ PostgREST
        if (table === "contract_teams" && (cols.split(",").map((c) => c.trim()).includes("id") || orders.includes("id"))) {
          return { data: null, error: { code: "42703", message: "column contract_teams.id does not exist" } };
        }
        const t = db[table] ?? [];
        const hit = t.filter((r) => filters.every((f) => f(r)));
        if (mode === "delete") {
          db[table] = t.filter((r) => !hit.includes(r));
          if (table === "contracts") db.contract_teams = (db.contract_teams ?? []).filter((ct) => !hit.some((c) => c.id === ct.contract_id));
          return { data: null, error: null };
        }
        if (head) return { data: null, count: hit.length, error: null };
        return { data: range ? hit.slice(range[0], range[1] + 1) : hit, error: null };
      };
      const q = {
        select(c?: string, o?: { head?: boolean }) {
          cols = c ?? "";
          if (o?.head) head = true;
          return q;
        },
        eq(col: string, v: unknown) {
          filters.push((r) => r[col] === v);
          return q;
        },
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return q;
        },
        order(col: string) {
          orders.push(col);
          return q;
        },
        range(a: number, b: number) {
          range = [a, b];
          return q;
        },
        insert(rows: Row[]) {
          mode = "insert";
          payload = rows;
          return q;
        },
        delete() {
          mode = "delete";
          return q;
        },
        then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
          return Promise.resolve(exec()).then(res, rej);
        },
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, db, calls };
}

function seed(): Db {
  return {
    branches: [{ id: "b-sathorn", name: "สาทร" }, { id: "b-pathum", name: "ปทุมวัน" }],
    customer_types: [{ code: "house", label: "บ้านเดี่ยว", is_active: true }, { code: "office", label: "ออฟฟิต", is_active: true }],
    teams: [
      { id: "t-c", code: "C", branch_id: "b-sathorn", kind: "field", is_active: true },
      { id: "t-z", code: "Z", branch_id: null, kind: "field", is_active: true },
      { id: "t-old", code: "D", branch_id: "b-sathorn", kind: "field", is_active: false },
    ],
    customers: [{ id: "cu-old", branch_id: "b-sathorn", name_key: "ลูกค้าเดิม" }],
    contracts: [{ id: "ct-old", contract_no: "CT25-0000100", customer_id: "cu-old", start_date: "2025-11-01", end_date: "2026-10-31", term_months: 12, import_batch: "registry-OCT26" }],
    contract_teams: [],
  };
}

function job(over: Partial<PlannedJob>): PlannedJob {
  return {
    seq: "1", source: "hq", sheetRow: 2, jobSheet: "พ.ย.26", jobRow: "10", contractNo: "CT26-0000001", branch: "สาทร",
    customerName: "ลูกค้าสมมติ", customerNameKey: "ลูกค้าสมมติ", customerTypeLabel: "บ้านเดี่ยว", startDate: "2026-11-05", endDate: "2027-11-04",
    termMonths: 12, valueTotal: 20000.5, saleType: "new", saleName: "ผู้ขายสมมติ", amName: null, isUrgent: false, teamCodes: ["C"],
    mailReceivedDate: "2026-11-01", firstServiceDate: "2026-11-05", firstServiceTime: "09:30", note: null, renewedFromContractNo: null,
    renewUnlinkedReason: null, reuseCustomerOf: [], defaults: [], blanks: [], warnings: [], ...over,
  };
}
const planOf = (ready: PlannedJob[]): JobImportPlan => ({ ready, rejected: [], skippedExisting: [], nameMatchesSystem: [], nameGroupsInBatch: [] });
const BATCH = "jobs-test";
let n = 0;
const newId = () => `id-${++n}`;

describe("loadDbJobContext", () => {
  it("อ่านสัญญาตามเลข + สาขา · name key ของสาขา · unlinked_renew_open (เรียกไม่ได้ = ปิด)", async () => {
    const ctxOpen = await loadDbJobContext(fakeClient(seed(), { rpc: { unlinked_renew_open: true } }).client, ["CT25-0000100", "CT26-9999999"], ["สาทร"]);
    expect(ctxOpen.system.get("CT25-0000100")).toMatchObject({ branch: "สาทร", id: "ct-old", customerId: "cu-old", importBatch: "registry-OCT26" });
    expect(ctxOpen.system.has("CT26-9999999")).toBe(false);
    expect(ctxOpen.systemNameKeys.get("สาทร")?.get("ลูกค้าเดิม")).toBe(1);
    expect(ctxOpen.unlinkedOpen).toBe(true);
    const ctxClosed = await loadDbJobContext(fakeClient(seed()).client, [], ["สาทร"]);
    expect(ctxClosed.unlinkedOpen).toBe(false);
  });
});

describe("importJobPlan", () => {
  it("dry-run ไม่เขียน · นับลูกค้าใหม่/ผูก/ทีม · ทีมปิดใช้/ไม่พบ = ไม่ผูก + รายงาน", async () => {
    const f = fakeClient(seed());
    const res = await importJobPlan(
      f.client,
      planOf([
        job({ contractNo: "CT26-0000001", teamCodes: ["C", "Z"] }),
        job({ contractNo: "CT26-0000002", saleType: "renew", renewedFromContractNo: "CT25-0000100", teamCodes: ["D", "Q"] }),
      ]),
      { batch: BATCH, dryRun: true, newId },
    );
    expect(res.planned).toEqual({ customers: 1, contracts: 2, contractTeams: 2, linkedRenewals: 1, reusedCustomers: 1 });
    expect(res.teamDrops).toEqual([expect.stringMatching(/CT26-0000002: ทีม D ปิดใช้งาน/), expect.stringMatching(/CT26-0000002: ไม่พบทีม Q/)]);
    expect(f.calls.inserts).toEqual([]);
  });

  it("apply: ลูกค้าใหม่ + สัญญา (ช่องเปิดงานครบ · import_batch) + ทีม · Renew ผูกใช้ลูกค้าของสัญญาเดิม · อ่านกลับผ่าน · verify ผ่าน", async () => {
    const f = fakeClient(seed());
    const plan = planOf([
      job({ contractNo: "CT26-0000001", customerTypeLabel: null }),
      job({ contractNo: "CT26-0000002", saleType: "renew", renewedFromContractNo: "CT25-0000100", firstServiceDate: null, firstServiceTime: null }),
      job({ contractNo: "CT26-0000003", saleType: "renew", renewUnlinkedReason: "ไม่พบสัญญาเดิมในระบบ", teamCodes: [] }),
    ]);
    const res = await importJobPlan(f.client, plan, { batch: BATCH, newId });
    expect(res.written).toEqual({ customers: 2, contracts: 3, contractTeams: 2 });
    expect(res.reusedCustomerIds).toEqual(["cu-old"]);
    const byNo = new Map(f.db.contracts!.map((c) => [c.contract_no, c]));
    expect(byNo.get("CT26-0000001")).toMatchObject({ import_batch: BATCH, renewed_from_contract_id: null, renew_unlinked_reason: null, value_total: "20000.50", first_service_time: "09:30:00" });
    expect(byNo.get("CT26-0000002")).toMatchObject({ customer_id: "cu-old", renewed_from_contract_id: "ct-old", renew_unlinked_reason: null, first_service_time: null });
    expect(byNo.get("CT26-0000003")).toMatchObject({ renewed_from_contract_id: null, renew_unlinked_reason: "ไม่พบสัญญาเดิมในระบบ" });
    expect(f.db.customers!.find((c) => c.id === byNo.get("CT26-0000001")!.customer_id)).toMatchObject({ branch_id: "b-sathorn", customer_type: null });
    const v = await verifyJobBatch(f.client, plan, BATCH);
    expect(v).toMatchObject({ ok: true, planned: { contracts: 3 }, db: { contracts: 3 }, mismatches: [] });
  });

  it("ใช้ลูกค้ารายเดิมเมื่อทุกตัวเลือกเป็นรายเดียวกัน · ไม่ใช่ = สร้างใหม่ + รายงาน", async () => {
    const db = seed();
    db.contracts!.push({ id: "ct-old2", contract_no: "CT26-0000099", customer_id: "cu-old", start_date: "2026-01-01", end_date: "2026-12-31", term_months: 12, import_batch: "registry-OCT26" });
    db.customers!.push({ id: "cu-x", branch_id: "b-sathorn" });
    db.contracts!.push({ id: "ct-x", contract_no: "CT26-0000098", customer_id: "cu-x", start_date: "2026-01-01", end_date: "2026-12-31", term_months: 12, import_batch: "registry-OCT26" });
    const res = await importJobPlan(
      fakeClient(db).client,
      planOf([
        job({ contractNo: "CT26-0000010", saleType: "renew", renewUnlinkedReason: "r", reuseCustomerOf: ["CT25-0000100", "CT26-0000099"] }),
        job({ contractNo: "CT26-0000011", saleType: "renew", renewUnlinkedReason: "r", reuseCustomerOf: ["CT25-0000100", "CT26-0000098"] }),
      ]),
      { batch: BATCH, dryRun: true, newId },
    );
    expect(res.planned).toMatchObject({ customers: 1, reusedCustomers: 1, linkedRenewals: 0 });
    expect(res.customerNotes).toEqual([expect.stringMatching(/CT26-0000010: ใช้ลูกค้ารายเดิม/), expect.stringMatching(/CT26-0000011: .*สร้างลูกค้าใหม่/)]);
  });

  it("ด่าน: batch มีสัญญาแล้ว / เลขในแผนมีแล้ว / สัญญาเดิมคนละสาขา / แผนมีแถวไม่ผ่าน / batch ผิดรูป = หยุดก่อนเขียน", async () => {
    const withBatch = seed();
    withBatch.contracts!.push({ id: "ct-b", contract_no: "CT26-0000500", customer_id: "cu-old", import_batch: BATCH });
    await expect(importJobPlan(fakeClient(withBatch).client, planOf([job({})]), { batch: BATCH })).rejects.toThrow(/มีสัญญาอยู่แล้ว/);
    await expect(importJobPlan(fakeClient(seed()).client, planOf([job({ contractNo: "CT25-0000100" })]), { batch: BATCH })).rejects.toThrow(/มีใน DB แล้ว/);
    await expect(
      importJobPlan(fakeClient(seed()).client, planOf([job({ branch: "ปทุมวัน", saleType: "renew", renewedFromContractNo: "CT25-0000100" })]), { batch: BATCH }),
    ).rejects.toThrow(/อยู่สาขา สาทร/);
    await expect(
      importJobPlan(fakeClient(seed()).client, { ...planOf([job({})]), rejected: [{ seq: "9", contractNo: "x", branch: "y", reasons: ["z"] }] }, { batch: BATCH }),
    ).rejects.toThrow(/ไม่ผ่าน/);
    await expect(importJobPlan(fakeClient(seed()).client, planOf([job({})]), { batch: "registry-OCT26" })).rejects.toThrow(/jobs-/);
  });

  it("เขียนพังกลางทาง = ลบคืนเฉพาะที่สร้างรอบนี้ (ลูกค้าเดิมไม่ถูกแตะ)", async () => {
    const f = fakeClient(seed(), { failInsert: "contract_teams" });
    await expect(
      importJobPlan(f.client, planOf([job({ contractNo: "CT26-0000001" }), job({ contractNo: "CT26-0000002", saleType: "renew", renewedFromContractNo: "CT25-0000100" })]), { batch: BATCH, newId }),
    ).rejects.toThrow(/ลบที่เขียนไปแล้วคืนครบ/);
    expect(f.db.contracts!.map((c) => c.id)).toEqual(["ct-old"]);
    expect(f.db.customers!.map((c) => c.id)).toEqual(["cu-old"]);
  });
});

describe("verifyJobBatch", () => {
  it("ค่าใน DB ไม่ตรงแผน / สัญญาเกินแผน = ไม่ผ่าน (รายงานแค่เลขสัญญา + ชื่อช่อง)", async () => {
    const f = fakeClient(seed());
    const plan = planOf([job({ contractNo: "CT26-0000001" })]);
    await importJobPlan(f.client, plan, { batch: BATCH, newId });
    f.db.contracts!.find((c) => c.contract_no === "CT26-0000001")!.value_total = "1.00";
    f.db.contracts!.push({ id: "ct-stray", contract_no: "CT26-0000777", customer_id: "cu-old", import_batch: BATCH, value_total: "0" });
    const v = await verifyJobBatch(f.client, plan, BATCH);
    expect(v.ok).toBe(false);
    expect(v.mismatches).toEqual(expect.arrayContaining([expect.stringMatching(/CT26-0000777: อยู่ใน batch/), expect.stringMatching(/CT26-0000001: value_total/)]));
  });
});
