import { describe, expect, it } from "vitest";

import { diffRecord, type FormatCtx } from "./historyDiff";
import { fieldLabel } from "./historyLabels";

const ctx: FormatCtx = { branchName: () => null, personName: () => null };

describe("ig_ic_all_normal (M72)", () => {
  it("มีชื่อช่องภาษาไทย", () => {
    expect(fieldLabel("ig_ic_all_normal")).toBe("IG/IC ปกติทั้งหมด");
  });

  it.each([
    [null, true, "ว่าง", "ใช่"],
    [false, true, "ไม่ใช่", "ใช่"],
    [true, false, "ใช่", "ไม่ใช่"],
  ])("ประวัติการแก้ %s → %s เป็นข้อความไทย", (from, to, before, after) => {
    expect(diffRecord({ ig_ic_all_normal: from }, { ig_ic_all_normal: to }, ctx)).toEqual([
      { key: "ig_ic_all_normal", label: "IG/IC ปกติทั้งหมด", before, after, opaque: false },
    ]);
  });
});
