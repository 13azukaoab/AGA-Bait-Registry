/**
 * เทสตรรกะนำเข้างานเปิดใหม่ (pure · ข้อมูลสมมติทั้งหมด ไม่ใช่ลูกค้าจริง)
 */
import { describe, expect, it } from "vitest";

import {
  assertJobBatch,
  checkJobRowCounts,
  dbLookupContractNos,
  EXPECTED_ROWS_1DEC,
  EXPECTED_TERM_ROWS_1DEC,
  excludeRows,
  linkCandidates,
  parsePriceCell,
  parseTermCell,
  planJobOpeningImport,
  readJobInputRows,
  readTermPriceRows,
  resolveJobInputMode,
  summarizeJobPlan,
  unlinkedRenewalsMarkdown,
  UNLINKED_REASON,
  validateOverrides,
  type JobInputRow,
  type JobPlanContext,
  type SystemContract,
} from "./jobOpeningImport";
import type { CellValue } from "./registrySheet";

const BASE_H = [
  "ลำดับ", "เดือน (ชีต)", "แถวในไฟล์", "สาขา (ตามไฟล์)", "เลขที่สัญญา", "ชื่อลูกค้า", "New/Renew", "เบิกด่วน", "ผู้ขาย", "ตำแหน่ง",
  "วันที่รับ Mail", "วันที่บริการ", "เวลาบริการ", "ทีม", "ประเภท", "วันเริ่ม", "วันสิ้นสุด", "มูลค่า 1 ปี", "มูลค่า 3 ปี", "มูลค่าช่อง Single", "หมายเหตุ (ในไฟล์)",
];
const HQ_H = [...BASE_H, "ต้องทำอะไรตอนคีย์"];
const FIX_H = [...BASE_H, "หมายเหตุเพิ่ม (ไม่บล็อก)"];

type Cells = Partial<Record<string, CellValue>>;
const DEFAULTS: Cells = {
  "เดือน (ชีต)": "พ.ย.26", "แถวในไฟล์": "10", "สาขา (ตามไฟล์)": "สาทร", "ชื่อลูกค้า": "ลูกค้าสมมติ ก", "New/Renew": "New",
  "ผู้ขาย": "ผู้ขายสมมติ", "ตำแหน่ง": "Sale", "วันที่รับ Mail": "01/11/2026", "วันที่บริการ": "05/11/2026", "เวลาบริการ": "09:30",
  "ทีม": "C", "ประเภท": "บ้าน", "วันเริ่ม": "05/11/2026", "วันสิ้นสุด": "04/11/2027", "มูลค่า 1 ปี": "20000",
};
function gridRow(header: string[], cells: Cells): CellValue[] {
  const all = { ...DEFAULTS, ...cells };
  return header.map((h) => (all[h] === undefined ? null : all[h]!));
}
function row(cells: Cells, instruction = "", keyNote = ""): JobInputRow {
  const grid = [HQ_H, gridRow(HQ_H, { ...cells, "ต้องทำอะไรตอนคีย์": instruction })];
  const fix = [FIX_H];
  const r = readJobInputRows(grid, fix, [])[0]!;
  return { ...r, keyNote };
}

const OLD: SystemContract = { contractNo: "CT25-0000100", branch: "สาทร", startDate: "2025-11-01", endDate: "2026-10-31", termMonths: 12, id: "old-id", customerId: "cu-old" };
function ctx(over: Partial<JobPlanContext> = {}): JobPlanContext {
  return { system: new Map([[OLD.contractNo, OLD]]), systemNameKeys: new Map(), unlinkedOpen: true, ...over };
}

describe("assertJobBatch", () => {
  it("รับเฉพาะ jobs-…", () => {
    expect(assertJobBatch("jobs-1dec-27nov")).toBe("jobs-1dec-27nov");
    for (const bad of [undefined, "registry-OCT26", "registry-OCT26-fix2", "jobs-", "jobs 1", "jobs-a;b"]) expect(() => assertJobBatch(bad)).toThrow(/jobs-/);
  });
});

describe("readJobInputRows", () => {
  it("รวมชีต HQ + ลำดับที่เลือกจากชีตต้องแก้ · ลำดับหาไม่เจอ = หยุด", () => {
    const hq = [HQ_H, gridRow(HQ_H, { "ลำดับ": "1", "เลขที่สัญญา": "CT26-0000001" }), HQ_H.map(() => null)];
    const fix = [FIX_H, gridRow(FIX_H, { "ลำดับ": "36", "เลขที่สัญญา": "CT26-0000036" }), gridRow(FIX_H, { "ลำดับ": "37", "เลขที่สัญญา": "CT26-0000037" })];
    const rows = readJobInputRows(hq, fix, ["36"]);
    expect(rows.map((r) => [r.source, r.cells.contractNo])).toEqual([["hq", "CT26-0000001"], ["fix", "CT26-0000036"]]);
    expect(() => readJobInputRows(hq, fix, ["99"])).toThrow(/99/);
  });
  it("ขาดคอลัมน์ = หยุด", () => {
    expect(() => readJobInputRows([BASE_H], [FIX_H])).toThrow(/ต้องทำอะไรตอนคีย์/);
  });
  it("ไม่มีชีตต้องแก้ (null) = อ่านแค่ชีต HQ · แต่ขอลำดับจากชีตต้องแก้ = หยุด", () => {
    const hq = [HQ_H, gridRow(HQ_H, { "ลำดับ": "1", "เลขที่สัญญา": "CT26-0000001" })];
    expect(readJobInputRows(hq, null, []).map((r) => r.source)).toEqual(["hq"]);
    expect(() => readJobInputRows(hq, null, ["36"])).toThrow(/ชีตต้องแก้/);
    expect(() => readJobInputRows(hq, null)).toThrow(/ชีตต้องแก้/);
  });
});

describe("dbLookupContractNos (2.141)", () => {
  it("รวมเลขของแถว + ผูกตามคำสั่ง + overrides.links + overrides.reuseCustomer · ไม่ซ้ำ", () => {
    const rows = [
      row({ "ลำดับ": "1", "เลขที่สัญญา": "CT26-0000001" }, "• ผูกกับสัญญาเดิม CT25-0000100"),
      row({ "ลำดับ": "2", "เลขที่สัญญา": "CT26-0000002" }),
      row({ "ลำดับ": "3", "เลขที่สัญญา": "CT26-0000003" }),
    ];
    const nos = dbLookupContractNos(rows, { links: { "CT26-0000002": "CT25-0000200", "CT26-0000003": null }, reuseCustomer: { "CT26-0000003": "CT23-0000300" } });
    expect(nos.sort()).toEqual(["CT23-0000300", "CT25-0000100", "CT25-0000200", "CT26-0000001", "CT26-0000002", "CT26-0000003"]);
  });
  it("reuseCustomer ที่อ่านจาก DB แล้ว → ใช้ลูกค้ารายเดิม · ยังเป็น Renew ไม่ผูก", () => {
    const r = row({ "ลำดับ": "1", "เลขที่สัญญา": "CT26-0000001", "New/Renew": "Renew" });
    const plan = planJobOpeningImport([r], ctx({ overrides: { reuseCustomer: { "CT26-0000001": OLD.contractNo } } }));
    expect(plan.ready[0]).toMatchObject({ reuseCustomerOf: [OLD.contractNo], renewedFromContractNo: null, renewUnlinkedReason: UNLINKED_REASON });
    const missing = planJobOpeningImport([r], ctx({ system: new Map(), overrides: { reuseCustomer: { "CT26-0000001": OLD.contractNo } } }));
    expect(missing.rejected[0]!.reasons.join(" ")).toMatch(/ไม่มีในระบบ/);
  });
});

describe("allowNoSeller (2.140)", () => {
  const noSeller = (no: string) => row({ "ลำดับ": "9", "เลขที่สัญญา": no, "ผู้ขาย": "", "ตำแหน่ง": "" });
  it("ค่าเริ่มต้น: ไม่มีผู้ขาย = ไม่ผ่าน (ด่านหน้าเว็บ)", () => {
    const plan = planJobOpeningImport([noSeller("CT26-0000009")], ctx());
    expect(plan.ready).toEqual([]);
    expect(plan.rejected[0]!.reasons.join(" ")).toMatch(/ผู้ขาย/);
  });
  it("ระบุเลข = ข้ามเฉพาะเงื่อนไขผู้ขายของเลขนั้น · ผู้ขายว่างทั้ง 2 ช่อง · แถวอื่นยังบังคับ", () => {
    const plan = planJobOpeningImport([noSeller("CT26-0000009"), noSeller("CT26-0000010")], ctx({ overrides: { allowNoSeller: ["CT26-0000009"] } }));
    expect(plan.ready.map((p) => p.contractNo)).toEqual(["CT26-0000009"]);
    expect(plan.ready[0]).toMatchObject({ saleName: null, amName: null });
    expect(plan.ready[0]!.defaults.join(" ")).toMatch(/2\.140/);
    expect(plan.rejected.map((r) => r.contractNo)).toEqual(["CT26-0000010"]);
  });
  it("ระบุเลขแต่แถวมีผู้ขาย = ไม่ผ่าน (กันค่าค้าง) · ด่านอื่นของหน้าเว็บยังบังคับ", () => {
    const withSeller = planJobOpeningImport([row({ "ลำดับ": "1", "เลขที่สัญญา": "CT26-0000001" })], ctx({ overrides: { allowNoSeller: ["CT26-0000001"] } }));
    expect(withSeller.rejected[0]!.reasons.join(" ")).toMatch(/allowNoSeller/);
    const noName = planJobOpeningImport([row({ "ลำดับ": "9", "เลขที่สัญญา": "CT26-0000009", "ผู้ขาย": "", "ชื่อลูกค้า": "" })], ctx({ overrides: { allowNoSeller: ["CT26-0000009"] } }));
    expect(noName.ready).toEqual([]);
  });
  it("validateOverrides: เลขผิดรูป / ไม่อยู่ในชุด = หยุด", () => {
    const nos = new Set(["CT26-0000009"]);
    expect(validateOverrides({ allowNoSeller: ["CT26-0000009"] }, nos)).toEqual([]);
    expect(validateOverrides({ allowNoSeller: ["CT26-0000099"] }, nos).join()).toMatch(/ไม่มีเลข/);
    expect(validateOverrides({ allowNoSeller: ["abc"] }, nos).join()).toMatch(/ไม่ใช่เลขสัญญา/);
  });
});

describe("resolveJobInputMode / checkJobRowCounts (2.139)", () => {
  const base = { noFix: false, noTerm: false };
  const hqRows = (n: number) => Array.from({ length: n }, (_, i) => row({ "ลำดับ": String(i + 1), "เลขที่สัญญา": `CT26-${String(i + 1).padStart(7, "0")}` }));
  const termRows = (n: number) => hqRows(n).map((r) => ({ ...r, source: "term" as const, term: { months: 12, value: 1, endFromFile: false } }));

  it("ค่าเริ่มต้นเดิม (ไม่มี flag ใหม่) = ชุด 1 ธ.ค. บังคับ 140 + 14", () => {
    const mode = resolveJobInputMode(base);
    expect(mode).toEqual({ kind: "1dec", withTerm: true });
    expect(() => checkJobRowCounts([...hqRows(EXPECTED_ROWS_1DEC), ...termRows(EXPECTED_TERM_ROWS_1DEC)], mode)).not.toThrow();
    expect(() => checkJobRowCounts([...hqRows(EXPECTED_ROWS_1DEC - 1), ...termRows(EXPECTED_TERM_ROWS_1DEC)], mode)).toThrow(/140/);
    expect(() => checkJobRowCounts([...hqRows(EXPECTED_ROWS_1DEC), ...termRows(13)], mode)).toThrow(/14/);
  });
  it("--no-term = 140 และห้ามมีแถวแก้ระยะ", () => {
    const mode = resolveJobInputMode({ ...base, noTerm: true });
    expect(mode).toEqual({ kind: "1dec", withTerm: false });
    expect(() => checkJobRowCounts(hqRows(EXPECTED_ROWS_1DEC), mode)).not.toThrow();
    expect(() => checkJobRowCounts([...hqRows(EXPECTED_ROWS_1DEC), ...termRows(1)], mode)).toThrow(/--no-term/);
  });
  it("flag ใหม่ที่ไม่มี --input = หยุด", () => {
    expect(() => resolveJobInputMode({ ...base, expectedRows: "3" })).toThrow(/--input/);
    expect(() => resolveJobInputMode({ ...base, noFix: true })).toThrow(/--input/);
  });
  it("--input ต้องมีครบ --expected-rows --no-fix --no-term และห้ามปน --hq/--fix/--term", () => {
    const ok = { input: "a.xlsx", expectedRows: "3", noFix: true, noTerm: true };
    expect(resolveJobInputMode(ok)).toEqual({ kind: "input", path: "a.xlsx", expectedRows: 3 });
    expect(() => resolveJobInputMode({ ...ok, expectedRows: undefined })).toThrow(/--expected-rows/);
    for (const bad of ["0", "-1", "3x", "2.5"]) expect(() => resolveJobInputMode({ ...ok, expectedRows: bad })).toThrow(/--expected-rows/);
    expect(() => resolveJobInputMode({ ...ok, noFix: false })).toThrow(/--no-fix/);
    expect(() => resolveJobInputMode({ ...ok, noTerm: false })).toThrow(/--no-term/);
    expect(() => resolveJobInputMode({ ...ok, hq: "x.xlsx" })).toThrow(/--hq/);
    expect(() => resolveJobInputMode({ ...ok, input: " " })).toThrow(/--input/);
  });
  it("--input: จำนวนแถวต้องเท่า --expected-rows และมีแต่แถว HQ", () => {
    const mode = resolveJobInputMode({ input: "a.xlsx", expectedRows: "3", noFix: true, noTerm: true });
    expect(() => checkJobRowCounts(hqRows(3), mode)).not.toThrow();
    expect(() => checkJobRowCounts(hqRows(2), mode)).toThrow(/≠ --expected-rows 3/);
    expect(() => checkJobRowCounts([...hqRows(2), ...termRows(1)], mode)).toThrow(/คีย์เข้าระบบ/);
  });
});

describe("planJobOpeningImport — แถวปกติ", () => {
  it("New 1 ปี ครบทุกช่อง → พร้อม · ค่าตรงไฟล์", () => {
    const plan = planJobOpeningImport([row({ "ลำดับ": "1", "เลขที่สัญญา": "CT26-0000001", "เบิกด่วน": "ใช่" })], ctx());
    expect(plan.rejected).toEqual([]);
    expect(plan.ready[0]).toMatchObject({
      contractNo: "CT26-0000001", branch: "สาทร", saleType: "new", termMonths: 12, valueTotal: 20000, startDate: "2026-11-05", endDate: "2027-11-04",
      customerTypeLabel: "บ้านเดี่ยว", saleName: "ผู้ขายสมมติ", amName: null, isUrgent: true, teamCodes: ["C"],
      mailReceivedDate: "2026-11-01", firstServiceDate: "2026-11-05", firstServiceTime: "09:30", renewedFromContractNo: null, renewUnlinkedReason: null,
    });
  });
  it("ช่อง 3 ปี → 36 · AM → am_name", () => {
    const p = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000002", "มูลค่า 1 ปี": null, "มูลค่า 3 ปี": "60000", "วันสิ้นสุด": "04/11/2029", "ตำแหน่ง": "AM" })], ctx()).ready[0]!;
    expect([p.termMonths, p.valueTotal, p.saleName, p.amName]).toEqual([36, 60000, null, "ผู้ขายสมมติ"]);
  });
  it("มูลค่าช่อง Single / สองช่อง / ไม่มีผู้ขาย = ไม่ผ่าน", () => {
    const plan = planJobOpeningImport(
      [
        row({ "เลขที่สัญญา": "CT26-0000003", "มูลค่า 1 ปี": null, "มูลค่าช่อง Single": "5000" }),
        row({ "เลขที่สัญญา": "CT26-0000004", "มูลค่า 3 ปี": "1" }),
        row({ "เลขที่สัญญา": "CT26-0000005", "ผู้ขาย": null }),
      ],
      ctx(),
    );
    expect(plan.ready).toEqual([]);
    expect(plan.rejected.map((r) => r.contractNo)).toEqual(["CT26-0000003", "CT26-0000004", "CT26-0000005"]);
    expect(plan.rejected[2]!.reasons.join()).toMatch(/ผู้ขาย/);
  });
  it("เลขซ้ำในชุด / ผิดรูป = ไม่ผ่าน (checkContractNos ของหน้าเว็บ)", () => {
    const plan = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000006" }), row({ "เลขที่สัญญา": "CT26-0000006" }), row({ "เลขที่สัญญา": "CT26-000600" })], ctx());
    expect(plan.ready).toEqual([]);
    expect(plan.rejected).toHaveLength(3);
  });
  it("เลขที่มีในระบบแล้ว = ข้าม + รายงาน", () => {
    const plan = planJobOpeningImport([row({ "เลขที่สัญญา": OLD.contractNo })], ctx());
    expect(plan.ready).toEqual([]);
    expect(plan.skippedExisting).toEqual([expect.objectContaining({ contractNo: OLD.contractNo, existingBranch: "สาทร" })]);
  });
});

describe("planJobOpeningImport — ช่องว่าง/ค่ากลาง", () => {
  it("วันที่รับ Mail / วันบริการอ่านไม่ออก → ว่าง · เวลาว่างตาม (CHECK เวลาต้องมีวันที่)", () => {
    const p = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000010", "วันที่รับ Mail": "25/11//2026", "วันที่บริการ": "12/11/20260" })], ctx()).ready[0]!;
    expect([p.mailReceivedDate, p.firstServiceDate, p.firstServiceTime]).toEqual([null, null, null]);
    expect(p.blanks.join()).toMatch(/Mail.*ว่าง/);
    expect(p.blanks.join()).toMatch(/เวลาว่าง/);
  });
  it("วันบริการเป็นเลขดิบ (47450) → ว่าง", () => {
    const p = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000011", "วันที่บริการ": "47450" })], ctx()).ready[0]!;
    expect(p.firstServiceDate).toBeNull();
  });
  it("วันสิ้นสุดอ่านไม่ออก → สูตร วันเริ่ม + ระยะ − 1 วัน", () => {
    const p = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000012", "วันเริ่ม": "09/12/2026", "วันสิ้นสุด": "0812/27" })], ctx()).ready[0]!;
    expect(p.endDate).toBe("2027-12-08");
  });
  it("วันเริ่มอ่านไม่ออก = ไม่ผ่าน (ช่องบังคับ ไม่เดา)", () => {
    const plan = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000013", "วันเริ่ม": "5/11//2026" })], ctx());
    expect(plan.rejected[0]!.reasons.join()).toMatch(/วันเริ่ม/);
  });
  it("เวลาอ่านไม่ออก / นอกช่องเลือก → ว่าง · overrides ใส่เวลาได้", () => {
    const plan = planJobOpeningImport(
      [row({ "เลขที่สัญญา": "CT26-0000014", "เวลาบริการ": "10.3" }), row({ "เลขที่สัญญา": "CT26-0000015", "เวลาบริการ": "14:03" }), row({ "เลขที่สัญญา": "CT26-0000016", "เวลาบริการ": "15" })],
      ctx({ overrides: { serviceTime: { "CT26-0000016": "15:00" } } }),
    );
    expect(plan.ready.map((p) => p.firstServiceTime)).toEqual([null, null, "15:00"]);
  });
  it("ตำแหน่ง 'ไม่พบชื่อ' → sale_name (ค่ากลาง) + ระบุ · overrides เปลี่ยนเป็น AM ได้", () => {
    const plan = planJobOpeningImport(
      [row({ "เลขที่สัญญา": "CT26-0000020", "ตำแหน่ง": "ไม่พบชื่อ" }), row({ "เลขที่สัญญา": "CT26-0000021", "ตำแหน่ง": "ไม่พบชื่อ" })],
      ctx({ overrides: { sellerRole: { "CT26-0000021": "am" } } }),
    );
    expect(plan.ready.map((p) => [p.saleName, p.amName])).toEqual([["ผู้ขายสมมติ", null], [null, "ผู้ขายสมมติ"]]);
    expect(plan.ready[0]!.defaults.join()).toMatch(/ไม่พบชื่อ/);
  });
  it("ประเภทนอกรายการ → ค่าเสนอ / overrides / ว่าง", () => {
    const plan = planJobOpeningImport(
      [row({ "เลขที่สัญญา": "CT26-0000030", "ประเภท": "สนง." }), row({ "เลขที่สัญญา": "CT26-0000031", "ประเภท": "สนามแบต" }), row({ "เลขที่สัญญา": "CT26-0000032", "ประเภท": "ยานอวกาศ" })],
      ctx({ overrides: { customerType: { สนามแบต: "สถานที่สำคัญ" } } }),
    );
    expect(plan.ready.map((p) => p.customerTypeLabel)).toEqual(["ออฟฟิต", "สถานที่สำคัญ", null]);
  });
  it("ทีมหัวหน้างาน / ไม่รู้จัก → ว่าง · ตัวเล็ก → ตัวใหญ่", () => {
    const plan = planJobOpeningImport(
      [row({ "เลขที่สัญญา": "CT26-0000040", "ทีม": "sup" }), row({ "เลขที่สัญญา": "CT26-0000041", "ทีม": "โอ๊ป" }), row({ "เลขที่สัญญา": "CT26-0000042", "ทีม": "z" })],
      ctx(),
    );
    expect(plan.ready.map((p) => p.teamCodes)).toEqual([[], [], ["Z"]]);
  });
  it("คำสั่ง HQ เลือกสาขา (สะกดผิดในไฟล์)", () => {
    const p = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000050", "สาขา (ตามไฟล์)": "พัฒนการ" }, '• เลือกสาขา "พัฒนาการ" (ในไฟล์สะกดผิด)')], ctx()).ready[0]!;
    expect(p.branch).toBe("พัฒนาการ");
  });
  it("สาขาสะกดผิดไม่มีคำสั่ง = ไม่ผ่าน", () => {
    expect(planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000051", "สาขา (ตามไฟล์)": "พัฒนการ" })], ctx()).rejected).toHaveLength(1);
  });
  it("คำสั่ง 'คีย์เป็นสัญญา 3 ปี' → 36", () => {
    const p = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000052", "วันสิ้นสุด": "04/11/2029" }, "• คีย์เป็นสัญญา 3 ปี (ในไฟล์เขียนว่าเปลี่ยน)")], ctx()).ready[0]!;
    expect(p.termMonths).toBe(36);
  });
});

describe("planJobOpeningImport — Renew (M28)", () => {
  const renew = (no: string, instruction: string, extra: Cells = {}) => row({ "เลขที่สัญญา": no, "New/Renew": "Renew", "ตำแหน่ง": "AM", ...extra }, instruction);

  it("คำสั่งผูกสัญญาเดิมที่มีในระบบ + ช่วง 2 เดือนผ่าน → ผูก (ไม่มีเหตุผล)", () => {
    const p = planJobOpeningImport([renew("CT26-0000060", `• Renew: ค้นหาแล้วผูกกับสัญญาเดิม ${OLD.contractNo}`)], ctx()).ready[0]!;
    expect([p.renewedFromContractNo, p.renewUnlinkedReason]).toEqual([OLD.contractNo, null]);
  });
  it("หมายเหตุ 'ผูกสัญญาเก่าได้' (ชีตต้องแก้) ใช้เป็นเลขสัญญาเดิมได้", () => {
    expect(linkCandidates({ instruction: "", keyNote: `Renew: ผูกสัญญาเก่าได้ ${OLD.contractNo} · เวลา…` })).toEqual([OLD.contractNo]);
  });
  it("ไม่มีเลขสัญญาเดิม → ไม่ผูก + เหตุผล 'ไม่พบสัญญาเดิมในระบบ'", () => {
    const p = planJobOpeningImport([renew("CT26-0000061", '• Renew: เลือก "ไม่ผูก" แล้วพิมพ์เหตุผลว่า "ไม่พบสัญญาเดิมในระบบ"')], ctx()).ready[0]!;
    expect([p.renewedFromContractNo, p.renewUnlinkedReason]).toEqual([null, UNLINKED_REASON]);
  });
  it("หลายตัวเลือก → ไม่ผูก + เหตุผลระบุตัวเลือก + ขอใช้ลูกค้าของตัวเลือก", () => {
    const p = planJobOpeningImport([renew("CT26-0000062", "• Renew: ค้นหาแล้วผูกกับสัญญาเดิม CT25-0000100 / CT26-0000099")], ctx()).ready[0]!;
    expect(p.renewedFromContractNo).toBeNull();
    expect(p.renewUnlinkedReason).toContain("CT25-0000100 / CT26-0000099");
    expect(p.reuseCustomerOf).toEqual(["CT25-0000100", "CT26-0000099"]);
  });
  it("สัญญาเดิมไม่มีในระบบ / คนละสาขา / นอกช่วง 2 เดือน = ไม่ผ่าน (ไม่ปลดเป็นไม่ผูกเอง)", () => {
    const far: SystemContract = { ...OLD, contractNo: "CT23-0000001", startDate: "2023-01-01", endDate: "2023-12-31" };
    const other: SystemContract = { ...OLD, contractNo: "CT25-0000200", branch: "ปทุมวัน" };
    const plan = planJobOpeningImport(
      [
        renew("CT26-0000063", "• Renew: ค้นหาแล้วผูกกับสัญญาเดิม CT25-0009999"),
        renew("CT26-0000064", "• Renew: ค้นหาแล้วผูกกับสัญญาเดิม CT25-0000200"),
        renew("CT26-0000065", "• Renew: ค้นหาแล้วผูกกับสัญญาเดิม CT23-0000001"),
      ],
      ctx({ system: new Map([[far.contractNo, far], [other.contractNo, other]]) }),
    );
    expect(plan.ready).toEqual([]);
    expect(plan.rejected.map((r) => r.reasons[0])).toEqual([
      expect.stringMatching(/ไม่มีในระบบ/),
      expect.stringMatching(/คนละสาขา/),
      expect.stringMatching(/AG010/),
    ]);
  });
  it("ช่วง Renew ไม่ผูกปิดแล้ว = ไม่ผ่าน (AG013)", () => {
    const plan = planJobOpeningImport([renew("CT26-0000066", "")], ctx({ unlinkedOpen: false }));
    expect(plan.rejected[0]!.reasons.join()).toMatch(/AG013/);
  });
  it("overrides.links บังคับผูก/ไม่ผูกได้", () => {
    const plan = planJobOpeningImport(
      [renew("CT26-0000067", ""), renew("CT26-0000068", `• Renew: ค้นหาแล้วผูกกับสัญญาเดิม ${OLD.contractNo}`)],
      ctx({ overrides: { links: { "CT26-0000067": OLD.contractNo, "CT26-0000068": null } } }),
    );
    expect(plan.ready.map((p) => p.renewedFromContractNo)).toEqual([OLD.contractNo, null]);
  });
});

describe("ชื่อลูกค้าซ้ำ (แทนกล่อง AG001)", () => {
  it("รายงานชื่อตรงในระบบ + ตรงกันเองในชุด (เฉพาะแถวที่สร้างลูกค้าใหม่)", () => {
    const plan = planJobOpeningImport(
      [row({ "เลขที่สัญญา": "CT26-0000070" }), row({ "เลขที่สัญญา": "CT26-0000071" }), row({ "เลขที่สัญญา": "CT26-0000072", "ชื่อลูกค้า": "อีกราย" })],
      ctx({ systemNameKeys: new Map([["สาทร", new Map([["อีกราย", 1]])]]) }),
    );
    expect(plan.nameGroupsInBatch).toEqual([{ branch: "สาทร", contractNos: ["CT26-0000070", "CT26-0000071"] }]);
    expect(plan.nameMatchesSystem.map((n) => n.contractNo)).toEqual(["CT26-0000072"]);
  });
  it("overrides.reuseCustomer → ใช้ลูกค้าของสัญญาในระบบ (สาขาเดียวกัน)", () => {
    const p = planJobOpeningImport([row({ "เลขที่สัญญา": "CT26-0000073" })], ctx({ overrides: { reuseCustomer: { "CT26-0000073": OLD.contractNo } } })).ready[0]!;
    expect(p.reuseCustomerOf).toEqual([OLD.contractNo]);
  });
});

describe("ชุดแก้ระยะและราคา (2.136)", () => {
  const TERM_H = ["ลำดับ", "เลขสัญญา", "สาขา", "ชื่อลูกค้า", "วันเริ่ม", "วันสิ้นสุด", "มูลค่าในไฟล์", "คำถาม", "ระยะสัญญา (เดือน) — กรอก", "ราคาทั้งสัญญา (บาท) — กรอก", "หมายเหตุ"];
  const fixGrid = [
    FIX_H,
    gridRow(FIX_H, { "ลำดับ": "4", "เลขที่สัญญา": "CT26-0000004", "วันเริ่ม": "01/02/2026", "วันสิ้นสุด": "31/05/2026", "มูลค่า 1 ปี": "194205" }),
    gridRow(FIX_H, { "ลำดับ": "17", "เลขที่สัญญา": "CT26-0000017", "New/Renew": "? (New✗ Renew✗)", "วันเริ่ม": "29/06/2026", "วันสิ้นสุด": "29/06/2026", "มูลค่า 1 ปี": "12840", "วันที่รับ Mail": "26/06/2026", "วันที่บริการ": "29/06/2026" }),
    gridRow(FIX_H, { "ลำดับ": "24", "เลขที่สัญญา": "CT26-0000024", "วันเริ่ม": "07/09/2026", "วันสิ้นสุด": "24/12/2026", "มูลค่า 1 ปี": "12500", "วันที่รับ Mail": "01/09/2026", "วันที่บริการ": "08/09/2026" }),
    gridRow(FIX_H, { "ลำดับ": "47", "เลขที่สัญญา": "CT26-0000047" }),
  ];
  const termGrid: CellValue[][] = [
    TERM_H,
    ["4", "CT26-0000004", "สาทร", "x", "01/02/2026", "31/05/2026", "", "", "4", "194,205", "เจ้าของ: ถูกแล้ว"],
    ["17", "CT26-0000017", "สาทร", "x", "29/06/2026", "29/06/2026", "", "", "1 เดือน", "12840", "งาน Single · เจ้าของ: งาน Single = 1 เดือน"],
    ["24", "CT26-0000024", "สาทร", "x", "07/09/2026", "24/12/2026", "", "", "3", "12500 บาท", "เจ้าของ: ถูกแล้ว (3 เดือนตามไฟล์)"],
    ["47", "CT26-0000047", "สาทร", "x", "", "", "", "", "", "", "รอแอดมินตรวจข้อมูลจริง"],
  ];

  it("อ่านช่องระยะ/ราคาแบบทนรูปแบบ", () => {
    expect([parseTermCell("12"), parseTermCell("12 เดือน"), parseTermCell(6), parseTermCell("0"), parseTermCell("37"), parseTermCell("หนึ่งปี")]).toEqual([12, 12, 6, null, null, null]);
    expect([parsePriceCell("194,205"), parsePriceCell("20704.5 บาท"), parsePriceCell(28354.99), parsePriceCell("1.234"), parsePriceCell("")]).toEqual([194205, 20704.5, 28354.99, null, null]);
  });
  it("ข้ามลำดับที่รอแอดมิน · ช่องอ่านไม่ได้ = หยุด", () => {
    expect(readTermPriceRows(termGrid, fixGrid, ["47"]).map((r) => r.cells.contractNo)).toEqual(["CT26-0000004", "CT26-0000017", "CT26-0000024"]);
    expect(() => readTermPriceRows(termGrid, fixGrid, [])).toThrow(/ลำดับ 47/);
  });
  it("ระยะ/ราคาตามไฟล์แก้ · Custom ผ่าน checkDraft · Single = 1 เดือน · ไม่มี New/Renew → New · วันสิ้นสุด 'ถูกแล้ว' = ตามไฟล์ อื่น = สูตร", () => {
    const rows = readTermPriceRows(termGrid, fixGrid, ["47"]);
    const plan = planJobOpeningImport(rows, ctx());
    expect(plan.rejected).toEqual([]);
    expect(plan.ready.map((p) => [p.contractNo, p.termMonths, p.valueTotal, p.saleType, p.endDate])).toEqual([
      ["CT26-0000004", 4, 194205, "new", "2026-05-31"],
      ["CT26-0000017", 1, 12840, "new", "2026-07-28"],
      ["CT26-0000024", 3, 12500, "new", "2026-12-24"],
    ]);
    expect(plan.ready[1]!.defaults.join()).toMatch(/New/);
    const s = summarizeJobPlan(plan, rows.length);
    expect(s.bySource["term (แก้ระยะ/ราคา)"]).toEqual({ contracts: 3, value: 219545 });
  });
});

describe("excludeRows (--exclude)", () => {
  it("ตัดตามเลข · เลขไม่อยู่ในชุด = หยุด", () => {
    const rows = [row({ "เลขที่สัญญา": "CT26-0000090" }), row({ "เลขที่สัญญา": "CT26-0000091" })];
    const out = excludeRows(rows, ["CT26-0000091"]);
    expect(out.kept.map((r) => r.cells.contractNo)).toEqual(["CT26-0000090"]);
    expect(out.excluded).toEqual(["CT26-0000091"]);
    expect(() => excludeRows(rows, ["CT26-0000099"])).toThrow(/CT26-0000099/);
  });
});

describe("validateOverrides", () => {
  it("ค่าผิด/เลขไม่อยู่ในชุด = รายการ error", () => {
    const errs = validateOverrides(
      { links: { "CT26-0000001": "abc" }, sellerRole: { "CT26-0000002": "boss" as "am" }, customerType: { x: "ไม่มี" }, serviceTime: { "CT26-0000001": "10:15" } },
      new Set(["CT26-0000001"]),
    );
    expect(errs).toHaveLength(5);
  });
});

describe("summarizeJobPlan + markdown (ไม่มีชื่อ)", () => {
  it("นับ New/Renew ผูก/ไม่ผูก/ยอด/สาขา/เดือน · ไม่มีชื่อลูกค้า/ผู้ขายในผลลัพธ์", () => {
    const plan = planJobOpeningImport(
      [
        row({ "เลขที่สัญญา": "CT26-0000080", "มูลค่า 1 ปี": "100.10" }),
        row({ "เลขที่สัญญา": "CT26-0000081", "New/Renew": "Renew", "มูลค่า 1 ปี": "200.20" }, `• Renew: ค้นหาแล้วผูกกับสัญญาเดิม ${OLD.contractNo}`),
        row({ "เลขที่สัญญา": "CT26-0000082", "New/Renew": "Renew", "มูลค่า 1 ปี": "300.30", "ชื่อลูกค้า": "ลูกค้าสมมติ ข" }),
      ],
      ctx(),
    );
    const s = summarizeJobPlan(plan, 3);
    expect(s).toMatchObject({ ready: 3, newCount: 1, renewLinked: 1, renewUnlinked: 1, totalValue: 600.6, byStartMonth: { "2026-11": 3 } });
    const text = JSON.stringify(s) + unlinkedRenewalsMarkdown(s, "jobs-test", "2026-11-30");
    expect(text).not.toContain("ลูกค้าสมมติ");
    expect(text).not.toContain("ผู้ขายสมมติ");
    expect(unlinkedRenewalsMarkdown(s, "jobs-test", "2026-11-30")).toContain("| 1 | CT26-0000082 | สาทร | 2026-11 | ไม่พบสัญญาเดิมในระบบ |");
  });
});
