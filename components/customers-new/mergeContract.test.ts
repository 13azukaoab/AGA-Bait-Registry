// pdf-lib ทำงานกับ Uint8Array ของ Node ตรง ๆ — ไม่ต้องมี DOM/canvas
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import {
  checkPartFile,
  inspectPdf,
  MAX_PAGES,
  mergeParts,
  tooBigMessage,
  tooManyPages,
  type MergePart,
} from "./mergeContract";

/** JPEG ขนาด 1x1 (baseline) สำหรับทดสอบกรณีรูป — ข้อมูลสมมติ */
const TINY_JPEG = Uint8Array.from(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
    "base64",
  ),
);

/** สร้าง PDF สมมติ: แต่ละหน้ามีความกว้างไม่ซ้ำ เพื่อเช็กลำดับหน้าหลังรวม */
async function makePdf(widths: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const w of widths) doc.addPage([w, 400]);
  return doc.save();
}

const pdfPart = async (name: string, widths: number[]): Promise<MergePart> => ({
  kind: "pdf",
  name,
  bytes: await makePdf(widths),
});

const imgPart = (name: string, width = 1, height = 1): MergePart => ({
  kind: "image",
  name,
  jpeg: TINY_JPEG,
  width,
  height,
});

async function pageWidths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => Math.round(p.getWidth()));
}

describe("mergeParts — ลำดับหน้า", () => {
  it("PDF 2 ไฟล์: หน้าเรียงตามลำดับไฟล์ที่ส่งเข้ามา", async () => {
    const r = await mergeParts([await pdfPart("a.pdf", [101, 102]), await pdfPart("b.pdf", [201])]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pageCount).toBe(3);
    expect(r.pagesPerPart).toEqual([2, 1]);
    expect(await pageWidths(r.bytes)).toEqual([101, 102, 201]);
  });

  it("สลับลำดับไฟล์ → หน้าสลับตาม", async () => {
    const a = await pdfPart("a.pdf", [101, 102]);
    const b = await pdfPart("b.pdf", [201]);
    const r = await mergeParts([b, a]);
    expect(r.ok && (await pageWidths(r.bytes))).toEqual([201, 101, 102]);
  });

  it("ผสม PDF + รูป: รูป = 1 หน้า A4 ตามตำแหน่ง", async () => {
    const r = await mergeParts([await pdfPart("a.pdf", [333]), imgPart("p1.jpg"), imgPart("p2.jpg", 4, 3)]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pageCount).toBe(3);
    // หน้า 1 = PDF · หน้า 2 = รูปตั้ง (A4 กว้าง 595) · หน้า 3 = รูปแนวนอน (A4 กลับด้าน กว้าง 842)
    expect(await pageWidths(r.bytes)).toEqual([333, 595, 842]);
  });

  it("รูปอย่างเดียว หลายรูป", async () => {
    const r = await mergeParts([imgPart("1.jpg"), imgPart("2.jpg"), imgPart("3.jpg")]);
    expect(r.ok && r.pageCount).toBe(3);
  });
});

describe("mergeParts — เพดานและข้อผิดพลาด", () => {
  it("รวมได้ถึง 20 หน้าพอดี", async () => {
    const r = await mergeParts([await pdfPart("a.pdf", Array.from({ length: MAX_PAGES }, (_, i) => 100 + i))]);
    expect(r.ok && r.pageCount).toBe(MAX_PAGES);
  });

  it("เกิน 20 หน้า (PDF + รูป) → ปฏิเสธพร้อมจำนวนหน้า", async () => {
    const r = await mergeParts([await pdfPart("a.pdf", Array.from({ length: 19 }, (_, i) => 100 + i)), imgPart("x.jpg"), imgPart("y.jpg")]);
    expect(r).toEqual({ ok: false, error: tooManyPages(21) });
  });

  it("รายการว่าง → ปฏิเสธ", async () => {
    expect((await mergeParts([])).ok).toBe(false);
  });

  it("PDF เสีย → ข้อความไทยมีชื่อไฟล์", async () => {
    const r = await mergeParts([{ kind: "pdf", name: "เสีย.pdf", bytes: Uint8Array.from([1, 2, 3, 4]) }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("เสีย.pdf");
  });

  it("inspectPdf แยก 'เสีย' ออกจาก 'ปกติ' และนับหน้าถูก", async () => {
    const good = await inspectPdf("ok.pdf", await makePdf([100, 101, 102]));
    expect(good).toEqual({ ok: true, pageCount: 3 });
    const bad = await inspectPdf("bad.pdf", Uint8Array.from([0, 1, 2]));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toBe("broken");
  });

  it("ข้อความเกินขนาด: มีรูป / ไม่มีรูป ให้คำแนะนำต่างกัน", () => {
    expect(tooBigMessage(6 * 1024 * 1024, true)).toContain("ย่อรูปเต็มที่");
    expect(tooBigMessage(6 * 1024 * 1024, false)).toContain("150–200 dpi");
  });
});

describe("checkPartFile", () => {
  it("รับ PDF / JPG / PNG", () => {
    expect(checkPartFile({ name: "a.pdf", type: "application/pdf", size: 100 }).ok).toBe(true);
    expect(checkPartFile({ name: "a.jpg", type: "image/jpeg", size: 9 * 1024 * 1024 }).ok).toBe(true);
    expect(checkPartFile({ name: "a.png", type: "image/png", size: 100 }).ok).toBe(true);
  });

  it("PDF เกิน 5 MB ปฏิเสธ · รูปเกิน 10 MB ปฏิเสธ", () => {
    expect(checkPartFile({ name: "a.pdf", type: "application/pdf", size: 5 * 1024 * 1024 + 1 }).ok).toBe(false);
    expect(checkPartFile({ name: "a.jpg", type: "image/jpeg", size: 10 * 1024 * 1024 + 1 }).ok).toBe(false);
  });

  it("HEIC และชนิดอื่น → ข้อความต่างกัน · ไฟล์ว่างปฏิเสธ", () => {
    const heic = checkPartFile({ name: "IMG.HEIC", type: "image/heic", size: 100 });
    expect(!heic.ok && heic.error).toContain("HEIC");
    const doc = checkPartFile({ name: "a.docx", type: "application/msword", size: 100 });
    expect(!doc.ok && doc.error).toContain("PDF / JPG / PNG");
    expect(checkPartFile({ name: "a.pdf", type: "application/pdf", size: 0 }).ok).toBe(false);
  });
});
