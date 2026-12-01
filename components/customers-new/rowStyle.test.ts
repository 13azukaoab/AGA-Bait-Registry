import { describe, expect, it } from "vitest";

import { DIMMED_ROW_CLASS, EDIT_ROW_CLASS, ROW_HOVER_CLASS, rowBgClass } from "./rowStyle";

describe("rowBgClass", () => {
  it("แถวปกติมี class ไฮไลต์ตอนชี้/โฟกัส", () => {
    expect(rowBgClass({})).toBe(ROW_HOVER_CLASS);
    expect(ROW_HOVER_CLASS).toContain("hover:bg-");
    expect(ROW_HOVER_CLASS).toContain("focus-within:bg-");
  });
  it("แถวที่มีสถานะคงสีสถานะ ไม่ใช้ไฮไลต์", () => {
    expect(rowBgClass({ showError: true })).toBe("bg-danger-soft");
    expect(rowBgClass({ warn: true })).toBe("bg-warn-soft");
  });
  it("แถวที่กำลังแก้: พื้น --edit-row-bg + แถบซ้าย 5px + กรอบ 2px สี accent และแยกจาก hover", () => {
    const c = rowBgClass({ isEdit: true });
    expect(c).toBe(EDIT_ROW_CLASS);
    expect(c).toContain("bg-[var(--edit-row-bg)]");
    expect(c).toContain("inset_5px_0_0_var(--accent)");
    expect(c).toContain("inset_0_2px_0_var(--accent)");
    expect(c).toContain("inset_-2px_0_0_var(--accent)");
    expect(c).not.toContain("hover:");
    expect(c).not.toContain("focus-within:");
  });
  it("แถวที่กำลังแก้ชนะทุกสถานะอื่น", () => {
    expect(rowBgClass({ isEdit: true, dimmed: true, showError: true, warn: true })).toBe(EDIT_ROW_CLASS);
  });
  it("แถวจาง: opacity .6 และไม่กลับมาชัดตอนชี้เมาส์ (ไม่มี hover/focus-within)", () => {
    const c = rowBgClass({ dimmed: true });
    expect(c).toBe(DIMMED_ROW_CLASS);
    expect(c).toContain("opacity-60");
    expect(c).not.toContain("hover:");
    expect(c).not.toContain("focus-within:");
  });
  it("ไม่ใช้ hex", () => {
    for (const c of [ROW_HOVER_CLASS, EDIT_ROW_CLASS, DIMMED_ROW_CLASS]) expect(c).not.toMatch(/#[0-9a-f]{3,6}/i);
  });
});
