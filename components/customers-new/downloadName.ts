/**
 * downloadName — ชื่อไฟล์ตอนกด "ดาวน์โหลด" ในกล่องไฟล์แนบ
 *
 * Logic summary:
 *   * ชื่อใน Storage เป็นรหัส ASCII (เช่น mx3457561pwcq6-copy.pdf) อ่านยาก — ตอนดาวน์โหลดตั้งชื่อใหม่ให้อ่านรู้เรื่อง
 *     โดยไม่ย้าย/เปลี่ยน path ใน Storage (ส่งชื่อไปกับ signed URL: createSignedUrl(..., { download: ชื่อ }))
 *   * PDF สัญญา → `<เลขที่สัญญา>_<ชื่อลูกค้า>.pdf`
 *   * Site plan → `<เลขที่สัญญา>_<ชื่อลูกค้า>_SitePlan_<เวอร์ชัน>.<นามสกุลเดิม>`
 *   * ล้างตัวอักษรที่ Windows ไม่รับ (\ / : * ? " < > | และ control char) · ยุบช่องว่างซ้ำ · ตัดจุด/ช่องว่างท้ายชื่อ
 *   * จำกัดความยาวรวมประมาณ 150 ตัวอักษร โดยตัด "ชื่อลูกค้า" ก่อน เลขที่สัญญา + ท้ายชื่อ + นามสกุลคงเดิม
 *   * ไม่มีชื่อลูกค้า → ใช้เลขที่สัญญาอย่างเดียว
 */
import type { ContractFileKind } from "./fileRules";

/** ความยาวสูงสุดของชื่อไฟล์ทั้งหมด (รวมนามสกุล) */
export const DOWNLOAD_NAME_MAX = 150;

const INVALID_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

/** ล้างอักขระต้องห้าม + ยุบช่องว่างซ้ำ + ตัดช่องว่าง/จุดหัวท้าย */
export function cleanNamePart(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(INVALID_CHARS, " ")
    .replace(/[\s ]+/g, " ")
    .trim()
    .replace(/^[. ]+|[. ]+$/g, "");
}

/** นามสกุลจากชื่อไฟล์เดิม (ไม่มีจุด · พิมพ์เล็ก · ว่างถ้าไม่มี) */
export function extensionOf(fileName: string | null | undefined): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec((fileName ?? "").trim());
  return m?.[1] ? m[1].toLowerCase() : "";
}

export interface DownloadNameInput {
  contractNo: string;
  customerName: string | null | undefined;
  kind: ContractFileKind;
  /** เวอร์ชัน Site plan (ใช้เฉพาะ kind = site_plan) */
  version?: number | null;
  /** นามสกุล มีหรือไม่มีจุดนำหน้าก็ได้ · ว่าง = ไม่ต่อนามสกุล */
  ext?: string | null;
}

/** ตัดข้อความตามจำนวนตัวอักษร (นับ code point) แล้วตัดจุด/ช่องว่างท้าย */
function truncate(text: string, max: number): string {
  if (max <= 0) return "";
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return chars.slice(0, max).join("").replace(/[. ]+$/g, "");
}

export function downloadFileName(input: DownloadNameInput): string {
  const no = cleanNamePart(input.contractNo);
  const customer = cleanNamePart(input.customerName);
  const ext = (input.ext ?? "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  const extPart = ext ? `.${ext}` : "";

  const suffix =
    input.kind === "site_plan"
      ? `_SitePlan${input.version != null && Number.isFinite(input.version) ? `_${Math.trunc(input.version)}` : ""}`
      : "";

  const head = no || "file";
  // เหลือที่ให้ชื่อลูกค้ากี่ตัว (หัก "_" คั่น 1 ตัว)
  const room = DOWNLOAD_NAME_MAX - Array.from(head).length - suffix.length - extPart.length - 1;
  const cust = truncate(customer, room);
  return `${head}${cust ? `_${cust}` : ""}${suffix}${extPart}`;
}
