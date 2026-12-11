/**
 * ชนิดข้อมูลของหน้า "นัดหมาย" (/appointments) เฟส 1
 * อ้างอิงสัญญาข้อมูล `docs/2026-12-09_appointments-data-contract.md` (หมวด 2 เขียน)
 *
 * Logic summary: ชื่อฟิลด์ใน `AppointmentRow` ตรงกับคอลัมน์ที่ RPC `list_month_appointments` คืนทุกตัว (snake_case)
 * · `appointment_id = null` = ยังไม่เคยบันทึก (แสดงเป็น "รอนัด") · วันที่เป็น 'YYYY-MM-DD' · เวลาเป็น 'HH:MM:SS' จาก DB
 */

/** สถานะการโทร (call_status) — `done` ไม่ตั้งเองจากหน้านี้ (v0.15.1: "ทำแล้ว" มาจากผลบริการที่หัวหน้างานกรอก · service_done_on) */
export type CallStatus = "pending" | "unreachable" | "postponed" | "issue" | "scheduled" | "done";

/** ประเภทงาน: routine = ประจำเดือน · ที่เหลือเป็น "งานพิเศษ" */
export type AppointmentKind = "routine" | "new" | "renew" | "complain" | "follow_up";

export interface AppointmentRow {
  appointment_id: string | null;
  kind: AppointmentKind;
  is_due: boolean;
  service_month: string;
  contract_id: string;
  contract_no: string;
  contract_status: string;
  start_date: string;
  term_months: number;
  last_service_month: string | null;
  customer_id: string;
  customer_name: string;
  contact_name: string | null;
  customer_address: string | null;
  customer_phone: string | null;
  phones: string[] | null;
  branch_id: string;
  branch_name: string;
  zone_id: string;
  zone_name: string;
  zone_sort: number;
  contract_team_ids: string[] | null;
  call_status: CallStatus | null;
  call_count: number | null;
  last_called_at: string | null;
  callback_date: string | null;
  appt_date: string | null;
  appt_time: string | null;
  team_id: string | null;
  planner_id: string | null;
  note: string | null;
  satisfaction_score: number | null;
  satisfaction_comment: string | null;
  /** เหตุผลที่ไม่ให้คะแนน (v0.15.2 · M68) — ว่างได้ก่อนฐานข้อมูลอัปเดต */
  rating_skip_code?: RatingSkipCode | null;
  rating_skip_note?: string | null;
  /** เดือนที่คะแนน/ความเห็นประเมิน = เดือนก่อน service_month (วันที่ 1 · มีค่าเสมอ แม้ยังไม่บันทึก) */
  rated_service_month: string;
  /** false = สัญญาไม่มีบริการเดือนก่อน (เริ่มเดือนนี้ ไม่ใช่สัญญาต่ออายุ) → ปิดช่องคะแนน/ความเห็น */
  has_prior_service: boolean;
  done_at: string | null;
  updated_at: string | null;
  /**
   * วันที่ "ทำบริการแล้ว" จากผลที่หัวหน้างานกรอก (v0.15.1 · = visit_date แรกของสัญญาในเดือนบริการ) — มาจาก list_month_appointments
   * (หมวด 2 เพิ่มคอลัมน์ · ชื่อชั่วคราว `service_done_on` · ยังไม่มี = undefined/null = ยังไม่ทำ) · ไม่ต้องกดปุ่มอะไร
   */
  service_done_on?: string | null;
}

/** แถวตาราง `appointments` ที่ RPC บันทึกคืนมา (เฉพาะคอลัมน์ที่หน้านี้ใช้) */
export interface AppointmentDbRow {
  id: string;
  call_status: CallStatus;
  call_count: number;
  last_called_at: string | null;
  callback_date: string | null;
  appt_date: string | null;
  appt_time: string | null;
  team_id: string | null;
  planner_id: string | null;
  note: string | null;
  satisfaction_score: number | null;
  satisfaction_comment: string | null;
  rating_skip_code?: RatingSkipCode | null;
  rating_skip_note?: string | null;
  done_at: string | null;
  updated_at: string | null;
}

/** ทีมบริการส่วนกลางสำหรับเลือกในฟอร์มนัด / แสดงในปฏิทิน */
export interface TeamOption {
  id: string;
  code: string;
  isActive: boolean;
}

/** ฟอร์มเดียวของลิ้นชัก (ผลการโทร + ลงนัด + ความพึงพอใจ) — ค่าว่างเป็น "" / null */
export interface CallForm {
  status: CallStatus;
  callbackDate: string;
  note: string;
  apptDate: string;
  /** 'HH:MM' จากรายการ 30 นาที */
  apptTime: string;
  teamId: string;
  score: number | null;
  comment: string;
  /** กด "ไม่ประเมิน" (ไม่ให้คะแนน) */
  skipping: boolean;
  skipCode: RatingSkipCode | null;
  skipNote: string;
}

/** เหตุผลที่ไม่ให้คะแนน (ค่าตรงคอลัมน์ rating_skip_code) */
export type RatingSkipCode = "customer_declined" | "new_customer_no_prev_service" | "other";

/** อาร์กิวเมนต์ของ RPC `record_appointment_call` (ชื่อพารามิเตอร์ตรงฐานข้อมูล) */
export interface RecordCallArgs {
  p_id: string;
  p_call_status: CallStatus | null;
  p_callback_date: string | null;
  p_appt_date: string | null;
  p_appt_time: string | null;
  p_team_id: string | null;
  p_note: string | null;
  p_satisfaction_score: number | null;
  p_satisfaction_comment: string | null;
  p_rating_skip_code: RatingSkipCode | null;
  p_rating_skip_note: string | null;
}

/** ตัวกรองรายการโทรนัด */
export interface CallFilters {
  /** รหัส planner · "" = ทุกคน · "none" = ยังไม่มี Planner */
  planner: string;
  /** "" = ทุกสถานะ */
  status: CallStatus | "";
  /** เขต: zone_id หรือ "" */
  zoneId: string;
  /** สาขา: branch_id หรือ "" */
  branchId: string;
  mustCallToday: boolean;
  expiring: boolean;
  /** คำค้น (ชื่อ · เลขที่สัญญา · เบอร์) — ถ้ามีค่า จะข้ามตัวกรองเขต/สาขา */
  query: string;
}

/** แถวนัดของปฏิทิน (อ่านตรงจากตาราง appointments) */
export interface CalendarItem {
  id: string;
  appt_date: string;
  appt_time: string | null;
  team_id: string | null;
  call_status: CallStatus;
  /** วันที่ทำบริการแล้วจากผลที่หัวหน้างานกรอก (ปฏิทินดึงจาก visits ของเดือนบริการ) · null/ไม่มี = ยังไม่ทำ */
  service_done_on?: string | null;
  kind: AppointmentKind;
  contract_no: string;
  customer_name: string;
}

export interface DbError {
  code: string;
  message: string;
}
