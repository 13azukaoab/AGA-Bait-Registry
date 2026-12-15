import { describe, expect, it } from "vitest";

import {
  branchGroupLabel,
  branchOpensJobs,
  buildMoveParams,
  canMoveFromBranch,
  describeMoveError,
  groupBranches,
  jobOpeningBranches,
  moveTargetBranches,
  movedButSaveFailedText,
  parseClosedMonths,
  parseMoveDuplicates,
  resolveMoveIntent,
  sortByBranchGroup,
  validateMoveReason,
  type MoveProfile,
} from "./branchGuard";
import { resolveBranch, type BranchOption } from "./branchMatch";

const b = (id: string, name: string, division: string, hub: string | null = null): BranchOption => ({
  id,
  name,
  zoneId: "z",
  zoneName: "เขต 1",
  division,
  hub,
});
const NAKHON = b("b1", "นครปฐม", "central");
const KKN = b("b2", "ขอนแก่น", "province", "HUB.ขอนแก่น");
const PKT = b("b3", "ภูเก็ต", "province", "HUB.ภูเก็ต");
const NST = b("b4", "นครศรีธรรมราช", "province");
const UDON = b("b5", "อุดรธานี", "province", "HUB.ขอนแก่น");
const ALL = [KKN, NST, PKT, NAKHON, UDON];

const owner: MoveProfile = { role: "host", positionCode: "owner", divisionScope: ["central"] };
const om: MoveProfile = { role: "host", positionCode: "om", divisionScope: [] };
const pm: MoveProfile = { role: "host", positionCode: "pm", divisionScope: ["central", "province"] };
const adminBoth: MoveProfile = { role: "admin", positionCode: null, divisionScope: ["central", "province"] };
const adminCentral: MoveProfile = { role: "admin", positionCode: null, divisionScope: ["central"] };
const recorder: MoveProfile = { role: "recorder", positionCode: null, divisionScope: ["central", "province"] };

describe("สาขาที่เปิดงานได้ + จัดกลุ่ม", () => {
  it("เปิดงานได้เฉพาะส่วนกลางหรืออยู่ใน HUB", () => {
    expect(branchOpensJobs(NAKHON)).toBe(true);
    expect(branchOpensJobs(KKN)).toBe(true);
    expect(branchOpensJobs(NST)).toBe(false);
    expect(branchOpensJobs({})).toBe(false);
    expect(jobOpeningBranches(ALL).map((x) => x.name)).toEqual(["ขอนแก่น", "ภูเก็ต", "นครปฐม", "อุดรธานี"]);
  });

  it("ป้ายกลุ่ม: ส่วนกลาง / ชื่อ HUB / ไม่มี", () => {
    expect(branchGroupLabel(NAKHON)).toBe("ส่วนกลาง");
    expect(branchGroupLabel(PKT)).toBe("HUB.ภูเก็ต");
    expect(branchGroupLabel(NST)).toBeNull();
  });

  it("จัดกลุ่มตามลำดับ ส่วนกลาง → HUB.ขอนแก่น → HUB.ภูเก็ต · ข้ามสาขาที่ไม่เปิดงาน · ไม่แสดงกลุ่มว่าง", () => {
    const groups = groupBranches(ALL);
    expect(groups.map((g) => g.label)).toEqual(["ส่วนกลาง", "HUB.ขอนแก่น", "HUB.ภูเก็ต"]);
    expect(groups[1]!.branches.map((x) => x.name)).toEqual(["ขอนแก่น", "อุดรธานี"]);
    expect(groupBranches([PKT]).map((g) => g.label)).toEqual(["HUB.ภูเก็ต"]);
    expect(groupBranches([NST])).toEqual([]);
    expect(sortByBranchGroup(ALL).map((x) => x.name)).toEqual(["นครปฐม", "ขอนแก่น", "อุดรธานี", "ภูเก็ต"]);
  });

  it("HUB ที่ไม่รู้จักต่อท้ายกลุ่ม ไม่ทำให้สาขาหาย", () => {
    const x = b("b9", "สงขลา", "province", "HUB.ใหม่");
    expect(groupBranches([x, NAKHON]).map((g) => g.label)).toEqual(["ส่วนกลาง", "HUB.ใหม่"]);
  });
});

describe("ใครเห็นช่องย้ายสาขา", () => {
  it("เจ้าของ/OM เห็นทุกสาขา (รวมสาขานอก HUB)", () => {
    expect(canMoveFromBranch(owner, NST)).toBe(true);
    expect(canMoveFromBranch(om, NAKHON)).toBe(true);
  });
  it("host ตำแหน่งอื่น (PM) ไม่เห็น", () => {
    expect(canMoveFromBranch(pm, NAKHON)).toBe(false);
  });
  it("admin เห็นเมื่อสาขาเดิมอยู่ในขอบเขต", () => {
    expect(canMoveFromBranch(adminBoth, NST)).toBe(true);
    expect(canMoveFromBranch(adminCentral, NAKHON)).toBe(true);
    expect(canMoveFromBranch(adminCentral, NST)).toBe(false);
  });
  it("role อื่น/ไม่รู้สาขา ไม่เห็น", () => {
    expect(canMoveFromBranch(recorder, NAKHON)).toBe(false);
    expect(canMoveFromBranch(adminBoth, null)).toBe(false);
  });
  it("ปลายทาง: เจ้าของ/OM = สาขาที่เปิดงานได้ทั้งหมด · admin = เฉพาะที่อยู่ในขอบเขตด้วย", () => {
    expect(moveTargetBranches(owner, ALL).map((x) => x.name)).toEqual(["ขอนแก่น", "ภูเก็ต", "นครปฐม", "อุดรธานี"]);
    expect(moveTargetBranches(adminCentral, ALL).map((x) => x.name)).toEqual(["นครปฐม"]);
    expect(moveTargetBranches(adminBoth, ALL)).toHaveLength(4);
    expect(moveTargetBranches(recorder, [])).toEqual([]);
  });
});

describe("resolveMoveIntent", () => {
  const cur = { branchId: NST.id, division: "province" };
  it("ไม่ได้เปลี่ยน/ไม่มีสิทธิ์ = none", () => {
    expect(resolveMoveIntent(owner, cur, "นครศรีธรรมราช", ALL, resolveBranch)).toEqual({ kind: "none" });
    expect(resolveMoveIntent(pm, cur, "นครปฐม", ALL, resolveBranch)).toEqual({ kind: "none" });
  });
  it("เลือกสาขาที่เปิดงานได้ = move", () => {
    const r = resolveMoveIntent(owner, cur, "นครปฐม", ALL, resolveBranch);
    expect(r).toEqual({ kind: "move", target: NAKHON });
  });
  it("สาขานอก HUB / ไม่พบ / ว่าง = invalid", () => {
    expect(resolveMoveIntent(owner, { branchId: NAKHON.id, division: "central" }, "นครศรีธรรมราช", ALL, resolveBranch).kind).toBe("invalid");
    expect(resolveMoveIntent(owner, cur, "ไม่มีสาขานี้", ALL, resolveBranch).kind).toBe("invalid");
    expect(resolveMoveIntent(owner, cur, "  ", ALL, resolveBranch).kind).toBe("invalid");
  });
  it("admin ย้ายออกนอกขอบเขตไม่ได้", () => {
    const r = resolveMoveIntent(adminCentral, { branchId: NAKHON.id, division: "central" }, "ขอนแก่น", ALL, resolveBranch);
    expect(r.kind).toBe("invalid");
  });
});

describe("เหตุผล + พารามิเตอร์", () => {
  it("เหตุผล 1–500 ตัวอักษร", () => {
    expect(validateMoveReason("")).not.toBeNull();
    expect(validateMoveReason("   ")).not.toBeNull();
    expect(validateMoveReason("ลงผิดสาขา")).toBeNull();
    expect(validateMoveReason("ก".repeat(500))).toBeNull();
    expect(validateMoveReason("ก".repeat(501))).not.toBeNull();
  });
  it("p_force ส่งเฉพาะเจ้าของ/OM ที่ยืนยัน", () => {
    const input = { customerId: "c1", newBranchId: "b1", reason: "  ลงผิด  " };
    expect(buildMoveParams(owner, input)).toEqual({ p_customer_id: "c1", p_new_branch_id: "b1", p_reason: "ลงผิด" });
    expect(buildMoveParams(owner, { ...input, force: true })).toMatchObject({ p_force: true });
    expect(buildMoveParams(om, { ...input, force: true })).toMatchObject({ p_force: true });
    expect(buildMoveParams(adminBoth, { ...input, force: true })).not.toHaveProperty("p_force");
    expect(buildMoveParams(pm, { ...input, force: true })).not.toHaveProperty("p_force");
    expect(buildMoveParams(owner, { ...input, force: false })).not.toHaveProperty("p_force");
  });
});

describe("describeMoveError", () => {
  it("MV005 / MV004 / BR001 / MV001 / 42501", () => {
    expect(describeMoveError({ code: "MV005" }, owner).message).toContain("เหตุผล");
    expect(describeMoveError({ code: "MV004" }, owner).kind).toBe("not_found");
    expect(describeMoveError({ code: "BR001" }, owner).message).toContain("เฉพาะส่วนกลางและ HUB");
    expect(describeMoveError({ code: "MV001" }, owner).kind).toBe("direct_update");
    expect(describeMoveError({ code: "42501" }, adminBoth).kind).toBe("forbidden");
  });
  it("MV003 แสดงชื่อที่ชน", () => {
    const f = describeMoveError({ code: "MV003", details: JSON.stringify([{ id: "x", name: "บริษัท เอ" }]) }, owner);
    expect(f.kind).toBe("duplicate");
    expect(f.message).toContain("บริษัท เอ");
    expect(f.duplicates).toEqual([{ id: "x", name: "บริษัท เอ" }]);
  });
  it("MV003 DETAIL เพี้ยน = ยังมีข้อความ ไม่พัง", () => {
    expect(describeMoveError({ code: "MV003", details: "not json" }, owner).duplicates).toEqual([]);
  });
  it("MV002: เจ้าของ/OM ยืนยันข้ามได้ + คำเตือน snapshot · admin ต้องไปขอเจ้าของ", () => {
    const d = "2026-03,2026-04";
    const o = describeMoveError({ code: "MV002", details: d }, owner);
    expect(o.canForce).toBe(true);
    expect(o.closedMonths).toEqual(["2026-03", "2026-04"]);
    expect(o.message).toContain("ต้องสั่งคำนวณ snapshot ใหม่ของเดือนที่ปิดแล้ว");
    const a = describeMoveError({ code: "MV002", details: d }, adminBoth);
    expect(a.canForce).toBe(false);
    expect(a.message).toContain("เจ้าของ");
  });
  it("code ไม่รู้จัก = ข้อความทั่วไป ไม่โชว์ข้อความดิบ", () => {
    const f = describeMoveError({ code: "XX999", message: "secret raw" }, owner);
    expect(f.kind).toBe("unknown");
    expect(f.message).not.toContain("secret");
  });
  it("parse helpers", () => {
    expect(parseClosedMonths("2026-03, 2026-04,bad")).toEqual(["2026-03", "2026-04"]);
    expect(parseClosedMonths(null)).toEqual([]);
    expect(parseMoveDuplicates('{"a":1}')).toEqual([]);
  });
  it("ข้อความหลังย้ายสำเร็จแต่บันทึกไม่สำเร็จ บอกทั้งสองส่วน", () => {
    const t = movedButSaveFailedText("นครปฐม", "เลขที่สัญญาซ้ำ");
    expect(t).toContain("ย้ายลูกค้าไปสาขา นครปฐม สำเร็จแล้ว");
    expect(t).toContain("ไม่สำเร็จ");
    expect(t).toContain("เลขที่สัญญาซ้ำ");
  });
});
