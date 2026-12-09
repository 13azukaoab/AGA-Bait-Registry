/**
 * ตัวกรองเขต/สาขา/ทีมของแท็บปฏิทิน: ตรรกะล้วน + URL + ช่องเลือกที่ render
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { groupJobsByDay, type CalendarJob } from "./calendar";
import { LocationFilters } from "./CalendarSection";
import {
  applyLocationChange,
  branchChoicesForZone,
  filterJobsByLocation,
  normalizeLocationFilter,
  parseLocationFilter,
  teamFilterOptions,
  EMPTY_LOCATION_FILTER,
} from "./calendarFilters";
import { newJobsHref } from "./tabRoute";
import type { TeamOption } from "./types";

const master = {
  zones: [
    { id: "z1", name: "เขต 1" },
    { id: "z2", name: "เขต 2" },
  ],
  branches: [
    { id: "b1", name: "นครปฐม", zoneId: "z1", zoneName: "เขต" },
    { id: "b2", name: "หัวหิน", zoneId: "z1", zoneName: "เขต" },
    { id: "b3", name: "ชลบุรี", zoneId: "z2", zoneName: "เขต" },
  ],
  teams: [
    { id: "t1", code: "A", kind: "service", isActive: true },
    { id: "t2", code: "B", kind: "service", isActive: true },
    { id: "t3", code: "Z", kind: "install", isActive: true },
    { id: "t4", code: "OLD", kind: "service", isActive: false },
    { id: "t5", code: "OLD2", kind: "service", isActive: false },
  ] as TeamOption[],
};

function job(id: string, p: Partial<CalendarJob> = {}): CalendarJob {
  return {
    id,
    contractNo: id,
    customerName: `ลูกค้า ${id}`,
    branchName: "นครปฐม",
    branchId: "b1",
    zoneId: "z1",
    teamIds: [],
    saleType: "new",
    date: "2026-12-01",
    time: "",
    tier: "S",
    termMonths: 12,
    imported: false,
    ...p,
  };
}

const jobs = [
  job("j1", { teamIds: ["t1"] }),
  job("j2", { teamIds: ["t1", "t2"], branchId: "b2" }),
  job("j3", { teamIds: [], branchId: "b3", zoneId: "z2" }),
  job("j4", { teamIds: ["t3"], branchId: "b3", zoneId: "z2", date: "" }),
];
const ids = (l: CalendarJob[]) => l.map((j) => j.id);

describe("filterJobsByLocation", () => {
  it("ไม่เลือกอะไร = ทุกงาน", () => {
    expect(ids(filterJobsByLocation(jobs, EMPTY_LOCATION_FILTER))).toEqual(["j1", "j2", "j3", "j4"]);
  });
  it("กรองตามเขต", () => {
    expect(ids(filterJobsByLocation(jobs, { ...EMPTY_LOCATION_FILTER, zoneId: "z2" }))).toEqual(["j3", "j4"]);
  });
  it("กรองตามสาขา", () => {
    expect(ids(filterJobsByLocation(jobs, { ...EMPTY_LOCATION_FILTER, branchId: "b2" }))).toEqual(["j2"]);
  });
  it("ทีม: ตรงทีมใดทีมหนึ่งก็ผ่าน · งานไม่มีทีมหายเมื่อเลือกทีม", () => {
    expect(ids(filterJobsByLocation(jobs, { ...EMPTY_LOCATION_FILTER, teamId: "t2" }))).toEqual(["j2"]);
    expect(ids(filterJobsByLocation(jobs, { ...EMPTY_LOCATION_FILTER, teamId: "t1" }))).toEqual(["j1", "j2"]);
  });
  it("ไม่เลือกทีม: งานไม่มีทีมยังอยู่", () => {
    expect(ids(filterJobsByLocation(jobs, EMPTY_LOCATION_FILTER))).toContain("j3");
  });
  it("รวมหลายตัวกรอง", () => {
    expect(ids(filterJobsByLocation(jobs, { zoneId: "z1", branchId: "b2", teamId: "t1" }))).toEqual(["j2"]);
  });
  it("ไม่มีงานตรง = รายการว่าง", () => {
    expect(filterJobsByLocation(jobs, { zoneId: "z2", branchId: "", teamId: "t1" })).toEqual([]);
  });
  it("ยอดรวม/รอนัดตามตัวกรอง (ผ่าน groupJobsByDay)", () => {
    const g = groupJobsByDay(filterJobsByLocation(jobs, { ...EMPTY_LOCATION_FILTER, zoneId: "z2" }), "2026-12");
    expect(g.inMonth).toBe(1);
    expect(g.pending).toBe(1);
    const all = groupJobsByDay(filterJobsByLocation(jobs, EMPTY_LOCATION_FILTER), "2026-12");
    expect(all.inMonth).toBe(3);
    expect(all.pending).toBe(1);
  });
});

describe("เขต → สาขา / normalize / เปลี่ยนค่า", () => {
  it("เขตทำให้รายการสาขาแคบลง", () => {
    expect(branchChoicesForZone(master.branches, "z1").map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(branchChoicesForZone(master.branches, "").length).toBe(3);
  });
  it("เปลี่ยนเขตล้างสาขา", () => {
    const f = applyLocationChange({ zoneId: "z1", branchId: "b1", teamId: "t1" }, { zoneId: "z2" });
    expect(f).toEqual({ zoneId: "z2", branchId: "", teamId: "t1" });
  });
  it("เปลี่ยนสาขาไม่แตะเขต", () => {
    expect(applyLocationChange({ zoneId: "z1", branchId: "", teamId: "" }, { branchId: "b2" }).zoneId).toBe("z1");
  });
  it("id ที่ไม่รู้จัก = ทั้งหมด · สาขานอกเขต = ทั้งหมด", () => {
    expect(normalizeLocationFilter({ zoneId: "zx", branchId: "bx", teamId: "tx" }, master)).toEqual(EMPTY_LOCATION_FILTER);
    expect(normalizeLocationFilter({ zoneId: "z1", branchId: "b3", teamId: "t1" }, master)).toEqual({
      zoneId: "z1",
      branchId: "",
      teamId: "t1",
    });
    expect(normalizeLocationFilter({ zoneId: "", branchId: "b3", teamId: "" }, master).branchId).toBe("b3");
  });
  it("parseLocationFilter อ่านจาก query", () => {
    expect(parseLocationFilter("?tab=calendar&zone=z1&branch=b2&team=t3")).toEqual({
      zoneId: "z1",
      branchId: "b2",
      teamId: "t3",
    });
    expect(parseLocationFilter("")).toEqual(EMPTY_LOCATION_FILTER);
  });
});

describe("teamFilterOptions", () => {
  it("ทีมเปิดใช้งาน + ทีมปิดที่ยังมีงานผูก เรียงตามประเภท", () => {
    const opts = teamFilterOptions(master.teams, [job("x", { teamIds: ["t4"] })]);
    expect(opts.map((o) => o.id)).toEqual(["t1", "t2", "t4", "t3"]);
    expect(opts.find((o) => o.id === "t1")!.label).toBe("A · ทีมบริการ");
    expect(opts.find((o) => o.id === "t4")!.label).toContain("ปิดใช้งาน");
  });
  it("ทีมปิดที่ไม่มีงานผูกไม่โชว์", () => {
    expect(teamFilterOptions(master.teams, []).map((o) => o.id)).toEqual(["t1", "t2", "t3"]);
  });
});

describe("newJobsHref กับตัวกรองปฏิทิน", () => {
  const loc = { zoneId: "z1", branchId: "b2", teamId: "t3" };
  it("เขียนตัวกรองลง URL และคง month/tab", () => {
    expect(newJobsHref("?month=2026-12&tab=calendar", { location: loc })).toBe(
      "/customers/new?month=2026-12&tab=calendar&zone=z1&branch=b2&team=t3",
    );
  });
  it("ค่าว่างลบพารามิเตอร์", () => {
    expect(
      newJobsHref("?tab=calendar&zone=z1&branch=b2&team=t3", {
        location: { zoneId: "z1", branchId: "", teamId: "" },
      }),
    ).toBe("/customers/new?tab=calendar&zone=z1");
  });
  it("เปลี่ยนเดือน/สลับแท็บแล้วตัวกรองยังอยู่", () => {
    const s = "?month=2026-12&tab=calendar&zone=z1&team=t3";
    expect(newJobsHref(s, { month: "2027-01" })).toBe("/customers/new?month=2027-01&tab=calendar&zone=z1&team=t3");
    expect(newJobsHref(s, { tab: "table" })).toBe("/customers/new?month=2026-12&zone=z1&team=t3");
  });
});

describe("LocationFilters render", () => {
  it("มี select 3 ตัวพร้อมป้ายชื่อ และค่าเริ่มต้น ทั้งหมด", () => {
    const html = renderToStaticMarkup(
      <LocationFilters value={EMPTY_LOCATION_FILTER} master={master} jobs={jobs} onChange={() => {}} />,
    );
    expect((html.match(/<select/g) ?? []).length).toBe(3);
    for (const label of ["เขต", "สาขา", "ทีม"]) expect(html).toMatch(new RegExp(`<label[^>]*>${label}</label>`));
    expect(html).toContain("A · ทีมบริการ");
    expect(html).toContain("min-h-11");
  });
  it("เลือกเขตแล้วสาขาแคบลง", () => {
    const html = renderToStaticMarkup(
      <LocationFilters value={{ zoneId: "z2", branchId: "", teamId: "" }} master={master} jobs={jobs} onChange={() => {}} />,
    );
    expect(html).toContain("ชลบุรี");
    expect(html).not.toContain("นครปฐม");
  });
});
