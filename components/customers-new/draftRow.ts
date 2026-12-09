/**
 * แถวที่กำลังกรอก: สร้างแถวเปล่า, ตรวจข้อมูล, สรุปสถานะ
 *
 * Logic summary:
 *   * ช่องจำเป็น (ขาด = บันทึกไม่ได้ · แถวแดง): เลขที่สัญญา (รูปแบบถูก ไม่ซ้ำ) · ชื่อลูกค้า ·
 *     สาขา (ต้องอยู่ใน master) · วันเริ่ม · มูลค่า (กรอกช่อง 1 ปี หรือ 3 ปี อย่างใดอย่างหนึ่ง) · ผู้ขาย
 *   * คำเตือน (ไม่บล็อก): วันสิ้นสุดไม่ตรงระยะสัญญา · ยังไม่แนบไฟล์
 *   * ระยะสัญญา (termMonths · M30) = มาจากช่องมูลค่าที่กรอก (ช่อง 1 ปี → 12, ช่อง 3 ปี → 36) ตาม mockup
 *     · สัญญา Custom (`customTermMonths` 1–35) เก็บมูลค่าในช่อง 1 ปี และใช้จำนวนเดือนนั้นแทน 12
 *   * ช่องที่ schema ยังไม่มี (เบิกด่วน/ลูกค้าเดิม/ตำแหน่งผู้ขาย/วันที่รับ Mail/วันที่-เวลาบริการ/หมายเหตุ)
 *     จะเพิ่มที่นี่เมื่อ migration เข้า main — ดู `PENDING_SCHEMA_FIELDS` ใน `columns.ts`
 */
import { isCustomTerm, isValidTermMonths } from "@/lib/rules";

import { resolveBranch, type BranchOption } from "./branchMatch";
import { checkContact, contactMissingParts, NEW_CUSTOMER_CONTACT_ERROR } from "./contactRules";
import { normalizeContractNo } from "./contractNo";
import { checkRenewDraft, DEFAULT_RENEW_POLICY } from "./renewRules";
import { autoEndDate, endDateWarning, isPlausibleDate, parseMoney } from "./rowCalc";
import type { DraftDateField, DraftRow, RenewPolicy } from "./types";

export type DraftField =
  | "contractNo"
  | "customerName"
  | "saleName"
  | "branch"
  | "startDate"
  | "endDate"
  | "mailDate"
  | "serviceDate"
  | "value"
  | "renewLink"
  | "renewReason"
  /** ลูกค้าใหม่ขาดที่อยู่/เบอร์ (ดู `DraftCheck.contactMissing` ว่าขาดอะไร) */
  | "contact"
  /** ข้อมูลติดต่อผิดรูปแบบ (เบอร์ผิด/ซ้ำ/เกิน 10 · ที่อยู่ยาวเกิน) */
  | "contactFormat";

/** ข้อความของช่องวันที่ที่พิมพ์ไม่ถูก (ใช้ทั้งเป็น error ของช่อง และในชิปสถานะแถว) */
export const INVALID_DATE_MESSAGE = "วันที่ไม่ถูกต้อง";

/** ยังไม่ใส่เลขที่สัญญา = "ขาด" · error อื่นของช่องนี้ (รูปแบบผิด/ซ้ำ) แสดงข้อความของมันเอง */
const CONTRACT_NO_MISSING_ERROR = "ใส่เลขที่สัญญา";

/** ช่องวันที่ใน DraftRow → คีย์ error ใน DraftCheck */
export const DATE_FIELD_ERROR_KEY: Record<DraftDateField, DraftField> = {
  startDate: "startDate",
  endDate: "endDate",
  mailReceivedDate: "mailDate",
  firstServiceDate: "serviceDate",
};

/** เปิด/ปิดธงช่องวันที่ผิดของแถว (คืนรายการใหม่ ไม่แก้ของเดิม · ไม่มีธงเหลือ = undefined) */
export function withInvalidDate(
  list: readonly DraftDateField[] | undefined,
  field: DraftDateField,
  invalid: boolean,
): DraftDateField[] | undefined {
  const rest = (list ?? []).filter((f) => f !== field);
  const next = invalid ? [...rest, field] : rest;
  return next.length > 0 ? next : undefined;
}

export interface DraftCheck {
  /** ช่องที่ผิด → ข้อความไทย (มีรายการ = บันทึกแถวนี้ไม่ได้) */
  errors: Partial<Record<DraftField, string>>;
  /** คำเตือนที่ไม่บล็อกการบันทึก */
  warnings: string[];
  /** ค่าที่แปลงแล้ว (เฉพาะส่วนที่ถูกต้อง) */
  branch: BranchOption | null;
  termMonths: number | null;
  valueTotal: number | null;
  /** วันสิ้นสุดที่ใช้บันทึกจริง (ว่าง = null) */
  endDate: string | null;
  /** ยังไม่นัดบริการ (ไม่มีวันที่บริการ) = "รอนัดบริการ" */
  pendingService: boolean;
  /** ลูกค้าใหม่ที่ขาดข้อมูลติดต่อ (ทั้งคู่ false = ไม่ขาด) — ใช้ขึ้นขอบแดงช่องที่ขาด + ชิป "ขาด ที่อยู่ · เบอร์โทร" */
  contactMissing: { address: boolean; phone: boolean };
  /** Renew ที่ลูกค้าเดิมยังไม่มีที่อยู่/เบอร์ (และผู้ใช้ไม่ได้เติม) — เตือนอย่างเดียว ไม่บล็อก */
  contactWarn: boolean;
}

/** เวลานัดบริการที่เลือกได้: 08:00–17:30 นาที 00/30 (ตาม mockup — time picker 24 ชม.) */
export const SERVICE_TIME_SLOTS: readonly string[] = Array.from({ length: 20 }, (_, i) => {
  const h = 8 + Math.floor(i / 2);
  return `${String(h).padStart(2, "0")}:${i % 2 === 0 ? "00" : "30"}`;
});

let counter = 0;
/** key ชั่วคราวของแถว (ไม่ใช่ id ในฐานข้อมูล) */
export function newRowKey(): string {
  counter += 1;
  return `draft-${Date.now().toString(36)}-${counter}`;
}

export function createDraft(): DraftRow {
  return {
    key: newRowKey(),
    contractNo: "",
    customerName: "",
    saleType: "new",
    sellerRole: "sale",
    saleName: "",
    isUrgent: false,
    renewal: null,
    renewUnlinkedReason: "",
    mailReceivedDate: "",
    firstServiceDate: "",
    firstServiceTime: "",
    note: "",
    branchText: "",
    customerTypeCode: "",
    teamIds: [],
    startDate: "",
    endDate: "",
    endTouched: false,
    value1y: "",
    value3y: "",
    customTermMonths: null,
    pendingPdf: null,
    saveError: null,
    address: "",
    contactName: "",
    phones: [],
  };
}

/**
 * ระยะสัญญา (เดือน) จากช่องมูลค่าที่กรอก: มีทั้งสองช่อง/ไม่มีเลย = null
 * ช่อง 1 ปี = 12 (หรือ `customTermMonths` ถ้าเป็น Custom) · ช่อง 3 ปี = 36
 */
export function termFromValues(value1y: string, value3y: string, customTermMonths: number | null = null): number | null {
  const has1 = value1y.trim() !== "";
  const has3 = value3y.trim() !== "";
  if (has1 === has3) return null;
  if (has3) return 36;
  return customTermMonths ?? 12;
}

/**
 * ปุ่มสลับระยะสัญญา (ช่องมูลค่าเป็นตัวกำหนดระยะ — ล้างช่องที่ถืออยู่เพื่อปลดล็อกอีกช่อง)
 *   * "short" = เปลี่ยนเป็น 1 ปี / Custom: ล้างช่อง 3 ปี
 *   * "long"  = เปลี่ยนเป็น 3 ปี: ล้างช่อง 1 ปี + เลิก Custom
 * มูลค่าที่ล้างไม่ถูกหารให้ — ผู้ใช้ใส่ใหม่ตามระยะใหม่
 */
export function termSwitchPatch(to: "short" | "long"): Partial<DraftRow> {
  return to === "short" ? { value3y: "", customTermMonths: null } : { value1y: "", customTermMonths: null };
}

/** วันสิ้นสุดที่ผู้ใช้ตั้งเอง (endTouched) จะไม่ถูกคำนวณใหม่ตามระยะใหม่ → ต้องบอกให้ตรวจ/แก้เอง */
export function termSwitchEndNotice(d: Pick<DraftRow, "endTouched" | "endDate">): string | null {
  return d.endTouched && d.endDate !== ""
    ? "วันสิ้นสุดนี้ตั้งเอง ระบบไม่คำนวณใหม่ตามระยะใหม่ — ตรวจ/แก้วันสิ้นสุดเอง"
    : null;
}

/** จำนวนเดือน Custom ที่ใช้ได้: จำนวนเต็ม 1–35 ที่ไม่ใช่ 12 (12/36 ใช้ช่อง 1 ปี/3 ปีตามปกติ) */
export function isValidCustomTerm(m: number): boolean {
  return isValidTermMonths(m) && isCustomTerm(m);
}

/**
 * แก้ช่องของแถว + คำนวณวันสิ้นสุดอัตโนมัติ (วันเริ่ม + ระยะ − 1 วัน) จนกว่าผู้ใช้แก้วันสิ้นสุดเอง
 * ใช้ทั้งแถวร่างและแถวที่กำลังแก้ · ล้างข้อความผิดพลาดของการบันทึกรอบก่อน
 */
export function applyDraftPatch(row: DraftRow, patch: Partial<DraftRow>): DraftRow {
  const next = { ...row, ...patch, saveError: null };
  if (!next.endTouched) {
    const term = termFromValues(next.value1y, next.value3y, next.customTermMonths);
    next.endDate = term && isValidTermMonths(term) ? (autoEndDate(next.startDate, term) ?? "") : "";
  }
  return next;
}

export function checkDraft(
  draft: DraftRow,
  branches: readonly BranchOption[],
  /** ข้อความ error ของเลขที่สัญญาจาก `checkContractNos` (ซ้ำ/รูปแบบ) ถ้ามี */
  contractNoError: string | undefined,
  /** M28: นโยบาย Renew ไม่ผูก + โหมดแก้ (ไม่ส่ง = เปิด/แถวใหม่ — โค้ดจริงของหน้าจอส่งเสมอ) */
  renewCtx: {
    policy?: RenewPolicy;
    isEdit?: boolean;
    /** ข้ามด่านข้อมูลติดต่อ (ใช้เฉพาะตัวนำเข้าไฟล์ Excel ที่ไม่มีที่อยู่/เบอร์) — หน้าเปิดงานไม่ส่ง */
    skipContact?: boolean;
  } = {},
): DraftCheck {
  const errors: Partial<Record<DraftField, string>> = {};
  const warnings: string[] = [];

  const no = normalizeContractNo(draft.contractNo);
  if (!no) errors.contractNo = CONTRACT_NO_MISSING_ERROR;
  else if (contractNoError) errors.contractNo = contractNoError;

  if (!draft.customerName.trim()) errors.customerName = "ใส่ชื่อลูกค้า";
  if (!draft.saleName.trim()) errors.saleName = "ใส่ชื่อผู้ขาย";

  const branch = resolveBranch(draft.branchText, branches);
  if (!draft.branchText.trim()) errors.branch = "เลือกสาขา";
  else if (!branch) errors.branch = "ไม่พบสาขานี้ในรายการ — เลือกจากที่ระบบเดาให้";

  if (!draft.startDate) errors.startDate = "ใส่วันเริ่มสัญญา";
  else if (!isPlausibleDate(draft.startDate)) errors.startDate = "วันเริ่มสัญญาไม่ถูกต้อง";

  const customBad = draft.customTermMonths !== null && !isValidCustomTerm(draft.customTermMonths);
  const termMonths = customBad ? null : termFromValues(draft.value1y, draft.value3y, draft.customTermMonths);
  const raw = termMonths === null ? "" : termMonths === 36 ? draft.value3y : draft.value1y;
  const valueTotal = termMonths ? parseMoney(raw) : null;
  if (customBad) {
    errors.value = "ระยะสัญญา Custom ต้องเป็นจำนวนเดือน 1–35 (ไม่ใช่ 12)";
  } else if (termMonths === null) {
    errors.value =
      draft.value1y.trim() !== "" && draft.value3y.trim() !== ""
        ? "กรอกมูลค่าได้ช่องเดียว (1 ปี หรือ 3 ปี)"
        : "ใส่มูลค่าสัญญา";
  } else if (valueTotal === null) {
    errors.value = "มูลค่าต้องเป็นตัวเลขมากกว่า 0";
  }

  let endDate: string | null = null;
  if (draft.endDate) {
    endDate = draft.endDate;
    if (termMonths) {
      const w = endDateWarning(draft.startDate, draft.endDate, termMonths);
      if (w) warnings.push(w);
    }
  }
  if (draft.endDate && !isPlausibleDate(draft.endDate)) {
    errors.endDate = "วันสิ้นสุดไม่ถูกต้อง";
  }
  if (draft.mailReceivedDate && !isPlausibleDate(draft.mailReceivedDate)) {
    errors.mailDate = "วันที่รับ Mail ไม่ถูกต้อง";
  }
  if (draft.firstServiceDate && !isPlausibleDate(draft.firstServiceDate)) {
    errors.serviceDate = "วันที่บริการไม่ถูกต้อง";
  } else if (draft.firstServiceTime && !draft.firstServiceDate) {
    // ตรงกับ constraint ของ DB: มีเวลาต้องมีวันที่
    errors.serviceDate = "เลือกวันที่บริการก่อนใส่เวลา";
  }
  // M28: กฎช่องว่าง 2 เดือน + Renew ไม่ผูก (เหตุผล/ช่วงเปิด) — บล็อกการบันทึก
  // ข้อความในช่องวันที่พิมพ์ไม่ถูก (ค่าในแถวยังเป็นค่าเดิม) — บล็อกการบันทึก ไม่ปล่อยให้เงียบๆ เซฟวันเก่า/ว่าง
  for (const f of draft.invalidDates ?? []) errors[DATE_FIELD_ERROR_KEY[f]] = INVALID_DATE_MESSAGE;
  Object.assign(errors, checkRenewDraft(draft, renewCtx.policy ?? DEFAULT_RENEW_POLICY, renewCtx.isEdit === true));
  if (!draft.pendingPdf) warnings.push("ยังไม่แนบไฟล์สัญญา + Site plan");

  // ข้อมูลติดต่อ (2.142/2.144): โหมดแก้ไม่ตรวจ (แก้ที่หน้ารายละเอียดลูกค้า)
  let contactMissing = { address: false, phone: false };
  let contactWarn = false;
  if (renewCtx.isEdit !== true && renewCtx.skipContact !== true) {
    const contact = checkContact(draft);
    contactMissing = contact.missing;
    contactWarn = contact.renewWarn;
    if (contact.missing.address || contact.missing.phone) errors.contact = NEW_CUSTOMER_CONTACT_ERROR;
    if (contact.formatError) errors.contactFormat = contact.formatError;
  }

  return {
    errors,
    warnings,
    branch,
    termMonths,
    valueTotal,
    endDate,
    pendingService: !draft.firstServiceDate,
    contactMissing,
    contactWarn,
  };
}

/** แถวนี้บันทึกได้ไหม (ไม่มี error) */
export function canSave(check: DraftCheck): boolean {
  return Object.keys(check.errors).length === 0;
}

/** ข้อความ "ขาด …" ของแถวที่ข้อมูลไม่ครบ (ไว้แสดงในช่องสถานะ) */
export function missingLabel(check: DraftCheck): string {
  const names: Record<DraftField, string> = {
    contractNo: "เลขที่สัญญา",
    customerName: "ชื่อลูกค้า",
    saleName: "ผู้ขาย",
    branch: "สาขา",
    startDate: "วันเริ่ม",
    endDate: "วันสิ้นสุด",
    mailDate: "วันที่รับ Mail",
    serviceDate: "วันที่บริการ",
    value: "มูลค่า",
    renewLink: "ผูกสัญญาเก่า/ช่วง Renew",
    renewReason: "เหตุผลที่ไม่ผูกสัญญาเก่า",
    contact: "ข้อมูลติดต่อ",
    contactFormat: "ข้อมูลติดต่อ",
  };
  const keys = Object.keys(check.errors) as DraftField[];
  // ช่องวันที่ที่พิมพ์ไม่ถูก แยกข้อความออกจาก "ขาด" (ไม่ได้ขาด แต่ผิด)
  const bad = keys.filter((f) => check.errors[f] === INVALID_DATE_MESSAGE);
  // ข้อมูลติดต่อ: "ขาด" เฉพาะส่วนที่ขาดจริง (ที่อยู่ · เบอร์โทร) · ผิดรูปแบบแสดงข้อความของมันเอง
  const wrongNo = keys.includes("contractNo") && check.errors.contractNo !== CONTRACT_NO_MISSING_ERROR;
  const missing = keys
    .filter((f) => !bad.includes(f) && f !== "contact" && f !== "contactFormat" && !(wrongNo && f === "contractNo"))
    .map((f) => names[f]);
  if (keys.includes("contact")) missing.push(...contactMissingParts(check.contactMissing));
  const parts: string[] = [];
  if (wrongNo) parts.push(check.errors.contractNo ?? "");
  if (missing.length) parts.push(`ขาด ${missing.join(" · ")}`);
  if (bad.length) parts.push(`${INVALID_DATE_MESSAGE} (${bad.map((f) => names[f]).join(" · ")})`);
  if (keys.includes("contactFormat")) parts.push(check.errors.contactFormat ?? "ข้อมูลติดต่อไม่ถูกต้อง");
  return parts.join(" · ");
}
