/**
 * ตัวแปลงรายชื่อผู้ขาย (DECISIONS 2.143) — ข้อมูลในเทสเป็นชื่อสมมติทั้งหมด
 */
import { describe, expect, it } from "vitest";

import { BRANCHES } from "./branches";
import {
  BRANCH_EN_TO_TH,
  branchKey,
  branchLabelPosition,
  mapBranchName,
  normalizeSellerName,
  parseSellerList,
  parseSellerPosition,
  sellerNameKey,
} from "./sellerList";

/** แถวรูปแบบไฟล์จริง: A ว่าง · B ชื่อ · C ตำแหน่ง · D สาขา */
const r = (name: string | null, pos: string | null, branch: string | null) => [null, name, pos, branch];

describe("normalizeSellerName / sellerNameKey", () => {
  it("trim + ยุบช่องว่างซ้อน (รวม NBSP/tab) เหลือ 1", () => {
    expect(normalizeSellerName("  สมมติ   ชื่อ\t ")).toBe("สมมติ ชื่อ");
    expect(normalizeSellerName("ก  ข")).toBe("ก ข");
    expect(normalizeSellerName("สมมติ ฎ ")).toBe("สมมติ ฎ");
    // ตรงกับ seller_name_normalize() ใน DB: NBSP นับเป็นช่องว่าง · zero-width space (U+200B) ไม่นับ (คงไว้)
    const nbsp = String.fromCharCode(0xa0);
    const zwsp = String.fromCharCode(0x200b);
    expect(normalizeSellerName(`${nbsp}ก${nbsp}${nbsp}ข${nbsp}`)).toBe("ก ข");
    expect(normalizeSellerName(`ก${zwsp}ข`)).toBe(`ก${zwsp}ข`);
  });
  it("คีย์เทียบเป็นตัวพิมพ์เล็ก", () => {
    expect(sellerNameKey("  Somchai  TEST ")).toBe("somchai test");
  });
});

describe("parseSellerPosition", () => {
  it("รับ AM / Sale ไม่สนตัวพิมพ์ และจุดท้าย", () => {
    expect(parseSellerPosition("AM")).toBe("AM");
    expect(parseSellerPosition(" am. ")).toBe("AM");
    expect(parseSellerPosition("Sale")).toBe("Sale");
    expect(parseSellerPosition("SALE")).toBe("Sale");
  });
  it("ตำแหน่งแปลก = null", () => {
    expect(parseSellerPosition("")).toBeNull();
    expect(parseSellerPosition("Manager")).toBeNull();
    expect(parseSellerPosition("Sale Consultant")).toBeNull();
    expect(parseSellerPosition("AM/Sale")).toBeNull();
  });
});

describe("branchKey / mapBranchName — คำนำหน้า ช่องว่าง สะกดผิด", () => {
  it.each([
    ["AM. Pattanakarn Branch ", "พัฒนาการ"],
    ["AM Patumwan Branch", "ปทุมวัน"],
    ["Sale Consultant Rayong Branch", "ระยอง"],
    ["Sale Consultant Patumwan  Branch", "ปทุมวัน"],
    ["Sale. Satorn Branch", "สาทร"],
    ["Sale. Prachinburi Branch", "ปราจีนบุรี"],
    ["Sale Chonburi  Branch", "ชลบุรี"],
    ["AM. Sukhumwit  Branch", "สุขุมวิท"],
    ["AM. Rama4 Branch", "พระราม 4"],
    ["Sale Rama 4 Branch", "พระราม 4"],
    ["Sale Rama 2 Branch", "พระราม 2"],
    ["Sale Samutprakran Branch", "สมุทรปราการ"],
    ["AM. Puket Branch", "ภูเก็ต"],
    ["AM. Nakornratsrima Branch", "โคราช"],
    ["Sale Nakornsritammarat Branch", "นครศรีธรรมราช"],
    ["Sale Pissanulok Branch", "พิษณุโลก"],
    ["Sale Kohsamui Branch", "เกาะสมุย"],
    ["sale   huahin   branch", "หัวหิน"],
  ])("%s → %s", (raw, th) => {
    expect(mapBranchName(raw)).toBe(th);
  });

  it("ตัดคำนำหน้าเฉพาะต้นข้อความ", () => {
    expect(branchKey("AM. Rama 2 Branch")).toBe("rama2");
    expect(branchKey("Sale Consultant Rayong Branch")).toBe("rayong");
  });

  it("สาขาไม่รู้จัก / ว่าง / สะกดคล้ายแต่ไม่อยู่ในตาราง = null (ไม่เดา)", () => {
    expect(mapBranchName("AM. Bangna Branch")).toBeNull();
    expect(mapBranchName("Sale Pattanakan Branch")).toBeNull(); // คล้าย แต่ไม่อยู่ในตาราง
    expect(mapBranchName("")).toBeNull();
    expect(mapBranchName("AM. Branch")).toBeNull();
    expect(mapBranchName("constructor")).toBeNull(); // กันคีย์ของ Object.prototype
  });

  it("ทุกค่าในตารางเป็นชื่อสาขาจริง และครอบคลุมครบ 43 สาขา", () => {
    const names = new Set(BRANCHES.map((b) => b.name));
    const mapped = new Set(Object.values(BRANCH_EN_TO_TH));
    for (const th of mapped) expect(names.has(th)).toBe(true);
    expect(mapped.size).toBe(43);
  });

  it("branchLabelPosition อ่านตำแหน่งจากคำนำหน้า", () => {
    expect(branchLabelPosition("AM. Satorn Branch")).toBe("AM");
    expect(branchLabelPosition("Sale Patumwan Branch")).toBe("Sale");
    expect(branchLabelPosition("Sale Consultant Rayong Branch")).toBe("Sale");
    expect(branchLabelPosition("Satorn Branch")).toBeNull();
  });
});

describe("parseSellerList", () => {
  it("แปลงแถวปกติ ข้ามแถวว่าง และนับแถวแบบ Excel (1-based)", () => {
    const res = parseSellerList([
      [],
      r("สมมติ ก", "Sale", "Sale Pattanakarn Branch"),
      r(null, null, null),
      r("สมมติ ข", "AM", "AM. Satorn Branch"),
    ]);
    expect(res.rowsRead).toBe(2);
    expect(res.sellers).toEqual([
      { row: 2, name: "สมมติ ก", position: "Sale", branch: "พัฒนาการ", branchRaw: "Sale Pattanakarn Branch" },
      { row: 4, name: "สมมติ ข", position: "AM", branch: "สาทร", branchRaw: "AM. Satorn Branch" },
    ]);
    expect(res.unmatched).toEqual([]);
  });

  it("จดแถวที่ต้อง trim/ยุบช่องว่างชื่อ", () => {
    const res = parseSellerList([r(" สมมติ   ค ", "AM", "AM. Saraburi Branch")]);
    expect(res.sellers[0]!.name).toBe("สมมติ ค");
    expect(res.cleaned).toEqual([{ row: 1, raw: " สมมติ   ค ", name: "สมมติ ค" }]);
  });

  it("สาขาไม่รู้จัก → unmatched (ไม่ส่งเข้า sellers)", () => {
    const res = parseSellerList([r("สมมติ ง", "Sale", "Sale Bangna Branch")]);
    expect(res.sellers).toEqual([]);
    expect(res.unmatched).toEqual([
      { row: 1, name: "สมมติ ง", positionRaw: "Sale", branchRaw: "Sale Bangna Branch", reasons: ["unknownBranch"] },
    ]);
  });

  it("ตำแหน่งแปลก / ชื่อว่าง / ชื่อยาวเกิน 80 → unmatched พร้อมเหตุผลครบ", () => {
    const long = "ก".repeat(81);
    const res = parseSellerList([
      r("สมมติ จ", "Manager", "AM. Krabi Branch"),
      r(null, "AM", "AM. Krabi Branch"),
      r(long, "AM", "AM. Krabi Branch"),
      r("สมมติ ฉ", "", "AM. Unknown Branch"),
    ]);
    expect(res.sellers).toEqual([]);
    expect(res.unmatched.map((u) => u.reasons)).toEqual([
      ["unknownPosition"],
      ["emptyName"],
      ["nameTooLong"],
      ["unknownPosition", "unknownBranch"],
    ]);
  });

  it("ชื่อยาว 80 ตัวอักษรพอดี = ผ่าน", () => {
    const res = parseSellerList([r("ก".repeat(80), "AM", "AM. Krabi Branch")]);
    expect(res.sellers).toHaveLength(1);
  });

  it("ตำแหน่ง C ไม่ตรงคำนำหน้า D → ใช้ C + เตือน", () => {
    const res = parseSellerList([r("สมมติ ช", "AM", "Sale Patumwan Branch")]);
    expect(res.sellers[0]).toMatchObject({ position: "AM", branch: "ปทุมวัน" });
    expect(res.warnings).toEqual([expect.objectContaining({ row: 1, kind: "positionLabelMismatch" })]);
  });

  it("ชื่อเดียวกันคนละสาขา = 2 คน · ชื่อ+สาขาซ้ำ (ช่องว่างต่าง) = แถวซ้ำ", () => {
    const res = parseSellerList([
      r("สมมติ ซ", "Sale", "Sale Chiangmai Branch"),
      r("สมมติ ซ", "AM", "AM. Satorn Branch"),
      r("สมมติ  ซ ", "AM", "AM. Satorn Branch"),
    ]);
    expect(res.sellers).toHaveLength(2);
    expect(res.duplicates).toEqual([{ row: 3, firstRow: 2, name: "สมมติ ซ", branch: "สาทร" }]);
    expect(res.sameNameOtherBranch).toEqual([
      {
        name: "สมมติ ซ",
        rows: [
          { row: 1, branch: "เชียงใหม่", position: "Sale" },
          { row: 2, branch: "สาทร", position: "AM" },
        ],
      },
    ]);
  });

  it("ชื่อ+สาขาเดียวกันแต่ตำแหน่งต่าง = ซ้ำ (unique index ไม่รวมตำแหน่ง)", () => {
    const res = parseSellerList([
      r("สมมติ ฌ", "Sale", "Sale Krabi Branch"),
      r("สมมติ ฌ", "AM", "AM. Krabi Branch"),
    ]);
    expect(res.sellers).toHaveLength(1);
    expect(res.duplicates).toHaveLength(1);
  });
});
