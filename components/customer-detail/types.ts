/**
 * ชนิดข้อมูลของหน้า "รายละเอียดลูกค้า" (/customers/[id]) — SPEC §8 หน้า 4
 *
 * ทุกชนิดเป็น camelCase ที่แปลงจากแถวฐานข้อมูลแล้ว (data.ts) · ไม่มีฟิลด์ที่ viewer เห็นได้ (viewer เข้าหน้านี้ไม่ได้ — PDPA)
 * ค่าวันที่เป็น 'YYYY-MM-DD' · เดือนเป็น 'YYYY-MM'
 */
import type { UserRole } from "@/lib/db/types";
import type { Tier } from "@/lib/rules";

/** สถานะสัญญา — `paused` = พักสัญญา (M29) · ⚠ ฟิลด์ `status` ของ ContractRow เป็นสถานะ "ที่ใช้ตัดสินบนหน้าจอ" (active ที่เลยวันสิ้นสุด = expired_pending_collection) ดู toContractRow */
export type ContractStatus = "active" | "paused" | "expired_pending_collection" | "closed" | "cancelled";
export type StationType = "IG" | "IC" | "AG";
/** `eliminated` เป็นค่าเก่าใน enum (ไม่ใช้แล้ว) — อ่านได้ ไม่ให้หน้าพัง */
export type StationStatus = "active" | "pending_removal" | "removed" | "lost" | "withdrawn" | "eliminated";
export type VisitType = "routine" | "problem" | "follow_up";

export interface CustomerInfo {
  id: string;
  name: string;
  address: string | null;
  /** ช่องเบอร์เดิม (customers.phone) — แสดงเป็นทางสำรองเมื่อ customer_phones ว่าง (รอ M19c) */
  legacyPhone: string | null;
  contactName: string | null;
  note: string | null;
  customerTypeLabel: string | null;
  branchId: string;
  branchName: string;
  zoneId: string;
  zoneName: string;
  /** แก้ข้อมูลติดต่อล่าสุด (ระบบประทับ) */
  contactUpdatedAt: string | null;
  contactUpdatedByName: string | null;
  contactCrossTeam: boolean;
}

export interface PhoneRow {
  id: string;
  phone: string;
  label: string | null;
  sortOrder: number;
}

/** การเปลี่ยนชื่อลูกค้า 1 ครั้ง (customer_name_history · v0.14.8) */
export interface NameChangeRow {
  id: string;
  oldName: string;
  newName: string;
  /** สัญญาที่ใช้แก้ชื่อ (null = แก้ทางอื่น) */
  contractId: string | null;
  /** เลขที่สัญญานั้น (หาจากสัญญาของลูกค้ารายนี้ · ไม่พบ = null) */
  contractNo: string | null;
  byName: string | null;
  /** ISO timestamp */
  at: string;
}

export interface ContractRow {
  id: string;
  no: string;
  /** เวลาสร้างสัญญา (contracts.created_at ISO) — ใช้หา "ชื่อตอนเปิดสัญญา" */
  createdAt?: string;
  /** ชื่อลูกค้าตอนเปิดสัญญา ถ้าต่างจากชื่อปัจจุบัน (null/ไม่มี = ใช้ชื่อปัจจุบันมาตลอด) */
  nameAtOpen?: string | null;
  startDate: string;
  /** end_date จากฐานข้อมูล (ว่างได้) */
  endDate: string | null;
  termMonths: number;
  valueTotal: number;
  saleType: "new" | "renew" | null;
  /** สถานะที่ใช้ตัดสินบนหน้าจอ: active ที่เลยวันสิ้นสุด (เวลาไทย) = expired_pending_collection (นิยามกลาง components/todo/contractEnd.ts) */
  status: ContractStatus;
  /** สถานะดิบจาก contracts.status (ถ้าไม่ส่ง = เท่ากับ status) */
  dbStatus?: ContractStatus;
  /** เหตุผลยกเลิก (M44): 'entry_error' | 'customer_cancelled' | 'other' · null = ไม่มี (สัญญายกเลิกก่อน M44 / ไม่ได้ยกเลิก) */
  cancelReasonCode?: string | null;
  cancelReason?: string | null;
  /** ผู้กดยกเลิก — ชื่อ (data.ts เติมหลังอ่านโปรไฟล์ · อ่านไม่ได้ = null) */
  cancelledByName?: string | null;
  closedAt: string | null;
  cancelledAt: string | null;
  renewedFromId: string | null;
  stationsInitializedAt: string | null;
  teamCodes: string[];
  /** ป้าย Tier ของสัญญา (เกณฑ์ของเดือนเริ่มสัญญา — lib/rules) */
  tier: Tier;
}

export interface StationRow {
  id: string;
  contractId: string;
  type: StationType;
  no: number | null;
  /**
   * รหัสที่แสดง · AG = เลขกล่อง (AG-04) · IG/IC = เลขจุดตามการ์ดงาน "จุด 4 (IG)" หรือ "IG ยังไม่ระบุจุด"
   * (ห้ามแสดงเลขต่อชนิด IG-17 — เป็นเลขภายใน · เจ้าของตัดสิน 9 ธ.ค. 2026)
   */
  code: string;
  /** เลขจุดตามการ์ดงาน (IG/IC · null = ไม่มีเลขจุด) */
  pointNo?: number | null;
  pointLabel: string | null;
  installedAt: string | null;
  status: StationStatus;
  removedAt: string | null;
  collectedAt: string | null;
  notCollectedOn: string | null;
  notCollectedReason: string | null;
  /** ย้ายมาจากสัญญาเลขที่นี้ (Renew · station_transfers) */
  movedFromContractNo: string | null;
}

export interface VisitRow {
  id: string;
  contractId: string;
  date: string;
  type: VisitType;
  teamCodes: string[];
  startTime: string | null;
  endTime: string | null;
  durationMin: number | null;
  internalInspection: boolean | null;
  signedByProxy: boolean | null;
  timberPcs: number | null;
  baitIgIcG: number | null;
  baitAgG: number | null;
  powderPoints: number | null;
  firstInstall: boolean | null;
  note: string | null;
  createdByName: string | null;
  makeupForMonth: string | null;
  /** M71: ใช้สิทธิ์บริการหลังหมดสัญญาแถวไหน (ว่าง/ไม่มี = ไม่ใช่) */
  postTermGrantId?: string | null;
  /** M72: ยืนยัน "IG / IC ปกติทั้งหมด" ของการเข้านั้น (ว่าง/ไม่มี = ไม่ทราบ — รายที่บันทึกก่อนมีช่องนี้) */
  igIcAllNormal?: boolean | null;
}

export interface CheckRow {
  visitId: string;
  stationId: string;
  followUpNo: number | null;
  caste: string | null;
  termiteGroup: "subterranean" | "garden" | null;
  baitAddedG: number | null;
  note: string | null;
  checked: boolean;
  /** ชนิดที่ผู้กรอกเลือกครั้งนั้น (station_checks.entered_type) · null/ไม่มี = ใช้ชนิดของสถานี */
  enteredType?: "IG" | "IC" | null;
}

export interface FileRow {
  id: string;
  contractId: string;
  kind: "contract_pdf" | "site_plan";
  version: number;
  isCurrent: boolean;
  storagePath: string;
  fileName: string;
  sizeBytes: number;
  reason: string | null;
  uploadedAt: string;
  uploadedByName: string | null;
}

/** ผลตัดสิน 1 เดือนที่ตก (missed_service_resolutions) */
export interface ResolutionRow {
  contractId: string;
  missedMonth: string;
  kind: "makeup" | "waived";
  reason: string | null;
  evidencePath: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
}

/** เปลี่ยนไม้รายเดือนต่อสัญญา (v_contract_monthly_timber) */
export interface TimberMonth {
  contractId: string;
  month: string;
  /** เลขจุดตามการ์ดงานที่เปลี่ยนไม้ในเดือนนั้น (view: ig_point_nos / ic_point_nos) */
  igNos: number[];
  icNos: number[];
  /** เปลี่ยนไม้ "ไม่ทราบจุด" เป็นชิ้น (view: unknown_ig_pcs / unknown_ic_pcs · ไม่มี = 0) */
  unknownIg?: number;
  unknownIc?: number;
}

export interface AuditEntry {
  id: string;
  tableName: string;
  action: "insert" | "update" | "delete";
  at: string;
  byName: string | null;
  contractId: string | null;
  monthKey: string | null;
  /** ชื่อช่องที่เปลี่ยน (ไม่เก็บค่า — กันข้อมูลส่วนบุคคลรั่ว) */
  changedFields: string[];
}

export interface CustomerDetailData {
  customer: CustomerInfo;
  phones: PhoneRow[];
  contracts: ContractRow[];
  stations: StationRow[];
  visits: VisitRow[];
  checks: CheckRow[];
  files: FileRow[];
  resolutions: ResolutionRow[];
  timber: TimberMonth[];
  /** null = role นี้อ่านไม่ได้ (ไม่ใช่ host) */
  audit: AuditEntry[] | null;
  /** ประวัติเปลี่ยนชื่อลูกค้า ใหม่→เก่า (host/admin/recorder · ว่าง = ไม่เคยเปลี่ยน/อ่านไม่ได้) */
  nameChanges?: NameChangeRow[];
  today: string;
  currentMonth: string;
  /** เพดานชดเชย (เดือน) จากฐานข้อมูล missed_makeup_deadline_months() */
  makeupDeadlineMonths: number;
  /** ทีมของผู้ใช้ที่ login (หัวหน้างาน) */
  myTeamCode: string | null;
  /** true = ข้อมูลบางส่วนถูกตัดตามเพดานแถว (ต้องแจ้งผู้ใช้) */
  truncated: boolean;
  /** เดือนที่ปิดแล้ว (ส่วนกลาง · month_closures) 'YYYY-MM' — แสดงป้าย "ปิดเดือนแล้ว" ไม่ล็อกข้อมูล */
  closedMonths: string[];
  role: UserRole;
}
