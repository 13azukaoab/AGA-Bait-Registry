import { describe, expect, it } from "vitest";

import { TABLE_BOX } from "./columns";

describe("TABLE_BOX (แบบ ก: หัวตารางค้างทุกจอ กล่องพอดีจอ)", () => {
  it("md ขึ้นไป เลื่อนในกล่อง สูงสุด = จอ − topbar − 0.75rem", () => {
    expect(TABLE_BOX).toContain("md:max-h-[calc(100dvh-var(--topbar-h)-0.75rem)]");
    expect(TABLE_BOX).toContain("md:overflow-y-auto");
  });
  it("ไม่เหลือค่าเผื่อ 9rem เดิม (ทำให้กล่องเกินจอเตี้ย)", () => {
    expect(TABLE_BOX).not.toContain("-9rem");
  });
  it("ยังมี @container และ overflow-x-auto", () => {
    const classes = TABLE_BOX.split(/\s+/);
    expect(classes).toContain("@container");
    expect(classes).toContain("overflow-x-auto");
  });
});
