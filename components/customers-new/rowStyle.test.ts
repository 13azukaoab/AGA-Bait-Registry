import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DIMMED_ROW_CLASS, EDIT_ROW_CLASS, ROW_HOVER_CLASS, ZEBRA_ROW_CLASS, rowBgClass } from "./rowStyle";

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
  it("แถวสลับสี: พื้น surface-2 และ hover/โฟกัสยังทับได้ด้วยสีอื่น", () => {
    const c = rowBgClass({ zebra: true });
    expect(ZEBRA_ROW_CLASS).toBe("bg-surface-2");
    expect(c.split(" ")).toContain(ZEBRA_ROW_CLASS);
    expect(c).toContain(ROW_HOVER_CLASS);
    expect(ROW_HOVER_CLASS).toBe("hover:bg-row-hover focus-within:bg-row-hover");
  });
  it("สลับสีอยู่ลำดับต่ำสุด: แก้ / จาง / error / warn ชนะ", () => {
    expect(rowBgClass({ zebra: true, isEdit: true })).toBe(EDIT_ROW_CLASS);
    expect(rowBgClass({ zebra: true, dimmed: true })).toBe(DIMMED_ROW_CLASS);
    expect(rowBgClass({ zebra: true, showError: true })).toBe("bg-danger-soft");
    expect(rowBgClass({ zebra: true, warn: true })).toBe("bg-warn-soft");
  });
  it("token --row-hover มีครบทั้งชุดสว่าง + มืด 2 ที่ และผูกกับ Tailwind", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css.match(/--row-hover: #[0-9a-f]{6};/gi)).toHaveLength(3);
    expect(css).toContain("--color-row-hover: var(--row-hover);");
  });
  it("ไม่ใช้ hex", () => {
    for (const c of [ROW_HOVER_CLASS, ZEBRA_ROW_CLASS, EDIT_ROW_CLASS, DIMMED_ROW_CLASS])
      expect(c).not.toMatch(/#[0-9a-f]{3,6}/i);
  });
});
