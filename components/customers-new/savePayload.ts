/**
 * ตัวแปลงแถวร่าง → พารามิเตอร์ของ RPC `public.save_job_opening` (pure function — เทสได้)
 * ชื่อพารามิเตอร์ตรงกับ migration 20261112110000_job_opening_save_rpc.sql
 *
 * Logic summary:
 *   * `contractId` ว่าง = เปิดงานใหม่ · มีค่า = แก้สัญญาเดิม (RPC แก้ได้เฉพาะสัญญา + ทีม · ไม่แก้ชื่อลูกค้า
 *     และเปลี่ยนสาขาไม่ได้ → AG006)
 *   * โหมดแก้ (`contractId`): ไม่ส่ง `p_customer_id` เองจาก Renew — ลูกค้าคงเดิมตามสัญญา
 *   * โหมดแก้: `p_renewed_from_contract_id` = ค่าเดิมที่บันทึกไว้ (`options.renewedFromContractId`) — DB ล็อกช่องนี้ (AG009)
 *   * ลูกค้า (เปิดงานใหม่): Renew ที่ผูกสัญญาเก่า → `p_customer_id` = ลูกค้าของสัญญานั้น + `p_renewed_from_contract_id`
 *     · ผู้ใช้เลือก "ใช้รายเดิม" จากกล่อง AG001 → `p_customer_id` ที่เลือก (ชนะ Renew)
 *     · ผู้ใช้เลือก "คนละราย" → `p_confirm_new_customer: true`
 *   * M28: Renew ที่ไม่ผูกสัญญาเก่า → `p_renew_unlinked_reason` (ต้องมีเหตุผล — หน้าจอบล็อกก่อน · DB บังคับ AG012)
 *     โหมดแก้ส่งเหตุผลเดิมกลับเสมอ (RPC เขียนทับด้วยค่าที่ส่ง) · New/ผูกแล้วไม่ส่ง
 *   * ตำแหน่งผู้ขาย: Sale → `p_sale_name` · AM → `p_am_name` (ไม่มีคอลัมน์ตำแหน่ง)
 *   * วันที่/เวลาที่ว่างส่งเป็น null · เวลาบริการส่งเฉพาะเมื่อมีวันที่บริการ (constraint ของ DB)
 *   * โหมดแก้ส่ง `p_expected_updated_at` เสมอ (M12 กันเขียนทับ) · RPC คืน `updated_at` ใหม่ให้เก็บไว้ใช้ครั้งต่อไป
 *   * ข้อมูลติดต่อ (2.142/2.144 · migration 20261115430000): `p_address` / `p_contact_name` / `p_phones` ส่งเฉพาะค่าที่ไม่ว่าง
 *     ลูกค้าเดิมที่ Renew ผูก = ไม่ส่งช่องที่ลูกค้ามีอยู่แล้ว (ที่อยู่ต่างจากเดิม = 22023) · โหมดแก้ไม่ส่งเลย — ดู `buildContactParams`
 *   * ไม่ส่งสถานี (stations) — สร้างตอนติดตั้งจริง (DECISIONS 3.7)
 */
import { buildContactParams, type ContactParams } from "./contactRules";
import { normalizeContractNo } from "./contractNo";
import type { DraftRow } from "./types";

/** ค่าจากการตรวจแถว (`DraftCheck`) ที่ผ่านแล้ว — ไม่เป็น null */
export interface ValidDraftValues {
  branchId: string;
  termMonths: number;
  valueTotal: number;
  endDate: string | null;
}

export interface SaveOptions {
  /** ชื่อลูกค้าที่ส่งเข้า RPC แทนชื่อในแถว (Renew ที่แก้ชื่อ: ส่งชื่อเดิมก่อน แล้วแก้ชื่อด้วย rename_customer_for_renewal) */
  customerName?: string;
  /** แก้สัญญาที่บันทึกแล้ว (ว่าง/null = เปิดงานใหม่) */
  contractId?: string | null;
  /** ใช้ลูกค้ารายเดิมที่ผู้ใช้เลือกจากกล่อง AG001 */
  customerId?: string | null;
  /** ผู้ใช้ยืนยันว่า "เป็นคนละราย" (ข้ามการเตือนชื่อซ้ำ) */
  confirmNewCustomer?: boolean;
  /**
   * โหมดแก้: เวลาแก้ล่าสุด (`contracts.updated_at`) ที่หน้าจอเห็นตอนโหลดแถว — **ต้องส่ง** (M12 · DECISIONS 3.12)
   * ไม่ส่ง = DB ตอบ 22004 · ไม่ตรงกับในฐาน = AG008 (มีคนแก้ไปก่อน) · ส่งต่อเป็นสตริง ISO ตามที่ DB คืน ไม่แปลงผ่าน Date
   * (Date ตัดไมโครวินาทีทิ้ง — DB เทียบที่ระดับมิลลิวินาทีเองแล้ว)
   */
  expectedUpdatedAt?: string | null;
  /**
   * โหมดแก้: สัญญาเก่าที่สัญญานี้ "ต่อมาจาก" ตามที่บันทึกไว้ในฐานข้อมูล (null = ไม่ได้ผูก) — M23 / AG009
   * DB ล็อกช่องนี้หลังสร้างสัญญา: ส่งค่าที่ต่างจากเดิม (รวมถึงล้างเป็น NULL) = AG009 จึงต้องส่งค่าเดิมกลับเสมอ
   * ไม่ส่ง (undefined) = ใช้ค่าจากแถวร่าง ซึ่งหน้าจอล็อกไว้ให้เท่าค่าเดิมอยู่แล้ว
   */
  renewedFromContractId?: string | null;
}

export interface SaveJobOpeningParams extends ContactParams {
  p_branch_id: string;
  p_customer_name: string;
  p_customer_type: string;
  p_contract_no: string;
  p_start_date: string;
  p_end_date: string | null;
  /** M30: ระยะสัญญา (เดือน 1–36) — ส่งอย่างเดียว ไม่ส่ง p_term_years (ฝั่ง DB สะท้อนเอง · ส่งทั้งคู่ไม่ตรง = AG016) */
  p_term_months: number;
  p_value_total: number;
  p_sale_type: "new" | "renew";
  p_team_ids: string[];
  p_sale_name: string | null;
  p_am_name: string | null;
  p_is_urgent: boolean;
  p_renewed_from_contract_id: string | null;
  p_mail_received_date: string | null;
  p_first_service_date: string | null;
  p_first_service_time: string | null;
  p_note: string | null;
  p_confirm_new_customer: boolean;
  /** M28: เหตุผลของ Renew ที่ไม่ผูกสัญญาเก่า — ส่งเฉพาะกรณีนั้นและเมื่อมีข้อความ (อย่างอื่นไม่ส่ง = DB เก็บ NULL เอง) */
  p_renew_unlinked_reason?: string;
  p_contract_id?: string;
  p_customer_id?: string;
  /** เฉพาะโหมดแก้ (ดู `SaveOptions.expectedUpdatedAt`) */
  p_expected_updated_at?: string;
}

/**
 * `am_name` ที่ต้องเก็บไว้ตอนแก้: หน้าจอมีช่องผู้ขายช่องเดียว (แสดง sale_name ก่อน)
 * ถ้าสัญญามีทั้งสองคอลัมน์ am_name จะไม่ถูกแสดง จึงต้องส่งกลับไม่ให้ RPC ลบทิ้ง
 */
export function keptAmNameOf(saleName: string | null, amName: string | null): string {
  return saleName?.trim() && amName?.trim() ? amName : "";
}

export function buildSaveParams(
  draft: DraftRow,
  values: ValidDraftValues,
  options: SaveOptions = {},
): SaveJobOpeningParams {
  const renewal = draft.saleType === "renew" ? draft.renewal : null;
  const sellerName = draft.saleName.trim();
  // โหมดแก้เท่านั้น: ตำแหน่งยังเป็น Sale → คง am_name เดิมไว้ · สลับเป็น AM = ผู้ใช้ย้ายชื่อในช่องไป am เอง
  const keptAmName = options.contractId ? (draft.keptAmName?.trim() ?? "") : "";
  const hasServiceDate = draft.firstServiceDate !== "";

  const params: SaveJobOpeningParams = {
    p_branch_id: values.branchId,
    p_customer_name: (options.customerName ?? draft.customerName).trim(),
    p_customer_type: draft.customerTypeCode,
    p_contract_no: normalizeContractNo(draft.contractNo),
    p_start_date: draft.startDate,
    p_end_date: values.endDate,
    p_term_months: values.termMonths,
    p_value_total: values.valueTotal,
    p_sale_type: draft.saleType,
    p_team_ids: draft.teamIds,
    p_sale_name: draft.sellerRole === "sale" && sellerName ? sellerName : null,
    p_am_name: draft.sellerRole === "am" ? sellerName || null : keptAmName || null,
    p_is_urgent: draft.isUrgent,
    // โหมดแก้ (M23/AG009): ใช้ค่าเดิมจากฐานข้อมูลเสมอ ไม่ว่าแถวร่างจะถูกสลับ New/ล้างลิงก์ไปแล้วหรือไม่
    p_renewed_from_contract_id:
      options.contractId && options.renewedFromContractId !== undefined
        ? options.renewedFromContractId
        : renewal
          ? renewal.contractId
          : null,
    p_mail_received_date: draft.mailReceivedDate || null,
    p_first_service_date: hasServiceDate ? draft.firstServiceDate : null,
    p_first_service_time: hasServiceDate && draft.firstServiceTime ? draft.firstServiceTime : null,
    p_note: draft.note.trim() || null,
    p_confirm_new_customer: options.confirmNewCustomer === true,
  };

  // โหมดแก้: ลูกค้าคงเดิม (RPC ใช้ลูกค้าของสัญญาเอง) — ห้ามส่ง customer_id จาก Renew มิฉะนั้นการเลือก
  // สัญญาเก่าของคนอื่นจะย้ายสัญญาไปลูกค้าอื่นเงียบๆ · ถ้าคนละลูกค้า trigger M9 จะปฏิเสธ (P0001)
  // M28: Renew ที่ไม่ผูกสัญญาเก่า (ดูจากค่าที่จะส่งจริง — โหมดแก้ใช้ลิงก์เดิมจาก DB) ส่งเหตุผลไปด้วย
  //   โหมดแก้ต้องส่งเหตุผลเดิมกลับเสมอ: RPC เขียนทับด้วยค่าที่ส่ง · ว่าง + ของเดิมมีค่า = AG012
  const unlinkedReason = draft.renewUnlinkedReason.trim();
  if (draft.saleType === "renew" && params.p_renewed_from_contract_id === null && unlinkedReason) {
    params.p_renew_unlinked_reason = unlinkedReason;
  }

  Object.assign(params, buildContactParams(draft, Boolean(options.contractId)));

  const customerId = options.contractId
    ? (options.customerId ?? null)
    : (options.customerId ?? renewal?.customerId ?? null);
  if (customerId) params.p_customer_id = customerId;
  if (options.contractId) {
    params.p_contract_id = options.contractId;
    if (options.expectedUpdatedAt) params.p_expected_updated_at = options.expectedUpdatedAt;
  }
  return params;
}

/** แถวที่ RPC คืน (RETURNS TABLE → PostgREST ส่งเป็นอาร์เรย์ 1 แถว) */
export interface SaveJobOpeningRow {
  contractId: string;
  customerId: string;
  reusedCustomer: boolean;
  /** ประเภทของลูกค้าเดิมเมื่อใช้รายเดิม (null = ไม่ได้ใช้รายเดิม/รายเดิมยังไม่ระบุ) */
  existingCustomerType: string | null;
  /** เวลาแก้ล่าสุดใหม่ของสัญญา (M12) — ใช้เป็น expected ของการแก้ครั้งต่อไป · null = RPC ไม่ได้คืนมา */
  updatedAt: string | null;
  /** ลูกค้ายังไม่มีที่อยู่/เบอร์หลังบันทึก (RPC คืน missing_address / missing_phone · ไม่คืน = false) */
  missingAddress: boolean;
  missingPhone: boolean;
}

/** อ่านผลของ RPC · รูปแบบไม่ตรง = null (ผู้เรียกต้องถือว่าบันทึกไม่สำเร็จ ห้ามเดา) */
export function parseSaveRow(data: unknown): SaveJobOpeningRow | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  if (typeof r.contract_id !== "string" || typeof r.customer_id !== "string") return null;
  return {
    contractId: r.contract_id,
    customerId: r.customer_id,
    reusedCustomer: r.reused_customer === true,
    existingCustomerType:
      typeof r.existing_customer_type === "string" && r.existing_customer_type !== ""
        ? r.existing_customer_type
        : null,
    updatedAt: typeof r.updated_at === "string" && r.updated_at !== "" ? r.updated_at : null,
    missingAddress: r.missing_address === true,
    missingPhone: r.missing_phone === true,
  };
}
