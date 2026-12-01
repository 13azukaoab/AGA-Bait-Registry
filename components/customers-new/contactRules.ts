/**
 * ข้อมูลติดต่อของแถวเปิดงาน (ที่อยู่ / เบอร์โทร / ชื่อผู้ติดต่อ) — pure function เทสได้ ไม่แตะ DB
 * (DECISIONS 2.142 + 2.144 · mockup docs/mockup/customer-contact.html แบบ ค)
 *
 * Logic summary:
 *   * "ลูกค้าใหม่" = แถว New หรือ Renew ที่ไม่ผูกสัญญาเก่า (เลือก "สร้างลูกค้าใหม่")
 *       → ที่อยู่ + เบอร์โทรที่ถูกต้อง ≥ 1 เบอร์ **บังคับ** (ขาด = บันทึกไม่ได้ · ชื่อผู้ติดต่อไม่บังคับ)
 *   * Renew ที่ผูกลูกค้าเดิม = เติมช่องว่างเท่านั้น (fill blank): ที่อยู่/เบอร์ที่ลูกค้าเดิมมีอยู่แล้วแสดงอ่านอย่างเดียว
 *     ช่องที่ลูกค้าเดิมยังไม่มี (ที่อยู่ว่าง / ไม่มีเบอร์ / ไม่มีชื่อผู้ติดต่อ) จึงกรอกเพิ่มได้
 *       → ลูกค้าเดิมไม่มีที่อยู่/เบอร์ และผู้ใช้ไม่กรอก = **เตือนเฉยๆ** (บันทึกได้) `renewWarn`
 *       → ยังโหลดข้อมูลลูกค้าเดิมไม่ได้ (`existingContact` ว่าง) = ไม่บังคับ ไม่เตือน (DB ตัดสินและคืน missing_* ตอนบันทึก)
 *   * รูปแบบเบอร์/ความยาว/จำนวน/ซ้ำ ตรวจตาม DB (CC002/CC003) — ตรวจเฉพาะช่องที่แก้ได้ (ช่องอ่านอย่างเดียวไม่ตรวจ)
 *   * `buildContactParams` = พารามิเตอร์ของ save_job_opening (`p_address` / `p_contact_name` / `p_phones`)
 *       `p_phones` ส่งเสมอ (ว่าง = []) · ที่อยู่/ชื่อผู้ติดต่อส่งเฉพาะค่าที่ไม่ว่าง และไม่ส่งช่องที่ลูกค้าเดิมมีแล้ว (ที่อยู่ต่างจากเดิม = 22023) · โหมดแก้ไม่ส่งเลย
 */
import {
  dedupePhones,
  digitsOf,
  duplicatePhoneIndexes,
  isValidPhone,
  PHONE_LABEL_MAX,
  PHONE_MAX_COUNT,
  withoutBlankPhones,
  type PhoneEntry,
} from "@/lib/contact/phone";

import type { DraftRow, ExistingContact } from "./types";

export const ADDRESS_MAX = 300;
export const CONTACT_NAME_MAX = 80;

/** ข้อความเมื่อลูกค้าใหม่ขาดที่อยู่/เบอร์ (ตรงกับ CC005 ของ DB) */
export const NEW_CUSTOMER_CONTACT_ERROR = "ลูกค้าใหม่ต้องมีที่อยู่และเบอร์โทรอย่างน้อย 1 เบอร์";
export const RENEW_CONTACT_WARNING = "ลูกค้าเดิมยังไม่มีที่อยู่/เบอร์";
export const PHONE_FORMAT_ERROR = "เบอร์โทรไม่ถูกต้อง — ใช้ตัวเลข เว้นวรรค - + ( ) ได้ อย่างน้อย 8 ตัว";

/** แถวนี้เป็นลูกค้าใหม่ไหม (New หรือ Renew ที่ไม่ผูกสัญญาเก่า) */
export function isNewCustomerRow(d: Pick<DraftRow, "saleType" | "renewal" | "pickedCustomerId">): boolean {
  if (d.pickedCustomerId) return false; // เลือกลูกค้ารายเดิมจากกล่องชื่อซ้ำแล้ว
  return d.saleType === "new" || d.renewal === null;
}

/** ข้อมูลติดต่อของลูกค้าเดิมที่ผูกอยู่ (ต้องเป็นลูกค้าคนเดียวกับที่ผูก — กันค่าค้างหลังเปลี่ยนสัญญาเก่า) */
export function linkedExisting(
  d: Pick<DraftRow, "saleType" | "renewal" | "existingContact" | "pickedCustomerId">,
): ExistingContact | null {
  const ex = d.existingContact;
  if (!ex) return null;
  if (d.pickedCustomerId && ex.customerId === d.pickedCustomerId) return ex;
  if (d.saleType === "renew" && d.renewal && ex.customerId === d.renewal.customerId) return ex;
  return null;
}

/** ช่องไหนของแถวนี้ที่ผู้ใช้กรอกได้ (ช่องที่ลูกค้าเดิมมีแล้ว = อ่านอย่างเดียว) */
export interface ContactEditable {
  address: boolean;
  phones: boolean;
  contactName: boolean;
}

export function contactEditable(
  d: Pick<DraftRow, "saleType" | "renewal" | "existingContact" | "pickedCustomerId">,
): ContactEditable {
  const ex = linkedExisting(d);
  if (!ex) return { address: true, phones: true, contactName: true };
  return {
    address: ex.address.trim() === "",
    // ลูกค้าที่เลือกจากกล่องชื่อซ้ำ: เบอร์ใหม่เพิ่มได้เสมอ (ส่งเฉพาะที่ไม่ซ้ำเบอร์เดิม) · Renew ผูก: มีเบอร์แล้ว = อ่านอย่างเดียว
    phones: ex.phones.length === 0 || Boolean(d.pickedCustomerId),
    contactName: ex.contactName.trim() === "",
  };
}

export interface ContactCheck {
  /** ลูกค้าใหม่ที่ขาดอะไรบ้าง (ลูกค้าเดิม = false ทั้งคู่) */
  missing: { address: boolean; phone: boolean };
  /** ข้อความผิดรูปแบบ (เบอร์ผิด/ซ้ำ/เกิน 10, ป้ายยาวเกิน, ที่อยู่ยาวเกิน) — null = ไม่มี */
  formatError: string | null;
  /** Renew ลูกค้าเดิมที่ยังไม่มีที่อยู่/เบอร์ (และผู้ใช้ไม่ได้เติม) → เตือนอย่างเดียว */
  renewWarn: boolean;
}

export function checkContact(d: DraftRow): ContactCheck {
  const ex = linkedExisting(d);
  const editable = contactEditable(d);
  const address = d.address.trim();
  const phones = editable.phones ? withoutBlankPhones(d.phones) : [];
  const validPhones = phones.filter((p) => isValidPhone(p.phone));

  let formatError: string | null = null;
  if (editable.address && address.length > ADDRESS_MAX) formatError = `ที่อยู่ยาวเกิน ${ADDRESS_MAX} ตัวอักษร`;
  else if (editable.contactName && d.contactName.trim().length > CONTACT_NAME_MAX) {
    formatError = `ชื่อผู้ติดต่อยาวเกิน ${CONTACT_NAME_MAX} ตัวอักษร`;
  } else if (phones.length > PHONE_MAX_COUNT) formatError = `ใส่เบอร์ได้ไม่เกิน ${PHONE_MAX_COUNT} เบอร์`;
  else if (phones.some((p) => !isValidPhone(p.phone))) formatError = PHONE_FORMAT_ERROR;
  else if (phones.some((p) => p.label.trim().length > PHONE_LABEL_MAX)) {
    formatError = `ชื่อ/หน้าที่ของเบอร์ยาวเกิน ${PHONE_LABEL_MAX} ตัวอักษร`;
  } else if (duplicatePhoneIndexes(phones).length > 0) formatError = "มีเบอร์ซ้ำกัน (เทียบเฉพาะตัวเลข)";

  if (isNewCustomerRow(d)) {
    return {
      missing: { address: address === "", phone: validPhones.length === 0 },
      formatError,
      renewWarn: false,
    };
  }
  const renewWarn =
    ex !== null &&
    ((ex.address.trim() === "" && address === "") || (ex.phones.length === 0 && validPhones.length === 0));
  return { missing: { address: false, phone: false }, formatError, renewWarn };
}

/** ข้อความ "ขาด …" เฉพาะส่วนที่ขาด (ที่อยู่ · เบอร์โทร) — ว่าง = ไม่ขาด */
export function contactMissingParts(m: ContactCheck["missing"]): string[] {
  return [m.address ? "ที่อยู่" : "", m.phone ? "เบอร์โทร" : ""].filter(Boolean);
}

/** สรุปสั้นๆ ตอนแถวย่อยพับอยู่: ที่อยู่ (ตัดคำ) · N เบอร์ · ชื่อผู้ติดต่อ — ไม่มีอะไรเลย = "" */
export function contactSummary(d: DraftRow, addressMaxChars = 28): string {
  const ex = linkedExisting(d);
  const address = (ex && ex.address.trim() !== "" ? ex.address : d.address).trim();
  const phoneCount = ex && ex.phones.length > 0 ? ex.phones.length : withoutBlankPhones(d.phones).length;
  const contact = (ex && ex.contactName.trim() !== "" ? ex.contactName : d.contactName).trim();
  const parts: string[] = [];
  if (address) {
    parts.push(address.length > addressMaxChars ? `${address.slice(0, addressMaxChars).trimEnd()}…` : address);
  }
  if (phoneCount > 0) parts.push(`${phoneCount} เบอร์`);
  if (contact) parts.push(contact);
  return parts.join(" · ");
}

export interface ContactParams {
  p_address?: string;
  p_contact_name?: string;
  p_phones?: { phone: string; label?: string }[];
}

/**
 * พารามิเตอร์ข้อมูลติดต่อของ save_job_opening
 * - โหมดแก้ (`isEdit`) = ไม่ส่งเลย
 * - `p_phones` ส่งเสมอ (ว่าง = []) · `p_address`/`p_contact_name` ส่งเฉพาะค่าที่ไม่ว่าง · ไม่ส่งช่องที่ลูกค้าเดิมมีแล้ว (กัน 22023 / ไม่ทับค่าเดิม)
 * - เบอร์: ตัดแถวว่าง + ตัดซ้ำ + ตัดช่องว่างหัวท้าย · ป้ายว่างไม่ส่ง · ไม่เกิน 10
 */
export function buildContactParams(d: DraftRow, isEdit: boolean): ContactParams {
  if (isEdit) return {};
  const editable = contactEditable(d);
  const out: ContactParams = {};

  const address = d.address.trim();
  if (editable.address && address) out.p_address = address;

  const name = d.contactName.trim();
  if (editable.contactName && name) out.p_contact_name = name;

  const existingDigits = new Set((linkedExisting(d)?.phones ?? []).map((p) => digitsOf(p.phone)));
  // p_phones ส่งเสมอสำหรับงานใหม่ (ว่าง = []): DB ใช้ "มี p_phones" เป็นตัวเปิดด่านตรวจข้อมูลติดต่อ (HQ 1 ธ.ค.)
  const list: PhoneEntry[] = editable.phones
    ? dedupePhones(withoutBlankPhones(d.phones).filter((p) => isValidPhone(p.phone)))
        .filter((p) => !existingDigits.has(digitsOf(p.phone)))
        .slice(0, PHONE_MAX_COUNT)
        .map((p) => ({ phone: p.phone.trim(), label: p.label.trim() }))
    : [];
  out.p_phones = list.map((p) => (p.label ? { phone: p.phone, label: p.label } : { phone: p.phone }));
  return out;
}

/** อ่านผลของ RPC ที่ลูกค้ายังขาดข้อมูลหลังบันทึก (missing_address / missing_phone) */
export function describeMissingAfterSave(missingAddress: boolean, missingPhone: boolean): string {
  const parts = contactMissingParts({ address: missingAddress, phone: missingPhone });
  return parts.length > 0 ? `ลูกค้ายังไม่มี${parts.join("/")}` : "";
}

/** หมายเหตุ (ไม่บล็อก) เมื่อลูกค้าเดิมมีที่อยู่แล้ว แต่แถวมีที่อยู่ที่พิมพ์ไว้ต่างจากของเดิม → ที่พิมพ์ไม่ถูกใช้ */
export const ADDRESS_IGNORED_NOTE =
  "ลูกค้ารายนี้มีที่อยู่แล้ว (ไม่ได้ใช้ที่อยู่ที่พิมพ์) — แก้ได้ที่หน้ารายละเอียดลูกค้า";

const sameText = (a: string, b: string) => a.trim().replace(/\s+/g, " ") === b.trim().replace(/\s+/g, " ");

export function addressIgnoredNote(d: DraftRow): string | null {
  const ex = linkedExisting(d);
  const typed = d.address.trim();
  if (!ex || ex.address.trim() === "" || typed === "" || sameText(typed, ex.address)) return null;
  return ADDRESS_IGNORED_NOTE;
}

/**
 * ผู้ใช้เลือก "ใช้ลูกค้ารายนี้" จากกล่องชื่อซ้ำ (AG001): ผูกแถวกับลูกค้ารายนั้นแล้วใช้กฎเติมช่องว่าง (fill_blank) ฝั่งหน้าจอ
 * ก่อนส่งซ้ำ — ที่อยู่/ชื่อผู้ติดต่อที่ลูกค้ามีอยู่แล้วไม่ถูกส่ง (กัน 22023) · เบอร์ส่งเฉพาะที่ไม่ซ้ำ (ตามตัวเลข) กับของเดิม
 * (`p_phones` ส่งเสมอ ว่าง = []) · แถวถือเป็นลูกค้าเดิม: บังคับ → เตือนอย่างเดียว
 * `existing` = null (อ่านข้อมูลลูกค้าไม่ได้) → ไม่รู้ข้อมูลเดิม ส่งตามที่พิมพ์ (DB ตัดสิน)
 * คืนแถวใหม่ + หมายเหตุ (ถ้าที่อยู่ที่พิมพ์ถูกทิ้ง) · ไม่แก้แถวเดิม
 */
export function applyPickedCustomer(
  d: DraftRow,
  customerId: string,
  existing: ExistingContact | null,
): { draft: DraftRow; note: string | null } {
  const draft: DraftRow = { ...d, pickedCustomerId: customerId, existingContact: existing ?? undefined };
  return { draft, note: addressIgnoredNote(draft) };
}
