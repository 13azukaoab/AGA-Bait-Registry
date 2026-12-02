/**
 * fileDialogView — ตัดสินข้อความ/สถานะของกล่องไฟล์แนบ (pure function · ไม่มี UI)
 *
 * Logic summary:
 *   * FOOTER_VARIANT เลือกรูปแบบปุ่มท้ายกล่อง 3 แบบตาม mockup docs/mockup/file-dialog-footer.html
 *       "a" = แถบล่าง + ปุ่ม "เสร็จ" + สถานะข้างปุ่ม
 *       "b" = ปุ่มเดียว เปลี่ยนข้อความตามสถานะ
 *       "c" = แบนเนอร์ผลลัพธ์ด้านบน + ปุ่ม "เสร็จ" (แนะนำ · ใช้อยู่)
 *     เปลี่ยนแบบ = แก้ค่าคงที่ตัวเดียว (หรือส่ง prop `footerVariant` ให้ FileDialog)
 *   * ปุ่มท้ายกล่อง: ระหว่างอัปโหลดกดไม่ได้ · ผิดพลาด + มีของให้ลองใหม่ = "ลองใหม่" ·
 *     draft + มีไฟล์ค้าง = "เก็บไฟล์ไว้ — กลับไปกดบันทึกเข้าทะเบียน" · saved มีไฟล์ = "เสร็จ" · นอกนั้น "ปิด"
 *   * แบนเนอร์ (เฉพาะแบบ ค): เขียว = เพิ่งอัปโหลดสำเร็จ (saved) · เหลือง = draft มีไฟล์ค้าง · แดง = ผิดพลาด
 *   * ป้ายสถานะรายไฟล์: อัปโหลดแล้ว / รอบันทึก / กำลังอัปโหลด / ผิดพลาด
 */
import { MB } from "./fileRules";

export type FooterVariant = "a" | "b" | "c";

/** แบบปุ่มท้ายกล่องที่ใช้อยู่ (เจ้าของยังไม่เลือก — ตั้งเป็นแบบ ค ที่แนะนำไว้ก่อน) */
export const FOOTER_VARIANT: FooterVariant = "c";

export type DialogMode = "draft" | "saved";

export const DRAFT_HOLD_LABEL = "เก็บไฟล์ไว้ — กลับไปกดบันทึกเข้าทะเบียน";
export const SAVED_BANNER_TITLE = "แนบไฟล์เรียบร้อยแล้ว";
export const SAVED_BANNER_BODY = "ไฟล์ถูกเก็บในระบบแล้ว ปิดกล่องนี้ได้เลย";
export const DRAFT_BANNER_TITLE = "แนบไว้แล้ว แต่ยังไม่บันทึก";
export const DRAFT_BANNER_BODY =
  "ไฟล์อยู่ในหน้านี้เท่านั้น ต้องกด \"บันทึกเข้าทะเบียน\" ใต้ตารางอีกครั้ง ไฟล์จึงจะเก็บเข้าระบบ";

export const DOWNLOAD_DRAFT_HINT = "ดาวน์โหลดได้หลังบันทึกเข้าทะเบียน";

export type FooterTone = "primary" | "ok" | "warn" | "danger" | "neutral";

export interface FooterInput {
  variant: FooterVariant;
  mode: DialogMode;
  /** draft: มีไฟล์ค้างในหน้า · saved: มีไฟล์แนบในระบบอย่างน้อย 1 ไฟล์ */
  hasFile: boolean;
  busy: boolean;
  /** มีข้อผิดพลาดจากการแนบล่าสุด */
  hasError: boolean;
  /** มีงานให้ลองใหม่ได้ (เก็บไฟล์ที่เพิ่งเลือกไว้) */
  canRetry: boolean;
  /** saved: เพิ่งอัปโหลดสำเร็จในรอบนี้ (ใช้กับแบบ ข) */
  justUploaded?: boolean;
}

export interface FooterView {
  label: string;
  tone: FooterTone;
  disabled: boolean;
  action: "close" | "retry";
}

export function footerView(i: FooterInput): FooterView {
  const draftHeld = i.mode === "draft" && i.hasFile;

  if (i.busy) {
    const busyLabel =
      i.variant === "b" ? (i.mode === "draft" ? "กำลังเตรียมไฟล์…" : "กำลังอัปโหลด…") : "เสร็จ";
    return { label: busyLabel, tone: "neutral", disabled: true, action: "close" };
  }
  if (i.hasError && i.canRetry) {
    const label =
      i.variant === "b"
        ? i.mode === "draft"
          ? "เตรียมไฟล์ไม่สำเร็จ — ลองใหม่"
          : "อัปโหลดไม่สำเร็จ — ลองใหม่"
        : "ลองใหม่";
    return { label, tone: "danger", disabled: false, action: "retry" };
  }
  if (draftHeld) return { label: DRAFT_HOLD_LABEL, tone: "warn", disabled: false, action: "close" };
  if (i.mode === "saved" && i.hasFile) {
    if (i.variant === "b") {
      return {
        label: i.justUploaded ? "✓ แนบไฟล์เรียบร้อย — ปิด" : "เสร็จ",
        tone: "ok",
        disabled: false,
        action: "close",
      };
    }
    return { label: "เสร็จ", tone: i.variant === "c" ? "ok" : "primary", disabled: false, action: "close" };
  }
  return { label: "ปิด", tone: "neutral", disabled: false, action: "close" };
}

export type BannerKind = "saved" | "draft" | "busy" | "error";

export interface BannerInput {
  variant: FooterVariant;
  mode: DialogMode;
  busy: boolean;
  error: string | null;
  /** draft: มีไฟล์ค้าง */
  hasHeldFile: boolean;
  /** saved: เพิ่งอัปโหลดสำเร็จในรอบนี้ */
  justUploaded: boolean;
}

/** แบนเนอร์ผลลัพธ์ด้านบน (เฉพาะแบบ ค) · null = ไม่แสดง (ข้อผิดพลาดแสดงด้วย Alert แดงเดิมของกล่อง) */
export function bannerKind(i: BannerInput): BannerKind | null {
  if (i.variant !== "c") return null;
  if (i.busy) return "busy";
  if (i.error) return null;
  if (i.mode === "draft") return i.hasHeldFile ? "draft" : null;
  return i.justUploaded ? "saved" : null;
}

export type FileChipState = "uploaded" | "pending_save" | "uploading" | "error";

export interface FileChipView {
  state: FileChipState;
  text: string;
}

export const sizeText = (bytes: number) => `${(bytes / MB).toFixed(2)} MB`;

export function fileChipView(i: {
  mode: DialogMode;
  busy: boolean;
  error: boolean;
  sizeBytes?: number;
}): FileChipView {
  if (i.busy) return { state: "uploading", text: i.mode === "draft" ? "กำลังเตรียมไฟล์…" : "กำลังอัปโหลด…" };
  if (i.error) return { state: "error", text: i.mode === "draft" ? "เตรียมไฟล์ไม่สำเร็จ" : "อัปโหลดไม่สำเร็จ" };
  if (i.mode === "draft") return { state: "pending_save", text: "รอบันทึก · ยังไม่ได้เก็บเข้าระบบ" };
  return {
    state: "uploaded",
    text: i.sizeBytes != null ? `✓ อัปโหลดแล้ว ${sizeText(i.sizeBytes)}` : "✓ อัปโหลดแล้ว",
  };
}

/** ข้อความใต้ปุ่มดาวน์โหลด (draft ยังไม่มีไฟล์ในระบบ จึงไม่โชว์ชื่อ) */
export function downloadHint(mode: DialogMode, name: string): string {
  return mode === "saved" ? `ดาวน์โหลดแล้วจะได้ชื่อ: ${name}` : DOWNLOAD_DRAFT_HINT;
}

/** แยกเลขที่สัญญา/ชื่อลูกค้าจาก title/subtitle เดิมของหน้า (ใช้เมื่อหน้ายังไม่ส่ง prop ตรงๆ) */
export function deriveContractLabels(
  title: string,
  subtitle: string,
): { contractNo: string; customerName: string } {
  const m = /^ไฟล์แนบ\s*·\s*(.+)$/.exec(title.trim());
  return { contractNo: (m?.[1] ?? "").trim(), customerName: subtitle.trim() };
}
