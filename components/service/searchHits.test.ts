import { describe, expect, it } from "vitest";

import { monthLabel } from "@/lib/service/months";

import {
  actionHref,
  hitLinks,
  orderHits,
  resolveInitialOpen,
  toHit,
  type HitLinkContext,
  type SearchRow,
  type ZoneSearchHit,
} from "./searchHits";
import type { PostTermBalanceRow } from "./postTerm";

/** ข้อมูลทั้งหมดเป็นของสมมติ · วันนี้ 15/12/2026 · เดือนที่เลือก ธ.ค. 2026 */
const TODAY = "2026-12-15";
const MONTH = "2026-12";
const BRANCH = "11111111-1111-4111-8111-111111111111";
const ZONE = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";

const row = (over: Partial<SearchRow> = {}): SearchRow => ({
  id: ID,
  contract_no: "CT26-0000001",
  start_date: "2026-06-01",
  end_date: null,
  term_months: 12,
  value_total: 20000,
  status: "active",
  cancelled_at: null,
  stations_initialized_at: "2026-06-02T03:00:00+00:00",
  customers: { name: "ลูกค้าสมมติ", branch_id: BRANCH },
  contract_pauses: [],
  ...over,
});

const ctx: HitLinkContext = { month: MONTH, currentMonth: MONTH, zoneOfBranch: (b) => (b === BRANCH ? ZONE : undefined) };
const links = (hit: ZoneSearchHit, c: HitLinkContext = ctx) => hitLinks(hit, c, monthLabel);
const query = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams);

describe("toHit — สถานะแต่ละแบบ", () => {
  it("อยู่ในเดือนบริการ → กรอกเดือนนี้ (ปุ่มหลัก) + กล่อง AG นอกรอบ", () => {
    const hit = toHit(row(), MONTH, TODAY);
    expect(hit.state.code).toBe("in_term");
    const l = links(hit);
    expect(l.actions.map((a) => a.action)).toEqual(["open_month", "ag_follow_up"]);
    expect(l.actions[0]?.label).toBe("กรอกผลเดือนนี้");
    expect(query(l.actions[0]!.href)).toEqual({ zone: ZONE, branch: BRANCH, month: MONTH, open: ID });
    expect(new URL(l.actions[0]!.href, "http://x").pathname).toBe("/service");
    expect(new URL(l.actions[1]!.href, "http://x").pathname).toBe("/bait");
  });

  it("จบแล้ว มีสถานี + มีกล่อง AG → กรอกเดือนสุดท้าย (ย้อนหลัง) + กล่อง AG นอกรอบ", () => {
    const hit = toHit(row({ start_date: "2025-12-09", status: "expired_pending_collection" }), MONTH, TODAY, { liveAgCount: 2 });
    expect(hit.state.code).toBe("ended");
    expect(hit.state.label).toBe("จบสัญญา 08/12/2026");
    const l = links(hit);
    expect(l.actions.map((a) => a.action)).toEqual(["open_last_month", "ag_follow_up"]);
    expect(l.actions[0]?.label).toBe("กรอกเดือนสุดท้าย (พฤศจิกายน 2026)");
    expect(query(l.actions[0]!.href)).toEqual({ zone: ZONE, branch: BRANCH, month: "2026-11", open: ID });
    // กล่อง AG นอกรอบใช้เดือนปัจจุบัน (วันที่ตั้งต้นของฟอร์ม = วันนี้) · หน้า /bait ดึงรายนี้มาใส่รายชื่อเอง
    expect(query(l.actions[1]!.href).month).toBe(MONTH);
  });

  it("ดูเดือนย้อนหลังอยู่ → กรอกผลใช้เดือนที่เลือก แต่กล่อง AG นอกรอบใช้เดือนปัจจุบัน", () => {
    const past: HitLinkContext = { ...ctx, month: "2026-08" };
    const hit = toHit(row(), "2026-08", TODAY);
    const l = links(hit, past);
    expect(l.actions.map((a) => [a.action, query(a.href).month])).toEqual([
      ["open_month", "2026-08"],
      ["ag_follow_up", MONTH],
    ]);
  });

  it("จบแล้ว ไม่มีสถานี (ไม่มีกล่อง AG) → ตั้งสถานีที่เดือนบริการสุดท้ายเท่านั้น", () => {
    const hit = toHit(row({ start_date: "2025-12-09", stations_initialized_at: null }), MONTH, TODAY, { liveAgCount: 0 });
    expect(hit.state.label).toBe("จบสัญญา 08/12/2026 · ยังไม่ได้ตั้งสถานีในระบบ");
    const l = links(hit);
    expect(l.actions.map((a) => a.action)).toEqual(["setup_stations"]);
    expect(l.actions[0]?.label).toBe("ตั้งสถานี (พฤศจิกายน 2026)");
    expect(query(l.actions[0]!.href)).toEqual({ zone: ZONE, branch: BRANCH, month: "2026-11", open: ID });
  });

  it("อยู่ในเดือนบริการ ไม่มีสถานี → ตั้งสถานีเดือนที่เลือก", () => {
    const hit = toHit(row({ stations_initialized_at: null }), MONTH, TODAY);
    const l = links(hit);
    expect(l.actions.map((a) => [a.action, query(a.href).month])).toEqual([["setup_stations", MONTH]]);
  });

  it("จบแล้ว และต่ออายุแล้ว → บอกเลขสัญญาใหม่ · ไม่มีปุ่มบริการหลังหมดสัญญา (grant = null)", () => {
    const hit = toHit(row({ start_date: "2025-12-09" }), MONTH, TODAY, { liveAgCount: 0, renewedByContractNo: "CT26-0000099" });
    expect(hit.state.notes).toEqual(["no_ag", "renewed"]);
    expect(hit.state.label).toBe("จบสัญญา 08/12/2026 · ไม่มีกล่อง AG ในระบบ · ต่ออายุแล้ว (CT26-0000099)");
    expect(links(hit).actions.map((a) => a.action)).toEqual(["open_last_month", "ag_follow_up"]);
  });

  it("ปิดสัญญาแล้ว → ดูอย่างเดียว", () => {
    const hit = toHit(row({ start_date: "2025-01-01", status: "closed" }), MONTH, TODAY);
    expect(hit.state.code).toBe("closed");
    expect(links(hit)).toEqual({ actions: [], monthOutOfRange: false, windowBlocked: false });
  });

  it("ยกเลิก → ดูอย่างเดียว · วันที่ยกเลิกเป็นเวลาไทย (timestamptz 30/11 20:00 UTC = 01/12)", () => {
    const hit = toHit(row({ status: "cancelled", cancelled_at: "2026-11-30T20:00:00+00:00" }), MONTH, TODAY);
    expect(hit.state.code).toBe("cancelled");
    expect(hit.state.label).toBe("ยกเลิกสัญญา 01/12/2026");
    expect(links(hit).actions).toEqual([]);
  });

  it("พักสัญญา (สถานะ paused หรือเดือนนี้อยู่ในช่วงพัก) → ดูอย่างเดียว", () => {
    expect(toHit(row({ status: "paused" }), MONTH, TODAY).state.code).toBe("paused");
    const byRow = toHit(row({ contract_pauses: [{ paused_from: "2026-10-05", resumed_at: null }] }), MONTH, TODAY);
    expect(byRow.state.code).toBe("paused");
    expect(links(byRow).actions).toEqual([]);
    // กลับมาต่อแล้วก่อนเดือนนี้ = ใช้งานปกติ
    const resumed = toHit(row({ contract_pauses: [{ paused_from: "2026-09-01", resumed_at: "2026-11-02" }] }), MONTH, TODAY);
    expect(resumed.state.code).toBe("in_term");
  });

  it("ยังไม่เริ่มสัญญา → ดูอย่างเดียว", () => {
    const hit = toHit(row({ start_date: "2027-01-05" }), MONTH, TODAY);
    expect(hit.state.code).toBe("not_started");
    expect(hit.state.label).toBe("เริ่มสัญญา 05/01/2027");
    expect(links(hit).actions).toEqual([]);
  });

  it("term_months เสีย → throw (ไม่เดาเป็น 12 เดือน)", () => {
    expect(() => toHit(row({ term_months: 0 }), MONTH, TODAY)).toThrow();
  });
});

describe("M72 หน้าต่างแก้ไขของหัวหน้างาน (restrictToWindow)", () => {
  const rec: HitLinkContext = { ...ctx, restrictToWindow: true };
  it("จบแล้ว เดือนสุดท้าย ส.ค. 2026 (นอก ต.ค.–ธ.ค.) → ไม่มีปุ่มกรอกเดือนสุดท้าย + windowBlocked · กล่อง AG นอกรอบยังอยู่", () => {
    const hit = toHit(row({ start_date: "2025-09-01", status: "expired_pending_collection" }), MONTH, TODAY, { liveAgCount: 1 });
    expect(hit.state.lastServiceMonth).toBe("2026-08");
    const l = links(hit, rec);
    expect(l.actions.map((a) => a.action)).toEqual(["ag_follow_up"]);
    expect(l.windowBlocked).toBe(true);
    expect(l.monthOutOfRange).toBe(false);
  });
  it("host (ไม่ส่ง restrictToWindow) → ผลเดิมทุกอย่าง (มีปุ่มกรอกเดือนสุดท้าย ส.ค.)", () => {
    const hit = toHit(row({ start_date: "2025-09-01", status: "expired_pending_collection" }), MONTH, TODAY, { liveAgCount: 1 });
    const l = links(hit);
    expect(l.actions.map((a) => [a.action, query(a.href).month])).toEqual([
      ["open_last_month", "2026-08"],
      ["ag_follow_up", MONTH],
    ]);
    expect(l.windowBlocked).toBe(false);
  });
  it("จบแล้ว ไม่มีสถานี เดือนสุดท้ายนอกหน้าต่าง → ไม่มีปุ่มตั้งสถานี + windowBlocked", () => {
    const hit = toHit(row({ start_date: "2025-09-01", stations_initialized_at: null }), MONTH, TODAY, { liveAgCount: 0 });
    const l = links(hit, rec);
    expect(l.actions).toEqual([]);
    expect(l.windowBlocked).toBe(true);
  });
  it("จบแล้ว เดือนสุดท้าย พ.ย. 2026 (ในหน้าต่าง) → ปุ่มกรอกเดือนสุดท้ายยังอยู่", () => {
    const hit = toHit(row({ start_date: "2025-12-09", status: "expired_pending_collection" }), MONTH, TODAY, { liveAgCount: 2 });
    const l = links(hit, rec);
    expect(l.actions.map((a) => a.action)).toEqual(["open_last_month", "ag_follow_up"]);
    expect(l.windowBlocked).toBe(false);
  });
  it("เดือนสุดท้ายเก่ากว่า 24 เดือน + หัวหน้างาน → บอกเหตุผลหน้าต่าง (ไม่ใช่ข้อความ 24 เดือน)", () => {
    const hit = toHit(row({ start_date: "2023-01-01" }), MONTH, TODAY);
    const l = links(hit, rec);
    expect(l.windowBlocked).toBe(true);
    expect(l.monthOutOfRange).toBe(false);
  });
  it("ลงผลบริการหลังหมดสัญญาไม่ติดหน้าต่าง (การเข้าลงวันที่วันนี้)", () => {
    const hit = toHit(row(), MONTH, TODAY);
    expect(actionHref("record_post_term", hit, rec)).toBe(`/service?post_term=${ID}`);
  });
});

describe("hitLinks / actionHref", () => {
  it("เดือนบริการสุดท้ายเก่ากว่า 24 เดือน → ไม่สร้างปุ่มกรอกย้อนหลัง + บอกเหตุผล (กันลิงก์ถูกปัดเป็นเดือนปัจจุบัน)", () => {
    const hit = toHit(row({ start_date: "2023-01-01" }), MONTH, TODAY);
    expect(hit.state.lastServiceMonth).toBe("2023-12");
    const l = links(hit);
    expect(l.actions.map((a) => a.action)).toEqual(["ag_follow_up"]);
    expect(l.monthOutOfRange).toBe(true);
  });

  it("เดือนบริการสุดท้ายย้อนหลัง 13 เดือน ยังเลือกได้", () => {
    const hit = toHit(row({ start_date: "2024-12-01" }), MONTH, TODAY);
    expect(hit.state.lastServiceMonth).toBe("2025-11");
    expect(query(links(hit).actions[0]!.href).month).toBe("2025-11");
  });

  it("สาขาไม่อยู่ในรายการสาขาที่ใช้งาน → ไม่มีปุ่ม (ไม่สร้างลิงก์ที่เปิดไม่เจอ)", () => {
    const hit = toHit(row({ customers: { name: "ลูกค้าสมมติ", branch_id: "other" } }), MONTH, TODAY);
    expect(links(hit)).toEqual({ actions: [], monthOutOfRange: false, windowBlocked: false });
  });

  it("record_post_term → โหมดบันทึกหลังหมดสัญญา /service?post_term=<สัญญา> (ไม่มี zone/branch/month/open)", () => {
    const hit = toHit(row(), MONTH, TODAY);
    expect(actionHref("record_post_term", hit, ctx)).toBe(`/service?post_term=${ID}`);
  });

  it("ลิงก์ไม่มีชื่อลูกค้า/คำค้น — มีแต่ zone, branch, month, open", () => {
    for (const a of links(toHit(row(), MONTH, TODAY)).actions) {
      expect(Object.keys(query(a.href)).sort()).toEqual(["branch", "month", "open", "zone"]);
      expect(a.href).not.toContain(encodeURIComponent("ลูกค้า"));
    }
  });
});

describe("orderHits", () => {
  it("ทำต่อได้ก่อน (ในเดือนบริการ → จบแล้ว) แล้วดูอย่างเดียว · ในกลุ่มเรียงเลขที่สัญญา", () => {
    const hits = [
      toHit(row({ id: "c", contract_no: "CT26-3", status: "closed", start_date: "2025-01-01" }), MONTH, TODAY),
      toHit(row({ id: "e", contract_no: "CT25-9", start_date: "2025-12-09" }), MONTH, TODAY),
      toHit(row({ id: "b", contract_no: "CT26-2" }), MONTH, TODAY),
      toHit(row({ id: "a", contract_no: "CT26-1" }), MONTH, TODAY),
      toHit(row({ id: "x", contract_no: "CT26-0", status: "cancelled" }), MONTH, TODAY),
    ];
    expect(orderHits(hits).map((h) => h.contractId)).toEqual(["a", "b", "e", "x", "c"]);
  });
});

describe("resolveInitialOpen", () => {
  const items = [
    { contractId: "a", done: true },
    { contractId: "b", done: false },
  ];
  const firstUndone = (list: readonly (typeof items)[number][]) => list.find((c) => !c.done) ?? list[0];

  it("open อยู่ในรายชื่อ → เปิดรายนั้น", () => {
    expect(resolveInitialOpen(items, "a", firstUndone)).toEqual({ id: "a", missing: false });
  });

  it("open ไม่อยู่ในรายชื่อ → ไม่เปิดรายอื่นแทน + missing", () => {
    expect(resolveInitialOpen(items, "zzz", firstUndone)).toEqual({ id: null, missing: true });
    expect(resolveInitialOpen([], "zzz", firstUndone)).toEqual({ id: null, missing: true });
  });

  it("ไม่ระบุ open → รายตั้งต้นของหน้า", () => {
    expect(resolveInitialOpen(items, "", firstUndone)).toEqual({ id: "b", missing: false });
    expect(resolveInitialOpen([], "", firstUndone)).toEqual({ id: null, missing: false });
  });
});

describe("M71 บริการหลังหมดสัญญา — ป้าย/ปุ่มจากแถวสิทธิ์", () => {
  const grant = (over: Partial<PostTermBalanceRow> = {}): PostTermBalanceRow => ({
    grant_id: "44444444-4444-4444-8444-444444444444",
    contract_id: ID,
    visits_granted: 12,
    used: 2,
    remaining: 10,
    valid_until: null,
    revoked_at: null,
    granted_by: null,
    granted_at: "2026-12-10T03:00:00+00:00",
    reason: "เหตุผลสมมติ",
    usable: true,
    ...over,
  });
  const ended = row({ start_date: "2025-12-09" });

  it("มีสิทธิ์ใช้ได้ + ตั้งสถานีแล้ว → ปุ่มหลัก ลงผลบริการหลังหมดสัญญา → /service?post_term=<สัญญา>", () => {
    const hit = toHit(ended, MONTH, TODAY, { liveAgCount: 1, postTermGrants: [grant()] });
    expect(hit.state.label).toContain("สิทธิ์บริการหลังหมดสัญญาเหลือ 10 ครั้ง");
    const l = links(hit);
    expect(l.actions.map((a) => a.action)).toEqual(["record_post_term", "open_last_month", "ag_follow_up"]);
    expect(l.actions[0]?.label).toBe("ลงผลบริการหลังหมดสัญญา");
    expect(l.actions[0]?.href).toBe(`/service?post_term=${ID}`);
  });

  it("ยังไม่ตั้งสถานี → ปุ่มเดียว = ตั้งสถานี (ไม่มีปุ่มบันทึกที่จะเจอ SV003) แต่ป้ายยังบอกจำนวนที่เหลือ", () => {
    const hit = toHit(row({ start_date: "2025-12-09", stations_initialized_at: null }), MONTH, TODAY, { postTermGrants: [grant()] });
    expect(hit.state.notes).toEqual(expect.arrayContaining(["post_term_grant", "no_stations"]));
    expect(hit.state.label).toContain("เหลือ 10 ครั้ง");
    expect(links(hit).actions.map((a) => a.action)).toEqual(["setup_stations"]);
  });

  it("สิทธิ์ใช้ครบ / ยกเลิก / หมดอายุ / อ่านสิทธิ์ไม่ได้ → ไม่มีปุ่มบันทึก", () => {
    for (const g of [grant({ remaining: 0, used: 12, usable: false }), grant({ revoked_at: "2026-12-11T00:00:00Z", usable: false }), grant({ valid_until: "2026-12-01", usable: false })]) {
      const hit = toHit(ended, MONTH, TODAY, { postTermGrants: [g] });
      expect(links(hit).actions.map((a) => a.action)).not.toContain("record_post_term");
    }
    const unknown = toHit(ended, MONTH, TODAY, {});
    expect(unknown.postTermGrants).toBeNull();
    expect(links(unknown).actions.map((a) => a.action)).not.toContain("record_post_term");
  });

  it("ต่ออายุแล้ว → ไม่มีปุ่มบันทึก แม้มีสิทธิ์ · การ์ดบอก renewed", () => {
    const hit = toHit(ended, MONTH, TODAY, { renewedByContractNo: "CT26-0000099", postTermGrants: [grant()] });
    expect(hit.renewed).toBe(true);
    expect(links(hit).actions.map((a) => a.action)).not.toContain("record_post_term");
  });

  it("actionHref record_post_term: กันซ้ำเมื่อมีหมายเหตุ no_stations", () => {
    const hit = toHit(ended, MONTH, TODAY, { postTermGrants: [grant()] });
    const noStations = { ...hit, state: { ...hit.state, notes: [...hit.state.notes, "no_stations" as const] } };
    expect(actionHref("record_post_term", noStations, ctx)).toBeNull();
    expect(actionHref("record_post_term", hit, ctx)).toBe(`/service?post_term=${ID}`);
  });
});
