import { describe, expect, it } from "vitest";

import { TABLE_BOX } from "./columns";

describe("TABLE_BOX (กันเลื่อนซ้อนบนจอโน้ตบุ๊กเตี้ย)", () => {
  const gate = "[@media(min-width:768px)_and_(min-height:800px)]";
  it("เลื่อนแนวตั้งในกล่องเฉพาะจอที่สูง >= 800px", () => {
    expect(TABLE_BOX).toContain(`${gate}:max-h-[calc(100dvh-var(--topbar-h)-1.5rem)]`);
    expect(TABLE_BOX).toContain(`${gate}:overflow-y-auto`);
  });
  it("ไม่มี max-h / overflow-y แบบ md ล้วน หรือแบบไม่มีเงื่อนไข และไม่เหลือ -9rem", () => {
    expect(TABLE_BOX).not.toContain("-9rem");
    expect(TABLE_BOX).not.toMatch(/(^|\s)md:max-h/);
    expect(TABLE_BOX).not.toMatch(/(^|\s)md:overflow-y/);
    expect(TABLE_BOX).not.toMatch(/(^|\s)overflow-y-/);
  });
  it("ยังมี @container และ overflow-x-auto", () => {
    const classes = TABLE_BOX.split(/\s+/);
    expect(classes).toContain("@container");
    expect(classes).toContain("overflow-x-auto");
  });
});
