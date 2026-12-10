/**
 * เทสช่อง "ตรวจภายใน" (DECISIONS 2.93): แสดงเฉพาะ routine · payload ส่ง internal_inspection ถูกต้อง · ล้างเมื่อไม่ใช่ routine · โหลดค่าเดิมตอนแก้
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  INTERNAL_INSPECTION_KEY,
  buildPayload,
  internalInspectionReasonToSend,
  internalInspectionToSend,
  showsInternalInspection,
} from "./buildPayload";
import { formFromVisit, newVisitForm } from "./formState";
import { emptySetup } from "./setup";
import type { ContractDetail, FormState, LoadedVisit } from "./types";
import { validateInspection } from "./validate";
import { VisitHeader } from "./VisitHeader";

const detail: ContractDetail = {
  contractId: "c1",
  stations: [],
  stationsTruncated: false,
  oldStations: [],
  visitsInMonth: [],
  lastTeamIds: ["tA"],
  agHistory: [],
};

const form = (over: Partial<FormState> = {}): FormState => ({
  visitId: "00000000-0000-4000-8000-000000000001",
  isExisting: false,
  teamIds: ["tA"],
  visitDate: "2026-11-12",
  timeIn: "09:30",
  timeOut: "14:45",
  visitType: "routine",
  normal: false,
  findings: [],
  timbers: [],
  works: [],
  ag: [],
  skipAllAg: false,
  setup: emptySetup(),
  ...over,
});

const visit = (over: Partial<LoadedVisit> = {}): LoadedVisit => ({
  id: "00000000-0000-4000-8000-0000000000aa",
  visitDate: "2026-11-10",
  visitType: "routine",
  startTime: "09:00",
  endTime: "10:00",
  teamIds: ["tA"],
  checks: [],
  works: [],
  removedStationIds: [],
  ...over,
});

const html = (f: FormState) =>
  renderToStaticMarkup(
    createElement(VisitHeader, { form: f, teams: [], issues: { header: {} } as never, showIssues: false, teamHint: "", onChange: () => {} }),
  );

describe("ช่องติ๊ก 'ตรวจภายใน' แสดงตามประเภทการเข้า", () => {
  it("routine แสดงช่อง · problem / follow_up ไม่แสดง", () => {
    expect(showsInternalInspection("routine")).toBe(true);
    expect(showsInternalInspection("problem")).toBe(false);
    expect(showsInternalInspection("follow_up")).toBe(false);
    expect(html(form({ visitType: "routine" }))).toContain("sv-internal-inspection");
    expect(html(form({ visitType: "problem" }))).not.toContain("sv-internal-inspection");
    expect(html(form({ visitType: "follow_up" }))).not.toContain("sv-internal-inspection");
  });
  it("2 ปุ่ม [เข้าตรวจ] [ไม่ได้เข้าตรวจ] · เลือกอยู่ = aria-checked · ไม่ได้เข้าตรวจ → มีช่องสาเหตุ", () => {
    const none = html(form({ internalInspection: null }));
    expect(none).toContain("เข้าตรวจ");
    expect(none).toContain("ไม่ได้เข้าตรวจ");
    expect(none).not.toContain("sv-inspection-reason");
    expect(none).not.toContain('aria-checked="true"');
    expect(html(form({ internalInspection: true }))).toContain('aria-checked="true"');
    expect(html(form({ internalInspection: true }))).not.toContain("sv-inspection-reason");
    expect(html(form({ internalInspection: false }))).toContain("sv-inspection-reason");
  });
});

describe("payload save_service_visit", () => {
  const build = (f: FormState) => {
    const r = buildPayload(f, "c1", []);
    if (!r.ok) throw new Error(r.error);
    return r.payload;
  };
  it("ชื่อ key เป็นค่าคงที่ internal_inspection", () => {
    expect(INTERNAL_INSPECTION_KEY).toBe("internal_inspection");
  });
  it("routine: ส่ง true / false ตามที่เลือก · ยังไม่เลือก (การเข้าเก่าที่ไม่เคยระบุ) = null", () => {
    expect(build(form({ internalInspection: true }))[INTERNAL_INSPECTION_KEY]).toBe(true);
    expect(build(form({ internalInspection: false }))[INTERNAL_INSPECTION_KEY]).toBe(false);
    expect(build(form())[INTERNAL_INSPECTION_KEY]).toBeNull();
  });
  it("สาเหตุ (M62): ส่งทุกครั้ง · เฉพาะ routine + ไม่ได้เข้าตรวจ มีค่า (ตัดช่องว่าง) · อื่น null", () => {
    expect(build(form({ internalInspection: false, internalInspectionReason: "  ลูกค้าไม่อยู่บ้าน " })).internal_inspection_skip_reason).toBe("ลูกค้าไม่อยู่บ้าน");
    expect(build(form({ internalInspection: false, internalInspectionReason: "  " })).internal_inspection_skip_reason).toBeNull();
    expect(build(form({ internalInspection: true, internalInspectionReason: "ค้างจากตอนเลือกไม่ตรวจ" })).internal_inspection_skip_reason).toBeNull();
    expect(build(form({ visitType: "follow_up", internalInspection: false, internalInspectionReason: "x" })).internal_inspection_skip_reason).toBeNull();
    expect(internalInspectionReasonToSend({ visitType: "routine", internalInspection: false, internalInspectionReason: "x" })).toBe("x");
  });
  it("สลับจาก routine เป็นแบบอื่น: ส่ง false ไม่ส่งค่าค้าง", () => {
    expect(build(form({ visitType: "problem", internalInspection: true }))[INTERNAL_INSPECTION_KEY]).toBe(false);
    expect(build(form({ visitType: "follow_up", internalInspection: true }))[INTERNAL_INSPECTION_KEY]).toBe(false);
    expect(internalInspectionToSend({ visitType: "problem", internalInspection: true })).toBe(false);
  });
  it("ข้อมูลอื่นใน payload ไม่เปลี่ยน", () => {
    const { internal_inspection: _omit, ...rest } = build(form({ internalInspection: true }));
    void _omit;
    expect(Object.keys(rest).sort()).toEqual(
      ["checks", "contract_id", "end_time", "internal_inspection_skip_reason", "skip_all_ag", "start_time", "station_labels", "station_statuses", "team_ids", "visit_date", "visit_id", "visit_type", "works"].sort(),
    );
  });
});

describe("ค่าเริ่มต้น / โหลดค่าเดิมตอนแก้", () => {
  it("การเข้าใหม่ = ยังไม่เลือก (บังคับเลือก)", () => {
    expect(newVisitForm(detail, "2026-11", "2026-11-12").internalInspection).toBeNull();
  });
  it("แก้การเข้าเดิม: โหลดค่าเดิม + สาเหตุ (true = เข้าตรวจ · false = ไม่ได้เข้าตรวจ · null/ไม่มี = ไม่เคยระบุ)", () => {
    expect(formFromVisit(detail, visit({ internalInspection: true })).internalInspection).toBe(true);
    const no = formFromVisit(detail, visit({ internalInspection: false, internalInspectionSkipReason: "ฝนตกหนัก" }));
    expect([no.internalInspection, no.internalInspectionReason, no.savedInspection]).toEqual([false, "ฝนตกหนัก", { value: false, reason: "ฝนตกหนัก" }]);
    expect(formFromVisit(detail, visit({ internalInspection: null })).internalInspection).toBeNull();
    expect(formFromVisit(detail, visit()).internalInspection).toBeNull();
  });
});

describe("บังคับเลือกตรวจภายใน (v0.14.3 · M62)", () => {
  const v = (over: Partial<FormState>) => validateInspection({ ...form(), ...over });
  it("การเข้าใหม่: ยังไม่เลือก = บล็อก · เข้าตรวจ = ผ่าน · ไม่ได้เข้าตรวจต้องมีสาเหตุ (≤ 200)", () => {
    expect(v({ internalInspection: null })?.choice).toBeTruthy();
    expect(v({ internalInspection: true })).toBeNull();
    expect(v({ internalInspection: false })?.reason).toBeTruthy();
    expect(v({ internalInspection: false, internalInspectionReason: "ลูกค้าไม่อยู่" })).toBeNull();
    expect(v({ internalInspection: false, internalInspectionReason: "ก".repeat(201) })?.reason).toMatch(/200/);
  });
  it("ไม่ใช่ routine ไม่ตรวจ", () => {
    expect(v({ visitType: "follow_up", internalInspection: null })).toBeNull();
    expect(v({ visitType: "problem", internalInspection: null })).toBeNull();
  });
  it("การเข้าเก่า: ไม่ได้เข้าตรวจ + ไม่มีสาเหตุเดิม แก้เรื่องอื่นได้ · เปลี่ยนค่า/ลบสาเหตุเดิม = บังคับ", () => {
    const old = { isExisting: true, internalInspection: false as const, internalInspectionReason: "" };
    expect(v({ ...old, savedInspection: { value: false, reason: "" } })).toBeNull();
    expect(v({ ...old, internalInspection: false, internalInspectionReason: "", savedInspection: { value: false, reason: "ฝนตก" } })?.reason).toBeTruthy();
    expect(v({ ...old, savedInspection: { value: true, reason: "" } })?.reason).toBeTruthy();
    expect(v({ ...old, savedInspection: { value: null, reason: "" } })?.reason).toBeTruthy();
  });
  it("การเข้าเก่าที่ไม่เคยระบุ (null) และยังไม่เลือก = ผ่าน (ไม่ใช่การเปลี่ยนค่า) · ส่ง null", () => {
    const f = { isExisting: true, internalInspection: null, savedInspection: { value: null, reason: "" } };
    expect(v(f)).toBeNull();
    expect(internalInspectionToSend({ visitType: "routine", internalInspection: null })).toBeNull();
  });
});

describe("M43: แก้การเข้าเดิมที่เปลี่ยนจาก routine เป็นแบบอื่น / follow_up จาก /bait", () => {
  const build = (f: FormState) => {
    const r = buildPayload(f, "c1", []);
    if (!r.ok) throw new Error(r.error);
    return r.payload;
  };
  it("โหลดการเข้า routine ที่ติ๊กไว้ แล้วเปลี่ยนเป็น problem → ส่ง false (กัน CHECK 23514)", () => {
    // หน้าจอไม่มีตัวเลือกเปลี่ยนประเภท แต่ทดสอบที่ตัวสร้าง payload ตามที่ฟอร์มเปลี่ยน visitType
    const loaded = formFromVisit(detail, visit({ visitType: "routine", internalInspection: true }));
    expect(build(loaded)[INTERNAL_INSPECTION_KEY]).toBe(true);
    expect(build({ ...loaded, visitType: "problem" })[INTERNAL_INSPECTION_KEY]).toBe(false);
    expect(build({ ...loaded, visitType: "follow_up" })[INTERNAL_INSPECTION_KEY]).toBe(false);
  });
  it("โหลดการเข้า problem ที่ค่าเดิมเป็น true (ข้อมูลเก่าผิดกฎ) → ส่ง false", () => {
    const loaded = formFromVisit(detail, visit({ visitType: "problem", internalInspection: true }));
    expect(build(loaded)[INTERNAL_INSPECTION_KEY]).toBe(false);
  });
  it("ฟอร์มแบบ /bait (follow_up ไม่มี field internalInspection) → ส่ง false ทั้งใหม่และแก้เดิม", () => {
    expect(build(form({ visitType: "follow_up" }))[INTERNAL_INSPECTION_KEY]).toBe(false);
    const loaded = formFromVisit(detail, visit({ visitType: "follow_up", internalInspection: null }));
    expect(build(loaded)[INTERNAL_INSPECTION_KEY]).toBe(false);
  });
});
