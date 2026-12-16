import { describe, it, expect } from "vitest";
import { contractServiceState, type ServiceStateInput } from "./contractServiceState";

/**
 * ค้นหาสัญญาจบแล้ว (HQ#3 15 ธ.ค. 2026 · เจ้าของเลือก Q5 a · Q7 a · Q8 a)
 * กรณีจริง: CT23-0003656 พระราม 2 (จบ 13/01/2026 · 36 เดือน · รอเก็บสถานี) · CT25-0028314 ลาดพร้าว (ไม่มีสถานี/AG)
 */
const base = (over: Partial<ServiceStateInput> = {}): ServiceStateInput => ({
  contract: { id: "c1", startDate: "2025-12-09", termMonths: 12, valueTotal: 20000, status: "active" },
  month: "2026-12",
  today: "2026-12-15",
  stationsInitialized: true,
  ...over,
});

describe("contractServiceState", () => {
  it("in service month → open_month + ag_follow_up", () => {
    const s = contractServiceState(base({ month: "2026-06" }));
    expect(s.code).toBe("in_term");
    expect(s.actions).toEqual(["open_month", "ag_follow_up"]);
    expect(s.lastServiceMonth).toBe("2026-11");
  });

  it("in term but no stations → setup_stations only", () => {
    const s = contractServiceState(base({ month: "2026-06", stationsInitialized: false }));
    expect(s.code).toBe("in_term");
    expect(s.notes).toEqual(["no_stations"]);
    expect(s.actions).toEqual(["setup_stations"]);
    expect(s.label).toBe("ยังไม่ได้ตั้งสถานีในระบบ");
  });

  it("CT25-0028314 case: ended + no stations → label shows end date, setup_stations", () => {
    const s = contractServiceState(base({ stationsInitialized: false, liveAgCount: 0 }));
    expect(s.code).toBe("ended");
    expect(s.endDate).toBe("2026-12-08");
    expect(s.notes).toEqual(["no_stations"]);
    expect(s.actions).toEqual(["setup_stations"]);
    expect(s.label).toBe("จบสัญญา 08/12/2026 · ยังไม่ได้ตั้งสถานีในระบบ");
  });

  it("ended, stations set, no live AG → open_last_month + ag_follow_up, note no_ag", () => {
    const s = contractServiceState(base({ liveAgCount: 0 }));
    expect(s.code).toBe("ended");
    expect(s.notes).toEqual(["no_ag"]);
    expect(s.actions).toEqual(["open_last_month", "ag_follow_up"]);
    expect(s.label).toBe("จบสัญญา 08/12/2026 · ไม่มีกล่อง AG ในระบบ");
  });

  it("liveAgCount unknown → no no_ag note", () => {
    expect(contractServiceState(base()).notes).toEqual([]);
  });

  it("uses contracts.end_date when given (label only — service months stay start + term)", () => {
    const s = contractServiceState(base({ contract: { ...base().contract, endDate: "2026-11-30" } }));
    expect(s.endDate).toBe("2026-11-30");
    expect(s.lastServiceMonth).toBe("2026-11");
  });

  it("CT23-0003656 case: expired_pending_collection + usable grant → record_post_term", () => {
    const s = contractServiceState(
      base({
        contract: { id: "c2", startDate: "2023-01-14", termMonths: 36, valueTotal: 90000, status: "expired_pending_collection" },
        postTermGrant: { remaining: 12, revoked: false },
      }),
    );
    expect(s.code).toBe("ended");
    expect(s.endDate).toBe("2026-01-13");
    expect(s.lastServiceMonth).toBe("2025-12");
    expect(s.notes).toEqual(["post_term_grant"]);
    expect(s.actions).toEqual(["record_post_term", "open_last_month", "ag_follow_up"]);
    expect(s.label).toBe("จบสัญญา 13/01/2026 · สิทธิ์บริการหลังหมดสัญญาเหลือ 12 ครั้ง");
  });

  it("usable grant but no stations → setup_stations only (record would fail with SV003)", () => {
    const s = contractServiceState(
      base({ stationsInitialized: false, postTermGrant: { remaining: 12, revoked: false } }),
    );
    expect(s.notes).toEqual(["post_term_grant", "no_stations"]);
    expect(s.actions).toEqual(["setup_stations"]);
    expect(s.label).toBe("จบสัญญา 08/12/2026 · สิทธิ์บริการหลังหมดสัญญาเหลือ 12 ครั้ง · ยังไม่ได้ตั้งสถานีในระบบ");
  });

  it("grant not usable: used up / revoked / expired / renewed (Q5)", () => {
    const g = { remaining: 3, revoked: false, validUntil: "2026-12-31" };
    const cases: Partial<ServiceStateInput>[] = [
      { postTermGrant: { ...g, remaining: 0 } },
      { postTermGrant: { ...g, revoked: true } },
      { postTermGrant: { ...g, validUntil: "2026-12-14" } },
      { postTermGrant: g, renewedByContractNo: "CT26-0000001" },
    ];
    for (const c of cases) {
      expect(contractServiceState(base(c)).actions).not.toContain("record_post_term");
    }
    expect(contractServiceState(base({ postTermGrant: { ...g, validUntil: "2026-12-15" } })).actions).toContain(
      "record_post_term",
    );
  });

  it("renewed → note with new contract no", () => {
    const s = contractServiceState(base({ renewedByContractNo: "CT26-0000001" }));
    expect(s.notes).toEqual(["renewed"]);
    expect(s.label).toBe("จบสัญญา 08/12/2026 · ต่ออายุแล้ว (CT26-0000001)");
  });

  it("closed → view only (Q7 a)", () => {
    const s = contractServiceState(
      base({ contract: { ...base().contract, status: "closed" }, postTermGrant: { remaining: 2, revoked: false } }),
    );
    expect(s.code).toBe("closed");
    expect(s.actions).toEqual([]);
    expect(s.label).toBe("ปิดสัญญาแล้ว · จบ 08/12/2026");
  });

  it("cancelled → view only, even inside term", () => {
    const s = contractServiceState(
      base({ month: "2026-06", contract: { ...base().contract, status: "cancelled", cancelledAt: "2026-03-05" } }),
    );
    expect(s.code).toBe("cancelled");
    expect(s.actions).toEqual([]);
    expect(s.label).toBe("ยกเลิกสัญญา 05/03/2026");
  });

  it("paused status or paused month → view only", () => {
    expect(contractServiceState(base({ month: "2026-06", contract: { ...base().contract, status: "paused" } })).code).toBe(
      "paused",
    );
    const s = contractServiceState(
      base({ month: "2026-06", contract: { ...base().contract, pauses: [{ from: "2026-05-01" }] } }),
    );
    expect(s.code).toBe("paused");
    expect(s.actions).toEqual([]);
    expect(s.label).toBe("พักสัญญาอยู่");
  });

  it("month before start → not_started", () => {
    const s = contractServiceState(base({ month: "2025-11" }));
    expect(s.code).toBe("not_started");
    expect(s.actions).toEqual([]);
    expect(s.label).toBe("เริ่มสัญญา 09/12/2025");
  });

  it("accepts month as 'YYYY-MM-01'", () => {
    expect(contractServiceState(base({ month: "2026-06-01" })).code).toBe("in_term");
  });
});
