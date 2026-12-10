/**
 * เทสต์ปุ่มสลับ "การเข้าครั้งนี้" (visitSwitch.ts · v0.14.2) — ข้อมูลสมมติล้วน
 */
import { describe, expect, it } from "vitest";

import { buildBaitPayload, validateBait } from "@/components/bait/baitLogic";

import { agPointFromStation } from "./formState";
import { emptySetup } from "./setup";
import type { FormState, StationRow } from "./types";
import {
  followUpDisabledReason,
  hasIgIcData,
  isFollowUpMode,
  showsEntrySwitch,
  showsNoRoutineWarning,
  toFollowUpPatch,
} from "./visitSwitch";

const agStation = (id: string, no: number): StationRow => ({
  id,
  type: "AG",
  no,
  status: "active",
  pointLabel: "",
  installBaitG: null,
  installedAt: null,
});
const STATIONS = [agStation("a1", 1), agStation("a2", 2)];

function routineForm(over: Partial<FormState> = {}): FormState {
  return {
    visitId: "00000000-0000-4000-8000-000000000001",
    isExisting: false,
    teamIds: ["tA"],
    visitDate: "2026-12-10",
    timeIn: "09:00",
    timeOut: "10:00",
    visitType: "routine",
    normal: false,
    findings: [],
    timbers: [],
    works: [],
    ag: STATIONS.map(agPointFromStation),
    skipAllAg: false,
    setup: emptySetup(),
    ...over,
  };
}

describe("โหมด / ปุ่มสลับ", () => {
  it("follow_up เฉพาะการเข้าใหม่ที่ไม่ใช่ชดเชย", () => {
    expect(isFollowUpMode({ visitType: "follow_up", isExisting: false }, false)).toBe(true);
    expect(isFollowUpMode({ visitType: "follow_up", isExisting: true }, false)).toBe(false);
    expect(isFollowUpMode({ visitType: "follow_up", isExisting: false }, true)).toBe(false);
    expect(isFollowUpMode({ visitType: "routine", isExisting: false }, false)).toBe(false);
  });
  it("แสดงปุ่มสลับเฉพาะการเข้าใหม่ที่ไม่ใช่ชดเชย (แก้การเข้าเดิมคงประเภท)", () => {
    expect(showsEntrySwitch({ isExisting: false }, false)).toBe(true);
    expect(showsEntrySwitch({ isExisting: true }, false)).toBe(false);
    expect(showsEntrySwitch({ isExisting: false }, true)).toBe(false);
  });
});

describe("มีข้อมูล IG/IC ไหม (ต้องยืนยันก่อนสลับ)", () => {
  it("ฟอร์มสะอาด = ไม่มี · กล่อง AG ไม่นับ", () => {
    expect(hasIgIcData(routineForm())).toBe(false);
    expect(hasIgIcData(routineForm({ works: [{ id: "w", kind: "added", type: "AG", noText: "3", detail: "" }] }))).toBe(false);
  });
  it("ปกติทั้งหมด / พบปลวก / เปลี่ยนไม้ / งานซ่อม IG-IC / ไม้ไม่ทราบจุด / ตรวจภายใน = มี", () => {
    expect(hasIgIcData(routineForm({ normal: true }))).toBe(true);
    expect(
      hasIgIcData(
        routineForm({ findings: [{ key: "f", type: "IG", noText: "1", group: "garden", baitSelect: "", baitCustom: "", eaten: "", powderText: "1" }] }),
      ),
    ).toBe(true);
    expect(hasIgIcData(routineForm({ timbers: [{ key: "t", type: "IC", noText: "2" }] }))).toBe(true);
    expect(hasIgIcData(routineForm({ works: [{ id: "w", kind: "lost", type: "IG", noText: "2", detail: "x" }] }))).toBe(true);
    expect(hasIgIcData(routineForm({ timberUnknownIg: "3" }))).toBe(true);
    expect(hasIgIcData(routineForm({ timberUnknownIg: "0", timberUnknownIc: "" }))).toBe(false);
    expect(hasIgIcData(routineForm({ internalInspection: true }))).toBe(true);
  });
});

describe("สลับเป็นติดตามผล AG", () => {
  it("ล้างข้อมูล IG/IC เก็บ AG + วันที่/ทีม/เวลา", () => {
    const form = routineForm({
      normal: false,
      findings: [{ key: "f", type: "IG", noText: "1", group: "garden", baitSelect: "", baitCustom: "", eaten: "", powderText: "1" }],
      timbers: [{ key: "t", type: "IC", noText: "2" }],
      works: [
        { id: "w1", kind: "lost", type: "IG", noText: "2", detail: "x" },
        { id: "w2", kind: "added", type: "AG", noText: "3", detail: "" },
      ],
      timberUnknownIg: "4",
      internalInspection: true,
    });
    const next = { ...form, ...toFollowUpPatch(form) };
    expect(next.visitType).toBe("follow_up");
    expect([next.findings, next.timbers]).toEqual([[], []]);
    expect(next.works.map((w) => w.id)).toEqual(["w2"]);
    expect(next.timberUnknownIg).toBe("");
    expect(hasIgIcData(next)).toBe(false);
    expect([next.visitDate, next.timeIn, next.timeOut, next.teamIds]).toEqual(["2026-12-10", "09:00", "10:00", ["tA"]]);
    expect(next.ag).toHaveLength(2);
  });
  it("บันทึกแบบเดียวกับ /bait: visit_type = follow_up · ไม่มีผลตรวจ/งาน IG-IC · จุด AG ที่ไม่แตะส่ง checked:false", () => {
    const form = routineForm({ findings: [{ key: "f", type: "IG", noText: "1", group: "garden", baitSelect: "", baitCustom: "", eaten: "", powderText: "1" }] });
    const next = { ...form, ...toFollowUpPatch(form) };
    const v = validateBait(next, { stations: STATIONS, savedWorks: [], savedCheckKeys: new Set() });
    // ยังไม่กรอกกล่องเลย → บล็อก (เหมือน /bait)
    expect(v.missing.some((m) => m.field === "ag")).toBe(true);
    const touched = { ...next, ag: next.ag.map((p, i) => (i === 0 ? { ...p, baitSelect: "100" as const, caste: "ทหาร" as const } : p)) };
    expect(validateBait(touched, { stations: STATIONS, savedWorks: [], savedCheckKeys: new Set() }).missing).toEqual([]);
    const r = buildBaitPayload(touched, "c1", STATIONS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.visit_type).toBe("follow_up");
    expect(r.payload.checks.map((c) => [c.station_id, c.checked])).toEqual([
      ["a1", true],
      ["a2", false],
    ]);
  });
});

describe("เหตุผลปุ่มปิด + แถบเตือนส้ม", () => {
  it("ยังไม่ตั้งสถานี / ไม่มีกล่อง AG ค้าง → ปิดพร้อมเหตุผล · มีกล่องค้าง → เปิด", () => {
    expect(followUpDisabledReason({ needsSetup: true, pendingAgCount: 3 })).toMatch(/ยังไม่ได้ตั้งสถานี/);
    expect(followUpDisabledReason({ needsSetup: false, pendingAgCount: 0 })).toMatch(/ไม่มีกล่อง AG ค้างติดตาม/);
    expect(followUpDisabledReason({ needsSetup: false, pendingAgCount: 2 })).toBeNull();
  });
  it("เตือนส้มเฉพาะติดตามผล AG ที่เดือนนี้ยังไม่มีบริการประจำเดือน", () => {
    expect(showsNoRoutineWarning("follow_up", 0)).toBe(true);
    expect(showsNoRoutineWarning("follow_up", 1)).toBe(false);
    expect(showsNoRoutineWarning("routine", 0)).toBe(false);
  });
});
