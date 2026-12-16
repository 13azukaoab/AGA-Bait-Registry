/**
 * เทสต์ "เลขจุดตามการ์ดงานระบบเหยื่อ" (แบบง่าย · contract docs/2026-12-09_service-point-numbering-contract.md)
 * ข้อมูลสมมติล้วน ไม่มีชื่อลูกค้าจริง
 */
import { describe, expect, it } from "vitest";

import { buildPayload } from "./buildPayload";
import { describeServiceError } from "./errors";
import { formFromVisit } from "./formState";
import { baselineStations, buildPointModel, nextAddedPoints, plannedStations } from "./pointIndex";
import { addedStartTotal, buildServicePayload, isPointNosWork } from "./pointPayload";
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
import type { ContractDetail, FindingRow, FormState, LoadedVisit, StationRow, WorkRow, WorkRowDb } from "./types";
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
    internalInspection: true,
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
  it("parseTimberUnknown: ว่าง = 0 · 0–1000 (ตาม DB) · ผิด = null", () => {
    expect(parseTimberUnknown("")).toBe(0);
    expect(parseTimberUnknown(undefined)).toBe(0);
    expect(parseTimberUnknown(" 12 ")).toBe(12);
    expect(parseTimberUnknown("1000")).toBe(1000);
    for (const bad of ["-1", "1.5", "abc", "1001"]) expect(parseTimberUnknown(bad)).toBeNull();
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
  it("baselineStations: แก้การเข้าเดิม — ตัดสถานีที่ฝังในการเข้านี้ · คืนสถานีที่การเข้านี้ทำหาย (by_point = เลขจุด · เดิม = เลขต่อชนิด)", () => {
    const stations = [st("g1", "IG", 1, 1), st("g2", "IG", 2, 2, "lost"), st("g3", "IG", 3, 5), st("c1", "IC", 1, 4, "lost")];
    const saved = [
      { id: "a", kind: "added" as const, stationType: "IG" as const, stationNos: [5], detail: "", byPoint: true },
      { id: "b", kind: "lost" as const, stationType: "IG" as const, stationNos: [2], detail: "x", byPoint: true },
      { id: "c", kind: "lost" as const, stationType: "IC" as const, stationNos: [1], detail: "x", byPoint: false },
    ];
    const m = buildPointModel(stations, baselineStations(stations, saved));
    expect([...m.inUse].sort()).toEqual([1, 2, 4]);
    expect(m.total).toBe(5); // N = เลขจุดมากสุดของสถานีปัจจุบัน (ตรงกับ RPC)
  });
  it("nextAddedPoints: N+1… ต่อกันตามลำดับแถว", () => {
    expect(nextAddedPoints(7, [2, 1])).toEqual([[8, 9], [10]]);
    expect(nextAddedPoints(0, [])).toEqual([]);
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

// ───────────────────────── pointPayload (contract §4) ─────────────────────────

describe("buildServicePayload — contract §4", () => {
  it("พบปลวก + เปลี่ยนไม้ ของจุดเดียวกันรวมเป็นแถวเดียว · { point_no, type } ไม่มี station_id · IG/IC ไม่อยู่ใน checks", () => {
    const r = buildServicePayload(
      baseForm({ findings: [finding({ noText: "5" })], timbers: [{ key: "t", type: "IG", noText: "5, 3" }] }),
      "k1",
      CARD,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.point_checks).toEqual([
      expect.objectContaining({ point_no: 3, type: "IG", termite_group: null, timber_replaced: true }),
      expect.objectContaining({ point_no: 5, type: "IG", termite_group: "subterranean", bait_added_g: 100, bait_eaten_pct: 50, timber_replaced: true }),
    ]);
    for (const c of r.payload.point_checks) expect("station_id" in c).toBe(false);
    expect(r.payload.checks).toEqual([]);
  });
  it("การ์ด 7 จุด (IC IC IG IC IG IC IC): กรอกจุด 3, 5 เป็น IG ผ่าน แม้ระบบตั้ง IG ไว้ที่จุด 1–2", () => {
    const setupLike = [
      st("g1", "IG", 1, 1),
      st("g2", "IG", 2, 2),
      st("c1", "IC", 1, 3),
      st("c2", "IC", 2, 4),
      st("c3", "IC", 3, 5),
      st("c4", "IC", 4, 6),
      st("c5", "IC", 5, 7),
    ];
    const form = baseForm({
      findings: [finding({ key: "a", noText: "3" }), finding({ key: "b", noText: "5", group: "garden", powderText: "2" })],
    });
    const v = validateForm(form, { stations: setupLike, savedWorks: [], needsSetup: false, plan: null, month: "2026-12" });
    expect(v.missing).toEqual([]);
    expect(v.warnings).toEqual([]);
    const r = buildServicePayload(form, "k1", setupLike);
    expect(r.ok && r.payload.point_checks.map((c) => [c.point_no, c.type])).toEqual([
      [3, "IG"],
      [5, "IG"],
    ]);
  });
  it("จุดเดียวกันคนละชนิดในฟอร์ม = error ไม่ส่ง", () => {
    const r = buildServicePayload(baseForm({ findings: [finding({ noText: "5" })], timbers: [{ key: "t", type: "IC", noText: "5" }] }), "k1", CARD);
    expect(r.ok).toBe(false);
  });
  it("งานซ่อม IG/IC ส่ง point_nos + id · ฝังเพิ่มใหม่ = N+1… ตามลำดับแถว · AG ยังส่ง station_nos · ไม่มีงานไหนส่งทั้งคู่", () => {
    const r = buildServicePayload(
      baseForm({
        works: [
          work({ id: "add1", kind: "added", type: "IC", noText: "2" }),
          work({ id: "lost", kind: "lost", type: "IC", noText: "6", detail: "หาย" }),
          work({ id: "add2", kind: "added", type: "IG", noText: "1" }),
          work({ id: "ag", kind: "added", type: "AG", noText: "2" }),
        ],
      }),
      "k1",
      CARD,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const byId = new Map(r.payload.works.map((w) => [w.id, w]));
    expect(byId.get("lost")).toMatchObject({ point_nos: [6], station_type: "IC" });
    expect(byId.get("add1")).toMatchObject({ point_nos: [8, 9], station_type: "IC" });
    expect(byId.get("add2")).toMatchObject({ point_nos: [10], station_type: "IG" });
    expect(byId.get("ag")).toMatchObject({ station_nos: [2] });
    for (const w of r.payload.works) expect("point_nos" in w && "station_nos" in w).toBe(false);
    // ไม่ใช่ฝังใหม่ก่อน ฝังใหม่ (คงลำดับในกลุ่ม)
    expect(r.payload.works.map((w) => w.id)).toEqual(["lost", "add1", "add2", "ag"]);
  });
  it("N นับสถานีหาย/ถอนด้วย (เลขค้างบนการ์ด) → ฝังเพิ่มต่อจากเลขมากสุดทุกสถานะ", () => {
    const withLost = [...CARD, st("c9", "IC", 9, 12, "lost")];
    const r = buildServicePayload(baseForm({ works: [work({ id: "a", kind: "added", type: "IG", noText: "1" })] }), "k1", withLost);
    expect(r.ok && r.payload.works[0]).toMatchObject({ point_nos: [13] });
  });
  it("แก้การเข้าเดิม: by_point แก้ได้ → point_nos ใหม่ · ฝังเพิ่มล็อก → point_nos เดิม · งานเลขต่อชนิดเดิม → station_nos เดิมเป๊ะ (kind/type เดิม)", () => {
    const ref = (o: Partial<WorkRow["saved"]> & { stationNos: number[] }) => ({
      kind: "cap_replaced" as const,
      type: "IC" as const,
      byPoint: true,
      noText: o.stationNos.join(", "),
      locked: false,
      ...o,
    });
    const r = buildServicePayload(
      baseForm({
        works: [
          work({ id: "bp", type: "IC", noText: "4", saved: ref({ stationNos: [4, 7], noText: "4, 7" }) }),
          work({ id: "ad", kind: "added", type: "IG", noText: "8", saved: ref({ kind: "added", type: "IG", stationNos: [8], locked: true }) }),
          work({ id: "old", type: "IG", noText: "3", saved: ref({ type: "IG", byPoint: false, stationNos: [2, 3], locked: true }) }),
        ],
      }),
      "k1",
      [...CARD, st("g8", "IG", 3, 8)],
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const byId = new Map(r.payload.works.map((w) => [w.id, w]));
    expect(byId.get("bp")).toMatchObject({ point_nos: [4] });
    expect(byId.get("ad")).toMatchObject({ point_nos: [8], kind: "added" });
    expect(byId.get("old")).toMatchObject({ station_nos: [2, 3], kind: "cap_replaced", station_type: "IG" });
    expect(isPointNosWork(byId.get("old")!)).toBe(false);
  });
  it("timber_unknown = { ig_pcs, ic_pcs } (ชิ้น) ส่งทุกครั้งเมื่อฟอร์มมีช่อง · ไม่มีช่อง = ไม่ส่ง · ผิดรูปแบบ = error", () => {
    const r = buildServicePayload(baseForm({ timberUnknownIg: "4" }), "k1", CARD);
    expect(r.ok && r.payload.timber_unknown).toEqual({ ig_pcs: 4, ic_pcs: 0 });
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
    const { point_checks, timber_unknown, offstation_findings, ig_ic_all_normal, ...rest } = a.payload;
    expect(point_checks).toEqual([]);
    // M72: คีย์เฉพาะ /service (ไม่กดปกติ + ไม่มีรายการ = false) · /bait ไม่มีคีย์นี้
    expect(ig_ic_all_normal).toBe(false);
    expect(offstation_findings).toEqual([]);
    expect(timber_unknown).toEqual({ ig_pcs: 0, ic_pcs: 0 });
    expect(rest).toEqual(b.payload);
  });
});

// ───────────────────────── errors (contract §4 Error) ─────────────────────────

describe("errors — เลขจุด", () => {
  it("SP001 แสดง N · SP003 แสดงเลขที่ควรเริ่ม · SV001 แสดงจุดจาก DETAIL · SP005 = บั๊กหน้าจอ", () => {
    expect(describeServiceError({ code: "SP001", details: "7" })).toEqual({ message: expect.stringContaining("มี 7 จุด"), isBug: false });
    expect(describeServiceError({ code: "SP001", details: null }).message).not.toContain("มี ");
    expect(describeServiceError({ code: "SP003", details: "8" })).toEqual({ message: expect.stringContaining("เริ่มที่จุด 8"), isBug: false });
    const sv = describeServiceError({ code: "SV001", details: "จุด 4 หายหรือถอนออกแล้ว" });
    expect(sv.message).toContain("(จุด 4 หายหรือถอนออกแล้ว)");
    expect(describeServiceError({ code: "SV001" }).message).not.toContain("หายหรือถอนออกแล้ว)");
    expect(describeServiceError({ code: "SP005" }).isBug).toBe(true);
    // SP002 ไม่มีแล้ว → ข้อความทั่วไป
    expect(describeServiceError({ code: "SP002" }).message).not.toContain("ผูก");
  });
});

// ───────────────────────── formFromVisit (แก้การเข้าเดิม) ─────────────────────────

describe("formFromVisit — แก้การเข้าเดิม", () => {
  const detail: ContractDetail = {
    contractId: "k1",
    stations: [...CARD, st("g8", "IG", 3, 8)],
    stationsTruncated: false,
    oldStations: [],
    visitsInMonth: [],
    lastTeamIds: [],
    agHistory: [],
  };
  const chk = (stationId: string, o: Partial<LoadedVisit["checks"][number]>): LoadedVisit["checks"][number] => ({
    stationId,
    checked: true,
    termiteGroup: null,
    termiteCaste: null,
    baitAddedG: null,
    baitEatenPct: null,
    powderPoints: null,
    timberReplaced: false,
    followUpNo: null,
    ...o,
  });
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
      chk("c3", { termiteGroup: "garden", powderPoints: 2, timberReplaced: true, enteredType: "IG" }),
      chk("c4", { timberReplaced: true }),
    ],
    works: [
      { id: "wa", kind: "added", stationType: "IG", stationNos: [8], detail: "", byPoint: true },
      { id: "wb", kind: "cap_replaced", stationType: "IC", stationNos: [6, 7], detail: "", byPoint: true },
      { id: "wc", kind: "other", stationType: "IG", stationNos: [2], detail: "x", byPoint: false },
    ],
  };
  const f = formFromVisit(detail, visit);
  it("ผลตรวจ → แถวตามเลขจุด · ชนิด = entered_type ไม่มีก็ใช้ชนิดสถานี", () => {
    expect(f.findings.map((x) => [x.noText, x.type])).toEqual([["4", "IG"]]);
    expect(f.timbers).toEqual([
      expect.objectContaining({ type: "IG", noText: "4" }),
      expect.objectContaining({ type: "IC", noText: "6" }),
    ]);
  });
  it("งาน: by_point แก้ได้ · ฝังเพิ่ม by_point แก้จำนวนได้ (noText = จำนวน) · เลขต่อชนิดเดิมล็อก", () => {
    expect(f.works.map((w) => [w.id, w.noText, w.saved?.byPoint, w.saved?.locked])).toEqual([
      ["wa", "1", true, false],
      ["wb", "6-7", true, false],
      ["wc", "2", false, true],
    ]);
  });
  it("ไม้ไม่ทราบจุด (ชิ้น) โหลดค่าเดิม (0 = ช่องว่าง)", () => {
    expect([f.timberUnknownIg, f.timberUnknownIc]).toEqual(["3", ""]);
  });
  it("โหลดแล้วบันทึกซ้ำโดยไม่แก้ = ส่งผลเดิมครบ (เลขจุด + ชนิดที่กรอก · งานเดิมเลขเดิม)", () => {
    const r = buildServicePayload({ ...f, skipAllAg: true }, "k1", detail.stations);
    expect(r.ok ? "" : r.error).toBe("");
    if (!r.ok) return;
    expect(r.payload.point_checks).toEqual([
      expect.objectContaining({ point_no: 4, type: "IG", powder_points: 2, timber_replaced: true }),
      expect.objectContaining({ point_no: 6, type: "IC", termite_group: null, timber_replaced: true }),
    ]);
    expect(r.payload.works).toEqual([
      expect.objectContaining({ id: "wb", point_nos: [6, 7] }),
      expect.objectContaining({ id: "wc", station_nos: [2], kind: "other", station_type: "IG" }),
      expect.objectContaining({ id: "wa", point_nos: [8], kind: "added" }),
    ]);
    expect(r.payload.timber_unknown).toEqual({ ig_pcs: 3, ic_pcs: 0 });
  });
});

// ───────────────────────── แก้จำนวนฝังเพิ่มเดิม (v0.13.8) ─────────────────────────

describe("ฝังเพิ่มเดิมของการเข้านี้ — แก้จำนวน/ชนิดได้ (เลขนับต่อจากสถานีที่เหลือ)", () => {
  // การ์ด 7 จุด + ฝังเพิ่มในการเข้านี้: A = IG จุด 8–9 · B = IC จุด 10
  const stations = [...CARD, st("n8", "IG", 3, 8), st("n9", "IG", 4, 9), st("n10", "IC", 6, 10)];
  const dbA: WorkRowDb = { id: "A", kind: "added", stationType: "IG", stationNos: [8, 9], detail: "", byPoint: true };
  const dbB: WorkRowDb = { id: "B", kind: "added", stationType: "IC", stationNos: [10], detail: "", byPoint: true };
  const saved = (db: WorkRowDb) => ({
    kind: db.kind,
    type: db.stationType as "IG" | "IC",
    stationNos: [...db.stationNos],
    byPoint: true,
    noText: String(db.stationNos.length),
    locked: false,
  });
  const rowA = (over: Partial<WorkRow> = {}) =>
    work({ id: "A", kind: "added", type: "IG", noText: "2", saved: saved(dbA), ...over });
  const rowB = (over: Partial<WorkRow> = {}) =>
    work({ id: "B", kind: "added", type: "IC", noText: "1", saved: saved(dbB), ...over });
  const run = (works: WorkRow[]) => {
    const r = buildServicePayload(baseForm({ works }), "k1", stations, stations, [dbA, dbB]);
    if (!r.ok) throw new Error(r.error);
    return new Map(r.payload.works.map((w) => [w.id, w]));
  };

  it("ไม่แก้ → ส่ง point_nos เดิม", () => {
    const m = run([rowA(), rowB()]);
    expect(m.get("A")).toMatchObject({ point_nos: [8, 9] });
    expect(m.get("B")).toMatchObject({ point_nos: [10] });
  });
  it("แก้งานท้ายสุดจาก 1 เป็น 3 → เลขเริ่มที่สถานีเดิมของงานนั้น ([10,11,12])", () => {
    const m = run([rowA(), rowB({ noText: "3" })]);
    expect(m.get("A")).toMatchObject({ point_nos: [8, 9] });
    expect(m.get("B")).toMatchObject({ point_nos: [10, 11, 12] });
  });
  it("แก้งานกลาง (A 2→3) ขณะ B ไม่แก้ → A ต่อจากเลขมากสุดที่เหลือ ([11,12,13])", () => {
    const m = run([rowA({ noText: "3" }), rowB()]);
    expect(m.get("A")).toMatchObject({ point_nos: [11, 12, 13] });
    expect(m.get("B")).toMatchObject({ point_nos: [10] });
  });
  it("ลดจำนวน (A 2→1) และเปลี่ยนชนิด (B IC→IG) ได้", () => {
    const m = run([rowA({ noText: "1" }), rowB({ type: "IG" })]);
    expect(m.get("A")).toMatchObject({ point_nos: [8], station_type: "IG" }); // ทั้ง A และ B ถูกแก้ → เลขของทั้งคู่ว่าง นับใหม่จาก 7
    expect(m.get("B")).toMatchObject({ point_nos: [9], station_type: "IG" });
  });
  it("ลบแถวฝังเพิ่มเดิมแล้วเพิ่มแถวใหม่ → เลขของแถวที่ลบว่าง นับต่อจากที่เหลือ", () => {
    const m = run([rowA(), work({ id: "N", kind: "added", type: "IC", noText: "2" })]);
    expect(m.get("A")).toMatchObject({ point_nos: [8, 9] });
    expect(m.get("N")).toMatchObject({ point_nos: [10, 11] }); // B ถูกลบ → เหลือเลขมากสุด 9
  });
  it("addedStartTotal: แถวไม่แก้ไม่ถูกย้อน · แก้/ลบ = ย้อนออกจากสถานีที่นับ", () => {
    const nos = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(addedStartTotal(nos, [rowA(), rowB()], [dbA, dbB])).toBe(10);
    expect(addedStartTotal(nos, [rowA(), rowB({ noText: "2" })], [dbA, dbB])).toBe(9);
    expect(addedStartTotal(nos, [], [dbA, dbB])).toBe(7);
    expect(addedStartTotal(nos, [], [])).toBe(10);
  });
  it("จำนวนไม่ถูกต้อง (ว่าง/0) ยังบล็อกตอนตรวจ", () => {
    const v = validateForm(baseForm({ works: [rowA({ noText: "" })] }), {
      stations,
      savedWorks: [dbA, dbB],
      needsSetup: false,
      plan: null,
      month: "2026-12",
    });
    expect(v.missing.some((m) => m.field === "works")).toBe(true);
  });
});

// ───────────────────────── พบปลวกหลายจุดในแถวเดียว (v0.14.x) ─────────────────────────

describe("พบปลวกหลายจุดในแถวเดียว (1 แถว = ชนิดเดียว · ทุกจุดได้ค่าเดียวกัน)", () => {
  const ctx = { stations: CARD, savedWorks: [], needsSetup: false, plan: null, month: "2026-12" };
  const v = (findings: FindingRow[]) => validateForm(baseForm({ findings }), ctx);

  it("'1, 3-5' ผ่านตรวจ และแตกเป็นผลตรวจแถวต่อจุด ค่าเดียวกันทุกจุด (ชนิดเดียวกัน)", () => {
    const form = baseForm({ findings: [finding({ noText: "1, 3-5", type: "IC", baitSelect: "100", eaten: "" })] });
    expect(validateForm(form, ctx).missing).toEqual([]);
    const r = buildServicePayload(form, "k1", CARD);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.point_checks.map((c) => [c.point_no, c.type, c.termite_group, c.bait_added_g])).toEqual([
      [1, "IC", "subterranean", 100],
      [3, "IC", "subterranean", 100],
      [4, "IC", "subterranean", 100],
      [5, "IC", "subterranean", 100],
    ]);
  });
  it("ปลวกสวนหลายจุด: เคมีผงต่อจุดเท่ากันทุกจุด", () => {
    const r = buildServicePayload(
      baseForm({ findings: [finding({ noText: "2, 4", group: "garden", powderText: "3", baitSelect: "", eaten: "" })] }),
      "k1",
      CARD,
    );
    expect(r.ok && r.payload.point_checks.map((c) => [c.point_no, c.powder_points, c.bait_added_g])).toEqual([
      [2, 3, null],
      [4, 3, null],
    ]);
  });
  it("แถวเดียวหลายจุดชนกับจุดในแถวอื่น/จุดเกินการ์ด/รูปแบบผิด → บล็อกพร้อมข้อความไทยระบุจุด", () => {
    expect(v([finding({ key: "a", noText: "1-3" }), finding({ key: "b", noText: "3, 6" })]).findings.b?.no).toBe("จุด 3 อยู่ในรายการแล้ว");
    expect(v([finding({ noText: "6-9" })]).findings.f1?.no).toMatch(/จุด 8: เลขจุดเกินจำนวนจุดบนการ์ด \(มี 7 จุด\)/);
    expect(v([finding({ noText: "1, a" })]).findings.f1?.no).toBeTruthy();
    expect(v([finding({ noText: "" })]).findings.f1?.no).toMatch(/หลายจุด/);
    expect(v([finding({ noText: "5" })]).missing).toEqual([]);
  });
  it("จุดเดียวกันคนละชนิดระหว่างแถวพบปลวกกับเปลี่ยนไม้ ยังบล็อก", () => {
    const f = baseForm({ findings: [finding({ noText: "1-2", type: "IG" })], timbers: [{ key: "t", type: "IC", noText: "2" }] });
    expect(validateForm(f, ctx).timbers.t).toMatch(/จุด 2/);
  });
});
