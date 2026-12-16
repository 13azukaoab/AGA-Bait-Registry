/**
 * เทสต์ยืนยัน "IG / IC ปกติทั้งหมด" (M72 · แบบ ค) — ตรงกับด่าน IG001 ใน migration 20261217100000 ทีละเงื่อนไข
 * ข้อมูลสมมติล้วน ไม่มีชื่อลูกค้าจริง
 */
import { describe, expect, it, vi } from "vitest";

import { buildBaitPayload } from "@/components/bait/baitLogic";

import { describeServiceError } from "./errors";
import { formFromVisit } from "./formState";
import {
  confirmNormalMessage,
  hasIgIcActivity,
  igIcNormalToSend,
  igIcSaveSummary,
  needsNormalConfirm,
  payloadHasIgIcActivity,
} from "./igIcNormal";
import { buildMakeupPayload } from "./makeup";
import { buildServicePayload, followUpPointPayload, type PointSavePayload } from "./pointPayload";
import { buildPostTermPayload } from "./postTerm";
import { savePostTermVisit, saveServiceVisitPoints } from "./rpc";
import { isSavedToast, savedToast } from "./savedEntries";
import { emptySetup } from "./setup";
import type { ContractDetail, FindingRow, FormState, LoadedVisit, StationRow, WorkRow } from "./types";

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

/** การ์ดสมมติ 4 จุด: IG 1–2 · IC 3–4 + กล่อง AG 1 กล่อง */
const CARD: StationRow[] = [st("g1", "IG", 1, 1), st("g2", "IG", 2, 2), st("c1", "IC", 1, 3), st("c2", "IC", 2, 4), st("a1", "AG", 1, null)];
const IN_USE = new Set([1, 2, 3, 4]);

function form(over: Partial<FormState> = {}): FormState {
  return {
    visitId: "00000000-0000-4000-8000-000000000072",
    isExisting: false,
    teamIds: ["t1"],
    visitDate: "2026-12-16",
    timeIn: "09:00",
    timeOut: "10:00",
    visitType: "routine",
    internalInspection: true,
    normal: false,
    findings: [],
    timbers: [],
    works: [],
    ag: [],
    skipAllAg: true,
    setup: emptySetup(),
    timberUnknownIg: "",
    timberUnknownIc: "",
    ...over,
  };
}

const finding = (over: Partial<FindingRow> = {}): FindingRow => ({
  key: "f1",
  type: "IG",
  noText: "1",
  group: "subterranean",
  baitSelect: "100",
  baitCustom: "",
  eaten: "50",
  powderText: "",
  ...over,
});
const offstation = (over: Partial<FindingRow> = {}): FindingRow =>
  finding({ noText: "", baitSelect: "", eaten: "", group: "garden", powderText: "2", locationKind: "outdoor", locationSpot: "tree", locationNote: "", agWorkId: null, ...over });
const work = (over: Partial<WorkRow>): WorkRow => ({ id: "00000000-0000-4000-8000-0000000000w1", kind: "cap_replaced", type: "IG", noText: "2", detail: "", ...over });

function build(f: FormState): PointSavePayload {
  const r = buildServicePayload(f, "k1", CARD);
  if (!r.ok) throw new Error(r.error);
  return r.payload;
}

// ───────────────────────── ด่าน IG001 ทีละเงื่อนไข (ฟอร์ม = payload = SQL) ─────────────────────────

describe("hasIgIcActivity — ตรงกับด่าน IG001 ทีละเงื่อนไข", () => {
  const cases: [string, Partial<FormState>][] = [
    ["พบปลวก (ชนิดปลวก · termite_group)", { findings: [finding({ baitSelect: "0" })] }],
    ["ใส่เหยื่อ > 0 (bait_added_g)", { findings: [finding({ baitSelect: "200" })] }],
    ["เคมีผง (powder_points · ปลวกสวน)", { findings: [finding({ group: "garden", baitSelect: "", eaten: "", powderText: "3" })] }],
    ["เปลี่ยนไม้ (timber_replaced)", { timbers: [{ key: "t1", type: "IC", noText: "3" }] }],
    ["ไม้ไม่ทราบจุด IG > 0", { timberUnknownIg: "2" }],
    ["ไม้ไม่ทราบจุด IC > 0", { timberUnknownIc: "1" }],
    ["งานซ่อม IG/IC (ฝาหาย-เปลี่ยนฝา)", { works: [work({ kind: "cap_replaced" })] }],
    ["งาน IG/IC: สถานีหาย", { works: [work({ kind: "lost" })] }],
    ["งาน IG/IC: ถอนออก", { works: [work({ kind: "withdrawn", type: "IC", noText: "4" })] }],
    ["งาน IG/IC: อื่นๆ", { works: [work({ kind: "other", detail: "ย้ายจุด" })] }],
    ["งาน IG/IC: ฝังเพิ่ม", { works: [work({ kind: "added", noText: "1" })] }],
    ["พบปลวกนอกสถานี (visit_offstation_findings)", { findings: [offstation()] }],
  ];
  for (const [name, over] of cases) {
    it(name, () => {
      const f = form(over);
      expect(hasIgIcActivity(f)).toBe(true);
      // payload ที่ส่งจริงก็เข้าเงื่อนไข SQL เดียวกัน → ส่ง false แม้ติ๊กปกติค้างไว้
      const p = build({ ...f, normal: true });
      expect(payloadHasIgIcActivity(p)).toBe(true);
      expect(p.ig_ic_all_normal).toBe(false);
      expect(needsNormalConfirm(f, false)).toBe(false);
    });
  }

  it("ไม้ไม่ทราบจุดพิมพ์ค่าที่อ่านไม่ได้ = ถือว่ามี (ปุ่มปกติล็อก · ฟอร์มฟ้องเอง)", () => {
    expect(hasIgIcActivity(form({ timberUnknownIg: "abc" }))).toBe(true);
  });

  it("ไม่นับ: งานกล่อง AG ล้วน / ผลตรวจกล่อง AG / ไม้ไม่ทราบจุด 0", () => {
    const agWork = work({ id: "00000000-0000-4000-8000-0000000000a9", kind: "added", type: "AG", noText: "2", baitSelect: "100" });
    const f = form({ works: [agWork], timberUnknownIg: "0", timberUnknownIc: "" });
    expect(hasIgIcActivity(f)).toBe(false);
    const p = build({ ...f, normal: true });
    expect(payloadHasIgIcActivity(p)).toBe(false);
    expect(p.ig_ic_all_normal).toBe(true);
  });
});

// ───────────────────────── ค่าที่ส่ง ─────────────────────────

describe("ig_ic_all_normal ที่ส่ง — ทุกทางบันทึก", () => {
  it("บริการประจำ: กดปกติ + ไม่มีรายการ = true · ไม่กด = false", () => {
    expect(build(form({ normal: true })).ig_ic_all_normal).toBe(true);
    expect(build(form({ normal: false })).ig_ic_all_normal).toBe(false);
  });

  it("ประเภทอื่นที่ไม่ใช่ follow_up (problem) ส่งตามฟอร์ม · follow_up = null", () => {
    expect(igIcNormalToSend(form({ visitType: "problem", normal: true }))).toBe(true);
    expect(igIcNormalToSend(form({ visitType: "follow_up", normal: true }))).toBeNull();
  });

  it("บริการชดเชย: buildMakeupPayload คงคีย์", () => {
    const p = buildMakeupPayload(build(form({ normal: true })), "2026-10");
    expect(p.ig_ic_all_normal).toBe(true);
    expect(p.makeup_for_month).toBe("2026-10-01");
  });

  it("หลังหมดสัญญา: buildPostTermPayload ไม่ตัดคีย์ (ตัดแค่ makeup_for_month) · RPC ได้รับคีย์", async () => {
    const base = build(form({ normal: true }));
    const p = buildPostTermPayload(base, "gr-1");
    expect(p.ig_ic_all_normal).toBe(true);
    const rpc = vi.fn().mockResolvedValue({ data: { post_term_remaining: 1 }, error: null });
    await savePostTermVisit({ rpc } as never, base, "gr-1");
    expect(rpc).toHaveBeenCalledWith("save_post_term_visit", { p: expect.objectContaining({ ig_ic_all_normal: true, post_term_grant_id: "gr-1" }) });
  });

  it("บริการประจำ: save_service_visit_points ได้รับคีย์ false (มีรายการ)", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    await saveServiceVisitPoints({ rpc } as never, build(form({ findings: [finding()] })));
    expect(rpc).toHaveBeenCalledWith("save_service_visit_points", { p: expect.objectContaining({ ig_ic_all_normal: false }) });
  });

  it("ติดตามผล AG อย่างเดียว (/service): ส่ง null + ไม่มีผลตรวจ IG/IC / นอกสถานี", () => {
    const b = buildBaitPayload(form({ visitType: "follow_up", normal: true }), "k1", CARD);
    if (!b.ok) throw new Error(b.error);
    const p = followUpPointPayload(b.payload);
    expect(p).toEqual(expect.objectContaining({ ig_ic_all_normal: null, point_checks: [], offstation_findings: [] }));
    expect("ig_ic_all_normal" in p).toBe(true);
  });

  it("/bait (save_service_visit) ไม่ส่งคีย์ — RPC นั้นไม่อ่านค่านี้ (follow_up ฐานข้อมูลเก็บ NULL เอง)", () => {
    const b = buildBaitPayload(form({ visitType: "follow_up" }), "k1", CARD);
    expect(b.ok && "ig_ic_all_normal" in b.payload).toBe(false);
  });
});

// ───────────────────────── กล่องถาม ─────────────────────────

describe("needsNormalConfirm — ถาม 'ทุกจุดปกติใช่ไหม'", () => {
  it("ไม่มีรายการ + ยังไม่กด = ถาม · กดแล้ว = ไม่ถาม · ติดตามผล AG = ไม่ถาม", () => {
    expect(needsNormalConfirm(form(), false)).toBe(true);
    expect(needsNormalConfirm(form({ normal: true }), false)).toBe(false);
    expect(needsNormalConfirm(form(), true)).toBe(false);
  });
  it("ข้อความมีลูกค้า · สัญญา · N จุด", () => {
    const m = confirmNormalMessage("ลูกค้าสมมติ", "K-001", 4);
    expect(m).toContain("ลูกค้าสมมติ");
    expect(m).toContain("K-001");
    expect(m).toContain("ระบบจะบันทึกว่า 4 จุดปกติ");
  });
});

// ───────────────────────── เปิดรายเดิม ─────────────────────────

describe("formFromVisit — ค่าที่เก็บ (ไม่เดา)", () => {
  const detail: ContractDetail = {
    contractId: "k1",
    stations: CARD,
    stationsTruncated: false,
    oldStations: [],
    visitsInMonth: [],
    lastTeamIds: [],
    agHistory: [],
  };
  const visit = (igIcAllNormal: boolean | null | undefined): LoadedVisit => ({
    id: "00000000-0000-4000-8000-000000000072",
    visitDate: "2026-12-16",
    visitType: "routine",
    startTime: "09:00",
    endTime: "10:00",
    teamIds: ["t1"],
    removedStationIds: [],
    checks: [],
    works: [],
    igIcAllNormal,
  });

  it("true = กดแล้ว · false / null / ไม่มี = ยังไม่กด", () => {
    expect(formFromVisit(detail, visit(true)).normal).toBe(true);
    expect(formFromVisit(detail, visit(false)).normal).toBe(false);
    expect(formFromVisit(detail, visit(null)).normal).toBe(false);
    expect(formFromVisit(detail, visit(undefined)).normal).toBe(false);
  });

  it("เปิดรายที่เก็บ true → เพิ่มพบปลวก (ไม่แตะปุ่มปกติ) → บันทึกส่ง false (ไม่ติด IG001)", () => {
    const f = formFromVisit(detail, visit(true));
    expect(f.normal).toBe(true);
    const p = build({ ...f, skipAllAg: true, findings: [finding({ noText: "2" })] });
    expect(p.ig_ic_all_normal).toBe(false);
  });

  it("เปิดรายที่เก็บ true แล้วบันทึกซ้ำเฉยๆ = ส่ง true เดิม", () => {
    expect(build({ ...formFromVisit(detail, visit(true)), skipAllAg: true }).ig_ic_all_normal).toBe(true);
  });
});

// ───────────────────────── สรุปหลังบันทึก N / X ─────────────────────────

describe("igIcSaveSummary — ปกติ N จุด · พบปลวก X", () => {
  it("ปกติทั้งหมด: N = จุดที่ใช้งาน · X = 0", () => {
    expect(igIcSaveSummary(build(form({ normal: true })), IN_USE)).toEqual({ normal: 4, termite: 0 });
  });
  it("แถวพบปลวกหลายจุด '1-2' + เปลี่ยนไม้จุดเดียวกัน (2) นับครั้งเดียว", () => {
    const p = build(form({ findings: [finding({ noText: "1-2" })], timbers: [{ key: "t", type: "IG", noText: "2" }] }));
    expect(igIcSaveSummary(p, IN_USE)).toEqual({ normal: 2, termite: 2 });
  });
  it("เปลี่ยนไม้อย่างเดียว ลด N แต่ไม่นับพบปลวก", () => {
    const p = build(form({ timbers: [{ key: "t", type: "IC", noText: "3, 4" }] }));
    expect(igIcSaveSummary(p, IN_USE)).toEqual({ normal: 2, termite: 0 });
  });
  it("งานซ่อมตามเลขจุดลด N · ฝังเพิ่มไม่ลด (จุดใหม่)", () => {
    const p = build(form({ works: [work({ kind: "lost", noText: "4" }), work({ id: "00000000-0000-4000-8000-0000000000w2", kind: "added", type: "IC", noText: "1" })] }));
    expect(igIcSaveSummary(p, IN_USE)).toEqual({ normal: 3, termite: 0 });
  });
  it("พบปลวกนอกสถานี: X เพิ่ม · N ไม่ลด", () => {
    const p = build(form({ findings: [offstation(), offstation({ key: "f2", locationKind: "indoor", locationSpot: "wall_frame" })] }));
    expect(igIcSaveSummary(p, IN_USE)).toEqual({ normal: 4, termite: 2 });
  });
});

// ───────────────────────── ข้อความ ─────────────────────────

describe("ข้อความหลังบันทึก / error", () => {
  const now = new Date("2026-12-16T03:05:00Z"); // 10:05 เวลาไทย
  it("ต่อท้ายสรุป · คงรูปแบบเดิมและ prefix", () => {
    const t = savedToast("ลูกค้าสมมติ", "K-001", now, { normal: 3, termite: 1 });
    expect(t).toBe("บันทึกแล้ว · ลูกค้าสมมติ K-001 · 10:05 · ปกติ 3 จุด · พบปลวก 1");
    expect(isSavedToast(t)).toBe(true);
  });
  it("ไม่มีสรุป (ติดตามผล AG) = ข้อความเดิม", () => {
    expect(savedToast("ลูกค้าสมมติ", "K-001", now)).toBe("บันทึกแล้ว · ลูกค้าสมมติ K-001 · 10:05");
  });
  it("IG001 = ข้อความไทยตายตัว ไม่ใช่บั๊ก", () => {
    expect(describeServiceError({ code: "IG001", message: "x" })).toEqual({
      message: "มีรายการพบปลวก / เปลี่ยนไม้ / งานซ่อม IG-IC อยู่ — ยืนยัน “IG / IC ปกติทั้งหมด” ไม่ได้",
      isBug: false,
    });
  });
});
