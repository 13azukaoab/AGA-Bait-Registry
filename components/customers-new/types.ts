/**
 * ชนิดข้อมูลของหน้า "เปิดงานเข้าทะเบียนบริการ" (/customers/new)
 *
 * ชื่อฟิลด์ในฐานข้อมูลเป็น snake_case — แปลงเป็น camelCase ที่ `data.ts` ที่เดียว
 */
import type { TierRule } from "@/lib/rules";
import type { TeamKind } from "@/lib/service/teamKind";

import type { PhoneEntry } from "@/lib/contact/phone";

import type { BranchOption } from "./branchMatch";
import type { ContractFileKind } from "./fileRules";

export type SaleType = "new" | "renew";

/** สถานะสัญญา (enum contract_status) — `closed` = สัญญาปิดแล้ว ไฟล์แนบถูกล็อก */
export type ContractStatus = "active" | "expired_pending_collection" | "closed" | "cancelled";

/** ตำแหน่งของผู้ขาย — ตัวบอกว่าเก็บชื่อลง `sale_name` (Sale) หรือ `am_name` (AM) */
export type SellerRole = "sale" | "am";

/** สัญญาเก่าที่ Renew ผูกไว้ (ลูกค้าเดิม) — สัญญาใหม่ใช้ customer_id เดียวกัน ไม่สร้างลูกค้าใหม่ */
export interface RenewalLink {
  contractId: string;
  contractNo: string;
  customerId: string;
  customerName: string;
  /** เจอจากคำค้นที่ตรง "ชื่อเดิม" (ชื่อปัจจุบันไม่ตรง) → แสดงป้าย "เดิมชื่อ …" ในกล่องเลือกสัญญาเก่า (v0.14.8) */
  formerName?: string;
  branchId: string;
  /**
   * วันที่ของสัญญาเก่า (M28) — ใช้ตรวจกฎช่องว่าง 2 เดือนฝั่งหน้าจอ · ไม่มี = ตรวจไม่ได้ (DB ตรวจซ้ำเสมอ: AG010)
   * แถวที่บันทึกแล้ว (โหมดแก้) สร้างลิงก์จาก `SavedContract.renewedFrom` ซึ่งไม่มีวันที่ จึงไม่ใส่
   */
  oldDates?: { startDate: string; endDate?: string; termMonths: number };
  /** ที่อยู่ลูกค้า (แสดงในรายการเลือกสัญญาเก่า) · null/ไม่มี = ไม่แสดง */
  address?: string | null;
  /** มูลค่ารวมของสัญญาเก่า (ใช้คำนวณ Tier + แสดงในรายการเลือก) · null/ไม่มี = ไม่แสดง */
  valueTotal?: number | null;
}

export interface TeamOption {
  id: string;
  code: string;
  /** ประเภททีมจาก teams.kind (M22) — ห้ามเดาจากรหัสทีม */
  kind: TeamKind;
  /** ทีมเปิดใช้งานอยู่ไหม (teams.is_active — M33) · ปิดแล้วเลือกให้งานใหม่ไม่ได้ (TM004) */
  isActive: boolean;
}

export interface CustomerTypeOption {
  code: string;
  label: string;
  groupLabel: string;
  /** M38: false = ปิดใช้ — ไม่โผล่ในตัวเลือก (ยกเว้นที่ลูกค้า/แถวนี้เลือกอยู่แล้ว) · DB ตอบ CT002 ถ้าเลือกให้ลูกค้าใหม่ */
  isActive: boolean;
  /** M38: คำอธิบาย (tooltip) · null = ไม่มี */
  hint: string | null;
}

/** ข้อมูลอ้างอิง (master) ที่ทุกแถวใช้ร่วมกัน — อ่านจากฐานข้อมูลฝั่ง server ครั้งเดียวต่อหน้า */
export interface MasterData {
  branches: BranchOption[];
  zones: { id: string; name: string }[];
  teams: TeamOption[];
  customerTypes: CustomerTypeOption[];
  /** เกณฑ์ Tier จากตาราง tier_rules (ห้าม hardcode) */
  tierRules: TierRule[];
  /** M28: นโยบาย Renew ที่ไม่ผูกสัญญาเก่า (อ่านจาก DB ตอนโหลดหน้า) */
  renewPolicy: RenewPolicy;
}

/**
 * M28 รอบ 2: Renew ที่ไม่ผูกสัญญาเก่าเปิดได้เฉพาะช่วงแรกหลังเปิดระบบ
 * `unlinkedOpen` มาจาก RPC `unlinked_renew_open()` (ตัดสินด้วยนาฬิกาของ DB) · อ่านไม่ได้ = false (DB ตัดสินซ้ำตอนบันทึก: AG013)
 * `unlinkedUntil` = วันแรกที่ "ไม่ได้แล้ว" ('YYYY-MM-DD') ใช้แสดงข้อความอย่างเดียว
 */
export interface RenewPolicy {
  unlinkedOpen: boolean;
  unlinkedUntil: string | null;
}

/** แถวไฟล์แนบ (ตาราง contract_files) */
export interface ContractFileRow {
  id: string;
  kind: ContractFileKind;
  version: number;
  isCurrent: boolean;
  storagePath: string;
  fileName: string;
  sizeBytes: number;
  wasCompressed: boolean;
  reason: string | null;
  uploadedAt: string;
}

/** สัญญาที่บันทึกในฐานข้อมูลแล้ว (แสดงในตาราง) */
export interface SavedContract {
  contractId: string;
  customerId: string;
  contractNo: string;
  customerName: string;
  customerTypeCode: string | null;
  branchId: string;
  saleType: SaleType;
  status: ContractStatus;
  /** ชื่อผู้ขาย (sale_name หรือ am_name ตามตำแหน่ง) */
  sellerName: string;
  sellerRole: SellerRole;
  /** `am_name` ที่หน้าจอไม่ได้แสดง (มีเฉพาะสัญญาที่มีทั้ง sale_name และ am_name) — ส่งกลับตอนแก้เพื่อไม่ให้หาย · "" = ไม่มี */
  keptAmName: string;
  isUrgent: boolean;
  /** contractNo = null เมื่ออ่านเลขที่สัญญาเก่าไม่ได้ (query ล้ม/ไม่มีสิทธิ์ดู) — แสดง "โหลดไม่ได้" */
  renewedFrom: { contractId: string; contractNo: string | null } | null;
  /** M28: เหตุผลของ Renew ที่ไม่ผูกสัญญาเก่า (null = ไม่ใช่กรณีนั้น หรือแถวเก่าที่ไม่มีเหตุผล) */
  renewUnlinkedReason: string | null;
  /** M28b: เวลาที่ host/admin ปิดรายการ "ไม่มีสัญญาเก่าในระบบ" (null/ไม่มี = ยังไม่ปิด) */
  unlinkedClosedAt?: string | null;
  /** M41 (DECISIONS 2.86): ชุดนำเข้า — มีค่า = สัญญาที่นำเข้า ไม่ขึ้นป้าย "ยังไม่ผูก" และเชื่อมสัญญาเก่าผ่านหน้านี้ไม่ได้ (null/ไม่มี = บันทึกในระบบ) */
  importBatch?: string | null;
  mailReceivedDate: string;
  /** วันที่นัดบริการครั้งแรก — ว่าง = "รอนัดบริการ" */
  firstServiceDate: string;
  /** 'HH:MM' หรือว่าง */
  firstServiceTime: string;
  note: string;
  startDate: string;
  endDate: string;
  /** ระยะสัญญา (เดือน 1–36 · M30) — 12 = 1 ปี · 36 = 3 ปี · อื่น = Custom */
  termMonths: number;
  valueTotal: number;
  teamIds: string[];
  /** เวลาสร้างสัญญา (`contracts.created_at`) — ใช้เรียง "ลำดับที่เปิดงาน" (openOrder.ts) */
  createdAt: string;
  /** เวลาแก้ล่าสุด (`contracts.updated_at` ตามที่ DB คืน) — ส่งกลับเป็น `p_expected_updated_at` ตอนแก้ (M12) */
  updatedAt: string;
  files: ContractFileRow[];
}

/** แถวที่กำลังกรอก (ยังไม่บันทึก) — ค่าช่องทั้งหมดเป็นข้อความตามที่ผู้ใช้พิมพ์ */
export interface DraftRow {
  key: string;
  contractNo: string;
  customerName: string;
  saleType: SaleType;
  sellerRole: SellerRole;
  saleName: string;
  /** โหมดแก้: `am_name` เดิมที่หน้าจอไม่ได้แสดง (ดู `SavedContract.keptAmName`) · แถวใหม่ไม่มี */
  keptAmName?: string;
  isUrgent: boolean;
  /** Renew: ลูกค้าเดิม/สัญญาเก่าที่เลือก (null = ยังไม่ผูก) */
  renewal: RenewalLink | null;
  /** M28: เหตุผลที่ Renew ไม่ผูกสัญญาเก่า (ใช้เฉพาะ Renew ที่ไม่ผูก · ว่างได้เมื่อเป็น New/ผูกแล้ว) */
  renewUnlinkedReason: string;
  mailReceivedDate: string;
  firstServiceDate: string;
  firstServiceTime: string;
  note: string;
  branchText: string;
  customerTypeCode: string;
  teamIds: string[];
  startDate: string;
  endDate: string;
  /** ผู้ใช้แก้วันสิ้นสุดเองแล้ว — เลิกเติมอัตโนมัติ */
  endTouched: boolean;
  value1y: string;
  value3y: string;
  /**
   * M30: จำนวนเดือนของสัญญา Custom (1–35 ที่ไม่ใช่ 12) · null = ระยะตามช่องมูลค่า (ช่อง 1 ปี = 12 · ช่อง 3 ปี = 36)
   * Custom เก็บมูลค่าไว้ในช่อง "1 ปี" (กลุ่มสีเดียวกัน) · แถวที่แก้จากสัญญา Custom ต้องคงค่านี้ไว้ ไม่งั้นระยะถูกเปลี่ยนเป็น 12 เงียบๆ
   */
  customTermMonths: number | null;
  /** ไฟล์ PDF สัญญาที่เลือกไว้ รออัปโหลดหลังบันทึกแถว */
  pendingPdf: PendingFile | null;
  /** ผลบันทึกรอบล่าสุดของแถวนี้ (error ภาษาไทย) */
  saveError: string | null;
  /**
   * ข้อมูลติดต่อ (2.142/2.144) — ใช้เฉพาะแถวใหม่ (แถวแก้ไม่ส่ง · แก้ที่หน้ารายละเอียดลูกค้า)
   * ลูกค้าใหม่: ที่อยู่ + เบอร์ ≥ 1 บังคับ · ลูกค้าเดิม (Renew ผูก): เติมได้เฉพาะช่องที่ลูกค้าเดิมยังว่าง
   */
  address: string;
  contactName: string;
  phones: PhoneEntry[];
  /** แถวย่อย "ข้อมูลติดต่อ" กางอยู่ไหม (สถานะหน้าจอ ไม่นับเป็นข้อมูลที่กรอก) */
  contactOpen?: boolean;
  /** ลูกค้ารายเดิมที่ผู้ใช้เลือกจากกล่องชื่อซ้ำ (AG001 "ใช้ลูกค้ารายนี้") — ถือเป็นลูกค้าเดิม (เติมช่องว่างอย่างเดียว) · ล้างเมื่อแก้ชื่อ/สาขา */
  pickedCustomerId?: string;
  /** ข้อมูลติดต่อของลูกค้าเดิมที่ Renew ผูกไว้ (undefined = ยังไม่โหลด/โหลดไม่ได้) — ตรวจ `customerId` ตรงกับ `renewal` ก่อนใช้ */
  existingContact?: ExistingContact;
  /**
   * ช่องวันที่ที่ข้อความในช่อง "ไม่ว่างแต่ใช้ไม่ได้" (พิมพ์ผิด/ไม่ครบ/นอกช่วง) — บล็อกการบันทึกแถว (checkDraft)
   * ค่าวันที่จริงในแถวยังเป็นค่าล่าสุดที่ถูกต้อง (ไม่ถูกทับด้วย "") · ไม่มี/ว่าง = ไม่มีช่องผิด
   */
  invalidDates?: DraftDateField[];
}

/** ข้อมูลติดต่อของลูกค้าที่มีอยู่แล้ว (อ่านจาก customers + customer_phones ตอนผูก Renew) */
export interface ExistingContact {
  customerId: string;
  /** ที่อยู่ที่บันทึกไว้ ('' = ยังไม่มี) */
  address: string;
  contactName: string;
  phones: PhoneEntry[];
}

/** ช่องวันที่ในตารางที่ผูกกับ DateInput (ชื่อตรงกับคีย์ใน DraftRow) */
export type DraftDateField = "startDate" | "endDate" | "mailReceivedDate" | "firstServiceDate";

/** ไฟล์ที่ตรวจ/บีบแล้ว พร้อมอัปโหลด */
export interface PendingFile {
  file: File;
  wasCompressed: boolean;
  /**
   * ไฟล์ต้นทางที่ผู้ใช้เลือก (ตามลำดับ) + จำนวนหน้า — มีเมื่อ `file` เป็น PDF ที่รวมจากหลายไฟล์/รูป
   * เก็บไว้ให้เปิดกล่องไฟล์แนบอีกครั้งแล้วยังเห็นรายการเดิม จัดลำดับ/ลบต่อได้ (อัปโหลดใช้แค่ `file`)
   */
  parts?: ReadonlyArray<{ file: File; pages: number }>;
}

export interface ContractFilterState {
  zoneId: string;
  branchId: string;
  status: "" | "ok" | "miss" | "nofile" | "warn";
  search: string;
}
