import { describe, expect, it } from "vitest";

import { TABLE_BOX } from "./columns";

describe("TABLE_BOX (แบบ ก: หัวตารางค้างทุกจอ กล่องพอดีจอ)", () => {
  it("md ขึ้นไป: กล่องกินพื้นที่ที่เหลือ (flex-1) แล้วเลื่อนเอง · มีความสูงขั้นต่ำ", () => {
    expect(TABLE_BOX).toContain("md:flex-1");
    expect(TABLE_BOX).toContain("md:overflow-y-auto");
    expect(TABLE_BOX).toContain("md:min-h-[12rem]");
  });
  it("ไม่เหลือค่า max-h เดิมที่คำนวณจากความสูงจอ (ทำให้เกิดแถบเลื่อนซ้อน)", () => {
    expect(TABLE_BOX).not.toContain("md:max-h");
    expect(TABLE_BOX).not.toContain("-9rem");
  });
  it("ยังมี @container และ overflow-x-auto", () => {
    const classes = TABLE_BOX.split(/\s+/);
    expect(classes).toContain("@container");
    expect(classes).toContain("overflow-x-auto");
  });
});
