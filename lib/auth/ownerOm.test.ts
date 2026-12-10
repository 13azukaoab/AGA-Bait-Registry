import { describe, expect, it } from "vitest";

import { isOwnerOrOmProfile } from "./ownerOm";

describe("isOwnerOrOmProfile", () => {
  it("host + owner/om = ใช่ · host + pm/อื่น = ไม่ · ไม่ใช่ host = ไม่ (แม้ตำแหน่งตรง) · ไม่มีตำแหน่ง = ไม่", () => {
    expect(isOwnerOrOmProfile({ role: "host", positionCode: "owner" })).toBe(true);
    expect(isOwnerOrOmProfile({ role: "host", positionCode: "om" })).toBe(true);
    expect(isOwnerOrOmProfile({ role: "host", positionCode: "pm" })).toBe(false);
    expect(isOwnerOrOmProfile({ role: "admin", positionCode: "om" })).toBe(false);
    expect(isOwnerOrOmProfile({ role: "host", positionCode: null })).toBe(false);
  });
});

import { NAV_GROUPS, filterNavForRole } from "../../components/shell/nav-items";

describe("เมนู \"จัดการผู้ใช้\" เห็นเฉพาะเจ้าของ/OM", () => {
  const keys = (ownerOm?: boolean) => filterNavForRole(NAV_GROUPS, "host", ownerOm).flatMap((g) => g.items.map((i) => i.key));
  it("PM (ไม่ส่ง/false) ไม่เห็น users แต่เห็นเมนู host อื่น · เจ้าของ/OM เห็น", () => {
    expect(keys()).not.toContain("users");
    expect(keys(false)).not.toContain("users");
    expect(keys(false)).toContain("settings");
    expect(keys(true)).toContain("users");
  });
});
