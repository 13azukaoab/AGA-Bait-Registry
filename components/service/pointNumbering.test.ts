/**
 * เทสต์ "เลขจุดตามการ์ดงานระบบเหยื่อ" (แบบง่าย · เจ้าของตัดสิน 9 ธ.ค. 2026) — ข้อมูลสมมติล้วน ไม่มีชื่อลูกค้าจริง
 * ⏳ ส่วน payload (pointPayload) เป็นรูปแบบชั่วคราว รอ contract ใหม่ของ BE — แก้เทสต์ชุดนั้นพร้อมกันเมื่อได้ contract
 */
import { describe, expect, it } from "vitest";

import { buildPayload } from "./buildPayload";
import { describeServiceError } from "./errors";
import { formFromVisit } from "./formState";
import { baselineStations, buildPointModel, plannedStations, savedWorkPoints } from "./pointIndex";
import { buildServicePayload, hasPointData, isAddedCountWork, isPointNosWork, toLegacyPayload } from "./pointPayload";
import {
  parseAddedCount,
  parseTimberUnknown,
  pointLabel,
  TIMBER_UNKNOWN_UNIT,
  timberUnknownPieces,
  timberUnknownPoints,
  timberUnknownUnitWord,
  unboundLabel,
} from "./pointText";
import { buildInitPlan, emptySetup } from "./setup";
import type { ContractDetail, FindingRow, FormState, LoadedVisit, StationRow, WorkRow } from "./types";
import { validateForm } from "./validate";

const st = (
  id: string,
  type: StationRow["type"],
  no: number,
  pointNo: number | null,
  status: StationRow["status"] = "active",
): StationRow => ({ id, type, no, status, pointLabel: "", installBaitG: null, installedAt: null, pointNo });

/** การ์ดสมมติ 7 จุด = IC IC IG IC IG IC IC (ตัวอย่างในโจทย์) · เลขภายใน (no) นับต่อชนิด */
const CARD: StationRow[] = [
  st("c1", "IC", 1, 1),
  st("c2", "IC", 2, 2),
  st("g1", "IG", 1, 3),
  st("c3", "IC", 3, 4),
  st("g2", "IG", 2, 5),
  st("c4", "IC", 4, 6),
  st("c5", "IC", 5, 7),
  st("a1", "AG", 1, null),
];

function baseForm(over: Partial<FormState> = {}): FormState {
  return {
    visitId: "00000000-0000-4000-8000-000000000009",
    isExisting: false,
    teamIds: ["t1"],
    visitDate: "2026-12-09",
    timeIn: "09:00",
    timeOut: "10:00",
    visitType: "routine",
    normal: false,
    findings: [],
    timbers: [],
    works: [],
    ag: [],
    skipAllAg: false,
    setup: emptySetup(),
    timberUnknownIg: "",
    timberUnknownIc: "",
    ...over,
  };
}

const finding = (over: Partial<FindingRow> = {}): FindingRow => ({
  key: "f1",
  type: "IG",
  noText: "5",
  group: "subterranean",
  baitSelect: "100",
  baitCustom: "",
  eaten: "50",
  powderText: "",
  ...over,
});
const work = (over: Partial<WorkRow>): WorkRow => ({ id: "w1", kind: "cap_replaced", type: "IG", noText: "4", detail: "", ...over });

// ───────────────────────── pointText ─────────────────────────

describe("pointText — ป้าย / หน่วยไม้ไม่ทราบจุด", () => {
  it("ป้ายจุด และสถานีที่ไม่มีเลขจุด (ไม่โชว์ IG-1/IC-3)", () => {
    expect(pointLabel(4, "IG")).toBe("จุด 4 (IG)");
    expect(unboundLabel("IC")).toBe("IC ยังไม่ระบุจุด");
  });
  it("ไม้ไม่ทราบจุดกรอกเป็น 'ชิ้น' (เจ้าของตัดสิน) · เปลี่ยนหน่วยได้ที่ค่าคงที่เดียว", () => {
    expect(TIMBER_UNKNOWN_UNIT).toBe("piece");
    expect(timberUnknownUnitWord()).toBe("ชิ้น");
    expect(timberUnknownPieces("IG", 3)).toBe(3);
    expect(timberUnknownPoints(3)).toBeNull();
    // ถ้าวันหลังเปลี่ยนเป็น "จุด": IG 1 จุด = 2 ชิ้น · IC 1 จุด = 1 ชิ้น
    expect(timberUnknownPieces("IG", 3, "point")).toBe(6);
    expect(timberUnknownPieces("IC", 3, "point")).toBe(3);
    expect(timberUnknownUnitWord("point")).toBe("จุด");
  });
  it("parseTimberUnknown: ว่าง = 0 · 0–500 · ผิด = null", () => {
    expect(parseTimberUnknown("")).toBe(0);
    expect(parseTimberUnknown(undefined)).toBe(0);
    expect(parseTimberUnknown(" 12 ")).toBe(12);
    for (const bad of ["-1", "1.5", "abc", "501"]) expect(parseTimberUnknown(bad)).toBeNull();
  });
  it("parseAddedCount: จำนวนเต็ม 1–500", () => {
    expect(parseAddedCount("2")).toBe(2);
    for (const bad of ["", "0", "501", "3, 5", "x"]) expect(parseAddedCount(bad)).toBeNull();
  });
});

// ───────────────────────── pointIndex ─────────────────────────

describe("pointIndex — รวม / จุดที่ใช้งาน", () => {
  it("การ์ด 7 จุด · จุดของสถานีหายยังนับรวม แต่ไม่อยู่ใน inUse", () => {
    const m = buildPointModel([...CARD.slice(0, 6), st("c5", "IC", 5, 7, "lost")]);
    expect(m.total).toBe(7);
    expect(m.inUse.has(7)).toBe(false);
    expect([...m.inUse].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("ตั้งสถานีครั้งแรก IG 2 + IC 5 = จุด 1–7 · Renew คงเลขจุดเดิมแล้วต่อท้าย", () => {
    const plan = buildInitPlan({ ...emptySetup(), igCount: "2", icCount: "5" }, false, []);
    const m = buildPointModel(plannedStations(plan, []));
    expect(m.total).toBe(7);
    expect(m.inUse.size).toBe(7);

    const old = [st("o1", "IG", 1, 1), st("o2", "IC", 1, 2)];
    const renew = buildInitPlan({ ...emptySetup(), extraIg: "1" }, true, old);
    const planned = plannedStations(renew, old);
    expect(planned.map((s) => s.pointNo)).toEqual([1, 2, 3]);
  });
  it("baselineStations: แก้การเข้าเดิม — ตัดสถานีที่ฝังในการเข้านี้ · คืนสถานีที่การเข้านี้ทำหาย", () => {
    const stations = [st("g1", "IG", 1, 1), st("g2", "IG", 2, 2, "lost"), st("g3", "IG", 3, 3)];
    const base = baselineStations(stations, [
      { id: "a", kind: "added", stationType: "IG", stationNos: [3], detail: "" },
      { id: "b", kind: "lost", stationType: "IG", stationNos: [2], detail: "x" },
    ]);
    const m = buildPointModel(base);
    expect([...m.inUse].sort()).toEqual([1, 2]);
  });
  it("savedWorkPoints: เลขภายในของงานเดิม → เลขจุด · แปลงไม่ได้ = null (แถวล็อก)", () => {
    expect(savedWorkPoints(CARD, { id: "w", kind: "cap_replaced", stationType: "IC", stationNos: [3, 5], detail: "" })).toEqual([4, 7]);
    expect(savedWorkPoints([st("x", "IG", 1, null)], { id: "w", kind: "other", stationType: "IG", stationNos: [1], detail: "" })).toBeNull();
    // หาย: เลขภายในชี้ได้หลายสถานีที่หายแล้วและเลขจุดต่างกัน = กำกวม
    const amb = [st("p", "IC", 6, 6, "lost"), st("q", "IC", 6, 9, "lost")];
    expect(savedWorkPoints(amb, { id: "w", kind: "lost", stationType: "IC", stationNos: [6], detail: "" })).toBeNull();
  });
});

// ───────────────────────── validate ─────────────────────────

describe("validateForm — โจทย์จริง: พิมพ์ 'IG 4' ไม่บล็อกฟอร์มอีก", () => {
  const ctx = { stations: CARD, savedWorks: [], needsSetup: false, plan: null, month: "2026-12" };
  it("จุด 4 บนการ์ดเป็น IC แต่กรอก IG → บันทึกได้ (ชนิดตามแถว ไม่เตือน)", () => {
    const r = validateForm(baseForm({ findings: [finding({ noText: "4" })] }), ctx);
    expect(r.missing).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
  it("ไม้ไม่ทราบจุดผิดรูปแบบ = บล็อก + ข้อความใต้ช่อง", () => {
    const r = validateForm(baseForm({ timberUnknownIg: "abc", timberUnknownIc: "3" }), ctx);
    expect(r.timberUnknown?.ig).toBeTruthy();
    expect(r.timberUnknown?.ic).toBeUndefined();
    expect(r.missing.some((m) => m.field === "timbers")).toBe(true);
  });
});

// ───────────────────────── pointPayload (⏳ รูปแบบชั่วคราว) ─────────────────────────

describe("buildServicePayload — ⏳ รูปแบบชั่วคราว รอ contract ใหม่", () => {
  it("พบปลวก + เปลี่ยนไม้ ของจุดเดียวกันรวมเป็นแถวเดียว · ส่ง point_no + entered_type · ไม่ส่ง checks ของ IG/IC", () => {
    const r = buildServicePayload(
      baseForm({ findings: [finding({ noText: "5" })], timbers: [{ key: "t", type: "IG", noText: "5, 3" }] }),
      "k1",
      CARD,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.point_checks).toEqual([
      expect.objectContaining({ point_no: 3, entered_type: "IG", termite_group: null, timber_replaced: true }),
      expect.objectContaining({
        point_no: 5,
        entered_type: "IG",
        termite_group: "subterranean",
        bait_added_g: 100,
        bait_eaten_pct: 50,
        timber_replaced: true,
      }),
    ]);
    expect(r.payload.checks).toEqual([]);
  });
  it("จุดเดียวกันคนละชนิดในฟอร์ม = error ไม่ส่ง", () => {
    const r = buildServicePayload(baseForm({ findings: [finding({ noText: "5" })], timbers: [{ key: "t", type: "IC", noText: "5" }] }), "k1", CARD);
    expect(r.ok).toBe(false);
  });
  it("งานซ่อม IG/IC ส่ง point_nos (ไม่มี station_nos) · ฝังเพิ่มส่ง count · AG ยังส่ง station_nos", () => {
    const r = buildServicePayload(
      baseForm({
        works: [
          work({ id: "add", kind: "added", type: "IC", noText: "2" }),
          work({ id: "lost", kind: "lost", type: "IC", noText: "6", detail: "หาย" }),
          work({ id: "ag", kind: "added", type: "AG", noText: "2" }),
        ],
      }),
      "k1",
      CARD,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const byId = new Map(r.payload.works.map((w) => [w.id, w]));
    const lost = byId.get("lost")!;
    expect(isPointNosWork(lost) && lost.point_nos).toEqual([6]);
    expect("station_nos" in lost).toBe(false);
    const add = byId.get("add")!;
    expect(isAddedCountWork(add) && add.count).toBe(2);
    expect("station_nos" in add || "point_nos" in add).toBe(false);
    expect(byId.get("ag")).toMatchObject({ station_nos: [2] });
    // ไม่ใช่ฝังใหม่ก่อน ฝังใหม่
    expect(r.payload.works.map((w) => w.id)).toEqual(["lost", "add", "ag"]);
  });
  it("งานที่โหลดมาและไม่ได้แก้ ส่ง station_nos เดิมเป๊ะ · แก้ข้อความแล้วเปลี่ยนเป็น point_nos", () => {
    const saved = { kind: "cap_replaced" as const, type: "IC" as const, stationNos: [3, 5], noText: "4, 7", locked: false };
    const same = buildServicePayload(baseForm({ works: [work({ type: "IC", noText: "4, 7", saved })] }), "k1", CARD);
    expect(same.ok && same.payload.works[0]).toMatchObject({ station_nos: [3, 5] });
    const edited = buildServicePayload(baseForm({ works: [work({ type: "IC", noText: "4", saved })] }), "k1", CARD);
    expect(edited.ok && edited.payload.works[0]).toMatchObject({ point_nos: [4] });
    const locked = buildServicePayload(
      baseForm({ works: [work({ type: "IG", noText: "", saved: { ...saved, type: "IG", noText: "", locked: true } })] }),
      "k1",
      CARD,
    );
    expect(locked.ok && locked.payload.works[0]).toMatchObject({ station_nos: [3, 5] });
  });
  it("ผลเดิมที่ไม่มีเลขจุด ส่งเป็น checks ตาม station_id (ไม่ปนกับ point_checks)", () => {
    const r = buildServicePayload(
      baseForm({
        findings: [finding({ noText: "", legacyStationId: "old-ig" })],
        timbers: [{ key: "t", type: "IG", noText: "", legacyStationIds: ["old-ig", "old-ig2"] }],
      }),
      "k1",
      CARD,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.point_checks).toEqual([]);
    expect(r.payload.checks).toEqual([
      expect.objectContaining({ station_id: "old-ig", termite_group: "subterranean", timber_replaced: true }),
      expect.objectContaining({ station_id: "old-ig2", termite_group: null, timber_replaced: true }),
    ]);
  });
  it("timber_unknown ส่งทุกครั้งเมื่อฟอร์มมีช่อง (0 ได้) · ฟอร์มไม่มีช่อง = ไม่ส่ง · ผิดรูปแบบ = error", () => {
    const r = buildServicePayload(baseForm({ timberUnknownIg: "4" }), "k1", CARD);
    expect(r.ok && r.payload.timber_unknown).toEqual({ ig: 4, ic: 0 });
    const none = buildServicePayload(baseForm({ timberUnknownIg: undefined, timberUnknownIc: undefined }), "k1", CARD);
    expect(none.ok && "timber_unknown" in none.payload).toBe(false);
    expect(buildServicePayload(baseForm({ timberUnknownIc: "x" }), "k1", CARD).ok).toBe(false);
  });
  it("หัวฟอร์ม/กล่อง AG เหมือน buildPayload เดิม (/bait ไม่กระทบ)", () => {
    const form = baseForm();
    const a = buildServicePayload(form, "k1", CARD);
    const b = buildPayload(form, "k1", CARD);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    const { point_checks, timber_unknown, ...rest } = a.payload;
    expect(point_checks).toEqual([]);
    expect(timber_unknown).toEqual({ ig: 0, ic: 0 });
    expect(rest).toEqual(b.payload);
  });
  it("บริการชดเชย: มีข้อมูลเลขจุด → toLegacyPayload = null (ไม่ส่งให้ข้อมูลหายเงียบ) · ไม่มี = payload เดิม", () => {
    const withPoints = buildServicePayload(baseForm({ findings: [finding()] }), "k1", CARD);
    expect(withPoints.ok && hasPointData(withPoints.payload)).toBe(true);
    expect(withPoints.ok && toLegacyPayload(withPoints.payload)).toBeNull();
    const unknownOnly = buildServicePayload(baseForm({ timberUnknownIc: "2" }), "k1", CARD);
    expect(unknownOnly.ok && toLegacyPayload(unknownOnly.payload)).toBeNull();
    const plain = buildServicePayload(baseForm(), "k1", CARD);
    const legacy = buildPayload(baseForm(), "k1", CARD);
    expect(plain.ok && toLegacyPayload(plain.payload)).toEqual(legacy.ok && legacy.payload);
  });
});

// ───────────────────────── errors (⏳ รหัสรอ contract ใหม่) ─────────────────────────

describe("errors — SP", () => {
  it("SP001 แสดงจำนวนจุดจาก DETAIL · SP005 = บั๊กหน้าจอ", () => {
    expect(describeServiceError({ code: "SP001", details: "7" })).toEqual({
      message: expect.stringContaining("มี 7 จุด"),
      isBug: false,
    });
    expect(describeServiceError({ code: "SP001", details: null }).message).not.toContain("มี ");
    expect(describeServiceError({ code: "SP005" }).isBug).toBe(true);
  });
});

// ───────────────────────── formFromVisit (แก้การเข้าเดิม) ─────────────────────────

describe("formFromVisit — แก้การเข้าเดิม", () => {
  const detail: ContractDetail = {
    contractId: "k1",
    stations: [...CARD, st("old", "IG", 9, null)],
    stationsTruncated: false,
    oldStations: [],
    visitsInMonth: [],
    lastTeamIds: [],
    agHistory: [],
  };
  const visit: LoadedVisit = {
    id: "v1",
    visitDate: "2026-12-09",
    visitType: "routine",
    startTime: "09:00",
    endTime: "10:00",
    teamIds: ["t1"],
    removedStationIds: [],
    timberUnknownIg: 3,
    timberUnknownIc: 0,
    checks: [
      { stationId: "c3", checked: true, termiteGroup: "garden", termiteCaste: null, baitAddedG: null, baitEatenPct: null, powderPoints: 2, timberReplaced: true, followUpNo: null },
      { stationId: "old", checked: true, termiteGroup: "subterranean", termiteCaste: null, baitAddedG: 50, baitEatenPct: null, powderPoints: null, timberReplaced: true, followUpNo: null },
    ],
    works: [
      { id: "wa", kind: "added", stationType: "IG", stationNos: [1, 2], detail: "" },
      { id: "wb", kind: "cap_replaced", stationType: "IC", stationNos: [5], detail: "" },
      { id: "wc", kind: "other", stationType: "IG", stationNos: [9], detail: "x" },
    ],
  };
  const f = formFromVisit(detail, visit);
  it("ผลตรวจ: สถานีมีเลขจุด → แถวตามเลขจุด · ไม่มีเลขจุด → แถวล็อกตาม station_id", () => {
    expect(f.findings.map((x) => [x.noText, x.type, x.legacyStationId ?? null])).toEqual([
      ["4", "IC", null],
      ["", "IG", "old"],
    ]);
    expect(f.timbers).toEqual([
      expect.objectContaining({ type: "IC", noText: "4" }),
      expect.objectContaining({ type: "IG", legacyStationIds: ["old"] }),
    ]);
  });
  it("งานซ่อม: ฝังเพิ่ม IG/IC = จำนวน · งานอื่น = เลขจุด · แปลงไม่ได้ = ล็อก · เก็บ station_nos เดิม", () => {
    expect(f.works.map((w) => [w.id, w.noText, w.saved?.locked])).toEqual([
      ["wa", "2", false],
      ["wb", "7", false],
      ["wc", "", true],
    ]);
    expect(f.works[1]?.saved?.stationNos).toEqual([5]);
  });
  it("ไม้ไม่ทราบจุดโหลดค่าเดิม (0 = ช่องว่าง)", () => {
    expect([f.timberUnknownIg, f.timberUnknownIc]).toEqual(["3", ""]);
  });
  it("โหลดแล้วบันทึกซ้ำโดยไม่แก้ = ส่งผลเดิมครบ (point_checks + checks เดิม + station_nos เดิม)", () => {
    const r = buildServicePayload({ ...f, skipAllAg: true }, "k1", detail.stations);
    expect(r.ok ? "" : r.error).toBe("");
    if (!r.ok) return;
    expect(r.payload.point_checks).toEqual([expect.objectContaining({ point_no: 4, entered_type: "IC", powder_points: 2, timber_replaced: true })]);
    expect(r.payload.checks).toEqual([expect.objectContaining({ station_id: "old", bait_added_g: 50, timber_replaced: true })]);
    expect(r.payload.works.map((w) => ("station_nos" in w ? w.station_nos : null))).toEqual([[5], [9], [1, 2]]);
    expect(r.payload.timber_unknown).toEqual({ ig: 3, ic: 0 });
  });
});
