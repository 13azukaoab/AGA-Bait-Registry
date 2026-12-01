import { describe, expect, it } from "vitest";
import {
  findExactSeller,
  formatSellerLabel,
  isNewSellerName,
  matchSellers,
  normalizeLikeDb,
  normalizeThaiName,
  positionToRole,
  sellerToAutofillOnBlur,
  shouldAutofillOnBlur,
  toSellerOption,
  type SellerOption,
} from "./match";

const s = (
  id: string,
  name: string,
  branch: string | null,
  position = "Sale",
  active?: boolean,
): SellerOption => ({
  id,
  name,
  position,
  branch,
  ...(active === undefined ? {} : { active }),
});

describe("normalizeLikeDb (must equal DB: trim + collapse whitespace + lowercase)", () => {
  it("trims, collapses whitespace incl. NBSP, lowercases", () => {
    expect(normalizeLikeDb("  เจน  จิรา  ")).toBe("เจน จิรา");
    expect(normalizeLikeDb("SomChai \t Jai")).toBe("somchai jai");
  });
  it("does NOT strip titles or zero-width chars (DB does not)", () => {
    expect(normalizeLikeDb("คุณเจนจิรา")).toBe("คุณเจนจิรา");
    expect(normalizeLikeDb("K. Somchai")).toBe("k. somchai");
    expect(normalizeLikeDb("เจน​จิรา")).toBe("เจน​จิรา");
  });
});

describe("normalizeThaiName (suggestions only)", () => {
  it("collapses whitespace, removes zero-width, lowercases", () => {
    expect(normalizeThaiName("  เจน  จิรา​  ")).toBe("เจน จิรา");
    expect(normalizeThaiName("เจน​จิรา")).toBe("เจนจิรา");
    expect(normalizeThaiName("SOMCHAI")).toBe("somchai");
    expect(normalizeThaiName("นํา")).toBe(normalizeThaiName("นำ"));
  });
  it("strips title prefixes for matching", () => {
    expect(normalizeThaiName("คุณเจนจิรา")).toBe("เจนจิรา");
    expect(normalizeThaiName("นาย สมชาย")).toBe("สมชาย");
    expect(normalizeThaiName("นางสาวเจนจิรา")).toBe("เจนจิรา");
    expect(normalizeThaiName("นางสมศรี")).toBe("สมศรี");
    expect(normalizeThaiName("น.ส. เจนจิรา")).toBe("เจนจิรา");
    expect(normalizeThaiName("K. Somchai")).toBe("somchai");
    expect(normalizeThaiName("Khun Somchai")).toBe("somchai");
  });
  it("does not strip 'khun' inside a name, nor reduce to empty", () => {
    expect(normalizeThaiName("Khunanan")).toBe("khunanan");
    expect(normalizeThaiName("นาย")).toBe("นาย");
  });
});

describe("matchSellers", () => {
  const list = [
    s("1", "เจนจิรา", "A"),
    s("2", "เจนจิรา", "B", "AM"),
    s("3", "สมชาย ใจดี", "A"),
    s("4", "ปรีชา เจนวิทย์", "A"),
  ];

  it("returns nothing under 2 characters", () => {
    expect(matchSellers("เ", list)).toEqual([]);
    expect(matchSellers("  ข ", list)).toEqual([]);
  });
  it("tolerates spacing differences both ways", () => {
    expect(matchSellers("เจน จิรา", list).map((m) => m.id)).toEqual(["1", "2"]);
    expect(matchSellers("สมชาย ใจดี", list).map((m) => m.id)).toEqual(["3"]);
    expect(matchSellers("สมชายใจ", list).map((m) => m.id)).toEqual(["3"]);
  });
  it("puts the row's branch first for duplicate names", () => {
    const r = matchSellers("เจนจิรา", list, { branch: "B" });
    expect(r.map((m) => m.id)).toEqual(["2", "1"]);
    expect(r[0]!.isSameBranch).toBe(true);
    expect(r[1]!.isSameBranch).toBe(false);
  });
  it("no row branch -> nobody is same branch", () => {
    expect(matchSellers("เจนจิรา", list, { branch: null }).every((m) => !m.isSameBranch)).toBe(true);
  });
  it("ignores title prefixes in the query and in names", () => {
    expect(matchSellers("คุณสมชาย", list).map((m) => m.id)).toEqual(["3"]);
    expect(matchSellers("สมชาย", [s("9", "คุณสมชาย ใจดี", "A")]).map((m) => m.id)).toEqual(["9"]);
  });
  it("respects the limit", () => {
    const many = Array.from({ length: 20 }, (_, i) => s(String(i), `สมชาย${i}`, "A"));
    expect(matchSellers("สมชาย", many)).toHaveLength(8);
    expect(matchSellers("สมชาย", many, { limit: 3 })).toHaveLength(3);
  });
  it("excludes inactive names", () => {
    const r = matchSellers("เจนจิรา", [s("1", "เจนจิรา", "A", "Sale", false), s("2", "เจนจิรา", "B")]);
    expect(r.map((m) => m.id)).toEqual(["2"]);
  });
  it("ranks full-name prefix > word prefix > substring (same branch)", () => {
    const r = matchSellers("เจน", [
      s("sub", "ปรีเจนา", "A"),
      s("word", "ปรีชา เจนวิทย์", "A"),
      s("pre", "เจนจิรา", "A"),
    ]);
    expect(r.map((m) => m.id)).toEqual(["pre", "word", "sub"]);
    expect(r.map((m) => m.matchRank)).toEqual([0, 1, 2]);
  });
  it("same branch beats better match quality", () => {
    const r = matchSellers("เจน", [s("pre", "เจนจิรา", "A"), s("sub", "ปรีเจนา", "B")], { branch: "B" });
    expect(r.map((m) => m.id)).toEqual(["sub", "pre"]);
  });
  it("orders by Thai collation within the same rank", () => {
    const r = matchSellers("สม", [s("c", "สมหญิง", "A"), s("a", "สมกิต", "A"), s("b", "สมชาย", "A")]);
    expect(r.map((m) => m.name)).toEqual(["สมกิต", "สมชาย", "สมหญิง"]);
  });
});

describe("findExactSeller (DB normalization, all branches)", () => {
  const list = [s("1", "เจนจิรา", "A"), s("2", "เจนจิรา", "B", "AM"), s("3", "สมชาย", "A", "AM")];

  it("prefers the row's branch", () => {
    const r = findExactSeller("  เจนจิรา ", list, "B");
    expect(r.seller?.id).toBe("2");
    expect(r.ambiguous).toBe(false);
  });
  it("does not ignore title prefixes (DB would see a different name)", () => {
    expect(findExactSeller("คุณเจนจิรา", list, "B").matches).toHaveLength(0);
  });
  it("flags ambiguous when several other branches match and none is the row's", () => {
    const r = findExactSeller("เจนจิรา", list, "C");
    expect(r.seller).toBeNull();
    expect(r.ambiguous).toBe(true);
    expect(r.matches).toHaveLength(2);
    expect(findExactSeller("เจนจิรา", list, null).ambiguous).toBe(true);
  });
  it("returns the single match even in another branch", () => {
    const r = findExactSeller("สมชาย", list, "C");
    expect(r.seller?.id).toBe("3");
    expect(r.ambiguous).toBe(false);
  });
  it("is case-insensitive for Latin and collapses inner spaces", () => {
    const l = [s("1", "Somchai  Jai", "A")];
    expect(findExactSeller("somchai jai", l, "A").seller?.id).toBe("1");
  });
  it("returns nothing for unknown or blank names", () => {
    expect(findExactSeller("ไม่มี", list, "A")).toEqual({ seller: null, ambiguous: false, matches: [] });
    expect(findExactSeller("   ", list, "A").seller).toBeNull();
  });
  it("prefers active over inactive", () => {
    const r = findExactSeller("เจนจิรา", [s("1", "เจนจิรา", "A", "Sale", false), s("2", "เจนจิรา", "B")], "A");
    expect(r.seller?.id).toBe("2");
  });
});

describe("isNewSellerName", () => {
  const list = [s("1", "เจนจิรา", "A"), s("2", "สมชาย", null)];
  it("true for a name not in the list", () => expect(isNewSellerName("วิชัย", list)).toBe(true));
  it("false for an existing name in ANY branch (DB normalization)", () => {
    expect(isNewSellerName("เจนจิรา", list)).toBe(false);
    expect(isNewSellerName("  เจนจิรา  ", list)).toBe(false);
    expect(isNewSellerName("สมชาย", list)).toBe(false);
  });
  it("a title prefix makes it a different (new) name — same as the DB", () => {
    expect(isNewSellerName("คุณเจนจิรา", list)).toBe(true);
  });
  it("false for empty / whitespace-only", () => {
    expect(isNewSellerName("", list)).toBe(false);
    expect(isNewSellerName("   ", list)).toBe(false);
  });
});

describe("helpers", () => {
  it("formatSellerLabel joins name · position · branch and omits a missing branch", () => {
    expect(formatSellerLabel({ name: "เจนจิรา", position: "AM", branchName: "ภูเก็ต" })).toBe(
      "เจนจิรา · AM · ภูเก็ต",
    );
    expect(formatSellerLabel({ name: "เจนจิรา", position: "Sale", branchName: null })).toBe("เจนจิรา · Sale");
  });
  it("positionToRole maps DB positions to draft roles", () => {
    expect(positionToRole("AM")).toBe("am");
    expect(positionToRole("Sale")).toBe("sale");
    expect(positionToRole("weird")).toBe("sale");
  });
  it("toSellerOption maps a DB row with branch name lookup", () => {
    const o = toSellerOption(
      { id: "x", name: "เจนจิรา", position: "AM", branch_id: "b1", is_active: true },
      new Map([["b1", "ภูเก็ต"]]),
    );
    expect(o).toEqual({ id: "x", name: "เจนจิรา", position: "AM", branch: "b1", branchName: "ภูเก็ต", active: true });
    expect(toSellerOption({ id: "y", name: "n", position: "Sale", branch_id: null, is_active: false }).active).toBe(false);
  });
});

describe("shouldAutofillOnBlur / sellerToAutofillOnBlur (blur ไม่ทับตำแหน่ง)", () => {
  const list = [s("1", "เจนจิรา", "A", "Sale"), s("2", "เจนจิรา", "B", "AM"), s("3", "สมชาย", "A", "AM")];

  it("กรณี 1: เลือกจากรายการ (สาขาอื่น) แล้ว blur → ไม่เติมทับ", () => {
    expect(shouldAutofillOnBlur({ valueAtFocus: "", value: "เจนจิรา", pickedFromList: true })).toBe(false);
    expect(
      sellerToAutofillOnBlur({ valueAtFocus: "", value: "เจนจิรา", pickedFromList: true, options: list, branchId: "A" }),
    ).toBeNull();
  });
  it("กรณี 2: แค่โฟกัสแล้ว blur โดยชื่อไม่เปลี่ยน (แก้ตำแหน่งเองไว้) → ไม่เติมทับ", () => {
    expect(shouldAutofillOnBlur({ valueAtFocus: "สมชาย", value: "สมชาย", pickedFromList: false })).toBe(false);
    expect(
      sellerToAutofillOnBlur({ valueAtFocus: "สมชาย", value: "สมชาย", pickedFromList: false, options: list, branchId: "A" }),
    ).toBeNull();
  });
  it("กรณี 3: แถวที่บันทึกแล้ว Tab ผ่านช่อง (ต่างแค่ช่องว่าง/ตัวพิมพ์) → ไม่เติม", () => {
    expect(shouldAutofillOnBlur({ valueAtFocus: "Somchai", value: "  somchai ", pickedFromList: false })).toBe(false);
  });
  it("พิมพ์ชื่อใหม่ที่ตรงเป๊ะ → เติมตำแหน่ง (เลือกสาขาของแถวก่อน)", () => {
    const r = sellerToAutofillOnBlur({ valueAtFocus: "", value: "เจนจิรา", pickedFromList: false, options: list, branchId: "B" });
    expect(r?.id).toBe("2");
    expect(
      sellerToAutofillOnBlur({ valueAtFocus: "สม", value: "สมชาย", pickedFromList: false, options: list, branchId: "B" })?.position,
    ).toBe("AM");
  });
  it("พิมพ์ชื่อซ้ำหลายสาขาที่ไม่ใช่สาขาของแถว (กำกวม) → ไม่เติม", () => {
    expect(
      sellerToAutofillOnBlur({ valueAtFocus: "", value: "เจนจิรา", pickedFromList: false, options: list, branchId: "C" }),
    ).toBeNull();
  });
  it("ชื่อที่ตรงเฉพาะผู้ขาย inactive → ไม่เติมตำแหน่ง แต่ไม่นับเป็นชื่อใหม่ และไม่ถูกเสนอในรายการ", () => {
    const inactive = [s("9", "วิชัย", "A", "AM", false)];
    expect(
      sellerToAutofillOnBlur({ valueAtFocus: "", value: "วิชัย", pickedFromList: false, options: inactive, branchId: "A" }),
    ).toBeNull();
    expect(isNewSellerName("วิชัย", inactive)).toBe(false);
    expect(matchSellers("วิชัย", inactive)).toEqual([]);
  });
});
