/**
 * เทสนำเข้าสัญญาเก่า 66 (pure) — ข้อมูลสมมติทั้งหมด (ชื่อ/ราคา/ลูกค้าไม่ใช่ของจริง · เลขสัญญาใช้เลขในชุด 66 เพื่อให้ตรงค่าคงที่)
 */
import { describe, expect, it } from "vitest";

import type { CellValue } from "./registrySheet";
import {
  assertOldBatch,
  closedAtFor,
  NEVER_LINK,
  OLD66,
  OLD_UNLINKED_REASON,
  parsePairs,
  parseStatus,
  planOldImport,
  readOldRows,
  summarizeOldPlan,
  systemWithoutBatch,
  type OldRow,
  type OldSystem,
  type SysContract,
} from "./oldContracts";
import { linkSql } from "./oldContractsDb";
import { customerNameKey } from "./registryImportPlan";

// Excel serial: 45948 = 2025-10-18 · 46312 = 2026-10-17
const HEAD1: CellValue[] = ["ลำดับ", "เลขที่สัญญา", "รายชื่อ", "เบิกด่วน", "New", "Renew", "สาขา", "วันที่รับ Mail", "วันที่บริการ", "เวลาบริการ", "ทีมที่เข้าทำบริการ", "ประเภท", null, "ระยะสัญญา", null, "มูลค่า", null, "หมายเหตุ"];
const HEAD2: CellValue[] = [null, null, null, null, null, null, null, null, null, null, null, null, null, "เริ่ม", "สิ้นสุด", "1 ปี", "3 ปี", null];

function row(no: string, o: Partial<{ name: string; nw: boolean; rn: boolean; branch: string; start: CellValue; end: CellValue; v1: CellValue; v3: CellValue; time: CellValue; team: string; type: string; urgent: boolean }> = {}): CellValue[] {
  return [1, no, o.name ?? "ลูกค้าสมมติ", o.urgent ?? false, o.nw ?? false, o.rn ?? true, o.branch ?? "พัฒนาการ", 45919, 45936, o.time ?? 0.5833333333333334, o.team ?? "I", o.type ?? "บ้าน", null, o.start ?? 45948, o.end ?? 46312, "v1" in o ? (o.v1 ?? null) : 17120, o.v3 ?? null, null];
}
const sheet = (...rows: CellValue[][]) => [{ name: "ต.ค", rows: [HEAD1, HEAD2, ...rows] }];

function oldRow(no: string, branch: string, name: string, over: Partial<OldRow> = {}): OldRow {
  return {
    contractNo: no,
    sheet: "ต.ค",
    excelRow: 3,
    branch,
    customerName: name,
    nameKey: customerNameKey(name),
    saleType: "renew",
    isUrgent: false,
    startDate: "2025-10-18",
    endDate: "2026-10-17",
    endFromFormula: false,
    termMonths: 12,
    valueTotal: 17120,
    mailReceivedDate: null,
    firstServiceDate: null,
    firstServiceTime: null,
    teamCodes: [],
    customerTypeLabel: null,
    note: null,
    fixes: [],
    ...over,
  };
}

let seq = 0;
function sc(no: string, customerId: string, branch: string, over: Partial<SysContract> = {}): SysContract {
  return {
    id: `id-${no}-${seq++}`,
    contractNo: no,
    customerId,
    branch,
    startDate: "2026-10-18",
    endDate: "2027-10-17",
    termMonths: 12,
    saleType: "renew",
    renewedFromId: null,
    status: "active",
    cancelledAt: null,
    importBatch: "registry-OCT26",
    renewUnlinkedReason: null,
    ...over,
  };
}
const TODAY = "2026-12-01";

describe("ค่าคงที่", () => {
  it("66 เลข ไม่ซ้ำ · CT26-0028381 อยู่ในรายการห้ามผูก", () => {
    expect(OLD66).toHaveLength(66);
    expect(new Set(OLD66.map((o) => o.contractNo)).size).toBe(66);
    expect(NEVER_LINK).toContain("CT26-0028381");
  });
  it("batch ต้องเป็น old-…", () => {
    expect(assertOldBatch("old-2568-missing66")).toBe("old-2568-missing66");
    expect(() => assertOldBatch("registry-OCT26")).toThrow();
    expect(() => assertOldBatch(undefined)).toThrow();
  });
  it("สถานะรับแค่ expired_pending_collection / closed", () => {
    expect(parseStatus(undefined, "x")).toBe("expired_pending_collection");
    expect(parseStatus("closed", "x")).toBe("closed");
    expect(() => parseStatus("active", "x")).toThrow();
  });
});

describe("parsePairs", () => {
  const nos = new Set(OLD66.map((o) => o.contractNo));
  it("อ่านคู่ + new", () => {
    expect([...parsePairs("CT25-0027731=CT26-0025478, CT25-0019576=new", nos)]).toEqual([
      ["CT25-0027731", "CT26-0025478"],
      ["CT25-0019576", "new"],
    ]);
  });
  it("ห้ามชี้ CT26-0028381 · เลขไม่อยู่ในชุด · ซ้ำ · ผิดรูป = หยุด", () => {
    expect(() => parsePairs("CT25-0020580=CT26-0028381", nos)).toThrow(/ห้ามผูก/);
    expect(() => parsePairs("CT25-9999999=CT26-0000001", nos)).toThrow();
    expect(() => parsePairs("CT25-0020580=new,CT25-0020580=new", nos)).toThrow(/ซ้ำ/);
    expect(() => parsePairs("CT25-0020580", nos)).toThrow(/ผิดรูป/);
  });
});

describe("readOldRows", () => {
  it("อ่านแถว: วันที่ serial · 1 ปี = 12 · เวลา 14:00 · ทีม · ประเภท", () => {
    const [r] = readOldRows(sheet(row("CT25-0020449")), ["CT25-0020449"]);
    expect(r).toMatchObject({
      branch: "พัฒนาการ",
      saleType: "renew",
      startDate: "2025-10-18",
      endDate: "2026-10-17",
      termMonths: 12,
      valueTotal: 17120,
      mailReceivedDate: "2025-09-19",
      firstServiceDate: "2025-10-06",
      firstServiceTime: "14:00",
      teamCodes: ["I"],
      customerTypeLabel: "บ้านเดี่ยว",
    });
  });
  it("พระราม2 → พระราม 2 · ทาวน์เฮ้าส์ → ค่าเสนอ · 3 ปี = 36", () => {
    const [r] = readOldRows(sheet(row("CT25-0021361", { branch: "พระราม2", type: "ทาวน์เฮ้าส์", v1: null, v3: 51000 })), ["CT25-0021361"]);
    expect(r!.branch).toBe("พระราม 2");
    expect(r!.customerTypeLabel).toBe("ทาวน์โฮม / ตึกแถว");
    expect(r!.termMonths).toBe(36);
  });
  it("เวลานอกช่องเลือก → ว่าง + บันทึก", () => {
    const [r] = readOldRows(sheet(row("CT25-0020449", { time: "07.15 น." })), ["CT25-0020449"]);
    expect(r!.firstServiceTime).toBeNull();
    expect(r!.fixes.join()).toMatch(/ช่องเลือก/);
  });
  it("ไม่เดา: New+Renew ติ๊กทั้งคู่ · มูลค่า 2 ช่อง · ไม่พบเลข · เจอ 2 แถว = หยุด", () => {
    expect(() => readOldRows(sheet(row("CT25-0020449", { nw: true, rn: true })), ["CT25-0020449"])).toThrow(/ช่องเดียว/);
    expect(() => readOldRows(sheet(row("CT25-0020449", { v3: 5 })), ["CT25-0020449"])).toThrow(/มูลค่า/);
    expect(() => readOldRows(sheet(row("CT25-0020449")), ["CT25-0020449", "CT25-0020580"])).toThrow(/CT25-0020580: เจอ 0/);
    expect(() => readOldRows(sheet(row("CT25-0020449"), row("CT25-0020449")), ["CT25-0020449"])).toThrow(/เจอ 2/);
  });
});

describe("planOldImport", () => {
  const A = "ลูกค้าสมมติ เอ";
  it("สัญญาต่อในไฟล์ + ชื่อตรงลูกค้าเดียว → ใช้ลูกค้าเดิม + ผูก", () => {
    // CT25-0020449 (พัฒนาการ) มีสัญญาต่อในไฟล์ CT26-0023226
    const ren = sc("CT26-0023226", "cust-a", "พัฒนาการ");
    const sys: OldSystem = { contracts: [ren], customers: [{ id: "cust-a", branch: "พัฒนาการ", nameKey: customerNameKey(A) }] };
    const plan = planOldImport([oldRow("CT25-0020449", "พัฒนาการ", A)], sys, { today: TODAY });
    expect(plan.ambiguous).toEqual([]);
    expect(plan.ready[0]!.customer).toMatchObject({ kind: "reuse", id: "cust-a" });
    expect(plan.ready[0]!.link).toMatchObject({ kind: "link", renewalNo: "CT26-0023226" });
    expect(plan.ready[0]!.status).toBe("expired_pending_collection");
    expect(plan.ready[0]!.renewUnlinkedReason).toBe(OLD_UNLINKED_REASON);
  });
  it("ชื่อไม่ตรงลูกค้าของสัญญาต่อในไฟล์ → คู่ไม่ชัด (ไม่เดา)", () => {
    const sys: OldSystem = { contracts: [sc("CT26-0023226", "cust-a", "พัฒนาการ")], customers: [{ id: "cust-a", branch: "พัฒนาการ", nameKey: "อื่น" }] };
    const plan = planOldImport([oldRow("CT25-0020449", "พัฒนาการ", A)], sys, { today: TODAY });
    expect(plan.ready).toEqual([]);
    expect(plan.ambiguous[0]!.reason).toMatch(/--pair/);
  });
  it("สัญญาต่อในไฟล์หลายลูกค้า (เช่น CT25-0021534) → คู่ไม่ชัด", () => {
    const sys: OldSystem = {
      contracts: [sc("CT26-0024131", "c1", "ประชาชื่น"), sc("CT26-0024149", "c2", "ประชาชื่น")],
      customers: [
        { id: "c1", branch: "ประชาชื่น", nameKey: customerNameKey(A) },
        { id: "c2", branch: "ประชาชื่น", nameKey: customerNameKey(A) },
      ],
    };
    const plan = planOldImport([oldRow("CT25-0021534", "ประชาชื่น", A)], sys, { today: TODAY });
    expect(plan.ambiguous).toHaveLength(1);
  });
  it("--pair ใช้ลูกค้าของสัญญาที่ระบุ + ยังตรวจกฎ (CT25-0027731 → CT26-0025478)", () => {
    const sys: OldSystem = { contracts: [sc("CT26-0025478", "app-cust", "รามอินทรา", { importBatch: null, startDate: "2026-12-14", renewUnlinkedReason: "x" })], customers: [] };
    const plan = planOldImport([oldRow("CT25-0027731", "รามอินทรา", A, { startDate: "2025-10-24", endDate: "2026-10-23" })], sys, {
      today: TODAY,
      pairs: new Map([["CT25-0027731", "CT26-0025478"]]),
    });
    expect(plan.ready[0]!.customer).toMatchObject({ kind: "reuse", id: "app-cust" });
    expect(plan.ready[0]!.link.kind).toBe("link");
  });
  it("NEVER_LINK: ลูกค้าของ CT26-0028381 ไม่ถูกใช้แม้ชื่อตรง → ลูกค้าใหม่ ไม่ผูก", () => {
    const sys: OldSystem = {
      contracts: [sc("CT26-0028381", "pc", "ปากช่อง", { importBatch: null, startDate: "2026-10-05" })],
      customers: [{ id: "pc", branch: "ปากช่อง", nameKey: customerNameKey(A) }],
    };
    const plan = planOldImport([oldRow("CT25-0020580", "ปากช่อง", A, { startDate: "2025-10-03", endDate: "2026-10-02" })], sys, { today: TODAY });
    expect(plan.ready[0]!.customer.kind).toBe("new");
    expect(plan.ready[0]!.link.kind).toBe("none");
  });
  it("สัญญาต่อเป็น New (AG011) / เกิน 2 เดือน (AG010) → ไม่ผูก + เหตุผล แต่ยังนำเข้าใต้ลูกค้าเดิม", () => {
    const mk = (over: Partial<SysContract>): OldSystem => ({
      contracts: [sc("CT26-0023226", "cust-a", "พัฒนาการ", over)],
      customers: [{ id: "cust-a", branch: "พัฒนาการ", nameKey: customerNameKey(A) }],
    });
    const p1 = planOldImport([oldRow("CT25-0020449", "พัฒนาการ", A)], mk({ saleType: "new" }), { today: TODAY });
    expect(p1.ready[0]!.link).toMatchObject({ kind: "notLinkable" });
    expect((p1.ready[0]!.link as { reason: string }).reason).toMatch(/AG011/);
    const p2 = planOldImport([oldRow("CT25-0020449", "พัฒนาการ", A)], mk({ startDate: "2027-01-05" }), { today: TODAY });
    expect((p2.ready[0]!.link as { reason: string }).reason).toMatch(/AG010/);
    const p3 = planOldImport([oldRow("CT25-0020449", "พัฒนาการ", A)], mk({ startDate: "2026-12-31" }), { today: TODAY });
    expect(p3.ready[0]!.link.kind).toBe("link"); // ต.ค. + 2 เดือน = ธ.ค. ยังได้
  });
  it("ไม่มีสัญญาต่อในไฟล์: ชื่อตรง 1 ราย = ใช้รายนั้น · 0 = ใหม่ · 2 = คู่ไม่ชัด", () => {
    const r = oldRow("CT25-0019576", "พุทธมณฑล", A);
    const one = planOldImport([r], { contracts: [], customers: [{ id: "x", branch: "พุทธมณฑล", nameKey: customerNameKey(A) }] }, { today: TODAY });
    expect(one.ready[0]!.customer).toMatchObject({ kind: "reuse", id: "x" });
    expect(one.ready[0]!.link.kind).toBe("none");
    const zero = planOldImport([r], { contracts: [], customers: [] }, { today: TODAY });
    expect(zero.ready[0]!.customer.kind).toBe("new");
    const two = planOldImport(
      [r],
      {
        contracts: [],
        customers: [
          { id: "x", branch: "พุทธมณฑล", nameKey: customerNameKey(A) },
          { id: "y", branch: "พุทธมณฑล", nameKey: customerNameKey(A) },
        ],
      },
      { today: TODAY },
    );
    expect(two.ambiguous).toHaveLength(1);
  });
  it("สถานะ: ยังไม่หมด = active · ต่อแล้ว/ไม่ต่อ ตาม flag · closed มี closed_at = วันสิ้นสุด", () => {
    const sys: OldSystem = { contracts: [sc("CT26-0023226", "cust-a", "พัฒนาการ")], customers: [{ id: "cust-a", branch: "พัฒนาการ", nameKey: customerNameKey(A) }] };
    const plan = planOldImport(
      [oldRow("CT25-0020449", "พัฒนาการ", A), oldRow("CT25-0030135", "สุขุมวิท", "ลูกค้าสมมติ บี", { startDate: "2025-12-10", endDate: "2026-12-09", saleType: "new" }), oldRow("CT25-0019576", "พุทธมณฑล", "ลูกค้าสมมติ ซี")],
      sys,
      { today: TODAY, statusRenewed: "closed", statusUnrenewed: "expired_pending_collection" },
    );
    const by = new Map(plan.ready.map((p) => [p.row.contractNo, p]));
    expect(by.get("CT25-0020449")!.status).toBe("closed");
    expect(closedAtFor(by.get("CT25-0020449")!)).toBe("2026-10-17T12:00:00+07:00");
    expect(by.get("CT25-0030135")!.status).toBe("active");
    expect(by.get("CT25-0030135")!.renewUnlinkedReason).toBeNull();
    expect(by.get("CT25-0019576")!.status).toBe("expired_pending_collection");
    expect(closedAtFor(by.get("CT25-0019576")!)).toBeNull();
  });
  it("สัญญาต่อตัวเดียวถูกอ้างจากสัญญาเก่า 2 ตัว → คู่ไม่ชัดทั้งคู่", () => {
    const sys: OldSystem = { contracts: [sc("CT26-0099999", "x", "พระราม 2", { startDate: "2026-10-20" })], customers: [{ id: "x", branch: "พระราม 2", nameKey: customerNameKey(A) }] };
    const plan = planOldImport([oldRow("CT25-0021362", "พระราม 2", A), oldRow("CT25-0021363", "พระราม 2", A)], sys, { today: TODAY });
    expect(plan.ready).toEqual([]);
    expect(plan.ambiguous).toHaveLength(2);
  });
  it("รันซ้ำ: เลขเก่ามีในระบบแล้ว = ข้าม · systemWithoutBatch คืนแผนเดิม (hash เท่าเดิม)", () => {
    const base: OldSystem = { contracts: [sc("CT26-0023226", "cust-a", "พัฒนาการ")], customers: [{ id: "cust-a", branch: "พัฒนาการ", nameKey: customerNameKey(A) }] };
    const rows = [oldRow("CT25-0020449", "พัฒนาการ", A), oldRow("CT25-0019576", "พุทธมณฑล", "ลูกค้าสมมติ ซี")];
    const before = summarizeOldPlan(planOldImport(rows, base, { today: TODAY }), 2);
    const oldC = sc("CT25-0020449", "cust-a", "พัฒนาการ", { importBatch: "old-x", startDate: "2025-10-18" });
    const newC = sc("CT25-0019576", "new-cust", "พุทธมณฑล", { importBatch: "old-x" });
    const after: OldSystem = {
      contracts: [{ ...base.contracts[0]!, renewedFromId: oldC.id }, oldC, newC],
      customers: [...base.customers, { id: "new-cust", branch: "พุทธมณฑล", nameKey: customerNameKey("ลูกค้าสมมติ ซี") }],
    };
    expect(planOldImport(rows, after, { today: TODAY }).skippedExisting).toHaveLength(2);
    const again = summarizeOldPlan(planOldImport(rows, systemWithoutBatch(after, "old-x"), { today: TODAY }), 2);
    expect(again.decisions).toEqual(before.decisions);
  });
  it("ชื่อไม่ตรงลูกค้าของสัญญาต่อในไฟล์ → เสนอเลข + บอกชื่อหลวมตรงไหม", () => {
    const sys: OldSystem = { contracts: [sc("CT26-0023226", "cust-a", "พัฒนาการ")], customers: [{ id: "cust-a", branch: "พัฒนาการ", nameKey: customerNameKey("บริษัท ลูกค้าสมมติ เอ จำกัด") }] };
    const plan = planOldImport([oldRow("CT25-0020449", "พัฒนาการ", "ลูกค้าสมมติเอ")], sys, { today: TODAY });
    expect(plan.ambiguous[0]).toMatchObject({ suggest: "CT26-0023226", looseName: true });
  });
  it("ไม่มีในไฟล์ แต่ลูกค้าชื่อตรงมีสัญญาที่อาจเป็นสัญญาต่อ → คู่ไม่ชัด (ไม่ผูกเอง) · =nolink ใช้ลูกค้าเดิมไม่ผูก", () => {
    const sys: OldSystem = { contracts: [sc("CT26-0007562", "x", "สุวินทวงศ์", { startDate: "2026-03-01" })], customers: [{ id: "x", branch: "สุวินทวงศ์", nameKey: customerNameKey(A) }] };
    const r = oldRow("CT25-0027812", "สุวินทวงศ์", A, { startDate: "2025-10-27", endDate: "2026-10-26" });
    const p1 = planOldImport([r], sys, { today: TODAY });
    expect(p1.ambiguous[0]).toMatchObject({ contractNo: "CT25-0027812", suggest: "CT26-0007562" });
    const p2 = planOldImport([r], sys, { today: TODAY, pairs: new Map([["CT25-0027812", "nolink"]]) });
    expect(p2.ready[0]!.customer).toMatchObject({ kind: "reuse", id: "x" });
    expect(p2.ready[0]!.link.kind).toBe("none");
    expect(p2.ready[0]!.status).toBe("expired_pending_collection");
  });
  it("สรุปไม่มีชื่อลูกค้า", () => {
    const plan = planOldImport([oldRow("CT25-0019576", "พุทธมณฑล", "ชื่อลับสมมติ")], { contracts: [], customers: [] }, { today: TODAY });
    expect(JSON.stringify(summarizeOldPlan(plan, 1))).not.toContain("ชื่อลับสมมติ");
  });
});

describe("linkSql", () => {
  it("ใช้ set_config + renewal_gap_ok + ตรวจ batch · มีแต่เลขสัญญา", () => {
    const sql = linkSql([{ oldNo: "CT25-0027731", renewalNo: "CT26-0025478" }], "old-2568-missing66");
    expect(sql).toContain("('CT26-0025478', 'CT25-0027731')");
    expect(sql).toContain("set_config('aga.renewal_link'");
    expect(sql).toContain("public.renewal_gap_ok(");
    expect(sql).toContain("IS DISTINCT FROM 'old-2568-missing66'");
    expect(sql).toMatch(/BEGIN;[\s\S]*COMMIT;/);
    expect(() => linkSql([], "jobs-x")).toThrow();
  });
});
