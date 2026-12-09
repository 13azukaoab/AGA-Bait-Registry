/**
 * หน้าลูกค้า: แสดงสถานี IG/IC เป็น "จุด N (IG)" ตามการ์ดงาน (ห้ามโชว์ IG-1/IC-3) — ข้อมูลสมมติ
 */
import { describe, expect, it } from "vitest";

import { stationCodeOf } from "./data";
import { dashDistinctStations, filterStations, termiteByMonth, timberUnknownLabel } from "./logic";
import type { CheckRow, ContractRow, StationRow, VisitRow } from "./types";

const station = (o: Partial<StationRow> & { id: string }): StationRow => ({
  contractId: "c1",
  type: "IG",
  no: 1,
  code: "จุด 1 (IG)",
  pointNo: 1,
  pointLabel: null,
  installedAt: "2026-01-05",
  status: "active",
  removedAt: null,
  collectedAt: null,
  notCollectedOn: null,
  notCollectedReason: null,
  movedFromContractNo: null,
  ...o,
});

describe("stationCodeOf — รหัสที่แสดง", () => {
  it("IG/IC = เลขจุดตามการ์ดงาน (ไม่สนเลขภายใน/code เดิม) · ไม่มีเลขจุด = ยังไม่ระบุจุด · AG คงเดิม", () => {
    expect(stationCodeOf("IG", 1, "IG-1", 4)).toBe("จุด 4 (IG)");
    expect(stationCodeOf("IC", 3, null, 7)).toBe("จุด 7 (IC)");
    expect(stationCodeOf("IC", 3, null, null)).toBe("IC ยังไม่ระบุจุด");
    expect(stationCodeOf("AG", 4, null)).toBe("AG-4");
    expect(stationCodeOf("AG", 4, "AG-04", null)).toBe("AG-04");
  });
});

describe("ตารางสถานี — เรียงตามเลขจุด", () => {
  it("IG/IC เรียงตามเลขจุด (ไม่ใช่เลขภายในต่อชนิด) · ไม่มีเลขจุดไว้ท้าย", () => {
    const rows = [
      station({ id: "a", type: "IG", no: 1, pointNo: 5, code: "จุด 5 (IG)" }),
      station({ id: "b", type: "IG", no: 2, pointNo: 3, code: "จุด 3 (IG)" }),
      station({ id: "c", type: "IG", no: 3, pointNo: null, code: "IG ยังไม่ระบุจุด" }),
    ];
    const out = filterStations(rows, { attn: false, contractId: "all", type: "all", status: "all", q: "" }, new Map(), "2026-12");
    expect(out.map((s) => s.id)).toEqual(["b", "a", "c"]);
    const q = filterStations(rows, { attn: false, contractId: "all", type: "all", status: "all", q: "จุด 3" }, new Map(), "2026-12");
    expect(q.map((s) => s.id)).toEqual(["b"]);
  });
});

describe("termiteByMonth — นับสถานีไม่ซ้ำด้วย id + ไม้ไม่ทราบจุด", () => {
  const contract = { id: "c1", startDate: "2026-01-01", termMonths: 12 } as unknown as ContractRow;
  const visits = [{ id: "v1", contractId: "c1", date: "2026-01-10", type: "routine" } as unknown as VisitRow];
  const found = (stationId: string): CheckRow =>
    ({ visitId: "v1", stationId, checked: true, termiteGroup: "subterranean", caste: null, followUpNo: null, baitAddedG: 50 }) as unknown as CheckRow;
  it("สถานีไม่มีเลขจุด 2 สถานี ป้ายเหมือนกัน แต่นับเป็น 2 จุด", () => {
    const stations = [
      station({ id: "x", pointNo: null, code: "IG ยังไม่ระบุจุด" }),
      station({ id: "y", pointNo: null, code: "IG ยังไม่ระบุจุด" }),
    ];
    const rows = termiteByMonth({ contract, stations, checks: [found("x"), found("y")], visits, timber: [], currentMonth: "2026-01" });
    expect(rows[0]?.ig).toBe(2);
    expect(dashDistinctStations(rows, { ext: true, ag: false, timber: false })).toBe(2);
  });
  it("ไม้ไม่ทราบจุด (หน่วยชิ้น) ไม่บวกเข้า 'จุด' แต่แสดงป้ายใน tooltip", () => {
    const rows = termiteByMonth({
      contract,
      stations: [],
      checks: [],
      visits,
      timber: [{ contractId: "c1", month: "2026-01-01", igNos: [4], icNos: [], unknownIg: 3, unknownIc: 1 }],
      currentMonth: "2026-01",
    });
    expect(rows[0]).toMatchObject({ t: 1, tL: ["จุด 4 (IG)"], tUnknownIg: 3, tUnknownIc: 1 });
    expect(timberUnknownLabel(rows[0]!)).toBe("ไม่ทราบจุด IG 3 · IC 1 ชิ้น");
    expect(timberUnknownLabel({ tUnknownIg: 0, tUnknownIc: 0 })).toBeNull();
  });
});
