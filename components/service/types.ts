/**
 * ชนิดข้อมูลของหน้า "ลงข้อมูลทำบริการประจำเดือน" (/service · SPEC v1.8 §8.1)
 *
 * Logic summary:
 *   * ฝั่งอ่าน (`data.ts`) แปลง snake_case ของฐานข้อมูลเป็น camelCase ที่เดียว
 *   * `FormState` = สิ่งที่ผู้ใช้กรอกบนจอ (ข้อความดิบ) · `buildPayload.ts` แปลงเป็นข้อมูลส่ง `save_service_visit`
 *   * เลขสถานีในฟอร์มเป็นข้อความ (พิมพ์เอง) — แปลงเป็น station id ตอนสร้าง payload จากสถานีที่โหลดมา
 */
import type { Tier } from "@/lib/rules";
import type { TeamKind } from "@/lib/service/teamKind";
import type { VisitSave } from "./savedEntries";

export type StationType = "IG" | "IC" | "AG";
export type VisitType = "routine" | "problem" | "follow_up";
export type TermiteGroup = "subterranean" | "garden";
export type StationStatus =
  | "active"
  | "eliminated"
  | "pending_removal"
  | "removed"
  | "lost"
  | "withdrawn";
export type WorkKind = "cap_replaced" | "lost" | "withdrawn" | "other" | "added";
export type ContractStatus = "active" | "expired_pending_collection" | "closed" | "cancelled";

/** สถานะที่ถือว่า "ยังใช้งาน" (ตรงกับ unique index `stations_in_use_no_key`) */
export const IN_USE_STATUSES: readonly StationStatus[] = ["active", "eliminated", "pending_removal"];
export function isInUse(status: StationStatus): boolean {
  return IN_USE_STATUSES.includes(status);
}

/** ทีมที่เลือกได้ในหน้านี้ = ประเภท service / install เท่านั้น (ฐานข้อมูลตรวจ SV006 — M22 อ่านจาก teams.kind) */
export interface TeamOption {
  id: string;
  code: string;
  kind: TeamKind;
  /** ทีมเปิดใช้งานอยู่ไหม (teams.is_active — M33) · ปิดแล้วเลือกให้การเข้าใหม่ไม่ได้ (TM004) · การเข้าเก่าที่มีทีมนี้ยังแสดงชื่อ */
  isActive: boolean;
}
export interface ZoneOption {
  id: string;
  name: string;
}
export interface BranchOption {
  id: string;
  name: string;
  zoneId: string;
}

/** รายการสัญญาฝั่งซ้าย */
export interface ContractListItem {
  contractId: string;
  contractNo: string;
  customerId: string;
  customerName: string;
  branchId: string;
  status: ContractStatus;
  tier: Tier;
  /** ระยะสัญญา (เดือน 1–36 · M30) — ป้าย Tier ใช้กลุ่มสี/ป้าย Custom จากค่านี้ */
  termMonths: number;
  /** สัญญา Renew ผูกกับสัญญาเก่า (ใช้เสนอย้ายสถานีตอนตั้งสถานีครั้งแรก) */
  renewedFromContractId: string | null;
  /** null = ยังไม่ระบุจำนวนสถานี */
  stationsInitialized: boolean;
  /** จำนวนกล่อง AG ที่ยังใช้งาน */
  agCount: number;
  /** จำนวนการเข้าแบบบริการประจำเดือน (routine) ในเดือนที่เลือก — "กรอกแล้ว" นับเฉพาะ routine (DECISIONS 2.23) */
  routineCountInMonth: number;
  /** ป้าย New/Renew เดือนนี้ (null = สัญญาไม่ได้เริ่มในเดือนที่เลือก) — DECISIONS 2.38 ค */
  monthTag: ContractMonthTag;
  /** การเข้าของเดือนที่เลือก (เวลาบันทึก + ผู้บันทึก) — ใช้เรียง/แสดงแท็บ "กรอกแล้ว" */
  saves?: VisitSave[];
}

/** สัญญาเริ่มในเดือนที่เลือก: new = สัญญาใหม่ · renew = สัญญา Renew (มี renewed_from_contract_id) */
export type ContractMonthTag = "new" | "renew" | null;

export interface StationRow {
  id: string;
  type: StationType;
  no: number | null;
  status: StationStatus;
  pointLabel: string;
  /** เหยื่อที่ใส่ตอนติดตั้ง (เฉพาะ AG ที่ติดใหม่ · ไม่ใช่ผลตรวจ) */
  installBaitG: number | null;
  /** วันติดตั้งของสถานี 'YYYY-MM-DD' (null = ไม่มีข้อมูล เช่น สถานีที่นำเข้า) */
  installedAt: string | null;
  /** วันเวลาที่ "เก็บ" สถานี IG แล้ว (ISO) · null/ไม่มี = ยังไม่เก็บ หรือ "ไม่เก็บ" (DECISIONS 2.50) — อ่านอย่างเดียว เขียนผ่าน RPC เท่านั้น */
  collectedAt?: string | null;
  /**
   * เลขจุดตามการ์ดงานระบบเหยื่อ = ตัวระบุสถานี IG/IC (stations.point_no · ระบบให้เลขเอง ไม่ซ้ำในสัญญา · AG = null)
   * `no` (station_no) ของ IG/IC เป็นเลขภายใน ห้ามแสดงให้ผู้ใช้เห็น (เจ้าของตัดสิน 9 ธ.ค. 2026)
   */
  pointNo?: number | null;
  /** กล่อง AG เดิม (ติดตั้งก่อนเข้าระบบ · M63 `stations.pre_existing`) — ไม่นับเป็นติดตั้งใหม่ (S) · ไม่มีวันติดตั้ง */
  preExisting?: boolean;
  /** การเข้าที่ลงกล่องเดิมนี้เข้าระบบ (`stations.registered_visit_id`) */
  registeredVisitId?: string | null;
}

export interface CheckRow {
  stationId: string;
  checked: boolean;
  termiteGroup: TermiteGroup | null;
  termiteCaste: string | null;
  baitAddedG: number | null;
  baitEatenPct: number | null;
  powderPoints: number | null;
  timberReplaced: boolean;
  followUpNo: number | null;
  /** ชนิดที่ผู้กรอกเลือกครั้งนั้น (station_checks.entered_type) · null/ไม่มี = ใช้ชนิดของสถานี */
  enteredType?: "IG" | "IC" | null;
}

export interface WorkRowDb {
  id: string;
  kind: WorkKind;
  stationType: StationType;
  stationNos: number[];
  detail: string;
  /** station_works.by_point — true = stationNos เป็นเลขจุด · false/ไม่มี = เลขต่อชนิดแบบเดิม (IG/IC) */
  byPoint?: boolean;
}

export interface VisitSummary {
  id: string;
  visitDate: string;
  visitType: VisitType;
  startTime: string;
  endTime: string;
  /** 'YYYY-MM' เดือนที่ตกบริการที่การเข้านี้ชดเชยให้ (null/ไม่มี = บริการประจำเดือนปกติ) — DECISIONS 2.96 */
  makeupForMonth?: string | null;
}

/** การเข้าที่โหลดมาแก้ (พร้อมทีม/ผลตรวจ/งานซ่อม) */
export interface LoadedVisit extends VisitSummary {
  /** visits.internal_inspection (null/ไม่มี = ไม่เคยระบุ) */
  internalInspection?: boolean | null;
  /** visits.internal_inspection_skip_reason (M62) — สาเหตุที่ไม่ได้เข้าตรวจภายใน (null/ไม่มี = ไม่มี) */
  internalInspectionSkipReason?: string | null;
  teamIds: string[];
  checks: CheckRow[];
  works: WorkRowDb[];
  /** กล่อง AG ที่การเข้านี้เป็นคนถอด (จากตาราง station_ag_removals) — เอาติ๊ก "ถอด" ออกได้ (DECISIONS 2.26) */
  removedStationIds: string[];
  /** เปลี่ยนไม้ "ไม่ทราบจุด" ที่บันทึกไว้ เป็นชิ้น (visits.timber_unknown_ig_pcs/ic_pcs · ไม่มี = 0) */
  timberUnknownIg?: number;
  timberUnknownIc?: number;
  /** พบปลวกนอกสถานีที่บันทึกไว้ (visit_offstation_findings) */
  offstationFindings?: OffstationDb[];
  /** visits.ig_ic_all_normal (M72) · true = ยืนยันปกติทั้งหมด · false/null/ไม่มี = ไม่ได้ยืนยัน (ไม่เดาค่า) */
  igIcAllNormal?: boolean | null;
}

/** แถว visit_offstation_findings ที่โหลดมา */
export interface OffstationDb {
  id: string;
  locationKind: "indoor" | "outdoor";
  locationSpot: "tree" | "fence_wood" | "wall_frame" | "other";
  locationNote: string | null;
  termiteGroup: TermiteGroup;
  powderPoints: number | null;
  agWorkId: string | null;
}

/** รอบก่อนของกล่อง AG: เลข F ล่าสุดที่ตรวจจริงก่อนวันที่เข้า (ไว้แสดง "F ถัดไป") */
export interface AgHistory {
  stationId: string;
  /** วันที่ + F ของผลตรวจที่ตรวจจริง (ไม่รวมการเข้าที่กำลังแก้) */
  checks: { visitDate: string; followUpNo: number }[];
}

export interface ContractDetail {
  contractId: string;
  stations: StationRow[];
  stationsTruncated: boolean;
  /** สถานีที่ใช้งานของสัญญาเก่า (เฉพาะสัญญา Renew ที่ยังไม่ตั้งสถานี) */
  oldStations: StationRow[];
  /** การเข้าทั้งหมดในเดือนที่เลือก (เรียงวันที่) */
  visitsInMonth: VisitSummary[];
  /** ทีมของการเข้าครั้งล่าสุดของสัญญา (ไว้เติมค่าเริ่มต้น) */
  lastTeamIds: string[];
  agHistory: AgHistory[];
}

// ------------------------------------------------------------------
// ฟอร์ม
// ------------------------------------------------------------------

export type BaitSelect = "" | "0" | "50" | "100" | "150" | "200" | "other";
export type EatenSelect = "" | "0" | "25" | "50" | "75" | "100";

/** พบปลวก (IG/IC) — 1 แถว = 1 จุด · `noText` = เลขจุดตามการ์ดงาน (ไม่ใช่เลขต่อชนิด) · `type` = ชนิดที่เลือกในแถว */
export interface FindingRow {
  key: string;
  type: "IG" | "IC";
  noText: string;
  group: TermiteGroup | "";
  baitSelect: BaitSelect;
  baitCustom: string;
  eaten: EatenSelect;
  powderText: string;
  /** จุดที่พบ (offstation.ts): ไม่มี/"station" = สถานี IG/IC (เดิม) · "indoor"/"outdoor" = นอกสถานี (ไม่มีเลขจุด/เหยื่อ) */
  locationKind?: "station" | "indoor" | "outdoor";
  /** นอกสถานี: ตำแหน่ง tree | fence_wood | wall_frame | other ("" = ยังไม่เลือก) */
  locationSpot?: "tree" | "fence_wood" | "wall_frame" | "other" | "";
  /** นอกสถานี: หมายเหตุสั้น ≤ 80 (ไม่บังคับ) */
  locationNote?: string;
  /** นอกสถานี + ปลวกใต้ดิน: id งานติดกล่อง AG ใหม่ (S) ที่ผูกไว้ (ปุ่ม "ติดตั้งกล่อง AG ที่จุดนี้") */
  agWorkId?: string | null;
  /** นอกสถานีที่โหลดจากฐานข้อมูล: id ของแถว visit_offstation_findings (ส่งกลับตอนแก้การเข้าเดิม) */
  dbId?: string;
}

/** เปลี่ยนไม้ล่อ — 1 แถวใส่ได้หลายเลขจุด ("3, 5, 8-12") */
export interface TimberRow {
  key: string;
  type: "IG" | "IC";
  noText: string;
}

/** งานซ่อมที่โหลดจากฐานข้อมูล (แก้การเข้าเดิม) */
export interface SavedWorkRef {
  kind: WorkKind;
  type: StationType;
  /** station_works.station_nos ที่บันทึกไว้ (by_point = เลขจุด · ไม่ใช่ = เลขต่อชนิดเดิม) */
  stationNos: number[];
  /** station_works.by_point */
  byPoint: boolean;
  /** ข้อความเลขที่แสดงตอนโหลด */
  noText: string;
  /**
   * true = ล็อกแถว (แก้ได้แค่รายละเอียด/ลบ) แล้วส่งกลับเหมือนเดิมเป๊ะ:
   *   - งาน IG/IC แบบเลขต่อชนิดเดิม (by_point = false) → ส่ง station_nos เดิม (RPC รับเฉพาะที่ไม่เปลี่ยน)
   *   (ฝังเพิ่ม IG/IC by_point ไม่ล็อกแล้วตั้งแต่ 0.13.8 — แก้จำนวน/ชนิดได้ ดู pointPayload.isUnchangedSavedAdded)
   */
  locked: boolean;
}

export interface WorkRow {
  /** uuid · แถวที่โหลดจากฐานข้อมูลใช้ id เดิม (ห้ามเปลี่ยน ไม่งั้นฐานข้อมูลย้อนผลแล้วทำใหม่) */
  id: string;
  kind: WorkKind;
  type: StationType;
  /** IG/IC = เลขจุดตามการ์ดงาน · AG = เลขกล่อง */
  noText: string;
  detail: string;
  /** มีเฉพาะแถวที่โหลดจากฐานข้อมูล */
  saved?: SavedWorkRef;
  /** เฉพาะกล่อง AG ใหม่ (S): เหยื่อที่ใส่ตอนติดตั้ง + ป้ายจุด (ยังไม่ส่งเข้า RPC — ดู featureFlags.ts) */
  baitSelect?: BaitSelect;
  baitCustom?: string;
  label?: string;
}

export type AgStatusChoice = "active" | "pending_removal" | "removed";
export type CasteChoice = "" | "none" | string;

export interface AgPointState {
  stationId: string;
  /**
   * กล่อง AG เดิม (ติดตั้งก่อนเข้าระบบ · v0.14.5): ใหม่ในฟอร์ม (id สร้างที่หน้าจอ ยังไม่มีในฐานข้อมูล) หรือที่การเข้านี้ลงไว้แล้ว (แก้การเข้าเดิม)
   * → ส่ง `pre_existing_ag` + ต้องมีผลตรวจรอบนี้เสมอ (ไม่ข้าม/ไม่ติ๊กไม่ได้ตรวจ) · ระบบนับ F1 · ไม่ใช่ติดกล่องใหม่ (S)
   */
  preExisting?: boolean;
  no: number | null;
  /** สถานะเดิมในฐานข้อมูล */
  statusDb: StationStatus;
  statusChoice: AgStatusChoice | "locked";
  label: string;
  labelDb: string;
  skip: boolean;
  baitSelect: BaitSelect;
  baitCustom: string;
  eaten: EatenSelect;
  caste: CasteChoice;
  /** F ที่เก็บไว้แล้วในฐานข้อมูล (แก้การเข้าเดิม) */
  savedFollowUpNo: number | null;
  /** true = กล่องนี้การเข้าที่กำลังแก้เป็นคนถอด (DB: removed) → เปลี่ยนกลับเป็น ติดตามผล/รอถอด ได้ (2.26) */
  removedHere: boolean;
  /** true = ถอดในการเข้านี้ และการเข้านี้ไม่มีแถวผลตรวจของกล่องนี้ (ถอดโดยไม่ตรวจ) — ถ้ายังเป็น "ถอดแล้ว" ไม่ต้องกรอก/ไม่ส่งผลตรวจ */
  removedNoCheck: boolean;
}

export interface SetupState {
  igCount: string;
  icCount: string;
  /** Renew: สถานีเก่าที่ "ไม่" ย้าย (ติ๊กออก) */
  excludedOldIds: string[];
  /** Renew: จำนวนสถานีใหม่ที่เพิ่ม (ระบบตั้งเลขต่อจากเลขสูงสุดที่ย้ายมา) */
  extraIg: string;
  extraIc: string;
}

export interface FormState {
  visitId: string;
  /** true = การเข้านี้มีในฐานข้อมูลแล้ว (แก้ไข) */
  isExisting: boolean;
  teamIds: string[];
  visitDate: string;
  timeIn: string;
  timeOut: string;
  visitType: VisitType;
  /**
   * ตรวจภายใน (DECISIONS 2.93 + M62 · v0.14.3) — เฉพาะ routine · บังคับเลือก: true = เข้าตรวจ · false = ไม่ได้เข้าตรวจ (ต้องมีสาเหตุ)
   * null/undefined = ยังไม่เลือก (การเข้าใหม่บันทึกไม่ได้) · ส่งออกผ่าน internalInspectionToSend
   */
  internalInspection?: boolean | null;
  /** สาเหตุที่ไม่ได้เข้าตรวจภายใน (≤ 200 · ใช้เมื่อ internalInspection = false) */
  internalInspectionReason?: string;
  /** ค่าตรวจภายในที่โหลดจากการเข้าเดิม (ไว้ตัดสินว่า "ผู้ใช้เปลี่ยนช่องนี้ไหม" — บังคับสาเหตุเฉพาะตอนเปลี่ยน · M62) */
  savedInspection?: { value: boolean | null; reason: string };
  normal: boolean;
  findings: FindingRow[];
  timbers: TimberRow[];
  works: WorkRow[];
  ag: AgPointState[];
  /** กล่อง AG ใหม่ (S) — บันทึกเฉพาะเลขกล่อง */
  skipAllAg: boolean;
  setup: SetupState;
  /**
   * เปลี่ยนไม้ "ไม่ทราบจุด" (ข้อความดิบ · หน่วยตาม TIMBER_UNKNOWN_UNIT ใน pointText.ts)
   * undefined = ฟอร์มนี้ไม่มีช่องนี้ (/bait) → ไม่ส่ง `timber_unknown`
   */
  timberUnknownIg?: string;
  timberUnknownIc?: string;
}

/** ข้อความ "ยังขาด" ของฟอร์ม + ช่องที่ต้องเลื่อนไปหา */
export interface MissingItem {
  message: string;
  /** id ของช่อง/หมวดใน DOM (data-field) */
  field: string;
}
