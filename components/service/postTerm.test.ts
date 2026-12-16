import { describe, expect, it } from "vitest";

import { describeServiceError } from "./errors";
import { describeDbError } from "@/components/customers-new/errors";
import {
  buildPostTermPayload,
  canGrantPostTerm,
  canManagePostTerm,
  canRevokeGrant,
  grantBadgeText,
  grantStatusText,
  grantsOfContract,
  isGrantUsable,
  parsePostTermParam,
  pickGrantRow,
  postTermHref,
  toGrantSummary,
  validateGrantInput,
  validateRevokeReason,
  type PostTermBalanceRow,
} from "./postTerm";

/** ข้อมูลทั้งหมดเป็นของสมมติ · วันนี้ 16/12/2026 */
const TODAY = "2026-12-16";
const CONTRACT = "33333333-3333-4333-8333-333333333333";

const row = (over: Partial<PostTermBalanceRow> = {}): PostTermBalanceRow => ({
  grant_id: "44444444-4444-4444-8444-444444444441",
  contract_id: CONTRACT,
  visits_granted: 12,
  used: 0,
  remaining: 12,
  valid_until: null,
  revoked_at: null,
  granted_by: null,
  granted_at: "2026-12-10T03:00:00+00:00",
  reason: "เหตุผลสมมติ",
  usable: true,
  ...over,
});

describe("สิทธิ์ / การมองเห็นปุ่ม", () => {
  const ended = { stateCode: "ended", status: "expired_pending_collection", cancelled: false, renewed: false };

  it("canManagePostTerm: host + recorder เท่านั้น", () => {
    expect(canManagePostTerm("host")).toBe(true);
    expect(canManagePostTerm("recorder")).toBe(true);
    expect(canManagePostTerm("admin")).toBe(false);
    expect(canManagePostTerm("viewer")).toBe(false);
    expect(canManagePostTerm(null)).toBe(false);
  });

  it("canGrantPostTerm: การ์ดจบสัญญาแล้ว + ไม่ยกเลิก/ปิด/ต่ออายุ (ตรงด่าน PT008/PT009/PT010)", () => {
    expect(canGrantPostTerm("host", ended)).toBe(true);
    expect(canGrantPostTerm("recorder", { ...ended, status: "active" })).toBe(true);
    expect(canGrantPostTerm("admin", ended)).toBe(false);
    expect(canGrantPostTerm("viewer", ended)).toBe(false);
    expect(canGrantPostTerm("host", { ...ended, stateCode: "in_term" })).toBe(false);
    expect(canGrantPostTerm("host", { ...ended, stateCode: "closed", status: "closed" })).toBe(false);
    expect(canGrantPostTerm("host", { ...ended, status: "closed" })).toBe(false);
    expect(canGrantPostTerm("host", { ...ended, status: "cancelled" })).toBe(false);
    expect(canGrantPostTerm("host", { ...ended, cancelled: true })).toBe(false);
    expect(canGrantPostTerm("host", { ...ended, renewed: true })).toBe(false);
  });

  it("canRevokeGrant: ยกเลิกแล้วไม่มีปุ่ม · admin ไม่มีปุ่ม", () => {
    expect(canRevokeGrant("recorder", row())).toBe(true);
    expect(canRevokeGrant("host", row({ revoked_at: "2026-12-12T00:00:00Z" }))).toBe(false);
    expect(canRevokeGrant("admin", row())).toBe(false);
  });
});

describe("เลือกแถวสิทธิ์", () => {
  it("ไม่มีแถว → null", () => {
    expect(pickGrantRow([])).toBeNull();
    expect(pickGrantRow(undefined)).toBeNull();
    expect(toGrantSummary(null)).toBeNull();
  });

  it("2 สิทธิ์ใช้ได้ → แถวที่ให้ก่อน (ตัวที่ RPC ใช้เอง) ไม่ใช่ผลรวม", () => {
    const old = row({ grant_id: "g-old", granted_at: "2026-12-01T00:00:00Z", remaining: 1, used: 11 });
    const recent = row({ grant_id: "g-new", granted_at: "2026-12-12T00:00:00Z", remaining: 10, visits_granted: 10 });
    const picked = pickGrantRow([recent, old]);
    expect(picked?.grant_id).toBe("g-old");
    expect(toGrantSummary(picked)).toEqual({ remaining: 1, validUntil: undefined, revoked: false });
  });

  it("ไม่มีแถวใช้ได้ → แถวล่าสุด (บอกว่ายกเลิก/หมด)", () => {
    const a = row({ grant_id: "a", granted_at: "2026-12-01T00:00:00Z", usable: false, remaining: 0, used: 12 });
    const b = row({ grant_id: "b", granted_at: "2026-12-05T00:00:00Z", usable: false, revoked_at: "2026-12-06T00:00:00Z" });
    const picked = pickGrantRow([b, a]);
    expect(picked?.grant_id).toBe("b");
    expect(isGrantUsable(picked)).toBe(false);
    expect(toGrantSummary(picked)?.revoked).toBe(true);
  });

  it("usable แต่ remaining 0 ไม่ถูกเลือกเป็นตัวใช้ได้", () => {
    const zero = row({ grant_id: "z", granted_at: "2026-12-01T00:00:00Z", remaining: 0 });
    const ok = row({ grant_id: "o", granted_at: "2026-12-02T00:00:00Z" });
    expect(pickGrantRow([zero, ok])?.grant_id).toBe("o");
  });

  it("grantsOfContract: เฉพาะสัญญานั้น เรียงเก่า→ใหม่", () => {
    const other = row({ grant_id: "x", contract_id: "other" });
    const a = row({ grant_id: "a", granted_at: "2026-12-05T00:00:00Z" });
    const b = row({ grant_id: "b", granted_at: "2026-12-01T00:00:00Z" });
    expect(grantsOfContract([a, other, b], CONTRACT).map((r) => r.grant_id)).toEqual(["b", "a"]);
  });
});

describe("ข้อความป้าย", () => {
  it("เหลือ N ครั้ง (หมด dd/mm/yyyy) · ไม่มีวันหมด = ไม่ต่อท้าย", () => {
    expect(grantBadgeText(row({ remaining: 3, valid_until: "2027-03-31" }))).toBe("เหลือ 3 ครั้ง (หมด 31/03/2027)");
    expect(grantBadgeText(row({ remaining: 12 }))).toBe("เหลือ 12 ครั้ง");
  });
  it("grantStatusText: ยกเลิก / ใช้ครบ / หมดอายุ / ใช้ไม่ได้", () => {
    expect(grantStatusText(row({ revoked_at: "2026-12-12T00:00:00Z" }), TODAY)).toBe("ยกเลิกแล้ว");
    expect(grantStatusText(row({ remaining: 0 }), TODAY)).toBe("ใช้ครบแล้ว");
    expect(grantStatusText(row({ valid_until: "2026-12-15" }), TODAY)).toBe("หมดอายุแล้ว");
    expect(grantStatusText(row({ usable: false }), TODAY)).toContain("ใช้ไม่ได้");
    expect(grantStatusText(row({ remaining: 5 }), TODAY)).toBe("เหลือ 5 ครั้ง");
  });
});

describe("ลิงก์โหมดบันทึก", () => {
  it("postTermHref: คีย์ post_term แยกจาก ?contract=&makeup= · มีแต่ UUID", () => {
    const href = postTermHref(CONTRACT);
    expect(href).toBe(`/service?post_term=${CONTRACT}`);
    const q = new URL(href!, "http://x").searchParams;
    expect(q.has("contract")).toBe(false);
    expect(q.has("makeup")).toBe(false);
    expect(postTermHref("not-a-uuid")).toBeNull();
  });
  it("parsePostTermParam: ไม่ใช่ UUID = null (ไม่เปิดรายอื่นแทน)", () => {
    expect(parsePostTermParam(CONTRACT)).toBe(CONTRACT);
    expect(parsePostTermParam("")).toBeNull();
    expect(parsePostTermParam("1; drop")).toBeNull();
    expect(parsePostTermParam(undefined)).toBeNull();
  });
});

describe("payload save_post_term_visit", () => {
  it("ไม่มีคีย์ makeup_for_month (แม้ค่า null) · visit_type = routine · มี post_term_grant_id · ไม่แก้ object เดิม", () => {
    const base = { visit_id: "v", contract_id: CONTRACT, visit_type: "follow_up", makeup_for_month: null as string | null, works: [] };
    const out = buildPostTermPayload(base, "g1");
    expect("makeup_for_month" in out).toBe(false);
    expect(out.visit_type).toBe("routine");
    expect(out.post_term_grant_id).toBe("g1");
    expect(out.visit_id).toBe("v");
    expect("makeup_for_month" in base).toBe(true);
  });
  it("payload ปกติ (ไม่มีคีย์ชดเชย) ผ่านได้ตรงๆ", () => {
    const out = buildPostTermPayload({ visit_id: "v", visit_type: "routine" }, "g2");
    expect(Object.keys(out).sort()).toEqual(["post_term_grant_id", "visit_id", "visit_type"]);
  });
});

describe("ฟอร์มให้สิทธิ์ / ยกเลิกสิทธิ์", () => {
  const ok = { visitsText: "12", reason: "  ชดเชยตามที่ตกลง  ", validUntil: "", note: "" };
  it("ครบ → args ของ RPC (ตัดช่องว่าง · ว่าง = null)", () => {
    expect(validateGrantInput(CONTRACT, ok, TODAY)).toEqual({
      ok: true,
      args: { p_contract_id: CONTRACT, p_visits: 12, p_reason: "ชดเชยตามที่ตกลง", p_valid_until: null, p_note: null },
    });
    const withDate = validateGrantInput(CONTRACT, { ...ok, validUntil: TODAY, note: " หมายเหตุ " }, TODAY);
    expect(withDate.ok && withDate.args.p_valid_until).toBe(TODAY);
    expect(withDate.ok && withDate.args.p_note).toBe("หมายเหตุ");
  });
  it("จำนวนครั้ง 1–60 เท่านั้น", () => {
    for (const v of ["0", "61", "", "2.5", "-1", "abc"]) {
      expect(validateGrantInput(CONTRACT, { ...ok, visitsText: v }, TODAY).ok).toBe(false);
    }
    expect(validateGrantInput(CONTRACT, { ...ok, visitsText: "1" }, TODAY).ok).toBe(true);
    expect(validateGrantInput(CONTRACT, { ...ok, visitsText: "60" }, TODAY).ok).toBe(true);
  });
  it("เหตุผลบังคับ · วันหมดสิทธิ์ห้ามเป็นอดีต · หมายเหตุ ≤ 1000", () => {
    const r = validateGrantInput(CONTRACT, { ...ok, reason: "   ", validUntil: "2026-12-15", note: "x".repeat(1001) }, TODAY);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors).toEqual([
      "กรุณาใส่เหตุผล",
      "วันหมดสิทธิ์เป็นวันที่ผ่านมาแล้ว",
      "หมายเหตุยาวเกิน 1,000 ตัวอักษร",
    ]);
    expect(validateGrantInput(CONTRACT, { ...ok, reason: "x".repeat(501) }, TODAY).ok).toBe(false);
  });
  it("validateRevokeReason", () => {
    expect(validateRevokeReason(" ")).toBe("กรุณาใส่เหตุผลที่ยกเลิกสิทธิ์");
    expect(validateRevokeReason("x".repeat(501))).toContain("ยาวเกิน");
    expect(validateRevokeReason("ลูกค้าไม่ต้องการแล้ว")).toBeNull();
  });
});

describe("แปล error (M71)", () => {
  it("PT001–PT014 + SV003 เป็นข้อความไทย ไม่ใช่บั๊ก", () => {
    const expected: Record<string, string> = {
      PT001: "ไม่พบสัญญาหรือสิทธิ์",
      PT002: "สิทธิ์นี้เป็นของสัญญาอื่น",
      PT003: "ต้องเป็นบริการประจำ ไม่ใช่การชดเชย",
      PT004: "หลังเดือนบริการสุดท้าย",
      PT005: "ลงวันที่ล่วงหน้าไม่ได้",
      PT006: "สิทธิ์นี้ถูกยกเลิกแล้ว",
      PT007: "สิทธิ์หมดอายุแล้ว",
      PT008: "สัญญายกเลิกแล้ว",
      PT009: "สัญญาต่ออายุแล้ว",
      PT010: "สัญญาปิดแล้ว — ต้องเปิดสัญญาก่อนจึงใช้สิทธิ์ได้",
      PT011: "สิทธิ์ใช้ครบแล้ว / ไม่มีสิทธิ์ที่ใช้ได้",
      PT012: "กรุณาใส่เหตุผล",
      PT013: "จำนวนครั้งต้องเป็น 1–60",
      PT014: "วันหมดสิทธิ์เป็นวันที่ผ่านมาแล้ว",
      SV003: "ยังไม่ได้ตั้งจำนวนสถานี",
    };
    for (const [code, text] of Object.entries(expected)) {
      const e = describeServiceError({ code, message: "x" });
      expect(e.isBug, code).toBe(false);
      expect(e.message, code).toContain(text);
    }
  });
  it("42501 ของ RPC สิทธิ์ (not allowed) = ไม่มีสิทธิ์", () => {
    const e = describeServiceError({ code: "42501", message: "not allowed to grant post-term service" });
    expect(e.message).toContain("ไม่มีสิทธิ์");
  });
  it("PT004 ตอนแก้สัญญา (หน้าเปิดงาน) = แก้ระยะสัญญาไม่ได้", () => {
    expect(describeDbError({ code: "PT004", message: "post-term visits would fall inside the service months" })).toContain(
      "แก้ระยะสัญญาไม่ได้ มีบริการหลังหมดสัญญาที่จะทับเดือนบริการ",
    );
  });
});
