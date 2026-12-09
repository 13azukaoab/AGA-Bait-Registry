/**
 * mergeContract — รวมไฟล์สัญญาหลายไฟล์ (PDF + รูป JPG/PNG) เป็น PDF ไฟล์เดียวในเบราว์เซอร์ (pure · ไม่แตะ DOM)
 *
 * Logic summary:
 *   * ฐานข้อมูลรับ contract_pdf ได้ 1 แถว/สัญญา และ mime ต้องเป็น application/pdf (migration 20261111090300)
 *     จึงรวมทุกไฟล์เป็น PDF เดียวก่อนอัปโหลด — ไฟล์ไม่ถูกส่งไปที่ไหนนอกจากเบราว์เซอร์ (ใช้ pdf-lib ฝั่ง client)
 *   * ไฟล์ที่เข้ามา: PDF ≤ 5 MB ต่อไฟล์ (ไม่มีตัวบีบ PDF · เจ้าของตัดสิน 12 พ.ย. 2026) · JPG/PNG ≤ 10 MB ต่อรูป
 *   * `mergeParts` รับ "ชิ้นส่วนที่เตรียมแล้ว" ตามลำดับ: PDF (bytes) · รูปที่แปลงเป็น JPEG แล้ว (bytes + กว้าง/สูง)
 *     สร้างหน้าตามลำดับ · รูป 1 รูป = 1 หน้า A4 (วางพอดีหน้า คงสัดส่วน) · PDF คงทุกหน้าเรียงต่อกัน
 *   * เพดาน ≤ 20 หน้า · PDF ที่ถูกเข้ารหัส/ล็อกรหัสผ่านรวมไม่ได้ (pdf-lib จะได้หน้าว่าง) → แจ้งเป็นข้อความไทยพร้อมชื่อไฟล์
 *   * ขั้นแปลงรูป (decode → ย่อ → JPEG ด้วย canvas) อยู่ที่ `buildContractPdf.ts` เพราะต้องใช้ DOM
 *   * pdf-lib โหลดแบบ dynamic import ตอนรวมจริง ไม่ติดไปกับหน้าเปิดงานตั้งแต่ต้น
 */
import { ACCEPT_MAX_BYTES, PDF_TOO_LARGE_MESSAGE, STORED_MAX_BYTES } from "./fileRules";

/** จำนวนหน้ารวมสูงสุด */
export const MAX_PAGES = 20;
/** จำนวนไฟล์ที่เลือกได้สูงสุด (1 รูป = 1 หน้า จึงเท่ากับเพดานหน้า) */
export const MAX_PARTS = MAX_PAGES;

/** ขนาดหน้า A4 (หน่วย pt) */
const A4_W = 595.28;
const A4_H = 841.89;

export type MergePart =
  | { kind: "pdf"; name: string; bytes: Uint8Array }
  | { kind: "image"; name: string; jpeg: Uint8Array; width: number; height: number };

export type MergeResult =
  | { ok: true; bytes: Uint8Array; pageCount: number; pagesPerPart: number[] }
  | { ok: false; error: string };

export type InspectResult =
  | { ok: true; pageCount: number }
  | { ok: false; reason: "encrypted" | "broken"; error: string };

export const INPUT_ACCEPT = "application/pdf,image/jpeg,image/png";

const isPdf = (type: string) => type === "application/pdf";
const isImage = (type: string) => type === "image/jpeg" || type === "image/png";

/** ตรวจชนิด/ขนาดไฟล์ที่ผู้ใช้เลือก (ก่อนอ่านเนื้อไฟล์) · error = ข้อความไทย */
export function checkPartFile(file: { name: string; type: string; size: number }): { ok: true } | { ok: false; error: string } {
  if (!isPdf(file.type) && !isImage(file.type)) {
    const heic = /\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type);
    return {
      ok: false,
      error: heic
        ? `“${file.name}” เป็นรูปแบบ HEIC ที่เบราว์เซอร์นี้อ่านไม่ได้ กรุณาบันทึกเป็น JPG แล้วแนบใหม่`
        : `“${file.name}” ไม่ใช่ PDF / JPG / PNG — รับเฉพาะ 3 ชนิดนี้`,
    };
  }
  if (file.size <= 0) return { ok: false, error: `“${file.name}” เป็นไฟล์ว่างเปล่า` };
  if (isPdf(file.type) && file.size > STORED_MAX_BYTES) {
    return { ok: false, error: `“${file.name}” · ${PDF_TOO_LARGE_MESSAGE}` };
  }
  if (isImage(file.type) && file.size > ACCEPT_MAX_BYTES) {
    return { ok: false, error: `“${file.name}” ใหญ่เกิน 10 MB กรุณาถ่าย/สแกนใหม่ให้เล็กลง` };
  }
  return { ok: true };
}

/** เปิด PDF เพื่อนับหน้า + ตรวจว่าเข้ารหัส/เสียหรือไม่ (ไม่ส่ง ignoreEncryption — จะได้หน้าว่าง) */
export async function inspectPdf(name: string, bytes: Uint8Array): Promise<InspectResult> {
  const { PDFDocument, EncryptedPDFError } = await import("pdf-lib");
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    return { ok: true, pageCount: doc.getPageCount() };
  } catch (e) {
    if (e instanceof EncryptedPDFError) {
      return {
        ok: false,
        reason: "encrypted",
        error: `“${name}” ถูกเข้ารหัสหรือล็อกรหัสผ่าน รวมกับไฟล์อื่นไม่ได้ — เปิดไฟล์แล้วสั่งพิมพ์เป็น PDF ใหม่ (Save as PDF) หรือแนบเป็นไฟล์เดียว`,
      };
    }
    return {
      ok: false,
      reason: "broken",
      error: `“${name}” เป็น PDF ที่เสียหรืออ่านไม่ได้ กรุณาขอไฟล์ใหม่จากเซลหรือสแกนใหม่`,
    };
  }
}

/** รวมชิ้นส่วนตามลำดับเป็น PDF เดียว · ไม่ตรวจขนาดไบต์ (ผู้เรียกวัดเอง เพื่อวนย่อรูปเพิ่ม) */
export async function mergeParts(parts: readonly MergePart[]): Promise<MergeResult> {
  if (parts.length === 0) return { ok: false, error: "ยังไม่ได้เลือกไฟล์" };
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.create();
  const pagesPerPart: number[] = [];
  let pages = 0;

  for (const part of parts) {
    if (part.kind === "pdf") {
      const ins = await inspectPdf(part.name, part.bytes);
      if (!ins.ok) return { ok: false, error: ins.error };
      if (pages + ins.pageCount > MAX_PAGES) return { ok: false, error: tooManyPages(pages + ins.pageCount) };
      const src = await PDFDocument.load(part.bytes, { updateMetadata: false });
      const copied = await out.copyPages(src, src.getPageIndices());
      for (const p of copied) out.addPage(p);
      pages += ins.pageCount;
      pagesPerPart.push(ins.pageCount);
    } else {
      if (pages + 1 > MAX_PAGES) return { ok: false, error: tooManyPages(pages + 1) };
      let img;
      try {
        img = await out.embedJpg(part.jpeg);
      } catch {
        return { ok: false, error: `“${part.name}” อ่านรูปไม่ได้ กรุณาถ่าย/บันทึกเป็น JPG แล้วแนบใหม่` };
      }
      const landscape = part.width > part.height;
      const pw = landscape ? A4_H : A4_W;
      const ph = landscape ? A4_W : A4_H;
      const scale = Math.min(pw / part.width, ph / part.height);
      const w = part.width * scale;
      const h = part.height * scale;
      const page = out.addPage([pw, ph]);
      page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
      pages += 1;
      pagesPerPart.push(1);
    }
  }

  return { ok: true, bytes: await out.save(), pageCount: pages, pagesPerPart };
}

export function tooManyPages(n: number): string {
  return `รวมแล้วได้ ${n} หน้า เกินเพดาน ${MAX_PAGES} หน้า — ลบบางไฟล์ออก หรือรวมหน้าที่ซ้ำกันก่อนแนบ`;
}

export function tooBigMessage(bytes: number, hasImages: boolean): string {
  const mb = (bytes / (1024 * 1024)).toFixed(1);
  return hasImages
    ? `รวมแล้วไฟล์ใหญ่ ${mb} MB เกิน 5 MB แม้ย่อรูปเต็มที่แล้ว — ลดจำนวนหน้า หรือถ่ายรูปใหม่ให้เล็กลง`
    : `รวมแล้วไฟล์ใหญ่ ${mb} MB เกิน 5 MB (PDF ย่อไม่ได้) — ลดจำนวนไฟล์ หรือสแกนใหม่ที่ 150–200 dpi แบบขาวดำหรือเทา`;
}
