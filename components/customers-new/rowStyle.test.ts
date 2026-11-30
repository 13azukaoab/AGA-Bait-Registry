import { describe, expect, it } from "vitest";

import { ROW_HOVER_CLASS, rowBgClass } from "./rowStyle";

describe("rowBgClass", () => {
  it("แถวปกติมี class ไฮไลต์ตอนชี้/โฟกัส", () => {
    expect(rowBgClass({})).toBe(ROW_HOVER_CLASS);
    expect(ROW_HOVER_CLASS).toContain("hover:bg-");
    expect(ROW_HOVER_CLASS).toContain("focus-within:bg-");
  });
  it("แถวที่มีสถานะคงสีสถานะ ไม่ใช้ไฮไลต์", () => {
    expect(rowBgClass({ isEdit: true })).toBe("bg-accent-soft");
    expect(rowBgClass({ showError: true })).toBe("bg-danger-soft");
    expect(rowBgClass({ warn: true })).toBe("bg-warn-soft");
  });
  it("ไม่ใช้ hex", () => {
    expect(ROW_HOVER_CLASS).not.toMatch(/#[0-9a-f]{3,6}/i);
  });
});
