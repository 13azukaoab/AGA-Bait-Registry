/**
 * fileDialogHints — ข้อความ/สถานะปุ่มในกล่องไฟล์แนบ (pure — ทดสอบได้)
 *
 * Logic summary:
 *   * ไฟล์แรกของสัญญา = "PDF สัญญา + Site plan (ไฟล์เดียว)" · ไฟล์ถัดไปค่อยใช้ "อัปเดต Site plan" (DB บังคับ:
 *     เพิ่ม Site plan ได้เมื่อมี contract_pdf แล้ว) — กล่องเตือนเด่นเมื่อยังไม่มี PDF กันแนบ site plan ผิดช่อง
 *   * ปุ่มเลือกไฟล์ Site plan ปิดอยู่เมื่อ: ยังไม่มี PDF / ยังไม่กรอกเหตุผล / ล็อก / กำลังทำงาน
 *     → ข้อความบนปุ่มบอกเหตุผลที่ปิด (ไม่ใช่แค่จาง)
 */
export const NO_PDF_TITLE = "ต้องแนบ PDF สัญญาก่อน";
export const NO_PDF_EXPLAIN =
  "ไฟล์แรกที่แนบที่ช่อง “PDF สัญญา” = สัญญา + Site plan (รวมไฟล์เดียว) · ไฟล์ถัดไปที่ได้รับระหว่างติดตั้ง ค่อยแนบที่ช่อง “อัปเดต Site plan” ด้านล่าง";
export const REASON_LABEL = "เหตุผลที่แก้ Site plan (จำเป็น — ต้องกรอกก่อนจึงเลือกไฟล์ได้)";
export const REASON_PLACEHOLDER = "พิมพ์เหตุผลที่นี่ เช่น แก้ตอนติดตั้ง — เพิ่มจุด AG หน้าโถง";

export interface SitePlanGate {
  /** ปิดปุ่มเลือกไฟล์ Site plan */
  disabled: boolean;
  /** ข้อความบนปุ่ม */
  label: string;
}

export function sitePlanGate(input: { hasPdf: boolean; reason: string; locked: boolean; busy: boolean }): SitePlanGate {
  if (!input.hasPdf) return { disabled: true, label: "ต้องแนบ PDF สัญญาก่อน จึงจะเลือก Site plan ได้" };
  if (input.locked) return { disabled: true, label: "เลือกไฟล์ Site plan (PDF / PNG / JPG)" };
  if (input.reason.trim() === "") return { disabled: true, label: "กรอกเหตุผลก่อน จึงจะเลือกไฟล์ Site plan ได้" };
  return { disabled: input.busy, label: "เลือกไฟล์ Site plan (PDF / PNG / JPG)" };
}
