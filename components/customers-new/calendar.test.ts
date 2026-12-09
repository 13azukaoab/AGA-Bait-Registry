import { describe, expect, it } from "vitest";

import {
  buildMonthWeeks,
  daysInMonth,
  filterJobs,
  groupJobsByDay,
  heatLevel,
  tierGroupOf,
  type CalendarJob,
} from "./calendar";

function job(p: Partial<CalendarJob> & { id: string }): CalendarJob {
  return {
    contractNo: p.id,
    customerName: `ลูกค้า ${p.id}`,
    branchName: "นครปฐม",
    branchId: "b1",
    zoneId: "z1",
    teamIds: [],
    saleType: "new",
    date: "2026-10-01",
    time: "",
    tier: "S",
    termMonths: 12,
    imported: false,
    ...p,
  };
}

describe("daysInMonth", () => {
  it("28/29/30/31 วัน", () => {
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2026-04")).toBe(30);
    expect(daysInMonth("2026-10")).toBe(31);
  });
});

describe("buildMonthWeeks", () => {
  const days = (w: (string | null)[][]) => w.flat().filter((x): x is string => x !== null);

  it("ต.ค. 2026 เริ่มวันพฤหัสบดี → ช่องว่างหัว 4 ช่อง · 31 วัน · 5 สัปดาห์", () => {
    const w = buildMonthWeeks("2026-10");
    expect(w.every((r) => r.length === 7)).toBe(true);
    expect(w[0]!.slice(0, 5)).toEqual([null, null, null, null, "2026-10-01"]);
    expect(days(w)).toHaveLength(31);
    expect(w).toHaveLength(5);
  });

  it("เดือนเริ่มวันอาทิตย์ (ก.พ. 2026 · 28 วัน) → 4 สัปดาห์พอดี ไม่มีช่องว่าง", () => {
    const w = buildMonthWeeks("2026-02");
    expect(w).toHaveLength(4);
    expect(w[0]![0]).toBe("2026-02-01");
    expect(w.flat().every((x) => x !== null)).toBe(true);
  });

  it("เดือนเริ่มวันเสาร์ (ส.ค. 2026 · 31 วัน) → ช่องว่างหัว 6 ช่อง · 6 สัปดาห์", () => {
    const w = buildMonthWeeks("2026-08");
    expect(w[0]!.filter((x) => x === null)).toHaveLength(6);
    expect(w[0]![6]).toBe("2026-08-01");
    expect(w).toHaveLength(6);
    expect(days(w)).toHaveLength(31);
  });

  it("เดือน 30 วัน (เม.ย. 2026) และ 29 วัน (ก.พ. 2028)", () => {
    expect(days(buildMonthWeeks("2026-04"))).toHaveLength(30);
    const feb = days(buildMonthWeeks("2028-02"));
    expect(feb).toHaveLength(29);
    expect(feb[28]).toBe("2028-02-29");
  });
});

describe("groupJobsByDay", () => {
  it("จัดลงวันตามวันนัด เรียงตามเวลา ว่างไว้ท้าย แล้วเลขที่สัญญา", () => {
    const g = groupJobsByDay(
      [
        job({ id: "C", time: "" }),
        job({ id: "B", time: "13:00" }),
        job({ id: "A2", time: "09:00" }),
        job({ id: "A1", time: "09:00" }),
      ],
      "2026-10",
    );
    expect(g.byDay.get("2026-10-01")!.map((j) => j.id)).toEqual(["A1", "A2", "B", "C"]);
    expect(g.inMonth).toBe(4);
  });

  it("ไม่มีวันนัด = รอนัด · นอกเดือน = นับแยก · วันไม่จริง = รอนัด", () => {
    const g = groupJobsByDay(
      [
        job({ id: "p1", date: "" }),
        job({ id: "p2", date: "2026-02-31" }),
        job({ id: "o1", date: "2026-11-02" }),
        job({ id: "ok", date: "2026-10-31" }),
      ],
      "2026-10",
    );
    expect(g).toMatchObject({ inMonth: 1, pending: 2, outside: 1 });
    expect(g.byDay.has("2026-10-31")).toBe(true);
  });

  it("สัญญานำเข้าขึ้นปฏิทินเหมือนสัญญาปกติ", () => {
    const g = groupJobsByDay([job({ id: "imp", imported: true }), job({ id: "n" })], "2026-10");
    const list = g.byDay.get("2026-10-01")!;
    expect(list.map((j) => j.id)).toEqual(["imp", "n"]);
    expect(list[0]!.imported).toBe(true);
    expect(g.inMonth).toBe(2);
  });
});

describe("filterJobs / tierGroupOf / heatLevel", () => {
  const jobs = [
    job({ id: "a", saleType: "new", tier: "S" }),
    job({ id: "b", saleType: "renew", tier: "XXL" }),
    job({ id: "c", saleType: "renew", tier: null }),
  ];
  it("กรองประเภทงาน + กลุ่ม Tier (XXL นับรวม XL)", () => {
    expect(filterJobs(jobs, { sale: "all", tier: "all" })).toHaveLength(3);
    expect(filterJobs(jobs, { sale: "renew", tier: "all" }).map((j) => j.id)).toEqual(["b", "c"]);
    expect(filterJobs(jobs, { sale: "all", tier: "xl" }).map((j) => j.id)).toEqual(["b"]);
    expect(filterJobs(jobs, { sale: "new", tier: "xl" })).toHaveLength(0);
  });
  it("tierGroupOf", () => {
    expect(tierGroupOf("M")).toBe("m");
    expect(tierGroupOf("XXL")).toBe("xl");
    expect(tierGroupOf(null)).toBeNull();
  });
  it("heatLevel ตามเกณฑ์ mockup", () => {
    expect([0, 1, 2, 3, 4, 5, 7, 8, 20].map(heatLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});
