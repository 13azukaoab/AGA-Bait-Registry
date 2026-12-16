import { describe, expect, it } from "vitest";

import { baitToSelect, resolveBait, resolvePowder } from "./bait";
import { describeServiceError } from "./errors";
import { serviceTeams } from "@/lib/service/months";
import { searchContracts } from "./search";
import { buildInitPlan, emptySetup, isCollectedIg, parseCount } from "./setup";
import { baselineIndex, describeNumbers, inUseIndex, nextAgNumber } from "./stationIndex";
import type { AgPointState, FormState, StationRow, WorkRow, WorkRowDb } from "./types";
import { validateForm, type ValidationContext } from "./validate";

const st = (id: string, type: StationRow["type"], no: number, status: StationRow["status"] = "active"): StationRow => ({
  id,
  type,
  no,
  status,
  pointLabel: "",
  installBaitG: null,
  installedAt: null,
});

describe("bait", () => {
  it("รายการ 0–200 และ unset", () => {
    expect(resolveBait("", "")).toEqual({ status: "unset" });
    expect(resolveBait("150", "")).toEqual({ status: "ok", grams: 150 });
    expect(resolveBait("0", "")).toEqual({ status: "ok", grams: 0 });
  });
  it("พิมพ์เอง: > 200, หาร 50, ≤ 5000", () => {
    expect(resolveBait("other", "250")).toEqual({ status: "ok", grams: 250 });
    expect(resolveBait("other", "5000")).toEqual({ status: "ok", grams: 5000 });
    for (const bad of ["", "200", "260", "5050", "1.5", "abc", "-50"]) {
      expect(resolveBait("other", bad).status).toBe("invalid");
    }
  });
  it("แปลงค่าจากฐานข้อมูลกลับเป็นตัวเลือก", () => {
    expect(baitToSelect(100)).toEqual({ select: "100", custom: "" });
    expect(baitToSelect(300)).toEqual({ select: "other", custom: "300" });
    expect(baitToSelect(null)).toEqual({ select: "", custom: "" });
  });
  it("เคมีผง ≥ 1 จุด และกรัม = จุด × 0.3", () => {
    expect(resolvePowder("")).toEqual({ status: "unset" });
    expect(resolvePowder("0")).toEqual({ status: "invalid" });
    expect(resolvePowder("1.5")).toEqual({ status: "invalid" });
    expect(resolvePowder("10")).toEqual({ status: "ok", points: 10, grams: 3 });
  });
});

describe("errors", () => {
  it("แปล SV001–SV010 / AG004 / AG007 เป็นไทย ไม่ใช่บั๊กหน้าจอ", () => {
    for (const code of ["SV001", "SV002", "SV003", "SV004", "SV005", "SV006", "SV007", "SV008", "SV009", "SV010", "SV011", "CL001", "CL002", "CL003", "CL004", "CL005", "AG004", "AG007"]) {
      const r = describeServiceError({ code, message: "raw" });
      expect(r.isBug).toBe(false);
      expect(r.message).toMatch(/[ก-๙]/);
      expect(r.message).not.toBe("raw");
    }
  });
  it("22004/22023/23514/21000 = บั๊กหน้าจอ ข้อความทั่วไป ไม่โชว์ข้อความดิบ", () => {
    for (const code of ["22004", "22023", "23514", "21000"]) {
      const r = describeServiceError({ code, message: "secret raw text" });
      expect(r.isBug).toBe(true);
      expect(r.message).not.toContain("secret");
    }
  });
  it("42501 = ไม่มีสิทธิ์ · network = เชื่อมต่อไม่ได้", () => {
    expect(describeServiceError({ code: "42501" }).message).toContain("ไม่มีสิทธิ์");
    expect(describeServiceError({ message: "Failed to fetch" }).message).toContain("เชื่อมต่อ");
  });
  it("23505 เลขสถานีชนกัน = ข้อความเฉพาะ (ยัง log เป็นบั๊ก)", () => {
    const r = describeServiceError({ code: "23505", message: 'duplicate key value violates unique constraint "stations_in_use_no_key"' });
    expect(r.message).toContain("เลขสถานีซ้ำ");
    expect(r.isBug).toBe(true);
  });
  it("ไม่รู้จัก = ข้อความทั่วไป", () => {
    expect(describeServiceError({ code: "XX999" }).message).toContain("บันทึกไม่สำเร็จ");
  });
});

describe("search", () => {
  const list = [
    { customerName: "บริษัท สยามพารากอน จำกัด", contractNo: "NP-26/0012" },
    { customerName: "คุณสมชาย ใจดี", contractNo: "HH-26/0007" },
  ];
  it("ตรงตัวตามชื่อหรือเลขสัญญา (ตัดช่องว่าง/ขีด)", () => {
    expect(searchContracts(list, "สมชาย").items).toHaveLength(1);
    expect(searchContracts(list, "np 26 0012").items).toHaveLength(1);
    expect(searchContracts(list, "").items).toHaveLength(2);
  });
  it("ไม่พบตรงตัว → เสนอรายที่ใกล้เคียง (≥ 0.5)", () => {
    const r = searchContracts(list, "สมชาน");
    expect(r.items).toHaveLength(0);
    expect(r.suggestions.map((s) => s.contractNo)).toContain("HH-26/0007");
  });
  it("ไม่มีใกล้เคียงเลย → ว่างทั้งคู่", () => {
    const r = searchContracts(list, "zzzzzz");
    expect(r.items).toEqual([]);
    expect(r.suggestions).toEqual([]);
  });
});

describe("serviceTeams", () => {
  it("เรียง service ก่อน install แล้วตามรหัส", () => {
    const r = serviceTeams([
      { code: "Z", kind: "install" as const },
      { code: "B", kind: "service" as const },
      { code: "A", kind: "service" as const },
    ]);
    expect(r.map((t) => t.code)).toEqual(["A", "B", "Z"]);
  });
  it("ทีมใหม่ที่ไม่ใช่รหัส A–O/Z (เช่น P, X1) ใช้ได้ตาม kind", () => {
    const r = serviceTeams([
      { code: "Z", kind: "install" as const },
      { code: "X1", kind: "install" as const },
      { code: "P", kind: "service" as const },
      { code: "A", kind: "service" as const },
    ]);
    expect(r.map((t) => t.code)).toEqual(["A", "P", "X1", "Z"]);
  });
  it("เรียงตามประเภทจริง ไม่เดาจากรหัส (รหัส A เป็นทีมติดตั้ง · Z เป็นทีมบริการ)", () => {
    const r = serviceTeams([
      { code: "A", kind: "install" as const },
      { code: "Z", kind: "service" as const },
    ]);
    expect(r.map((t) => t.code)).toEqual(["Z", "A"]);
  });
});

describe("setup", () => {
  it("parseCount", () => {
    expect(parseCount("")).toBe(0);
    expect(parseCount("80")).toBe(80);
    expect(parseCount("501")).toBeNull();
    expect(parseCount("-1")).toBeNull();
    expect(parseCount("1.5")).toBeNull();
  });
  it("ลูกค้าใหม่ → เลข 1..n แยกชนิด", () => {
    const plan = buildInitPlan({ ...emptySetup(), igCount: "3", icCount: "2" }, false, []);
    expect(plan.igNos).toEqual([1, 2, 3]);
    expect(plan.icNos).toEqual([1, 2]);
    expect(plan.transferIds).toEqual([]);
    expect(plan.total).toBe(5);
    expect(plan.errors).toEqual([]);
  });
  it("ลูกค้าใหม่ไม่กรอกจำนวนเลย = ผิด", () => {
    expect(buildInitPlan(emptySetup(), false, []).errors.length).toBe(1);
  });
  it("Renew: ย้ายสถานีที่ใช้งาน (เลขเดิม) ยกเว้นที่ติ๊กออก · เลขใหม่ต่อจากเลขสูงสุด ไม่ชน", () => {
    const old = [st("a", "IG", 1), st("b", "IG", 2), st("c", "IG", 9), st("d", "IC", 1), st("e", "AG", 1), st("x", "IG", 4, "lost")];
    const plan = buildInitPlan({ ...emptySetup(), excludedOldIds: ["b"], extraIg: "2", extraIc: "1" }, true, old);
    expect(plan.transferIds.sort()).toEqual(["a", "c", "d", "e"]);
    expect(plan.igNos).toEqual([10, 11]);
    expect(plan.icNos).toEqual([2]);
    expect(plan.index.IG.has(2)).toBe(false);
    expect(plan.index.AG.has(1)).toBe(true);
  });
  it("Renew (2.50): IG เก็บแล้วไม่ย้าย · IG ไม่เก็บย้ายตามปกติ · ค่าเริ่มต้นเลือกเฉพาะที่ไม่เก็บ", () => {
    const collected = { ...st("c1", "IG", 1), collectedAt: "2026-11-01T00:00:00+07:00" };
    const skipped = st("s2", "IG", 2); // ไม่เก็บ = collectedAt ว่าง
    const plan = buildInitPlan({ ...emptySetup(), extraIg: "1" }, true, [collected, skipped, st("d", "IC", 1)]);
    expect(plan.transferIds.sort()).toEqual(["d", "s2"]);
    expect(plan.index.IG.has(1)).toBe(false);
    expect(plan.igNos).toEqual([3]);
  });
  it("Renew (2.50): มีแต่ IG เก็บแล้ว ไม่เพิ่มใหม่ = ผิด (ไม่ส่งไป DB ให้ตอบ SV008)", () => {
    const collected = { ...st("c1", "IG", 1), collectedAt: "2026-11-01T00:00:00+07:00" };
    const plan = buildInitPlan(emptySetup(), true, [collected]);
    expect(plan.transferIds).toEqual([]);
    expect(plan.errors.length).toBe(1);
  });
  it("isCollectedIg: เฉพาะ IG ที่มี collectedAt", () => {
    expect(isCollectedIg({ ...st("a", "IG", 1), collectedAt: "2026-11-01T00:00:00+07:00" })).toBe(true);
    expect(isCollectedIg({ ...st("a", "IG", 1), collectedAt: null })).toBe(false);
    expect(isCollectedIg({ ...st("a", "IC", 1), collectedAt: "2026-11-01T00:00:00+07:00" })).toBe(false);
  });
  it("map SV008 / SV011 / CL001–CL005 เป็นข้อความไทย ไม่ใช่บั๊ก", () => {
    for (const code of ["SV008", "SV011", "CL001", "CL002", "CL003", "CL004", "CL005"]) {
      const r = describeServiceError({ code });
      expect(r.isBug).toBe(false);
      expect(r.message).toMatch(/[ก-๙]/);
    }
    expect(describeServiceError({ code: "SV008" }).message).toContain("เก็บแล้ว");
  });
  it("Renew: ไม่ย้ายและไม่เพิ่มเลย = ผิด", () => {
    const plan = buildInitPlan({ ...emptySetup(), excludedOldIds: ["a"] }, true, [st("a", "IG", 1)]);
    expect(plan.errors.length).toBe(1);
  });
});

describe("stationIndex", () => {
  it("นับเฉพาะสถานีที่ใช้งาน (เลขมีช่องว่างได้)", () => {
    const idx = inUseIndex([st("1", "IG", 1), st("2", "IG", 3), st("3", "IG", 2, "lost"), st("4", "AG", 1, "removed")]);
    expect([...idx.IG].sort()).toEqual([1, 3]);
    expect(idx.AG.size).toBe(0);
  });
  it("baseline: ตัดเลขที่การเข้านี้ฝังไว้ + คืนเลขที่การเข้านี้ทำให้หาย/ถอน", () => {
    const stations = [st("1", "IG", 1), st("2", "IG", 6), st("3", "IG", 3, "lost"), st("4", "IC", 2, "withdrawn")];
    const saved: WorkRowDb[] = [
      { id: "w1", kind: "added", stationType: "IG", stationNos: [6], detail: "" },
      { id: "w2", kind: "lost", stationType: "IG", stationNos: [3], detail: "x" },
      { id: "w3", kind: "withdrawn", stationType: "IC", stationNos: [2], detail: "" },
    ];
    const idx = baselineIndex(stations, saved);
    expect([...idx.IG].sort()).toEqual([1, 3]);
    expect([...idx.IC]).toEqual([2]);
  });
  it("เลข AG ถัดไป / ย่อเลข", () => {
    expect(nextAgNumber([st("a", "AG", 2), st("b", "AG", 5, "removed"), st("c", "IG", 99)])).toBe(6);
    expect(nextAgNumber([])).toBe(1);
    expect(describeNumbers([1, 2, 3, 5, 7, 8])).toBe("1-3, 5, 7-8");
  });
});

// ---------------- validateForm ----------------
/** ข้อมูลสมมติ: IG/IC มีเลขจุดตามการ์ดงาน (pointNo) — จุด 2 (IC) · 3 (IG) · 5 (IG) ใช้งาน · การ์ดมี 5 จุด (จุด 1/4 = สถานีหาย) */
const pt = (s: StationRow, pointNo: number): StationRow => ({ ...s, pointNo });
const STATIONS: StationRow[] = [
  pt(st("ig3", "IG", 3), 3),
  pt(st("ig5", "IG", 5), 5),
  pt(st("ic2", "IC", 2), 2),
  pt(st("ig1x", "IG", 1, "lost"), 1),
  pt(st("ic4x", "IC", 4, "withdrawn"), 4),
  st("ag1", "AG", 1),
  st("ag2", "AG", 2),
];

function form(over: Partial<FormState> = {}): FormState {
  return {
    visitId: "v1",
    isExisting: false,
    teamIds: ["tA"],
    visitDate: "2026-11-12",
    timeIn: "09:30",
    timeOut: "10:30",
    visitType: "routine",
    internalInspection: true,
    normal: true,
    findings: [],
    timbers: [],
    works: [],
    ag: [],
    skipAllAg: false,
    setup: emptySetup(),
    ...over,
  };
}
const ctx = (over: Partial<ValidationContext> = {}): ValidationContext => ({
  stations: STATIONS,
  savedWorks: [],
  needsSetup: false,
  plan: null,
  month: "2026-11",
  ...over,
});
const agp = (over: Partial<AgPointState>): AgPointState => ({
  stationId: "ag1",
  no: 1,
  statusDb: "active",
  statusChoice: "active",
  label: "",
  labelDb: "",
  skip: false,
  baitSelect: "",
  baitCustom: "",
  eaten: "",
  caste: "",
  savedFollowUpNo: null,
  removedHere: false,
  removedNoCheck: false,
  ...over,
});
const wk = (over: Partial<WorkRow>): WorkRow => ({ id: "w", kind: "cap_replaced", type: "IG", noText: "3", detail: "", ...over });

describe("validateForm — หัวฟอร์ม", () => {
  it("ฟอร์มปกติบันทึกได้ (ไม่บังคับระบุผล IG/IC)", () => {
    expect(validateForm(form(), ctx()).missing).toEqual([]);
  });
  it("ขาดทีม วันที่ เวลา", () => {
    const r = validateForm(form({ teamIds: [], visitDate: "", timeIn: "", timeOut: "" }), ctx());
    expect(r.missing.map((m) => m.field)).toEqual(["date", "teams", "timeIn", "timeOut"]);
    expect(r.header).toEqual({ date: true, teams: true, timeIn: true, timeOut: true });
  });
  it("เวลาออกไม่หลังเวลาเข้า / รูปแบบผิด", () => {
    expect(validateForm(form({ timeOut: "09:30" }), ctx()).missing[0]?.field).toBe("timeOut");
    expect(validateForm(form({ timeIn: "9:3" }), ctx()).missing[0]?.field).toBe("timeIn");
  });
  it("วันที่นอกเดือนที่เลือก = เตือน ไม่บล็อก", () => {
    const r = validateForm(form({ visitDate: "2026-10-30" }), ctx());
    expect(r.missing).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });
  it("M72 หัวหน้างาน: วันที่นอกเดือนนี้ + 2 เดือนก่อน = ยังขาด (บล็อก) + กรอบแดงช่องวันที่ · host (ไม่ส่ง) ไม่บล็อก", () => {
    const old = form({ visitDate: "2026-09-30" });
    const r = validateForm(old, ctx({ recorderWindow: "2026-12" }));
    expect(r.missing.map((m) => m.field)).toEqual(["date"]);
    expect(r.missing[0]?.message).toContain("หัวหน้างานแก้ไขย้อนหลังได้ไม่เกิน 3 เดือน");
    expect(r.header.date).toBe(true);
    expect(validateForm(old, ctx()).missing).toEqual([]);
    expect(validateForm(form({ visitDate: "2026-10-01" }), ctx({ recorderWindow: "2026-12" })).missing).toEqual([]);
    expect(validateForm(form({ visitDate: "2027-01-01" }), ctx({ recorderWindow: "2026-12" })).missing.map((m) => m.field)).toEqual(["date"]);
  });
  it("ลูกค้ายังไม่ตั้งสถานี → ต้องมีแผนที่ถูกต้อง", () => {
    const plan = buildInitPlan(emptySetup(), false, []);
    expect(validateForm(form(), ctx({ needsSetup: true, plan })).missing.some((m) => m.field === "setup")).toBe(true);
    const good = buildInitPlan({ ...emptySetup(), igCount: "5" }, false, []);
    expect(validateForm(form(), ctx({ needsSetup: true, plan: good, stations: [] })).missing).toEqual([]);
  });
});

describe("validateForm — พบปลวก", () => {
  const f = (over = {}) => ({
    key: "f",
    type: "IG" as const,
    noText: "3",
    group: "subterranean" as const,
    baitSelect: "50" as const,
    baitCustom: "",
    eaten: "" as const,
    powderText: "",
    ...over,
  });
  it("แถวสมบูรณ์ผ่าน", () => {
    expect(validateForm(form({ findings: [f()] }), ctx()).missing).toEqual([]);
  });
  it("เลขที่ไม่มี / เลขซ้ำ / ไม่เลือกชนิดปลวก / ไม่มีเหยื่อ / สวนไม่มีเคมีผง", () => {
    expect(validateForm(form({ findings: [f({ noText: "99" })] }), ctx()).findings.f?.no).toContain("เกินจำนวนจุดบนการ์ด (มี 5 จุด)");
    const dup = validateForm(form({ findings: [f({ key: "a" }), f({ key: "b" })] }), ctx());
    expect(dup.findings.b?.no).toContain("อยู่ในรายการแล้ว");
    expect(validateForm(form({ findings: [f({ group: "" })] }), ctx()).findings.f?.group).toBeTruthy();
    expect(validateForm(form({ findings: [f({ baitSelect: "" })] }), ctx()).findings.f?.bait).toBeTruthy();
    expect(validateForm(form({ findings: [f({ group: "garden", powderText: "0" })] }), ctx()).findings.f?.powder).toBeTruthy();
  });
  it("สถานีที่ฟอร์มเดียวกันสั่งหาย ลงผลตรวจไม่ได้ · จุดที่ฝังเพิ่ม (ยังไม่มีเลข เกินการ์ด) ลงผลไม่ได้", () => {
    const lost = validateForm(form({ works: [wk({ kind: "lost", noText: "3", detail: "x" })], findings: [f()] }), ctx());
    expect(lost.findings.f?.no).toContain("หาย");
    const added = validateForm(form({ works: [wk({ kind: "added", noText: "1" })], findings: [f({ noText: "6" })] }), ctx());
    expect(added.findings.f?.no).toContain("เกิน");
  });
  it("เลขจุดนับต่อกันทุกชนิด: ชนิดตามที่เลือกในแถว ไม่เตือน ไม่บล็อก (จุด 2 เป็น IC แต่กรอก IG ได้)", () => {
    const r = validateForm(form({ findings: [f({ noText: "2", type: "IG" })] }), ctx());
    expect(r.missing).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
  it("จุดของสถานีที่หาย/ถอนออกแล้ว = ลงผลไม่ได้ · ยกเว้นผลเดิมของการเข้านี้ (แก้การเข้าเดิม)", () => {
    expect(validateForm(form({ findings: [f({ noText: "4" })] }), ctx()).findings.f?.no).toContain("ไม่ได้ใช้งาน");
    expect(validateForm(form({ findings: [f({ noText: "4" })] }), ctx({ savedCheckPoints: new Set([4]) })).missing).toEqual([]);
  });
  it("จุดเดียวกันกรอกคนละชนิดในฟอร์มเดียว (พบปลวก IG 3 + เปลี่ยนไม้ IC 3) = บล็อก", () => {
    const r = validateForm(form({ findings: [f()], timbers: [{ key: "t", type: "IC", noText: "3" }] }), ctx());
    expect(r.timbers.t).toContain("ทั้ง IG และ IC");
  });
  it("เลขจุดว่าง (เช่น สถานีที่ไม่มีเลขจุด) = ฟอร์มฟ้อง ไม่เดาเลข", () => {
    expect(validateForm(form({ findings: [f({ noText: "" })] }), ctx()).findings.f?.no).toContain("เลขจุด");
  });
  it("ตั้งสถานีครั้งแรก: IG 2 + IC 5 = จุด 1–7 กรอกได้ทันที · จุด 8 เกิน", () => {
    const plan = buildInitPlan({ ...emptySetup(), igCount: "2", icCount: "5" }, false, []);
    const c = ctx({ needsSetup: true, plan, stations: [] });
    expect(validateForm(form({ findings: [f({ noText: "7", type: "IC" })] }), c).missing).toEqual([]);
    expect(validateForm(form({ findings: [f({ noText: "8" })] }), c).findings.f?.no).toContain("มี 7 จุด");
  });
});

describe("validateForm — งานซ่อม/ฝังเพิ่ม", () => {
  it("เปลี่ยนฝา: เลขต้องมีอยู่จริง · หายต้องมีรายละเอียด · อื่นๆ ต้องมีรายละเอียด", () => {
    expect(validateForm(form({ works: [wk({ noText: "3, 5" })] }), ctx()).missing).toEqual([]);
    expect(validateForm(form({ works: [wk({ noText: "4" })] }), ctx()).works.w?.no).toContain("ไม่ได้ใช้งาน");
    expect(validateForm(form({ works: [wk({ noText: "9" })] }), ctx()).works.w?.no).toContain("เกิน");
    expect(validateForm(form({ works: [wk({ kind: "lost" })] }), ctx()).works.w?.detail).toBeTruthy();
    expect(validateForm(form({ works: [wk({ kind: "other" })] }), ctx()).works.w?.detail).toBeTruthy();
    expect(validateForm(form({ works: [wk({ noText: "" })] }), ctx()).works.w?.no).toBeTruthy();
  });
  it("ฝังเพิ่ม IG/IC: กรอกแค่จำนวน 1–500 (ระบบให้เลขจุด N+1 เอง)", () => {
    expect(validateForm(form({ works: [wk({ kind: "added", noText: "2" })] }), ctx()).missing).toEqual([]);
    for (const bad of ["", "0", "3, 5", "501", "abc"]) {
      expect(validateForm(form({ works: [wk({ kind: "added", noText: bad })] }), ctx()).works.w?.no).toContain("จำนวน");
    }
  });
  it("หายจุด 5 แล้วฝังเพิ่มในฟอร์มเดียวกัน ได้", () => {
    const r = validateForm(
      form({ works: [wk({ id: "a", kind: "lost", noText: "5", detail: "หาย" }), wk({ id: "b", kind: "added", noText: "1" })] }),
      ctx(),
    );
    expect(r.missing).toEqual([]);
  });
  it("เลขจุดซ้ำระหว่างแถวหาย 2 แถว (ข้ามชนิดก็นับซ้ำ) = ผิด", () => {
    const r = validateForm(
      form({
        works: [
          wk({ id: "a", kind: "lost", noText: "3", detail: "x" }),
          wk({ id: "b", kind: "withdrawn", type: "IC", noText: "3" }),
        ],
      }),
      ctx(),
    );
    expect(r.works.b?.no).toContain("ซ้ำ");
  });
  it("แก้การเข้าเดิม: งานที่บันทึกไว้แล้วไม่ชนตัวเอง (ฝังใหม่จุด 6 ล็อก / หายจุด 3 by_point) · งานเลขต่อชนิดเดิมล็อกไม่ตรวจเลข", () => {
    const stations = [pt(st("1", "IG", 1), 1), pt(st("2", "IG", 2), 6), pt(st("3", "IG", 3, "lost"), 3)];
    const saved: WorkRowDb[] = [
      { id: "w1", kind: "added", stationType: "IG", stationNos: [6], detail: "", byPoint: true },
      { id: "w2", kind: "lost", stationType: "IG", stationNos: [3], detail: "x", byPoint: true },
      { id: "w3", kind: "cap_replaced", stationType: "IG", stationNos: [9], detail: "", byPoint: false },
    ];
    const ref = (w: WorkRowDb, locked: boolean) => ({
      kind: w.kind,
      type: w.stationType,
      stationNos: w.stationNos,
      byPoint: w.byPoint === true,
      noText: w.stationNos.join(", "),
      locked,
    });
    const r = validateForm(
      form({
        works: [
          wk({ id: "w1", kind: "added", noText: "6", saved: ref(saved[0] as WorkRowDb, true) }),
          wk({ id: "w2", kind: "lost", noText: "3", detail: "x", saved: ref(saved[1] as WorkRowDb, false) }),
          wk({ id: "w3", kind: "cap_replaced", noText: "9", saved: ref(saved[2] as WorkRowDb, true) }),
        ],
      }),
      ctx({ stations, savedWorks: saved }),
    );
    expect(r.missing).toEqual([]);
  });
});

describe("validateForm — แก้การเข้าเก่า: งานซ่อมเลขจุดที่จุดถูกบันทึกหายภายหลัง (v0.13.7)", () => {
  const stations = [pt(st("1", "IG", 1), 1), pt(st("2", "IG", 2, "lost"), 2)];
  const saved: WorkRowDb[] = [{ id: "w1", kind: "cap_replaced", stationType: "IG", stationNos: [2], detail: "", byPoint: true }];
  const ref = { kind: "cap_replaced" as const, type: "IG" as const, stationNos: [2], byPoint: true, noText: "2", locked: false };
  it("เลขยังเหมือนที่บันทึกไว้ → ผ่าน แม้จุดนั้นหายไปแล้วในการเข้าครั้งหลัง", () => {
    const r = validateForm(form({ works: [wk({ id: "w1", kind: "cap_replaced", noText: "2", saved: ref })] }), ctx({ stations, savedWorks: saved }));
    expect(r.missing).toEqual([]);
  });
  it("เปลี่ยนไปใช้เลขจุดอื่นที่ไม่ได้ใช้งานแล้ว / แถวใหม่ที่ใช้จุดที่หาย → ยังบล็อก", () => {
    const changed = validateForm(
      form({ works: [wk({ id: "w1", kind: "cap_replaced", noText: "2", saved: { ...ref, stationNos: [5] } })] }),
      ctx({ stations, savedWorks: saved }),
    );
    expect(changed.works.w1?.no).toContain("ไม่ได้ใช้งาน");
    const fresh = validateForm(form({ works: [wk({ id: "n1", kind: "cap_replaced", noText: "2" })] }), ctx({ stations, savedWorks: saved }));
    expect(fresh.works.n1?.no).toContain("ไม่ได้ใช้งาน");
  });
});

describe("validateForm — กล่อง AG (D10)", () => {
  it("จุดค้างที่ยังไม่กรอก = ขาด · กรอกครบ/ไม่ได้ตรวจ/ข้ามทั้งหมด = ผ่าน", () => {
    const pts = [agp({}), agp({ stationId: "ag2", no: 2 })];
    expect(validateForm(form({ ag: pts }), ctx()).missing[0]?.message).toContain("1, 2");
    const done = [agp({ baitSelect: "50", caste: "none" }), agp({ stationId: "ag2", no: 2, skip: true })];
    expect(validateForm(form({ ag: done }), ctx()).missing).toEqual([]);
    expect(validateForm(form({ ag: pts, skipAllAg: true }), ctx()).missing).toEqual([]);
  });
  it("เหยื่อพิมพ์เองผิดกติกา = ขาด", () => {
    const r = validateForm(form({ ag: [agp({ baitSelect: "other", baitCustom: "260", caste: "ทหาร" })] }), ctx());
    expect(r.ag.ag1?.bait).toBeTruthy();
  });
});
