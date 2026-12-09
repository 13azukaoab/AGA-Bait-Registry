/**
 * เทสโหมด "นำเข้าแบบไม่จับคู่" (--no-pair) ของสัญญาเก่า 66 — ข้อมูลสมมติทั้งหมด
 * (ชื่อ/ราคา/ลูกค้า/วันที่ไม่ใช่ของจริง · เลขสัญญาใช้เลขในชุด 66 เพื่อให้ตรงค่าคงที่ · เกณฑ์ Tier สมมติ)
 */
import { describe, expect, it } from "vitest";

import type { TierRule } from "@/lib/rules";

import {
  assertOldBatch,
  closedAtFor,
  NEVER_LINK,
  OLD_NOPAIR_BATCH,
  OLD_UNLINKED_REASON,
  planOldImportNoPair,
  summarizeNoPairPlan,
  type OldRow,
  type OldSystem,
  type SysContract,
} from "./oldContracts";
import { dashboardImpact } from "./oldContractsDb";
import { customerNameKey } from "./registryImportPlan";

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

function sc(no: string, customerId: string, branch: string, over: Partial<SysContract> = {}): SysContract {
  return {
    id: `id-${no}`,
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

const TODAY = "2026-12-09";
// เกณฑ์สมมติ (ชุดตั้งต้น 2000-01-01) — ไม่ใช่เกณฑ์จริง
const RULES: TierRule[] = [
  { tier: "S", minAnnual: 0, effectiveMonth: "2000-01-01" },
  { tier: "M", minAnnual: 30000, effectiveMonth: "2000-01-01" },
  { tier: "L", minAnnual: 50000, effectiveMonth: "2000-01-01" },
  { tier: "XL", minAnnual: 100000, effectiveMonth: "2000-01-01" },
];

const EMPTY: OldSystem = { contracts: [], customers: [] };

describe("no-pair: ค่าคงที่", () => {
  it("batch ใหม่ผ่านรูปแบบ old-… และต่างจาก batch เดิม", () => {
    expect(assertOldBatch(OLD_NOPAIR_BATCH)).toBe("old-2568-missing66-nopair");
  });
});

describe("planOldImportNoPair", () => {
  it("หมดสัญญาแล้ว → closed · closed_at = วันสิ้นสุด · ไม่ผูก Renew · Renew มีเหตุผล", () => {
    const plan = planOldImportNoPair([oldRow("CT25-0020580", "ปากช่อง", "ลูกค้าสมมติ ก")], EMPTY, { today: TODAY });
    expect(plan.ready).toHaveLength(1);
    const p = plan.ready[0]!;
    expect(p.status).toBe("closed");
    expect(p.link).toEqual({ kind: "none" });
    expect(p.renewUnlinkedReason).toBe(OLD_UNLINKED_REASON);
    expect(closedAtFor(p)).toBe("2026-10-17T12:00:00+07:00");
    expect(p.customer).toEqual({ kind: "new" });
  });

  it("New → ไม่มีเหตุผล Renew ไม่ผูก", () => {
    const plan = planOldImportNoPair([oldRow("CT25-0020580", "ปากช่อง", "ลูกค้าสมมติ ก", { saleType: "new" })], EMPTY, { today: TODAY });
    expect(plan.ready[0]!.renewUnlinkedReason).toBeNull();
  });

  it("ไม่สนสัญญาต่อในไฟล์: ลูกค้าชื่อตรงรายเดียวมีสัญญาต่อ → ใช้ลูกค้าเดิม ไม่ผูก", () => {
    const sys: OldSystem = {
      contracts: [sc("CT26-0025879", "cust-1", "พุทธมณฑล")],
      customers: [{ id: "cust-1", branch: "พุทธมณฑล", nameKey: customerNameKey("ลูกค้าสมมติ ข") }],
    };
    const plan = planOldImportNoPair([oldRow("CT25-0019573", "พุทธมณฑล", "ลูกค้าสมมติ ข")], sys, { today: TODAY });
    expect(plan.ready[0]!.customer).toMatchObject({ kind: "reuse", id: "cust-1" });
    expect(plan.ready[0]!.link).toEqual({ kind: "none" });
    expect(plan.ambiguous).toHaveLength(0);
  });

  it("ชื่อตรงคนละสาขา = ไม่ใช้ (สร้างใหม่)", () => {
    const sys: OldSystem = { contracts: [], customers: [{ id: "c-x", branch: "ลาดพร้าว", nameKey: customerNameKey("ลูกค้าสมมติ ค") }] };
    const plan = planOldImportNoPair([oldRow("CT25-0022088", "พัฒนาการ", "ลูกค้าสมมติ ค")], sys, { today: TODAY });
    expect(plan.ready[0]!.customer).toEqual({ kind: "new" });
  });

  it("ชื่อตรงหลายราย → พัก (ไม่เดา) ใบอื่นยังนำเข้าได้", () => {
    const k = customerNameKey("ลูกค้าสมมติ ง");
    const sys: OldSystem = {
      contracts: [],
      customers: [
        { id: "c-1", branch: "พระราม 2", nameKey: k },
        { id: "c-2", branch: "พระราม 2", nameKey: k },
      ],
    };
    const plan = planOldImportNoPair([oldRow("CT25-0021361", "พระราม 2", "ลูกค้าสมมติ ง"), oldRow("CT25-0021362", "พระราม 2", "ลูกค้าสมมติ จ")], sys, { today: TODAY });
    expect(plan.parked.map((x) => x.contractNo)).toEqual(["CT25-0021361"]);
    expect(plan.parked[0]!.reason).toContain("2 ราย");
    expect(plan.ready.map((p) => p.row.contractNo)).toEqual(["CT25-0021362"]);
    expect(plan.ambiguous).toHaveLength(0);
  });

  it("ลูกค้าของ NEVER_LINK ไม่นับเป็นชื่อตรง", () => {
    const k = customerNameKey("ลูกค้าสมมติ ฉ");
    const sys: OldSystem = {
      contracts: [sc(NEVER_LINK[0]!, "c-ban", "ปราจีนบุรี")],
      customers: [{ id: "c-ban", branch: "ปราจีนบุรี", nameKey: k }],
    };
    const plan = planOldImportNoPair([oldRow("CT25-0025869", "ปราจีนบุรี", "ลูกค้าสมมติ ฉ")], sys, { today: TODAY });
    expect(plan.ready[0]!.customer).toEqual({ kind: "new" });
  });

  it("ลูกค้าใหม่ที่ชื่อตรงแบบหลวม → รายงาน looseNameNew (ยังสร้างใหม่)", () => {
    const sys: OldSystem = { contracts: [], customers: [{ id: "c-l", branch: "นนทบุรี", nameKey: customerNameKey("บริษัท สมมติ จำกัด") }] };
    const plan = planOldImportNoPair([oldRow("CT25-0026893", "นนทบุรี", "สมมติ")], sys, { today: TODAY });
    expect(plan.ready[0]!.customer).toEqual({ kind: "new" });
    expect(plan.looseNameNew).toEqual(["CT25-0026893"]);
  });

  it("ยังอยู่ในเดือนบริการ → เสนอเจ้าของ ไม่นำเข้า", () => {
    const r = oldRow("CT25-0030135", "สุขุมวิท", "ลูกค้าสมมติ ช", { startDate: "2026-01-05", endDate: "2027-01-04" });
    const plan = planOldImportNoPair([r], EMPTY, { today: TODAY });
    expect(plan.ready).toHaveLength(0);
    expect(plan.proposeActive).toEqual([{ contractNo: "CT25-0030135", branch: "สุขุมวิท", startDate: "2026-01-05", endDate: "2027-01-04", termMonths: 12 }]);
  });

  it("วันสิ้นสุด = วันนี้ ยังนับว่าอยู่ในเดือนบริการ", () => {
    const plan = planOldImportNoPair([oldRow("CT25-0030135", "สุขุมวิท", "ลูกค้าสมมติ ช", { endDate: TODAY })], EMPTY, { today: TODAY });
    expect(plan.proposeActive).toHaveLength(1);
  });

  it("--active ระบุชัด → นำเข้าเป็น active (closed_at ว่าง)", () => {
    const r = oldRow("CT25-0030135", "สุขุมวิท", "ลูกค้าสมมติ ช", { startDate: "2026-01-05", endDate: "2027-01-04" });
    const plan = planOldImportNoPair([r], EMPTY, { today: TODAY, active: new Set(["CT25-0030135"]) });
    expect(plan.ready[0]!.status).toBe("active");
    expect(closedAtFor(plan.ready[0]!)).toBeNull();
    expect(plan.proposeActive).toHaveLength(0);
  });

  it("--active ชี้ใบที่หมดแล้ว / ไม่อยู่ในแถว / ซ้ำกับ --skip = หยุด", () => {
    const r = oldRow("CT25-0020580", "ปากช่อง", "ลูกค้าสมมติ ก");
    expect(() => planOldImportNoPair([r], EMPTY, { today: TODAY, active: new Set(["CT25-0020580"]) })).toThrow(/หมดสัญญาแล้ว/);
    expect(() => planOldImportNoPair([r], EMPTY, { today: TODAY, active: new Set(["CT25-0030135"]) })).toThrow(/ไม่อยู่ในแถว/);
    expect(() => planOldImportNoPair([r], EMPTY, { today: TODAY, active: new Set(["CT25-0020580"]), skip: new Set(["CT25-0020580"]) })).toThrow(/--skip/);
  });

  it("เลขที่มีในระบบแล้ว = ข้าม · --skip = ข้าม", () => {
    const sys: OldSystem = { contracts: [sc("CT25-0020580", "c-9", "ปากช่อง", { importBatch: OLD_NOPAIR_BATCH })], customers: [] };
    const plan = planOldImportNoPair([oldRow("CT25-0020580", "ปากช่อง", "ก"), oldRow("CT25-0027160", "ปากช่อง", "ข")], sys, {
      today: TODAY,
      skip: new Set(["CT25-0027160"]),
    });
    expect(plan.skippedExisting).toEqual(["CT25-0020580"]);
    expect(plan.skipped).toEqual(["CT25-0027160"]);
    expect(plan.ready).toHaveLength(0);
  });

  it("today ผิดรูป = หยุด", () => {
    expect(() => planOldImportNoPair([], EMPTY, { today: "9/12/2026" })).toThrow();
  });
});

describe("summarizeNoPairPlan", () => {
  const rows = [
    oldRow("CT25-0027829", "ชลบุรี", "ก", { startDate: "2025-11-03", endDate: "2026-11-02", valueTotal: 12000, saleType: "new" }),
    oldRow("CT25-0020580", "ปากช่อง", "ข", { startDate: "2025-10-01", endDate: "2026-09-30", valueTotal: 60000 }),
    oldRow("CT25-0027160", "ปากช่อง", "ค", { startDate: "2025-10-20", endDate: "2028-10-19", termMonths: 36, valueTotal: 360000 }),
    oldRow("CT25-0030135", "สุขุมวิท", "ง", { startDate: "2026-01-05", endDate: "2027-01-04" }),
  ];
  const plan = planOldImportNoPair(rows, EMPTY, { today: TODAY });

  it("3 ปีที่ยังไม่หมด → เสนอเจ้าของด้วย", () => {
    expect(plan.proposeActive.map((x) => x.contractNo).sort()).toEqual(["CT25-0027160", "CT25-0030135"]);
  });

  it("ยอด /sales แยกเดือนเริ่ม · ตัวอย่างมี tier จาก rules · เดือนบริการสุดท้าย", () => {
    const s = summarizeNoPairPlan(plan, rows.length, RULES);
    expect(s.ready).toBe(2);
    expect(s.status).toEqual({ closed: 2 });
    expect(s.salesByStartMonth).toEqual({
      "2025-10": { count: 1, value: 60000, new: 0, renew: 1 },
      "2025-11": { count: 1, value: 12000, new: 1, renew: 0 },
    });
    expect(s.samples.map((x) => [x.contractNo, x.tier])).toEqual([
      ["CT25-0020580", "L1"],
      ["CT25-0027829", "S1"],
    ]);
    expect(s.lastServiceMonth).toBe("2026-10");
    expect(s.proposeActive).toHaveLength(2);
    expect(s.decisions.every((d) => d.endsWith("|none|closed"))).toBe(true);
  });

  it("ไม่ส่ง rules → tier null (ไม่ hardcode เกณฑ์)", () => {
    expect(summarizeNoPairPlan(plan, rows.length).samples[0]!.tier).toBeNull();
  });

  it("dashboardImpact: ก่อน go-live + มี legacy ครบ = ไม่กระทบ · เลื่อน go-live ย้อน = จับได้", () => {
    const legacy = ["OCT.25", "NOV.25", "DEC.25", "JAN.26", "FEB.26", "MAR.26", "APR.26", "MAY.26", "JUN.26", "JUL.26", "AUG.26", "SEP.26"];
    const ok = dashboardImpact(plan, { goLiveMonth: "2026-12", rules: RULES, legacyMonthKeys: legacy });
    expect(ok.touchingGoLive).toEqual([]);
    expect(ok.monthsWithoutLegacy).toEqual(["2026-10"]);
    const early = dashboardImpact(plan, { goLiveMonth: "2026-10", rules: RULES, legacyMonthKeys: legacy });
    expect(early.touchingGoLive).toEqual(["CT25-0027829"]);
  });
});
