/**
 * เทสต์พบปลวกนอกสถานี (ในอาคาร/นอกอาคาร) — v0.14.4 · contract docs/2026-12-10_offstation-findings-contract.md · ข้อมูลสมมติล้วน
 */
import { describe, expect, it } from "vitest";

import { describeServiceError } from "./errors";
import { formFromVisit } from "./formState";
import {
  agLabelFor,
  buildOffstationPayload,
  changeGroup,
  changeLocationKind,
  isOffstation,
  newOffstationRow,
  offstationFindings,
  offstationSummaryText,
  stationFindings,
  validateOffstationRow,
} from "./offstation";
import { buildServicePayload } from "./pointPayload";
import { emptySetup } from "./setup";
import type { ContractDetail, FindingRow, FormState, LoadedVisit, StationRow } from "./types";
import { validateForm } from "./validate";

const st = (id: string, type: StationRow["type"], no: number, pointNo: number | null): StationRow => ({
  id,
  type,
  no,
  status: "active",
  pointLabel: "",
  installBaitG: null,
  installedAt: null,
  pointNo,
});
const CARD = [st("g1", "IG", 1, 1), st("g2", "IG", 2, 2), st("c1", "IC", 1, 3), st("a1", "AG", 1, null)];

const base = (over: Partial<FormState> = {}): FormState => ({
  visitId: "00000000-0000-4000-8000-000000000001",
  isExisting: false,
  teamIds: ["tA"],
  visitDate: "2026-12-10",
  timeIn: "09:00",
  timeOut: "10:00",
  visitType: "routine",
  internalInspection: true,
  normal: false,
  findings: [],
  timbers: [],
  works: [],
  ag: [],
  skipAllAg: false,
  setup: emptySetup(),
  ...over,
});
const ctx = { stations: CARD, savedWorks: [], needsSetup: false, plan: null, month: "2026-12" };
const off = (over: Partial<FindingRow> = {}): FindingRow => ({
  ...newOffstationRow("o1", "indoor"),
  locationSpot: "wall_frame",
  group: "subterranean",
  ...over,
});
const stationRow = (over: Partial<FindingRow> = {}): FindingRow => ({
  key: "s1",
  type: "IG",
  noText: "1",
  group: "subterranean",
  baitSelect: "100",
  baitCustom: "",
  eaten: "",
  powderText: "",
  ...over,
});

describe("แถวนอกสถานี — แยกจากสถานี", () => {
  it("locationKind ไม่มี = สถานี · indoor/outdoor = นอกสถานี", () => {
    expect(isOffstation(stationRow())).toBe(false);
    expect(isOffstation(off())).toBe(true);
    const f = base({ findings: [stationRow(), off({ key: "o2", locationKind: "outdoor" })] });
    expect(stationFindings(f)).toHaveLength(1);
    expect(offstationFindings(f)).toHaveLength(1);
  });
  it("เปลี่ยนจุดที่พบ: สถานี→นอกสถานี ล้างเลขจุด/เหยื่อ · กลับเป็นสถานี ล้างตำแหน่ง/หมายเหตุ/การผูก AG · ปลวกสวนตัดการผูกกล่อง", () => {
    const toOff = changeLocationKind(stationRow({ baitSelect: "100", eaten: "25" }), "outdoor");
    expect([toOff.locationKind, toOff.noText, toOff.baitSelect, toOff.eaten]).toEqual(["outdoor", "", "", ""]);
    const back = changeLocationKind(off({ locationNote: "x", agWorkId: "w1" }), "station");
    expect([back.locationKind, back.locationSpot, back.locationNote, back.agWorkId]).toEqual(["station", "", "", null]);
    expect(changeGroup(off({ agWorkId: "w1" }), "garden").agWorkId).toBeNull();
    expect(changeGroup(off({ agWorkId: "w1" }), "subterranean").agWorkId).toBe("w1");
  });
});

describe("ตรวจแถวนอกสถานี (validate)", () => {
  it("ตำแหน่ง/ชนิดปลวก/เคมีผงสวน บังคับ · หมายเหตุ ≤ 80", () => {
    expect(validateOffstationRow(off({ locationSpot: "", group: "" }))).toMatchObject({ spot: expect.any(String), group: expect.any(String) });
    expect(validateOffstationRow(off({ group: "garden", powderText: "" }))?.powder).toBeTruthy();
    expect(validateOffstationRow(off({ group: "garden", powderText: "3" }))).toBeNull();
    expect(validateOffstationRow(off())).toBeNull();
    expect(validateOffstationRow(off({ locationNote: "ก".repeat(81) }))?.note).toMatch(/80/);
  });
  it("ไม่ต้องมีเลขจุด/เหยื่อ — ฟอร์มที่มีแต่แถวนอกสถานีผ่านตรวจ · แถวไม่ครบบล็อก", () => {
    expect(validateForm(base({ findings: [off()] }), ctx).missing).toEqual([]);
    expect(validateForm(base({ findings: [off({ locationSpot: "" })] }), ctx).missing.some((m) => m.field === "findings")).toBe(true);
  });
  it("แถวสถานีเดิมยังตรวจเลขจุดเหมือนเดิม และจุดซ้ำนับเฉพาะแถวสถานี", () => {
    const v = validateForm(base({ findings: [stationRow({ key: "a", noText: "1" }), off(), stationRow({ key: "b", noText: "1" })] }), ctx);
    expect(v.findings.b?.no).toContain("อยู่ในรายการแล้ว");
    expect(v.findings.o1).toBeUndefined();
  });
});

describe("payload offstation_findings", () => {
  it("ส่งคีย์ทุกครั้ง ([] เมื่อไม่มี) · แถวนอกสถานีไม่เกิด point_checks / ไม่นับ F", () => {
    const none = buildServicePayload(base({ findings: [stationRow()] }), "k1", CARD);
    expect(none.ok && none.payload.offstation_findings).toEqual([]);
    const r = buildServicePayload(base({ findings: [off({ locationNote: " หน้าบ้าน ", locationKind: "outdoor", locationSpot: "tree", group: "garden", powderText: "3" })] }), "k1", CARD);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.point_checks).toEqual([]);
    expect(r.payload.offstation_findings).toEqual([
      { location_kind: "outdoor", location_spot: "tree", location_note: "หน้าบ้าน", termite_group: "garden", powder_points: 3, ag_work_id: null },
    ]);
  });
  it("ปลวกใต้ดิน: ไม่มีเคมีผง · ผูกกล่อง AG เมื่องานยังอยู่ในฟอร์ม · งานถูกเอาออก = ag_work_id null (กัน OF002) · สวนไม่ผูก", () => {
    const row = off({ agWorkId: "w-ag" });
    const work = { id: "w-ag", kind: "added" as const, type: "AG" as const, noText: "2", detail: "", label: "ในอาคาร · ผนัง/วงกบ" };
    const linked = buildServicePayload(base({ findings: [row], works: [work] }), "k1", CARD);
    expect(linked.ok && linked.payload.offstation_findings[0]).toMatchObject({ termite_group: "subterranean", powder_points: null, ag_work_id: "w-ag" });
    const removed = buildServicePayload(base({ findings: [row], works: [] }), "k1", CARD);
    expect(removed.ok && removed.payload.offstation_findings[0]?.ag_work_id).toBeNull();
    expect(buildOffstationPayload({ findings: [{ ...row, group: "garden", powderText: "2" }] }, new Set(["w-ag"]))[0]?.ag_work_id).toBeNull();
  });
  it("แก้การเข้าเดิม: ส่ง id เดิมกลับ · ลบแถวทั้งหมด = []", () => {
    const withId = buildOffstationPayload({ findings: [off({ dbId: "11111111-1111-4111-8111-111111111111" })] }, new Set());
    expect(withId[0]?.id).toBe("11111111-1111-4111-8111-111111111111");
    expect(buildOffstationPayload({ findings: [] }, new Set())).toEqual([]);
  });
});

describe("โหลดการเข้าเดิม", () => {
  it("offstationFindings จากฐานข้อมูล → แถวนอกสถานี (เก็บ id) ต่อท้ายแถวสถานี", () => {
    const detail: ContractDetail = { contractId: "c1", stations: CARD, stationsTruncated: false, oldStations: [], visitsInMonth: [], lastTeamIds: [], agHistory: [] };
    const visit: LoadedVisit = {
      id: "v1",
      visitDate: "2026-12-01",
      visitType: "routine",
      startTime: "09:00",
      endTime: "10:00",
      teamIds: ["tA"],
      checks: [],
      works: [],
      removedStationIds: [],
      internalInspection: true,
      offstationFindings: [
        { id: "of1", locationKind: "outdoor", locationSpot: "tree", locationNote: "มะม่วง", termiteGroup: "garden", powderPoints: 3, agWorkId: null },
      ],
    };
    const f = formFromVisit(detail, visit);
    const o = offstationFindings(f);
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ locationKind: "outdoor", locationSpot: "tree", locationNote: "มะม่วง", group: "garden", powderText: "3", dbId: "of1" });
  });
});

describe("ข้อความ", () => {
  it("ป้ายกล่อง AG ที่ติดจากปุ่มลัด ≤ 40 ตัว · สรุปแถว", () => {
    expect(agLabelFor(off({ locationNote: "วงกบประตูครัว" }))).toBe("ในอาคาร · ผนัง/วงกบ · วงกบประตูครัว");
    expect(agLabelFor(off({ locationNote: "ก".repeat(80) })).length).toBeLessThanOrEqual(40);
    expect(offstationSummaryText({ locationKind: "outdoor", locationSpot: "tree", termiteGroup: "garden", powderPoints: 3 })).toBe("นอกอาคาร · ต้นไม้ · ปลวกสวน · เคมีผง 3 จุด");
  });
  it("แปล error: OF001 / OF002 (บอกลำดับรายการ) · VI001", () => {
    const e = (code: string, details: string | null) => describeServiceError({ code, message: "x", details, statusCode: 400 } as never).message;
    expect(e("OF001", "2")).toMatch(/ที่ 2/);
    expect(e("OF002", "1")).toMatch(/ที่ 1/);
    expect(e("VI001", null)).toBe("กรุณาระบุสาเหตุที่ไม่ได้เข้าตรวจภายใน");
  });
});
