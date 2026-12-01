import { describe, expect, it } from "vitest";

import {
  assignableTeamIds,
  canRecordService,
  describeTeamsByKind,
  isTeamAssignableToContract,
  isTeamAssignableToVisit,
  isTeamKind,
  sortTeamsByKind,
  TEAM_KINDS,
  teamUnavailableNote,
  teamsForPicker,
} from "./teamKind";

describe("teamKind", () => {
  it("isTeamKind รับเฉพาะ 2 ประเภท (M47: ไม่มี supervisor แล้ว)", () => {
    expect(isTeamKind("service")).toBe(true);
    expect(isTeamKind("install")).toBe(true);
    expect(isTeamKind("supervisor")).toBe(false);
    expect(isTeamKind("A")).toBe(false);
    expect(isTeamKind(null)).toBe(false);
  });

  it("TEAM_KINDS = service, install (ตัวเลือกประเภทในหน้าตั้งค่าไม่มีหัวหน้างาน)", () => {
    expect(TEAM_KINDS).toEqual(["service", "install"]);
  });

  it("canRecordService: service/install ได้ (ตรง SV006)", () => {
    expect(canRecordService("service")).toBe(true);
    expect(canRecordService("install")).toBe(true);
  });

  it("sortTeamsByKind ไม่แก้อาร์เรย์เดิม", () => {
    const input = [
      { code: "Z", kind: "install" as const },
      { code: "A", kind: "service" as const },
    ];
    expect(sortTeamsByKind(input).map((t) => t.code)).toEqual(["A", "Z"]);
    expect(input.map((t) => t.code)).toEqual(["Z", "A"]);
  });

  it("describeTeamsByKind รวมรหัสตามประเภท · ข้ามประเภทที่ไม่มี · ทีมใหม่ปรากฏเอง", () => {
    expect(
      describeTeamsByKind([
        { code: "Z", kind: "install" },
        { code: "P", kind: "service" },
        { code: "A", kind: "service" },
      ]),
    ).toBe("ทีมบริการ A, P · ทีมติดตั้ง Z");
    expect(describeTeamsByKind([{ code: "A", kind: "service" }])).toBe("ทีมบริการ A");
    expect(describeTeamsByKind([])).toBe("");
  });
});

/** ทีมตัวอย่าง: เปิด/ปิด × บริการ/ติดตั้ง */
const A = { id: "tA", code: "A", kind: "service" as const, isActive: true };
const Z = { id: "tZ", code: "Z", kind: "install" as const, isActive: true };
const OLD = { id: "tO", code: "O", kind: "service" as const, isActive: false };
const OLD2 = { id: "tY", code: "Y", kind: "install" as const, isActive: false };
const ALL = [A, Z, OLD, OLD2];

describe("ทีมที่เลือกให้งานใหม่ได้ (M26/M33)", () => {
  it("สัญญา: เปิดใช้งานเท่านั้น (ตรง TM004)", () => {
    expect(ALL.filter(isTeamAssignableToContract).map((t) => t.code)).toEqual(["A", "Z"]);
  });

  it("การเข้าบริการ: เปิด + service/install เท่านั้น (ตรง TM004 + SV006)", () => {
    expect(ALL.filter(isTeamAssignableToVisit).map((t) => t.code)).toEqual(["A", "Z"]);
  });

  it("งานใหม่ (ยังไม่มีทีม): ทีมปิดไม่อยู่ในตัวเลือก", () => {
    expect(teamsForPicker(ALL, [], isTeamAssignableToContract).map((t) => t.code)).toEqual(["A", "Z"]);
    expect(teamsForPicker(ALL, [], isTeamAssignableToVisit).map((t) => t.code)).toEqual(["A", "Z"]);
  });

  it("งานเก่าที่มีทีมปิดอยู่แล้ว: ยังโชว์ชื่อทีมเดิมในตัวเลือก", () => {
    const value = [A.id, OLD.id, OLD2.id];
    expect(teamsForPicker(ALL, value, isTeamAssignableToContract).map((t) => t.code)).toEqual(["A", "Z", "O", "Y"]);
  });

  it("ติ๊กทีมเดิมออกแล้ว ทีมนั้นหายจากรายการ (เพิ่มกลับไม่ได้)", () => {
    const afterUntick = [A.id, OLD2.id];
    expect(teamsForPicker(ALL, afterUntick, isTeamAssignableToContract).map((t) => t.code)).toEqual(["A", "Z", "Y"]);
  });

  it("ป้ายอธิบาย: ปิดใช้งาน / ปกติ = null", () => {
    expect(teamUnavailableNote(OLD)).toBe("ปิดใช้งาน");
    expect(teamUnavailableNote(A)).toBeNull();
  });

  it("ค่าตั้งต้นของงานใหม่ (ทีมครั้งก่อน): ตัดทีมปิด/ไม่รู้จักออก คงลำดับเดิม", () => {
    const last = [Z.id, OLD.id, A.id, OLD2.id, "tX"];
    expect(assignableTeamIds(last, ALL, isTeamAssignableToVisit)).toEqual([Z.id, A.id]);
  });
});
