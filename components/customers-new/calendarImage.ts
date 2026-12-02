/**
 * calendarImage — ตรรกะของปุ่ม "คัดลอกหน้าตารางปฏิทิน" (รูป PNG ไว้วางในกลุ่มไลน์)
 *
 * Logic summary (ส่วน pure ทดสอบได้ — ไม่แตะ DOM):
 *   * `calendarImageTitle` — หัวรูป "ปฏิทินงาน ธันวาคม 2026 · ตัวกรอง: เขต 1, สาขานครปฐม" ให้คนในกลุ่มรู้ว่าเป็นของส่วนไหน
 *   * `calendarImageFileName` — ชื่อไฟล์สำรอง "ปฏิทิน-ธค2026.png"
 *   * `deliverCalendarImage` — คัดลอกลงคลิปบอร์ด ถ้าไม่ได้/ล้มเหลว → ดาวน์โหลดเป็นไฟล์แทน
 *     (ส่ง Promise ของรูปให้ ClipboardItem ตั้งแต่ใน click เพื่อให้ Safari ยอมให้เขียน)
 *   * `captureCalendarPng` — ส่วนเดียวที่แตะ DOM: โหลดฟอนต์ Noto Sans Thai แล้วแปลง element เป็น PNG
 *     (import `html-to-image` แบบ lazy เฉพาะตอนกด → ไม่เพิ่มขนาดหน้า)
 */
import { monthLabel } from "@/lib/service/months";

/** ตัวย่อเดือนแบบไม่มีจุด สำหรับชื่อไฟล์ */
const MONTH_SHORT = ["มค", "กพ", "มีค", "เมย", "พค", "มิย", "กค", "สค", "กย", "ตค", "พย", "ธค"] as const;

export type CalendarImageFilters = {
  zoneName?: string | null;
  branchName?: string | null;
  teamLabel?: string | null;
  sale: "all" | "new" | "renew";
  tier: "all" | "s" | "m" | "l" | "xl";
};

/** รายการตัวกรองที่ "ไม่ใช่ทั้งหมด" เรียงเป็นข้อความสั้น ๆ */
export function describeCalendarFilters(f: CalendarImageFilters): string[] {
  const parts: string[] = [];
  if (f.zoneName) parts.push(f.zoneName);
  if (f.branchName) parts.push(`สาขา${f.branchName}`);
  if (f.teamLabel) parts.push(`ทีม ${f.teamLabel}`);
  if (f.sale !== "all") parts.push(f.sale === "new" ? "ประเภท New" : "ประเภท Renew");
  if (f.tier !== "all") parts.push(`ขนาด ${f.tier.toUpperCase()}`);
  return parts;
}

export function calendarImageTitle(month: string, f: CalendarImageFilters): string {
  const parts = describeCalendarFilters(f);
  return `ปฏิทินงาน ${monthLabel(month)} · ตัวกรอง: ${parts.length ? parts.join(", ") : "ทั้งหมด"}`;
}

/** 'YYYY-MM' → "ปฏิทิน-ธค2026.png" */
export function calendarImageFileName(month: string): string {
  const [y, m] = month.split("-");
  const short = MONTH_SHORT[Number(m) - 1] ?? m;
  return `ปฏิทิน-${short}${y}.png`;
}

export type DeliverDeps = {
  /** สร้างรูป (เรียกครั้งเดียว) */
  makeBlob: () => Promise<Blob>;
  /** เขียนลงคลิปบอร์ด — โยน error ถ้าเบราว์เซอร์ไม่รองรับ/ไม่อนุญาต */
  writeClipboard: (blob: Promise<Blob>) => Promise<void>;
  /** ดาวน์โหลดเป็นไฟล์ */
  download: (blob: Blob) => void;
};

/**
 * คืน "copied" เมื่อลงคลิปบอร์ดสำเร็จ · "downloaded" เมื่อต้องใช้ไฟล์แทน ·
 * ถ้าสร้างรูปไม่สำเร็จจะ throw (หน้าจอแสดงข้อความผิดพลาด)
 */
export async function deliverCalendarImage(deps: DeliverDeps): Promise<"copied" | "downloaded"> {
  const blobPromise = deps.makeBlob();
  // กัน unhandledrejection เมื่อ clipboard ล้มก่อน — ผลจริงอ่านจาก await ด้านล่าง
  blobPromise.catch(() => undefined);
  try {
    await deps.writeClipboard(blobPromise);
    return "copied";
  } catch {
    const blob = await blobPromise; // ถ้าสร้างรูปเองล้มเหลว จะ throw ออกไปตรงนี้
    deps.download(blob);
    return "downloaded";
  }
}

/** เขียนรูปลงคลิปบอร์ดจริง (ส่ง Promise ให้ ClipboardItem — Safari ต้องการแบบนี้) */
export async function writeImageToClipboard(blob: Promise<Blob>): Promise<void> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("clipboard-unsupported");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** แปลง element เป็น PNG (ฟอนต์ Noto Sans Thai · 2 เท่า · พื้นหลังตามธีม) */
export async function captureCalendarPng(node: HTMLElement): Promise<Blob> {
  const { toBlob } = await import("html-to-image");
  // รอฟอนต์พร้อมก่อน ไม่งั้นรูปจะเป็นฟอนต์สำรอง
  await document.fonts.load('500 14px "Noto Sans Thai"', "ปฏิทิน").catch(() => undefined);
  await document.fonts.ready;
  const backgroundColor = getComputedStyle(document.body).backgroundColor || undefined;
  const blob = await toBlob(node, {
    pixelRatio: 2,
    cacheBust: true,
    backgroundColor,
    // element ถูกวางนอกจอ — ล้างตำแหน่งในสำเนาที่ถ่าย
    style: { position: "static", left: "0", top: "0" },
  });
  if (!blob) throw new Error("capture-failed");
  return blob;
}
