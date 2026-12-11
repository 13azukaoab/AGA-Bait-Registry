/** กติกาล้วนของหน้า "นัดหมาย" เฟส 1 — ดู rules.ts */
import { describe, expect, it } from "vitest";

import {
  APPT_TIME_SLOTS,
  EMPTY_FILTERS,
  allPhones,
  appointmentErrorMessage,
  applyDbRow,
  areaOptions,
  buildRecordArgs,
  ratedMonthBadge,
  shortThaiMonth,
  buildSpecialInsert,
  calendarCells,
  countByDay,
  filterRows,
  storedStatusOf,
  formFromRow,
  ratingRequired,
  formatDate,
  formsEqual,
  groupByTeam,
  isExpiringSoon,
  matchesQuery,
  mustCallToday,
  plannerIdsOf,
  rowKey,
  statusOf,
  suggestTeamId,
  trimTime,
  validateForm,
} from "./rules";
import type { AppointmentDbRow, AppointmentRow, CalendarItem, CallForm, TeamOption } from "./types";

const TODAY = "2026-12-09";
const MONTH = "2026-12";

function row(over: Partial<AppointmentRow> = {}): AppointmentRow {
  return {
    appointment_id: null,
    kind: "routine",
    is_due: true,
    service_month: "2026-12-01",
    contract_id: "c1",
    contract_no: "CT26-0000001",
    contract_status: "active",
    start_date: "2026-01-15",
    term_months: 12,
    last_service_month: "2026-12-01",
    customer_id: "u1",
    customer_name: "ลูกค้าสมมติ ก",
    contact_name: null,
    customer_address: null,
    customer_phone: "081-000-0001",
    phones: [],
    branch_id: "b1",
    branch_name: "สาขาสมมติ 1",
    zone_id: "z1",
    zone_name: "เขต 1",
    zone_sort: 1,
    contract_team_ids: null,
    call_status: null,
    call_count: null,
    last_called_at: null,
    callback_date: null,
    appt_date: null,
    appt_time: null,
    team_id: null,
    planner_id: null,
    note: null,
    satisfaction_score: null,
    satisfaction_comment: null,
    rated_service_month: "2026-11-01",
    has_prior_service: true,
    done_at: null,
    updated_at: null,
    ...over,
  };
}

const teams: TeamOption[] = [
  { id: "t-a", code: "A", isActive: true },
  { id: "t-b", code: "B", isActive: false },
  { id: "t-c", code: "C", isActive: true },
];

describe("รายการเวลา 30 นาที", () => {
  it("เริ่ม 08:00 จบ 17:30 ทุก 30 นาที 20 ช่อง", () => {
    expect(APPT_TIME_SLOTS).toHaveLength(20);
    expect(APPT_TIME_SLOTS[0]).toBe("08:00");
    expect(APPT_TIME_SLOTS[1]).toBe("08:30");
    expect(APPT_TIME_SLOTS[19]).toBe("17:30");
    expect(APPT_TIME_SLOTS.every((t) => /^\d{2}:(00|30)$/.test(t))).toBe(true);
  });
  it("trimTime ตัดวินาที", () => {
    expect(trimTime("09:30:00")).toBe("09:30");
    expect(trimTime(null)).toBe("");
  });
});

describe("สถานะ / คีย์แถว", () => {
  it("แถวที่ยังไม่บันทึก = pending (รอนัด)", () => {
    expect(statusOf(row())).toBe("pending");
    expect(statusOf(row({ call_status: "done" }))).toBe("pending"); // done เดิมไม่ใช้ตัดสินแล้ว (v0.15.1)
  });
  it("คีย์แถว: มี id ใช้ id · ไม่มีใช้ contract|kind|เดือน", () => {
    expect(rowKey(row({ appointment_id: "a1" }))).toBe("a1");
    expect(rowKey(row())).toBe("c1|routine|2026-12-01");
  });
});

describe("ต้องโทรวันนี้ / สัญญาใกล้หมด", () => {
  it("callback <= วันนี้ และยังไม่ done", () => {
    expect(mustCallToday(row({ callback_date: TODAY, call_status: "postponed" }), TODAY)).toBe(true);
    expect(mustCallToday(row({ callback_date: "2026-12-01", call_status: "unreachable" }), TODAY)).toBe(true);
    expect(mustCallToday(row({ callback_date: "2026-12-10", call_status: "postponed" }), TODAY)).toBe(false);
    expect(mustCallToday(row({ callback_date: TODAY, service_done_on: "2026-12-08" }), TODAY)).toBe(false);
    expect(mustCallToday(row(), TODAY)).toBe(false);
  });
  it("last_service_month <= เดือนที่ดู + 1", () => {
    expect(isExpiringSoon(row({ last_service_month: "2026-12-01" }), MONTH)).toBe(true);
    expect(isExpiringSoon(row({ last_service_month: "2027-01-01" }), MONTH)).toBe(true);
    expect(isExpiringSoon(row({ last_service_month: "2027-02-01" }), MONTH)).toBe(false);
    expect(isExpiringSoon(row({ last_service_month: null }), MONTH)).toBe(false);
  });
  it("ข้ามปี: เดือน 2026-12 + 1 = 2027-01", () => {
    expect(isExpiringSoon(row({ last_service_month: "2027-01-01" }), "2026-12")).toBe(true);
  });
});

describe("ค้นหา + ตัวกรอง", () => {
  const rows = [
    row({ contract_id: "c1", customer_name: "ลูกค้าสมมติ ก", zone_id: "z1", branch_id: "b1", planner_id: "p1" }),
    row({ contract_id: "c2", contract_no: "CT26-0000002", customer_name: "บริษัทสมมติ ข", zone_id: "z2", zone_name: "เขต 2", zone_sort: 2, branch_id: "b2", branch_name: "สาขาสมมติ 2", customer_phone: "082-000-0002", phones: ["083-000-0003"], planner_id: null, call_status: "postponed", callback_date: TODAY }),
    row({ contract_id: "c3", contract_no: "CT26-0000003", customer_name: "ลูกค้าสมมติ ค", zone_id: "z2", zone_name: "เขต 2", zone_sort: 2, branch_id: "b3", branch_name: "สาขาสมมติ 3", last_service_month: "2027-06-01", appointment_id: "a3", service_done_on: "2026-12-08", planner_id: "p2" }),
  ];
  const ctx = { today: TODAY, month: MONTH };

  it("ค้นด้วยชื่อ เลขที่สัญญา และเบอร์ (เทียบเฉพาะตัวเลข)", () => {
    expect(matchesQuery(rows[1]!, "บริษัท")).toBe(true);
    expect(matchesQuery(rows[1]!, "ct26-0000002")).toBe(true);
    expect(matchesQuery(rows[1]!, "083000")).toBe(true);
    expect(matchesQuery(rows[1]!, "083-000-0003")).toBe(true);
    expect(matchesQuery(rows[0]!, "083000")).toBe(false);
    expect(matchesQuery(rows[0]!, "  ")).toBe(true);
  });
  it("ไม่มีตัวกรอง = ได้ทุกแถว", () => {
    expect(filterRows(rows, EMPTY_FILTERS, ctx)).toHaveLength(3);
  });
  it("กรองเขต / สาขา", () => {
    expect(filterRows(rows, { ...EMPTY_FILTERS, zoneId: "z2" }, ctx).map((r) => r.contract_id)).toEqual(["c2", "c3"]);
    expect(filterRows(rows, { ...EMPTY_FILTERS, zoneId: "z2", branchId: "b3" }, ctx).map((r) => r.contract_id)).toEqual(["c3"]);
  });
  it("ขณะค้นหา ข้ามตัวกรองเขต/สาขา (ค้นทุกเขต) แต่ตัวกรองอื่นยังใช้", () => {
    const f = { ...EMPTY_FILTERS, zoneId: "z1", branchId: "b1", query: "สมมติ" };
    expect(filterRows(rows, f, ctx)).toHaveLength(3);
    expect(filterRows(rows, { ...f, status: "done" }, ctx).map((r) => r.contract_id)).toEqual(["c3"]);
  });
  it("กรอง Planner (รวม 'ยังไม่มี')", () => {
    expect(filterRows(rows, { ...EMPTY_FILTERS, planner: "p1" }, ctx).map((r) => r.contract_id)).toEqual(["c1"]);
    expect(filterRows(rows, { ...EMPTY_FILTERS, planner: "none" }, ctx).map((r) => r.contract_id)).toEqual(["c2"]);
  });
  it("กรองสถานะ รวมแถวที่ยังไม่บันทึก = รอนัด", () => {
    expect(filterRows(rows, { ...EMPTY_FILTERS, status: "pending" }, ctx).map((r) => r.contract_id)).toEqual(["c1"]);
    expect(filterRows(rows, { ...EMPTY_FILTERS, status: "done" }, ctx).map((r) => r.contract_id)).toEqual(["c3"]);
  });
  it("ต้องโทรวันนี้ / ใกล้หมด", () => {
    expect(filterRows(rows, { ...EMPTY_FILTERS, mustCallToday: true }, ctx).map((r) => r.contract_id)).toEqual(["c2"]);
    expect(filterRows(rows, { ...EMPTY_FILTERS, expiring: true }, ctx).map((r) => r.contract_id)).toEqual(["c1", "c2"]);
  });
  it("ตัวเลือกเขต/สาขา/Planner จากแถว", () => {
    const a = areaOptions(rows, "");
    expect(a.zones.map((z) => z.id)).toEqual(["z1", "z2"]);
    expect(a.branches).toHaveLength(3);
    expect(areaOptions(rows, "z2").branches.map((b) => b.id)).toEqual(["b2", "b3"]);
    expect(plannerIdsOf(rows).sort()).toEqual(["p1", "p2"]);
  });
  it("รวมเบอร์ตัดซ้ำ", () => {
    expect(allPhones(row({ customer_phone: "081-000-0001", phones: ["0810000001", "082-000-0002"] }))).toEqual(["081-000-0001", "082-000-0002"]);
    expect(allPhones(row({ customer_phone: null, phones: null }))).toEqual([]);
  });
});

describe("ฟอร์ม → อาร์กิวเมนต์ record_appointment_call", () => {
  const base: CallForm = { status: "pending", callbackDate: "", note: "", apptDate: "", apptTime: "", teamId: "", score: null, comment: "", skipping: false, skipCode: null, skipNote: "" };

  it("ติดต่อไม่ได้ + วันโทรกลับ: ล้างวัน/เวลา/ทีม · ส่งคะแนนเดือนก่อนตามฟอร์ม (ทุกสถานะ)", () => {
    const a = buildRecordArgs("id1", { ...base, status: "unreachable", callbackDate: "2026-12-12", note: "  ไม่รับสาย  ", apptDate: "2026-12-20", apptTime: "09:00", teamId: "t-a", score: 4, comment: "x" }, false);
    expect(a).toEqual({
      p_id: "id1",
      p_call_status: "unreachable",
      p_callback_date: "2026-12-12",
      p_appt_date: null,
      p_appt_time: null,
      p_team_id: null,
      p_note: "ไม่รับสาย",
      p_satisfaction_score: 4,
      p_satisfaction_comment: "x",
      p_rating_skip_code: null,
      p_rating_skip_note: null,
    });
  });
  it("ไม่มีบริการเดือนก่อน → ส่งคะแนน/ความเห็นเป็น null เสมอ (กัน AP008)", () => {
    const a = buildRecordArgs("id1", { ...base, status: "scheduled", apptDate: "2026-12-20", apptTime: "09:00", score: 5, comment: "ดี" }, false, false);
    expect([a.p_satisfaction_score, a.p_satisfaction_comment]).toEqual([null, null]);
  });
  it("ยังไม่ทำบริการ + ไม่ใส่คะแนน = ส่ง null (ล้าง) · ใส่แล้วส่งค่าเดิมกลับทุกครั้ง", () => {
    expect(buildRecordArgs("id1", { ...base, status: "pending" }, false).p_satisfaction_score).toBeNull();
    expect(buildRecordArgs("id1", { ...base, status: "pending", score: 3, comment: "  ok " }, false)).toMatchObject({
      p_satisfaction_score: 3,
      p_satisfaction_comment: "ok",
    });
  });
  it("นัดสำเร็จ: ส่งวัน/เวลา/ทีม ล้างวันโทรกลับ", () => {
    const a = buildRecordArgs("id1", { ...base, status: "scheduled", callbackDate: "2026-12-12", apptDate: "2026-12-20", apptTime: "09:30", teamId: "t-a" }, false);
    expect(a.p_call_status).toBe("scheduled");
    expect(a.p_callback_date).toBeNull();
    expect(a.p_appt_date).toBe("2026-12-20");
    expect(a.p_appt_time).toBe("09:30");
    expect(a.p_team_id).toBe("t-a");
    expect(a.p_note).toBeNull();
  });
  it("นัดสำเร็จแต่ไม่มีวัน → ไม่ส่งเวลา (เวลาต้องมีวัน)", () => {
    expect(buildRecordArgs("id1", { ...base, status: "scheduled", apptTime: "09:30" }, false).p_appt_time).toBeNull();
  });
  it("งานทำแล้ว: ส่ง done + ค่านัดเดิมซ้ำ + คะแนน/ความเห็น (กันล้างนัด)", () => {
    const a = buildRecordArgs(
      "id1",
      { ...base, status: "done", callbackDate: "", note: "ok", apptDate: "2026-12-20", apptTime: "09:30", teamId: "t-a", score: 5, comment: " ดีมาก " },
      true,
    );
    expect(a).toEqual({
      p_id: "id1",
      p_call_status: "done",
      p_callback_date: null,
      p_appt_date: "2026-12-20",
      p_appt_time: "09:30",
      p_team_id: "t-a",
      p_note: "ok",
      p_satisfaction_score: 5,
      p_satisfaction_comment: "ดีมาก",
      p_rating_skip_code: null,
      p_rating_skip_note: null,
    });
  });
  it("ให้คะแนนแล้วลบคะแนนออก = ส่ง null (ล้าง)", () => {
    expect(buildRecordArgs("id1", { ...base, status: "done", score: null, comment: "" }, true).p_satisfaction_score).toBeNull();
  });
});

describe("ตรวจฟอร์ม", () => {
  const f: CallForm = { status: "scheduled", callbackDate: "", note: "", apptDate: "", apptTime: "", teamId: "", score: null, comment: "", skipping: false, skipCode: null, skipNote: "" };
  it("นัดสำเร็จต้องมีวันและเวลา", () => {
    expect(validateForm({ ...f, score: 5 }, false)).toBe("กรุณาใส่วันนัด");
    expect(validateForm({ ...f, score: 5, apptDate: "2026-12-20" }, false)).toMatch(/เวลา/);
    expect(validateForm({ ...f, apptDate: "2026-12-20", apptTime: "09:00", score: 5 }, false)).toBeNull();
  });
  it("สถานะอื่นไม่บังคับวัน · งานทำแล้วไม่บังคับ", () => {
    expect(validateForm({ ...f, status: "postponed", score: 3 }, false)).toBeNull();
    expect(validateForm({ ...f, status: "unreachable" }, false)).toBeNull();
    expect(validateForm({ ...f, status: "done" }, true)).toBeNull();
  });
  it("ข้อความยาวเกิน 1,000 ตัวไม่ผ่าน", () => {
    expect(validateForm({ ...f, status: "pending", note: "ก".repeat(1001) }, false)).toMatch(/หมายเหตุ/);
    expect(validateForm({ ...f, status: "done", comment: "ก".repeat(1001) }, true)).toMatch(/ความเห็น/);
  });
});

describe("ป้ายเดือนของคะแนนความพึงพอใจ", () => {
  it("shortThaiMonth: เดือนย่อ + ปี พ.ศ. 2 หลัก", () => {
    expect(shortThaiMonth("2026-11-01")).toBe("พ.ย. 69");
    expect(shortThaiMonth("2027-01-01")).toBe("ม.ค. 70");
    expect(shortThaiMonth("2026-12")).toBe("ธ.ค. 69");
    expect(shortThaiMonth(null)).toBe("");
    expect(shortThaiMonth("x")).toBe("");
  });
  it("ratedMonthBadge: นัด ธ.ค. → บริการ พ.ย. 69", () => {
    expect(ratedMonthBadge(row({ rated_service_month: "2026-11-01" }))).toBe("ความพึงพอใจบริการ พ.ย. 69");
  });
});

describe("เริ่มต้นฟอร์ม / ทีม", () => {
  it("ทีมเริ่มต้น = ทีมแรกของสัญญาที่ยังใช้งาน (ข้ามทีมปิด)", () => {
    expect(suggestTeamId(["t-b", "t-c", "t-a"], teams)).toBe("t-c");
    expect(suggestTeamId(["t-b"], teams)).toBe("");
    expect(suggestTeamId(null, teams)).toBe("");
  });
  it("แถวใหม่: pending + เสนอทีม · แถวมีนัดใช้ค่าเดิม (เวลาตัดวินาที)", () => {
    const fresh = formFromRow(row({ contract_team_ids: ["t-c"] }), teams);
    expect(fresh.status).toBe("pending");
    expect(fresh.teamId).toBe("t-c");
    const booked = formFromRow(row({ call_status: "scheduled", appt_date: "2026-12-20", appt_time: "09:30:00", team_id: "t-a", contract_team_ids: ["t-c"] }), teams);
    expect(booked.apptTime).toBe("09:30");
    expect(booked.teamId).toBe("t-a");
  });
  it("formsEqual", () => {
    const a = formFromRow(row(), teams);
    expect(formsEqual(a, { ...a })).toBe(true);
    expect(formsEqual(a, { ...a, note: "x" })).toBe(false);
  });
});

describe("ผสานแถวที่บันทึกแล้ว", () => {
  it("คงข้อมูลสัญญา/ลูกค้า เปลี่ยนเฉพาะค่านัด", () => {
    const db: AppointmentDbRow = {
      id: "a9",
      call_status: "scheduled",
      call_count: 2,
      last_called_at: "2026-12-09T03:00:00Z",
      callback_date: null,
      appt_date: "2026-12-20",
      appt_time: "09:30:00",
      team_id: "t-a",
      planner_id: "p1",
      note: "n",
      satisfaction_score: null,
      satisfaction_comment: null,
      done_at: null,
      updated_at: "2026-12-09T03:00:00Z",
    };
    const next = applyDbRow(row(), db);
    expect(next.appointment_id).toBe("a9");
    expect(next.customer_name).toBe("ลูกค้าสมมติ ก");
    expect(next.call_status).toBe("scheduled");
    expect(next.call_count).toBe(2);
    expect(rowKey(next)).toBe("a9");
  });
});

describe("ข้อความผิดพลาด", () => {
  it("AP001–AP007 แสดงข้อความไทยจากฐานข้อมูล", () => {
    expect(appointmentErrorMessage({ code: "AP005", message: "งานนี้ทำแล้ว — ยกเลิกก่อน" })).toBe("งานนี้ทำแล้ว — ยกเลิกก่อน");
  });
  it("AP ที่ข้อความไม่ใช่ไทย ใช้ข้อความสำรอง", () => {
    expect(appointmentErrorMessage({ code: "AP008", message: "boom" })).toMatch(/ยังไม่มีบริการเดือนก่อน/);
    expect(appointmentErrorMessage({ code: "AP009", message: "boom" })).toBe("กรุณาใส่วันนัด");
  });
  it("42501 / 22023 / 23514 / 23505 เขียนไทยเอง (ไม่โชว์อังกฤษของ DB)", () => {
    for (const code of ["42501", "22023", "23514", "23505"]) {
      const m = appointmentErrorMessage({ code, message: "not allowed to write appointments" });
      expect(m).toMatch(/[\u0E00-\u0E7F]/);
      expect(m).not.toMatch(/not allowed/);
    }
  });
  it("ไม่รู้จักรหัส + ข้อความอังกฤษ = ข้อความทั่วไปภาษาไทย", () => {
    expect(appointmentErrorMessage({ code: "XX000", message: "fetch failed" })).toMatch(/ไม่สำเร็จ/);
  });
});

describe("งานพิเศษ", () => {
  it("แถว INSERT: เดือนเป็นวันที่ 1 · หมายเหตุว่าง = null · ไม่ส่ง planner_id", () => {
    expect(buildSpecialInsert({ contractId: "c1", kind: "complain", month: "2026-12", note: "  " })).toEqual({
      contract_id: "c1",
      kind: "complain",
      service_month: "2026-12-01",
      note: null,
    });
    expect(buildSpecialInsert({ contractId: "c1", kind: "follow_up", month: "2026-12", note: " ตามผล " }).note).toBe("ตามผล");
  });
});

describe("ปฏิทิน", () => {
  it("ธ.ค. 2026 เริ่มวันอังคาร → ช่องว่างนำหน้า 1 ช่อง · 31 วัน · ครบสัปดาห์", () => {
    const cells = calendarCells("2026-12");
    expect(cells[0]).toBeNull();
    expect(cells[1]).toBe("2026-12-01");
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(cells.length % 7).toBe(0);
  });
  it("เดือนที่เริ่มวันจันทร์ไม่มีช่องว่างนำหน้า (ก.พ. 2027 = จันทร์ · 28 วัน)", () => {
    const cells = calendarCells("2027-02");
    expect(cells[0]).toBe("2027-02-01");
    expect(cells).toHaveLength(28);
  });
  const items: CalendarItem[] = [
    { id: "1", appt_date: "2026-12-10", appt_time: "09:30:00", team_id: "t-c", call_status: "scheduled", kind: "routine", contract_no: "A", customer_name: "ข" },
    { id: "2", appt_date: "2026-12-10", appt_time: "08:00:00", team_id: "t-a", call_status: "done", kind: "routine", contract_no: "B", customer_name: "ก" },
    { id: "3", appt_date: "2026-12-10", appt_time: null, team_id: null, call_status: "scheduled", kind: "complain", contract_no: "C", customer_name: "ค" },
    { id: "4", appt_date: "2026-12-11", appt_time: "10:00:00", team_id: "t-a", call_status: "scheduled", kind: "routine", contract_no: "D", customer_name: "ง" },
  ];
  it("นับต่อวัน (รวมทำแล้ว)", () => {
    const m = countByDay(items);
    expect(m.get("2026-12-10")).toBe(3);
    expect(m.get("2026-12-11")).toBe(1);
    expect(m.get("2026-12-12")).toBeUndefined();
  });
  it("แบ่งตามทีม: เรียงรหัสทีม · ยังไม่ระบุทีมท้ายสุด · เรียงเวลาในทีม", () => {
    const g = groupByTeam(items.filter((i) => i.appt_date === "2026-12-10"), teams);
    expect(g.map((x) => x.teamId)).toEqual(["t-a", "t-c", ""]);
    expect(g[0]!.items[0]!.id).toBe("2");
  });
  it("formatDate", () => {
    expect(formatDate("2026-12-09")).toBe("9 ธ.ค. 2026");
    expect(formatDate(null)).toBe("");
  });
});

describe("ทำบริการแล้ว จากผลบริการ (v0.15.1 · service_done_on)", () => {
  it("มี service_done_on = ทำแล้ว (กรอง/นับ/ป้าย) แม้ call_status ยังเป็น pending · ฟอร์มใช้สถานะที่เก็บ", () => {
    const r = row({ call_status: "pending", service_done_on: "2026-12-08" });
    expect(statusOf(r)).toBe("done");
    expect(storedStatusOf(r)).toBe("pending");
    expect(statusOf(row({ call_status: "scheduled", service_done_on: null }))).toBe("scheduled");
    expect(statusOf(row({ call_status: "done" }))).toBe("pending"); // call_status done เดิมไม่ใช้ตัดสิน
    expect(statusOf(row({ call_status: null }))).toBe("pending");
  });
  it("ตัวกรองสถานะ 'ทำแล้ว' เจอแถวที่ทำบริการแล้วจากผลหัวหน้างาน · ต้องโทรวันนี้ไม่นับแถวที่ทำแล้ว", () => {
    const a = row({ appointment_id: "a1", call_status: "pending", service_done_on: "2026-12-08", callback_date: "2026-12-01" });
    const b = row({ appointment_id: "a2", call_status: "pending", callback_date: "2026-12-01" });
    expect(mustCallToday(a, "2026-12-11")).toBe(false);
    expect(mustCallToday(b, "2026-12-11")).toBe(true);
    const f = { ...EMPTY_FILTERS, status: "done" as const };
    expect(filterRows([a, b], f, { today: "2026-12-11", month: "2026-12" }).map((x) => x.appointment_id)).toEqual(["a1"]);
  });
});

describe("ไม่ประเมิน + เหตุผล (v0.15.2 · M68)", () => {
  const f: CallForm = { status: "postponed", callbackDate: "", note: "", apptDate: "", apptTime: "", teamId: "", score: null, comment: "", skipping: false, skipCode: null, skipNote: "" };
  const MSG = "กรุณาให้คะแนนความพึงพอใจ หรือเลือกเหตุผลที่ไม่ให้คะแนน";
  it("นัดสำเร็จ/ขอเลื่อน ไม่มีคะแนน ไม่มีเหตุผล = ไม่ผ่าน", () => {
    expect(validateForm(f, false)).toBe(MSG);
    expect(validateForm({ ...f, skipping: true }, false)).toBe(MSG);
    expect(validateForm({ ...f, skipping: true, skipCode: "customer_declined" }, false)).toBeNull();
    expect(validateForm({ ...f, score: 4 }, false)).toBeNull();
  });
  it("สถานะอื่นและสัญญาไม่มีบริการเดือนก่อน ไม่บังคับ", () => {
    for (const status of ["pending", "unreachable", "issue"] as const) expect(validateForm({ ...f, status }, false)).toBeNull();
    expect(validateForm(f, false, false)).toBeNull();
    expect(ratingRequired("scheduled", true)).toBe(true);
    expect(ratingRequired("scheduled", false)).toBe(false);
  });
  it("เหตุผล 'อื่นๆ' ต้องพิมพ์ข้อความ", () => {
    expect(validateForm({ ...f, skipping: true, skipCode: "other" }, false)).toBe("กรุณาพิมพ์เหตุผลที่ไม่ให้คะแนน");
    expect(validateForm({ ...f, skipping: true, skipCode: "other", skipNote: "  " }, false)).toBe("กรุณาพิมพ์เหตุผลที่ไม่ให้คะแนน");
    expect(validateForm({ ...f, skipping: true, skipCode: "other", skipNote: "เร่งรีบ" }, false)).toBeNull();
  });
  it("buildRecordArgs: ส่งรหัส/ข้อความเมื่อไม่มีคะแนน · มีคะแนนส่ง null · ไม่มีบริการเดือนก่อน null", () => {
    const a = buildRecordArgs("id", { ...f, skipping: true, skipCode: "other", skipNote: " เร่งรีบ " }, false);
    expect([a.p_rating_skip_code, a.p_rating_skip_note]).toEqual(["other", "เร่งรีบ"]);
    const b = buildRecordArgs("id", { ...f, skipping: true, skipCode: "customer_declined", skipNote: "ทิ้งไว้" }, false);
    expect([b.p_rating_skip_code, b.p_rating_skip_note]).toEqual(["customer_declined", null]);
    const c = buildRecordArgs("id", { ...f, score: 5, skipping: true, skipCode: "other", skipNote: "x" }, false);
    expect([c.p_rating_skip_code, c.p_rating_skip_note]).toEqual([null, null]);
    const d = buildRecordArgs("id", { ...f, skipping: true, skipCode: "other", skipNote: "x" }, false, false);
    expect([d.p_rating_skip_code, d.p_rating_skip_note]).toEqual([null, null]);
  });
  it("AP010/AP011 แสดงข้อความไทย (แม้ฐานข้อมูลส่งอังกฤษมา)", () => {
    expect(appointmentErrorMessage({ code: "AP010", message: "boom" })).toBe(MSG);
    expect(appointmentErrorMessage({ code: "AP011", message: "boom" })).toBe("กรุณาพิมพ์เหตุผลที่ไม่ให้คะแนน");
  });
  it("formFromRow: มีรหัสเหตุผลและไม่มีคะแนน = skipping", () => {
    const r = row({ rating_skip_code: "customer_declined" });
    const fm = formFromRow(r, []);
    expect([fm.skipping, fm.skipCode]).toEqual([true, "customer_declined"]);
    expect(formFromRow(row({ satisfaction_score: 4, rating_skip_code: "other" }), []).skipping).toBe(false);
  });
});
