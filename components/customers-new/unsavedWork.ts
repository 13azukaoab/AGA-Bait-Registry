/**
 * สถานะ "มีข้อมูลที่ยังไม่บันทึก" ของหน้า /customers/new (M34 · ส่งให้แถบแจ้งเวอร์ชันใหม่ผ่าน useUnsavedWork)
 *
 * Logic summary:
 *   * แถวใหม่ (drafts) ที่ผู้ใช้เริ่มกรอกแล้ว (ต่างจากแถวเปล่า) = ค้าง · แถวเปล่าที่เพิ่งกด "เพิ่มแถว" ไม่นับ
 *   * แถวที่บันทึกแล้วแต่กำลังแก้ (edits) ที่ค่าต่างจากตอนเปิดแก้ = ค้าง · เปิดแก้แล้วไม่ได้เปลี่ยนอะไรไม่นับ
 *   * ข้อมูลติดต่อที่กรอก (ที่อยู่/เบอร์/ชื่อผู้ติดต่อ) นับเป็นค้าง · แถวเบอร์ว่าง/การกางแถวย่อยไม่นับ
 *   * ไม่นับ saveError (ข้อความผลบันทึก ไม่ใช่ข้อมูลที่ผู้ใช้กรอก) และ key ชั่วคราว
 * ไม่เปลี่ยน logic บันทึก/payload — อ่านอย่างเดียว
 */
import { withoutBlankPhones } from "@/lib/contact/phone";

import { createDraft } from "./draftRow";
import type { DraftRow } from "./types";

function comparable(row: DraftRow): string {
  // ข้อมูลติดต่อ: ที่อยู่/เบอร์/ชื่อผู้ติดต่อที่กรอกนับเป็นงานค้าง · การกางแถวย่อย/ข้อมูลลูกค้าเดิมที่โหลดมา/แถวเบอร์ว่าง ไม่นับ
  return JSON.stringify({
    ...row,
    key: "",
    saveError: undefined,
    invalidDates: undefined,
    contactOpen: undefined,
    existingContact: undefined,
    pickedCustomerId: undefined,
    phones: withoutBlankPhones(row.phones ?? []),
  });
}

/** แถวใหม่นี้มีข้อมูลที่ผู้ใช้กรอกไหม */
export function isDraftTouched(row: DraftRow): boolean {
  return comparable(row) !== comparable(createDraft());
}

/** แถวที่กำลังแก้ ต่างจากค่าตอนเริ่มแก้ไหม */
export function isEditChanged(edit: { draft: DraftRow; original: DraftRow }): boolean {
  return comparable(edit.draft) !== comparable(edit.original);
}

/** จำนวนแถวที่ค้าง (แถวใหม่ที่กรอก/แนบไฟล์แล้ว + แถวที่แก้แล้วยังไม่บันทึก) — ใช้ในข้อความเตือนก่อนออกจากหน้า */
export function countUnsavedCustomers(
  drafts: readonly DraftRow[],
  edits: Readonly<Record<string, { draft: DraftRow; original: DraftRow }>>,
): number {
  return drafts.filter(isDraftTouched).length + Object.values(edits).filter(isEditChanged).length;
}

export function hasUnsavedCustomers(
  drafts: readonly DraftRow[],
  edits: Readonly<Record<string, { draft: DraftRow; original: DraftRow }>>,
): boolean {
  return countUnsavedCustomers(drafts, edits) > 0;
}
