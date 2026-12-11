/**
 * ตรรกะล้วน (pure function) ของหน้า "นัดหมาย" เฟส 1 — ไม่แตะ DB / React จึงทดสอบตรงๆ ได้ (rules.test.ts)
 *
 * Logic summary:
 *   * สถานะ/ประเภทงาน → ป้ายไทย + โทนสี (token เท่านั้น) · แถวที่ยังไม่บันทึก (`call_status = null`) = "รอนัด"
 *   * รายการเวลานัด = ทุก 30 นาที 08:00–17:30 (เจ้าของเลือก R6: เลือกจากรายการ ไม่พิมพ์เอง)
 *   * ตัวกรอง (ทำฝั่งหน้าจอจากแถวที่ดึงมาแล้ว): Planner · สถานะ · เขต/สาขา · "ต้องโทรวันนี้" · "สัญญาใกล้หมด" · คำค้น
 *       - "ต้องโทรวันนี้" = `callback_date <= วันนี้` และสถานะยังไม่ใช่ done
 *       - "สัญญาใกล้หมด" = `last_service_month <= เดือนที่ดู + 1` (เทียบระดับเดือน)
 *       - คำค้นค้นทุกเขต: ถ้ามีคำค้น จะ **ข้ามตัวกรองเขต/สาขา** (ตัวกรองอื่นยังใช้) · ค้นชื่อ/เลขที่สัญญา/เบอร์ (เทียบเฉพาะตัวเลข)
 *   * ฟอร์ม → อาร์กิวเมนต์ `record_appointment_call` (ส่งทั้งฟอร์ม · null = ล้างช่อง):
 *       - ยังไม่ทำ + scheduled: ส่งวัน/เวลา/ทีม · ล้างวันโทรกลับ
 *       - ยังไม่ทำ + สถานะอื่น: ล้างวัน/เวลา/ทีม · ส่งวันโทรกลับ
 *       - คะแนน + ความเห็น = ประเมินบริการ "เดือนก่อน" (`rated_service_month`) ส่งได้ทุกสถานะ · ส่งค่าเดิมกลับทุกครั้ง (null = ล้าง)
 *         · สัญญาไม่มีบริการเดือนก่อน (`has_prior_service = false`) → ส่ง null เสมอ (ไม่งั้น AP008)
 *       - ทำแล้ว (done): ส่ง `done` + ค่านัดเดิมทั้งหมดซ้ำ (ไม่งั้นการบันทึกจะล้างนัดทิ้ง)
 *   * หลังบันทึก: ผสานแถวที่ RPC คืนเข้าแถวในรายการ (`applyDbRow`) — ไม่ดึงทั้งรายการใหม่
 *   * ป้ายเดือนของคะแนน: `ratedMonthBadge` → "ความพึงพอใจบริการ พ.ย. 69"
 *   * ข้อความผิดพลาด: AP001–AP005 · AP007–AP009 ใช้ข้อความไทยจากฐานข้อมูล · 42501/22023/23514/23505 เขียนไทยเอง (ข้อความ DB เป็นอังกฤษ)
 */
import { shiftMonth } from "@/lib/service/months";

import type {
  AppointmentDbRow,
  AppointmentKind,
  AppointmentRow,
  CalendarItem,
  CallFilters,
  CallForm,
  CallStatus,
  RecordCallArgs,
  TeamOption,
  RatingSkipCode,
} from "./types";

// ---------- ป้ายสถานะ / ประเภทงาน ----------

export const STATUS_LABEL: Record<CallStatus, string> = {
  pending: "รอนัด",
  unreachable: "ติดต่อไม่ได้",
  postponed: "ขอเลื่อน",
  issue: "มีประเด็น",
  scheduled: "นัดสำเร็จ",
  done: "ทำแล้ว",
};

/** คลาส Tailwind (token ของระบบ ไม่มี hex) ของป้ายสถานะ */
/*
 * สีสถานะ (แบบ A · เจ้าของเลือกสี 11 ธ.ค.): รอนัด = เทา · ติดต่อไม่ได้ = แดง · ขอเลื่อน = เหลือง · มีประเด็น = ส้ม · นัดสำเร็จ/ทำบริการแล้ว = เขียว
 * ตัวหนังสือบนพื้นอ่อนผสม `--fg` เข้าไปให้ผ่านความคมชัด 4.5:1 ทั้ง light/dark (สีกลุ่ม --danger/--warn/--ok ตรงๆ บนพื้นอ่อนตกในโหมดสว่าง)
 */
const INK_DANGER = "text-[color-mix(in_srgb,var(--danger)_78%,var(--fg))]";
const INK_WARN = "text-[color-mix(in_srgb,var(--warn)_62%,var(--fg))]";
const INK_OK = "text-[color-mix(in_srgb,var(--ok)_68%,var(--fg))]";
const INK_ORANGE = "text-[var(--tier-xl-ink)]";

export const STATUS_TONE: Record<CallStatus, string> = {
  pending: "bg-surface-3 text-fg-muted",
  unreachable: `bg-danger-soft ${INK_DANGER}`,
  postponed: `bg-warn-soft ${INK_WARN}`,
  issue: `bg-[var(--tier-xl-soft)] ${INK_ORANGE}`,
  scheduled: `bg-ok-soft ${INK_OK}`,
  done: `bg-ok-soft ${INK_OK}`,
};

/** ปุ่มเลือกผลการโทร: จุดสีเล็กตอนยังไม่เลือก · เลือกแล้ว = พื้นอ่อน + ขอบเข้ม + ตัวหนังสือสีเดียวกัน (ไม่พึ่งสีอย่างเดียว — มี aria-checked + ตัวหนา) */
export const STATUS_DOT: Record<CallStatus, string> = {
  pending: "bg-fg-faint",
  unreachable: "bg-danger",
  postponed: "bg-warn",
  issue: "bg-[var(--tier-xl)]",
  scheduled: "bg-ok",
  done: "bg-ok",
};
/**
 * รูปทรงปุ่มผลการโทร — ที่เดียวที่ต้องแก้ถ้าเปลี่ยนรูปแบบปุ่ม (ชิป+จุด / การ์ดไอคอน / แถบต่อกัน / ปุ่มกดลง) · สีมาจาก STATUS_* ด้านบน
 * (v0.15.2 = การ์ดไอคอน + ป้ายติ๊กถูก · เจ้าของเลือกแบบ B 11 ธ.ค. 2026)
 */
export const STATUS_BUTTON_BASE =
  "relative flex min-h-[68px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-[12.5px] leading-tight focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent";
export const STATUS_BUTTON_IDLE = "border-border-strong bg-surface text-fg hover:bg-surface-2";
/** สีไอคอนบนการ์ด (ตอนยังไม่เลือก = สีสถานะ) */
export const STATUS_ICON: Record<CallStatus, string> = {
  pending: "text-fg-muted",
  unreachable: "text-danger",
  postponed: "text-warn",
  issue: "text-[var(--tier-xl)]",
  scheduled: "text-ok",
  done: "text-ok",
};
/** พื้นป้ายติ๊กถูกมุมขวาบน (ตอนเลือก) */
export const STATUS_BADGE: Record<CallStatus, string> = {
  pending: "bg-fg-muted",
  unreachable: "bg-danger",
  postponed: "bg-warn",
  issue: "bg-[var(--tier-xl)]",
  scheduled: "bg-ok",
  done: "bg-ok",
};

/** class ของปุ่มผลการโทร 1 ปุ่ม (selected = เลือกอยู่) */
export function statusButtonClass(status: CallStatus, selected: boolean): string {
  return `${STATUS_BUTTON_BASE} ${selected ? `${STATUS_SELECTED[status]} font-semibold` : STATUS_BUTTON_IDLE}`;
}

export const STATUS_SELECTED: Record<CallStatus, string> = {
  pending: "border-fg-muted bg-surface-3 text-fg shadow-[inset_0_0_0_1px_var(--fg-muted)]",
  unreachable: `border-danger bg-danger-soft ${INK_DANGER} shadow-[inset_0_0_0_1px_var(--danger)]`,
  postponed: `border-warn bg-warn-soft ${INK_WARN} shadow-[inset_0_0_0_1px_var(--warn)]`,
  issue: `border-[var(--tier-xl)] bg-[var(--tier-xl-soft)] ${INK_ORANGE} shadow-[inset_0_0_0_1px_var(--tier-xl)]`,
  scheduled: `border-ok bg-ok-soft ${INK_OK} shadow-[inset_0_0_0_1px_var(--ok)]`,
  done: `border-ok bg-ok-soft ${INK_OK} shadow-[inset_0_0_0_1px_var(--ok)]`,
};

/** สถานะที่ผู้ใช้เลือกในฟอร์มได้ (done ตั้งผ่านปุ่มเท่านั้น) */
export const FORM_STATUSES: readonly CallStatus[] = ["pending", "unreachable", "postponed", "issue", "scheduled"];
/** สถานะในตัวกรอง */
export const FILTER_STATUSES: readonly CallStatus[] = [...FORM_STATUSES, "done"];

export const KIND_LABEL: Record<AppointmentKind, string> = {
  routine: "งานประจำเดือน",
  complain: "Complain",
  follow_up: "ติดตามผล",
  new: "New",
  renew: "Renew",
};

/** ประเภทของ "+ งานพิเศษ" (ตามสัญญาข้อมูล: complain / follow_up / new / renew) */
export const SPECIAL_KINDS: readonly Exclude<AppointmentKind, "routine">[] = ["complain", "follow_up", "new", "renew"];

/**
 * สถานะการโทรที่เก็บในนัด — ใช้กับฟอร์มลิ้นชัก · "ทำแล้ว" ไม่ใช่สถานะการโทรอีกต่อไป (v0.15.1: มาจากผลบริการ `service_done_on` เท่านั้น
 * · `set_appointment_done` ถูกถอนสิทธิ์) → ค่า done เดิมในตาราง (ถ้ามี) อ่านเป็น "รอนัด" ไม่ใช้ตัดสินว่าทำแล้ว
 */
export function storedStatusOf(row: Pick<AppointmentRow, "call_status">): CallStatus {
  return row.call_status === "done" ? "pending" : (row.call_status ?? "pending");
}

/**
 * สถานะที่แสดง/กรอง/นับ: "ทำแล้ว" = `service_done_on` ไม่ว่าง (มีผลบริการที่หัวหน้างานกรอก · v0.15.1) เท่านั้น — ไม่ใช้ call_status/done_at
 *   กติกาของ service_done_on (หมวด 2): งานประจำเดือน = วันที่ผลบริการประจำเดือนแรกของสัญญาในเดือนบริการนั้น (รวมการเข้าชดเชยของเดือนนั้น) ·
 *   งานพิเศษ = การเข้าแรกของสัญญา (ทุกประเภท) นับจากวันนัด (ไม่มีวันนัด = นับจากวันที่สร้างนัด) ถึงสิ้นเดือนถัดไป
 * — Planner ไม่ต้องกดปุ่มทำเสร็จ (เจ้าของสั่ง 11 ธ.ค. 2026: "เดือนนั้นได้ทำบริการ ต้องให้หัวหน้ากรอกข้อมูล")
 */
export function statusOf(row: Pick<AppointmentRow, "call_status"> & { service_done_on?: string | null }): CallStatus {
  if (row.service_done_on) return "done";
  return storedStatusOf(row);
}

/** คีย์ของแถวในรายการ: แถวที่ยังไม่บันทึกใช้ `contract_id|kind|เดือน` */
export function rowKey(row: Pick<AppointmentRow, "appointment_id" | "contract_id" | "kind" | "service_month">): string {
  return row.appointment_id ?? `${row.contract_id}|${row.kind}|${row.service_month}`;
}

// ---------- รายการเวลา 30 นาที ----------

/** 08:00, 08:30, … 17:30 (20 ช่อง) */
export const APPT_TIME_SLOTS: readonly string[] = Array.from({ length: 20 }, (_, i) => {
  const minutes = 8 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

/** 'HH:MM:SS' จาก DB → 'HH:MM' */
export function trimTime(value: string | null | undefined): string {
  return (value ?? "").slice(0, 5);
}

// ---------- วันที่ / เดือน ----------

const SHORT_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."] as const;
const WEEKDAYS_SHORT = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."] as const;

/** 'YYYY-MM-DD' → "9 ธ.ค. 2026" (ปี ค.ศ. เหมือนทั้งระบบ) · ค่าว่าง/ผิดรูป → "" */
export function formatDate(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  const m = Number(iso.slice(5, 7));
  return `${Number(iso.slice(8, 10))} ${SHORT_MONTHS[m - 1] ?? ""} ${iso.slice(0, 4)}`;
}

/** วันที่ + ชื่อวัน: "พ. 9 ธ.ค. 2026" */
export function formatDateWithWeekday(iso: string): string {
  const d = formatDate(iso);
  if (!d) return "";
  return `${WEEKDAYS_SHORT[weekdayIndex(iso)]} ${d}`;
}

/** 0 = อาทิตย์ … 6 = เสาร์ (คำนวณจากวันที่ล้วน ไม่พึ่งเขตเวลาเครื่อง) */
export function weekdayIndex(iso: string): number {
  return new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))).getUTCDay();
}

/** จำนวนวันของเดือน 'YYYY-MM' */
export function daysInMonth(month: string): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
}

/** ช่องของปฏิทินรายเดือน (เริ่มต้นสัปดาห์วันจันทร์): ช่องว่างนำหน้า = null · แล้วเป็น 'YYYY-MM-DD' */
export function calendarCells(month: string): (string | null)[] {
  const first = `${month}-01`;
  const lead = (weekdayIndex(first) + 6) % 7; // จันทร์ = 0
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  const n = daysInMonth(month);
  for (let d = 1; d <= n; d += 1) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** จำนวนงานที่นัดไว้ต่อวัน (นับทุกแถวที่มีวันนัด รวมทำแล้ว) */
export function countByDay(items: readonly CalendarItem[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const it of items) map.set(it.appt_date, (map.get(it.appt_date) ?? 0) + 1);
  return map;
}

export interface TeamGroup<T> {
  /** team_id หรือ "" ถ้ายังไม่ระบุทีม */
  teamId: string;
  items: T[];
}

/** แบ่งงานของวันตามทีม (เรียงตามรหัสทีม · "ยังไม่ระบุทีม" ท้ายสุด) และเรียงเวลาในทีม */
export function groupByTeam(items: readonly CalendarItem[], teams: readonly TeamOption[]): TeamGroup<CalendarItem>[] {
  const code = new Map(teams.map((t) => [t.id, t.code]));
  const groups = new Map<string, CalendarItem[]>();
  for (const it of items) {
    const k = it.team_id ?? "";
    const list = groups.get(k);
    if (list) list.push(it);
    else groups.set(k, [it]);
  }
  const out = [...groups.entries()].map(([teamId, list]) => ({
    teamId,
    items: [...list].sort((a, b) => trimTime(a.appt_time).localeCompare(trimTime(b.appt_time)) || a.customer_name.localeCompare(b.customer_name, "th")),
  }));
  out.sort((a, b) => {
    if (a.teamId === "" && b.teamId !== "") return 1;
    if (b.teamId === "" && a.teamId !== "") return -1;
    return (code.get(a.teamId) ?? a.teamId).localeCompare(code.get(b.teamId) ?? b.teamId);
  });
  return out;
}

// ---------- ตัวกรองรายการโทรนัด ----------

export const EMPTY_FILTERS: CallFilters = {
  planner: "",
  status: "",
  zoneId: "",
  branchId: "",
  mustCallToday: false,
  expiring: false,
  query: "",
};

/** ต้องโทรวันนี้: ถึงกำหนดโทรกลับแล้ว (<= วันนี้) และงานยังไม่ทำ */
export function mustCallToday(
  row: Pick<AppointmentRow, "callback_date" | "call_status"> & { service_done_on?: string | null },
  today: string,
): boolean {
  return !!row.callback_date && row.callback_date <= today && statusOf(row) !== "done";
}

/** สัญญาใกล้หมด: เดือนบริการสุดท้ายของสัญญา <= เดือนที่ดู + 1 */
export function isExpiringSoon(row: Pick<AppointmentRow, "last_service_month">, month: string): boolean {
  if (!row.last_service_month) return false;
  return row.last_service_month.slice(0, 7) <= shiftMonth(month, 1);
}

const digitsOf = (s: string) => s.replace(/\D/g, "");
const norm = (s: string) => s.toLocaleLowerCase("th").replace(/\s+/g, " ").trim();

/** แถวนี้ตรงคำค้นไหม: ชื่อลูกค้า/ผู้ติดต่อ · เลขที่สัญญา · เบอร์ (เทียบเฉพาะตัวเลข เมื่อคำค้นมีเลข ≥ 3 ตัว) */
export function matchesQuery(row: AppointmentRow, rawQuery: string): boolean {
  const q = norm(rawQuery);
  if (!q) return true;
  if (norm(row.customer_name).includes(q)) return true;
  if (row.contact_name && norm(row.contact_name).includes(q)) return true;
  if (norm(row.contract_no).includes(q)) return true;
  const qd = digitsOf(q);
  if (qd.length >= 3) {
    const phones = [row.customer_phone ?? "", ...(row.phones ?? [])];
    if (phones.some((p) => digitsOf(p).includes(qd))) return true;
  }
  return false;
}

/** เบอร์ทั้งหมดของลูกค้า (ช่องเดิม + รายการเบอร์) ตัดซ้ำตามตัวเลข */
export function allPhones(row: Pick<AppointmentRow, "customer_phone" | "phones">): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of [row.customer_phone, ...(row.phones ?? [])]) {
    const t = (p ?? "").trim();
    const d = digitsOf(t);
    if (!t || !d || seen.has(d)) continue;
    seen.add(d);
    out.push(t);
  }
  return out;
}

export function filterRows(rows: readonly AppointmentRow[], f: CallFilters, ctx: { today: string; month: string }): AppointmentRow[] {
  const searching = f.query.trim() !== "";
  return rows.filter((r) => {
    if (searching) {
      if (!matchesQuery(r, f.query)) return false;
    } else {
      if (f.zoneId && r.zone_id !== f.zoneId) return false;
      if (f.branchId && r.branch_id !== f.branchId) return false;
    }
    if (f.planner === "none") {
      if (r.planner_id) return false;
    } else if (f.planner && r.planner_id !== f.planner) return false;
    if (f.status && statusOf(r) !== f.status) return false;
    if (f.mustCallToday && !mustCallToday(r, ctx.today)) return false;
    if (f.expiring && !isExpiringSoon(r, ctx.month)) return false;
    return true;
  });
}

export interface AreaOption {
  id: string;
  name: string;
}

/** ตัวเลือกเขต (เรียงตาม zone_sort) และสาขา (ตามเขตที่เลือก) จากแถวที่ดึงมา — เฉพาะที่มีแถวจริง */
export function areaOptions(rows: readonly AppointmentRow[], zoneId: string): { zones: AreaOption[]; branches: AreaOption[] } {
  const zones = new Map<string, { name: string; sort: number }>();
  const branches = new Map<string, string>();
  for (const r of rows) {
    zones.set(r.zone_id, { name: r.zone_name, sort: r.zone_sort });
    if (!zoneId || r.zone_id === zoneId) branches.set(r.branch_id, r.branch_name);
  }
  return {
    zones: [...zones.entries()].sort((a, b) => a[1].sort - b[1].sort).map(([id, z]) => ({ id, name: z.name })),
    branches: [...branches.entries()].sort((a, b) => a[1].localeCompare(b[1], "th")).map(([id, name]) => ({ id, name })),
  };
}

/** รหัส Planner ที่ไม่ซ้ำจากแถวที่ดึงมา */
export function plannerIdsOf(rows: readonly AppointmentRow[]): string[] {
  return [...new Set(rows.map((r) => r.planner_id).filter((v): v is string => !!v))];
}

// ---------- ฟอร์ม ----------

export function formFromRow(row: AppointmentRow, teams: readonly TeamOption[]): CallForm {
  const status = statusOf(row);
  return {
    status,
    callbackDate: row.callback_date ?? "",
    note: row.note ?? "",
    apptDate: row.appt_date ?? "",
    apptTime: trimTime(row.appt_time),
    teamId: row.team_id ?? suggestTeamId(row.contract_team_ids, teams),
    score: row.satisfaction_score,
    comment: row.satisfaction_comment ?? "",
    skipping: row.satisfaction_score == null && !!row.rating_skip_code,
    skipCode: row.satisfaction_score == null ? (row.rating_skip_code ?? null) : null,
    skipNote: row.satisfaction_score == null ? (row.rating_skip_note ?? "") : "",
  };
}

/** ทีมที่เสนอเริ่มต้น = ทีมแรกของสัญญาที่ยังใช้งานอยู่ ("" ถ้าไม่มี) */
export function suggestTeamId(contractTeamIds: readonly string[] | null, teams: readonly TeamOption[]): string {
  const active = new Set(teams.filter((t) => t.isActive).map((t) => t.id));
  return (contractTeamIds ?? []).find((id) => active.has(id)) ?? "";
}

export function formsEqual(a: CallForm, b: CallForm): boolean {
  return (
    a.status === b.status &&
    a.callbackDate === b.callbackDate &&
    a.note === b.note &&
    a.apptDate === b.apptDate &&
    a.apptTime === b.apptTime &&
    a.teamId === b.teamId &&
    a.score === b.score &&
    a.comment === b.comment &&
    a.skipping === b.skipping &&
    a.skipCode === b.skipCode &&
    a.skipNote === b.skipNote
  );
}

export const NOTE_MAX = 1000;

/** ตรวจฟอร์มก่อนส่ง (กัน 23514 ตั้งแต่หน้าจอ) · คืนข้อความไทย หรือ null ถ้าผ่าน */
export const SKIP_NOTE_MAX = 200;
export const SKIP_LABEL: Record<RatingSkipCode, string> = {
  customer_declined: "ลูกค้าไม่สะดวกตอบ",
  new_customer_no_prev_service: "ลูกค้าใหม่ ยังไม่มีบริการเดือนก่อน",
  other: "อื่นๆ",
};
export const SKIP_CODES: readonly RatingSkipCode[] = ["customer_declined", "new_customer_no_prev_service", "other"];
export const MSG_RATING_OR_SKIP = "กรุณาให้คะแนนความพึงพอใจ หรือเลือกเหตุผลที่ไม่ให้คะแนน";
export const MSG_SKIP_NOTE = "กรุณาพิมพ์เหตุผลที่ไม่ให้คะแนน";

/** ต้องให้คะแนน หรือระบุเหตุผลที่ไม่ให้ — บังคับเฉพาะผลโทร นัดสำเร็จ/ขอเลื่อน และสัญญามีบริการเดือนก่อน (M68) */
export function ratingRequired(status: CallStatus, hasPriorService: boolean): boolean {
  return hasPriorService && (status === "scheduled" || status === "postponed");
}

export function validateForm(form: CallForm, isDone: boolean, hasPriorService = true): string | null {
  if (hasPriorService && form.score === null) {
    if (form.skipping && form.skipCode === "other" && form.skipNote.trim() === "") return MSG_SKIP_NOTE;
    if (!isDone && ratingRequired(form.status, true) && (!form.skipping || !form.skipCode)) return MSG_RATING_OR_SKIP;
  }
  if (form.skipNote.trim().length > SKIP_NOTE_MAX) return `เหตุผลยาวเกิน ${SKIP_NOTE_MAX} ตัวอักษร`;
  if (form.note.trim().length > NOTE_MAX) return `หมายเหตุยาวเกิน ${NOTE_MAX} ตัวอักษร`;
  if (form.comment.trim().length > NOTE_MAX) return `ความเห็นลูกค้ายาวเกิน ${NOTE_MAX} ตัวอักษร`;
  if (isDone) return null;
  if (form.status === "scheduled") {
    if (!form.apptDate) return "กรุณาใส่วันนัด";
    if (!form.apptTime) return "เลือกเวลานัดก่อนบันทึก";
  }
  return null;
}

const emptyToNull = (s: string): string | null => {
  const t = s.trim();
  return t === "" ? null : t;
};

/** ฟอร์ม → อาร์กิวเมนต์ `record_appointment_call` (ดูกติกาที่หัวไฟล์) */
export function buildRecordArgs(id: string, form: CallForm, isDone: boolean, hasPriorService = true): RecordCallArgs {
  // คะแนน/ความเห็น: ส่งทุกสถานะ (ประเมินบริการเดือนก่อน) · ไม่มีบริการเดือนก่อน = ส่ง null (กัน AP008)
  const base = {
    p_id: id,
    p_note: emptyToNull(form.note),
    p_satisfaction_score: hasPriorService ? form.score : null,
    p_satisfaction_comment: hasPriorService ? emptyToNull(form.comment) : null,
    // เหตุผลที่ไม่ให้คะแนน: ส่งเมื่อไม่มีคะแนนและกด "ไม่ประเมิน" (ฐานข้อมูลล้างเองถ้ามีคะแนน · ไม่มีบริการเดือนก่อน ฐานข้อมูลตั้งให้เอง)
    p_rating_skip_code: hasPriorService && form.score === null && form.skipping ? form.skipCode : null,
    p_rating_skip_note:
      hasPriorService && form.score === null && form.skipping && form.skipCode === "other" ? emptyToNull(form.skipNote) : null,
  };
  if (isDone) {
    return {
      ...base,
      p_call_status: "done",
      p_callback_date: form.callbackDate || null,
      p_appt_date: form.apptDate || null,
      p_appt_time: form.apptDate && form.apptTime ? form.apptTime : null,
      p_team_id: form.teamId || null,
    };
  }
  const scheduled = form.status === "scheduled";
  return {
    ...base,
    p_call_status: form.status,
    p_callback_date: scheduled ? null : form.callbackDate || null,
    p_appt_date: scheduled ? form.apptDate || null : null,
    p_appt_time: scheduled && form.apptDate && form.apptTime ? form.apptTime : null,
    p_team_id: scheduled ? form.teamId || null : null,
  };
}

const MONTH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."] as const;

/** 'YYYY-MM-DD' (หรือ 'YYYY-MM') → "พ.ย. 69" (เดือนย่อ + ปี พ.ศ. 2 หลัก) · ค่าผิดรูปแบบ = "" */
export function shortThaiMonth(date: string | null | undefined): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])/.exec(date ?? "");
  if (!m) return "";
  return `${MONTH_SHORT[Number(m[2]) - 1]} ${String((Number(m[1]) + 543) % 100).padStart(2, "0")}`;
}

/** ป้ายหัวส่วนคะแนน: "ความพึงพอใจบริการ พ.ย. 69" (ไม่มีเดือน = "ความพึงพอใจบริการเดือนก่อน") */
export function ratedMonthBadge(row: Pick<AppointmentRow, "rated_service_month">): string {
  const m = shortThaiMonth(row.rated_service_month);
  return m ? `ความพึงพอใจบริการ ${m}` : "ความพึงพอใจบริการเดือนก่อน";
}

/** ผสานแถวที่ RPC คืนเข้าแถวในรายการ (คงข้อมูลสัญญา/ลูกค้าเดิม) */
export function applyDbRow(row: AppointmentRow, db: AppointmentDbRow): AppointmentRow {
  return {
    ...row,
    appointment_id: db.id,
    call_status: db.call_status,
    call_count: db.call_count,
    last_called_at: db.last_called_at,
    callback_date: db.callback_date,
    appt_date: db.appt_date,
    appt_time: db.appt_time,
    team_id: db.team_id,
    planner_id: db.planner_id,
    note: db.note,
    satisfaction_score: db.satisfaction_score,
    satisfaction_comment: db.satisfaction_comment,
    rating_skip_code: db.rating_skip_code ?? null,
    rating_skip_note: db.rating_skip_note ?? null,
    done_at: db.done_at,
    updated_at: db.updated_at,
  };
}

// ---------- ข้อความผิดพลาด ----------

const THAI_CHAR = /[฀-๿]/;

const FALLBACK_MESSAGE: Record<string, string> = {
  AP001: "สัญญานี้ไม่ถึงรอบบริการเดือนนี้ (หรือไม่พบ/ไม่มีสิทธิ์) — ใช้ปุ่ม \"+ งานพิเศษ\" แทน",
  AP002: "Planner ต้องเป็นบัญชีแอดมินหรือ PM ที่ใช้งานอยู่",
  AP003: "ทีมนี้ไม่ได้ใช้งานอยู่ — เลือกทีมอื่น",
  AP004: "แก้สัญญา ประเภทงาน หรือรอบเดือนของนัดไม่ได้",
  AP005: "งานนี้ทำบริการแล้ว — เปลี่ยนสถานะการโทรไม่ได้ (แก้ผลบริการที่หน้าลงข้อมูลทำบริการประจำเดือน)",
  AP007: "ไม่พบนัดนี้ (หรือไม่มีสิทธิ์)",
  AP008: "ยังไม่มีบริการเดือนก่อน — ให้คะแนนความพึงพอใจไม่ได้",
  AP009: "กรุณาใส่วันนัด",
  AP010: MSG_RATING_OR_SKIP,
  AP011: MSG_SKIP_NOTE,
  "23514": "ข้อมูลไม่ตรงกติกา: ตรวจวันที่นัด เวลา (ต้องลงตัว 30 นาที) คะแนน 1–5 และความยาวข้อความ",
  "23505": "มีรายการนี้อยู่แล้ว",
  "42501": "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้",
  "22023": "ข้อมูลที่ส่งไม่ถูกต้อง ลองรีเฟรชหน้าแล้วทำใหม่",
};

/** รหัสที่ฐานข้อมูลเขียนข้อความไทยมาให้แล้ว (แสดงตามนั้น) */
const DB_THAI_CODES = new Set(["AP001", "AP002", "AP003", "AP004", "AP005", "AP007", "AP008", "AP009", "AP010", "AP011"]);

/** แปลง error ของ Supabase เป็นข้อความไทยที่ผู้ใช้เข้าใจ */
export function appointmentErrorMessage(err: { code?: string | null; message?: string | null }): string {
  const code = err.code ?? "";
  const msg = (err.message ?? "").trim();
  if (DB_THAI_CODES.has(code) && THAI_CHAR.test(msg)) return msg;
  const fallback = FALLBACK_MESSAGE[code];
  if (fallback) return fallback;
  if (THAI_CHAR.test(msg)) return msg;
  return "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ";
}

// ---------- งานพิเศษ ----------

/** แถวที่จะ INSERT ลง `appointments` (ไม่ส่ง planner_id — trigger ตั้งเป็นผู้สร้างเองถ้าเป็น admin) */
export function buildSpecialInsert(args: {
  contractId: string;
  kind: Exclude<AppointmentKind, "routine">;
  month: string;
  note: string;
}): { contract_id: string; kind: string; service_month: string; note: string | null } {
  return {
    contract_id: args.contractId,
    kind: args.kind,
    service_month: `${args.month}-01`,
    note: emptyToNull(args.note),
  };
}
