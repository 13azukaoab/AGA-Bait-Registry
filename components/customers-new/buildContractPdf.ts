/**
 * buildContractPdf — ขั้น "เลือกไฟล์ → PDF เดียวพร้อมอัปโหลด" ของช่องแนบสัญญา (ใช้ DOM/canvas → เรียกได้เฉพาะ client)
 *
 * Logic summary:
 *   * รับรายการไฟล์ตามลำดับที่ผู้ใช้จัด (PDF / JPG / PNG) → `PendingFile` เป็น application/pdf ไฟล์เดียว
 *     จึงเดินต่อใน flow เดิมได้ทั้งหมด (pendingPdf → uploadAfterSave / putContractPdf) · DB ยังเห็น contract_pdf ปกติ
 *   * ไฟล์เดียวที่เป็น PDF → ส่งต่อไฟล์เดิมไม่แก้ไบต์ (ไม่บังคับเพดาน 20 หน้า/ไม่ปฏิเสธ PDF ที่ล็อกรหัสเหมือนเดิม
 *     แต่เตือนให้ทราบ) · PDF เสีย → ปฏิเสธ
 *   * รวมหลายไฟล์/มีรูป: รูปทุกรูปผ่าน canvas → JPEG ที่ระดับย่อ 5 ขั้น (ใหญ่→เล็ก) · วนจนไฟล์รวม ≤ 5 MB
 *     (PDF ย่อไม่ได้ จึงนับเป็นงบคงที่) · ยังเกินที่ขั้นเล็กสุด → error ภาษาไทย ไม่ส่งต่อ
 *   * ผลสุดท้ายผ่าน `checkFile("contract_pdf")` อีกครั้ง — กฎ DB ยังเป็นด่านสุดท้าย (ไม่ผ่อนกฎ mime/ขนาด)
 *   * แคชผลย่อรูปต่อไฟล์/ระดับ (WeakMap) — สลับลำดับ/ลบหน้าแล้วรวมใหม่ไม่ต้องย่อรูปซ้ำ
 */
import { reencodeToJpeg, type JpegPage } from "./compress";
import { checkFile, STORED_MAX_BYTES } from "./fileRules";
import { checkPartFile, inspectPdf, MAX_PARTS, mergeParts, tooBigMessage, tooManyPages, type MergePart } from "./mergeContract";
import type { PendingFile } from "./types";

/** ระดับย่อรูป (ด้านยาวสุด px · คุณภาพ JPEG) เรียงจากชัดสุดไปเล็กสุด */
export const SHRINK_LEVELS: ReadonlyArray<{ maxEdge: number; quality: number }> = [
  { maxEdge: 2000, quality: 0.8 },
  { maxEdge: 1600, quality: 0.7 },
  { maxEdge: 1300, quality: 0.6 },
  { maxEdge: 1000, quality: 0.5 },
  { maxEdge: 800, quality: 0.45 },
];

export interface BuiltContract {
  pending: PendingFile;
  pageCount: number;
  /** จำนวนหน้าของแต่ละไฟล์ (เรียงตรงกับไฟล์ที่ส่งเข้ามา) */
  pagesPerFile: number[];
  /** ข้อความเตือน (ไม่บล็อก) */
  warning?: string;
}

export type BuildResult = ({ ok: true } & BuiltContract) | { ok: false; error: string };

const imageCache = new WeakMap<File, Map<number, JpegPage | null>>();

async function shrunkImage(file: File, level: number): Promise<JpegPage | null> {
  let perFile = imageCache.get(file);
  if (!perFile) imageCache.set(file, (perFile = new Map()));
  if (perFile.has(level)) return perFile.get(level) ?? null;
  const lv = SHRINK_LEVELS[Math.min(level, SHRINK_LEVELS.length - 1)]!;
  const out = await reencodeToJpeg(file, lv.maxEdge, lv.quality);
  perFile.set(level, out);
  return out;
}

const readBytes = async (file: File) => new Uint8Array(await file.arrayBuffer());

export async function buildContractPdf(files: readonly File[]): Promise<BuildResult> {
  if (files.length === 0) return { ok: false, error: "ยังไม่ได้เลือกไฟล์" };
  if (files.length > MAX_PARTS) return { ok: false, error: tooManyPages(files.length) };

  for (const f of files) {
    const c = checkPartFile(f);
    if (!c.ok) return { ok: false, error: c.error };
  }

  // ไฟล์เดียวเป็น PDF → ใช้ไฟล์เดิม (พฤติกรรมเดิมของระบบ)
  const only = files.length === 1 ? files[0] : undefined;
  if (only && only.type === "application/pdf") {
    const f = only;
    const ins = await inspectPdf(f.name, await readBytes(f));
    if (!ins.ok && ins.reason === "broken") return { ok: false, error: ins.error };
    const gate = checkFile("contract_pdf", f);
    if (!gate.ok) return { ok: false, error: gate.error ?? "ไฟล์ไม่ผ่านเงื่อนไข" };
    const warning = !ins.ok
      ? `“${f.name}” ถูกเข้ารหัส — แนบได้ แต่รวมกับไฟล์อื่นไม่ได้`
      : ins.pageCount > 20
        ? `ไฟล์นี้มี ${ins.pageCount} หน้า (เพดานการรวมไฟล์คือ 20 หน้า) แนบเป็นไฟล์เดียวได้ตามปกติ`
        : undefined;
    return {
      ok: true,
      pending: { file: f, wasCompressed: false },
      pageCount: ins.ok ? ins.pageCount : 0,
      pagesPerFile: [ins.ok ? ins.pageCount : 0],
      warning,
    };
  }

  const pdfBytes = new Map<File, Uint8Array>();
  for (const f of files) if (f.type === "application/pdf") pdfBytes.set(f, await readBytes(f));
  const hasImages = files.some((f) => f.type !== "application/pdf");

  let last: { bytes: Uint8Array; pageCount: number; pagesPerPart: number[] } | null = null;
  const rounds = hasImages ? SHRINK_LEVELS.length : 1;
  for (let level = 0; level < rounds; level++) {
    const parts: MergePart[] = [];
    for (const f of files) {
      if (f.type === "application/pdf") {
        parts.push({ kind: "pdf", name: f.name, bytes: pdfBytes.get(f)! });
        continue;
      }
      const img = await shrunkImage(f, level);
      if (!img) {
        return { ok: false, error: `“${f.name}” อ่านรูปไม่ได้ กรุณาถ่าย/บันทึกเป็น JPG แล้วแนบใหม่` };
      }
      parts.push({ kind: "image", name: f.name, jpeg: img.bytes, width: img.width, height: img.height });
    }
    const merged = await mergeParts(parts);
    if (!merged.ok) return { ok: false, error: merged.error };
    last = merged;
    if (merged.bytes.byteLength <= STORED_MAX_BYTES) break;
  }

  if (!last || last.bytes.byteLength > STORED_MAX_BYTES) {
    return { ok: false, error: tooBigMessage(last?.bytes.byteLength ?? 0, hasImages) };
  }

  const name = `สัญญารวม-${last.pageCount}หน้า.pdf`;
  const out = new File([last.bytes as BlobPart], name, { type: "application/pdf" });
  const gate = checkFile("contract_pdf", out);
  if (!gate.ok) return { ok: false, error: gate.error ?? "ไฟล์ไม่ผ่านเงื่อนไข" };
  return {
    ok: true,
    pending: { file: out, wasCompressed: hasImages },
    pageCount: last.pageCount,
    pagesPerFile: last.pagesPerPart,
  };
}
