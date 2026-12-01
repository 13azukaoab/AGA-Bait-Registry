/**
 * ตัวช่วยวันที่รูปแบบ วว/ดด/ปปปป (DD/MM/YYYY) — pure function ไม่แตะ DOM ไม่ใช้ timezone
 *
 * ทำไมต้องมี: <input type="date"> แสดงรูปแบบตามภาษาของเบราว์เซอร์ (en-US = mm/dd/yyyy)
 * แอดมินพิมพ์ 01/12 (1 ธ.ค.) แล้วระบบอ่านเป็น 12 ม.ค. เงียบๆ → ใช้ DateInput ที่แสดง/รับ DD/MM/YYYY เสมอ
 * ค่าที่ส่งต่อให้ระบบยังเป็น ISO `YYYY-MM-DD` เหมือนเดิม
 *
 * ข้อตกลง:
 *  - ปี 2 หลัก (yy) → 2000 + yy  (งานสัญญาใช้ปีปัจจุบัน/อนาคตเท่านั้น: 26 → 2026)
 *  - ปี 4 หลักที่ >= 2400 ถือเป็น พ.ศ. → ลบ 543 (2569 → 2026) กันแอดมินพิมพ์ปีไทย
 *  - ตัวคั่นรับ "/" "-" "." · ตัดช่องว่างหัวท้าย
 *  - ตรวจวันที่ที่ไม่มีจริงด้วยคณิตศาสตร์ล้วน (ไม่ใช้ new Date) กัน timezone เพี้ยน
 */

export type ParseDmyResult =
  | { ok: true; iso: string }
  | { ok: false; reason: "empty" | "format" }
  /** field: "year" = ปีอยู่นอกช่วง 2000–2100 · "date" = วัน/เดือนไม่มีจริง */
  | { ok: false; reason: "invalid"; field: "year" | "date" };

const DMY_RE = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number, len: number) => String(n).padStart(len, "0");

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** ช่วงปี ค.ศ. ที่รับ (หลังแปลง พ.ศ. แล้ว) — นอกช่วงถือว่าพิมพ์ผิด เช่น 1026 / 2399 */
export const MIN_YEAR = 2000;
export const MAX_YEAR = 2100;

/** กติกาปี 2 หลัก (จุดเดียวที่ต้องแก้ถ้าเจ้าของเปลี่ยนกติกา): yy → 2000 + yy */
export function expandTwoDigitYear(yy: number): number {
  return 2000 + yy;
}

/** แปลงเลขไทย ๐–๙ และเลขเต็มความกว้าง ０–９ เป็นเลข ASCII */
export function normalizeDigits(s: string): string {
  return (s ?? "").replace(/[๐-๙０-９]/g, (ch) => {
    const c = ch.charCodeAt(0);
    return String(c >= 0xff10 ? c - 0xff10 : c - 0x0e50);
  });
}

/** แปลงข้อความ D/M/YYYY เป็น ISO — ปฏิเสธวันที่ที่ไม่มีจริง */
export function parseDmy(text: string): ParseDmyResult {
  const t = normalizeDigits(text ?? "").trim();
  if (t === "") return { ok: false, reason: "empty" };
  const m = DMY_RE.exec(t);
  if (!m) return { ok: false, reason: "format" };
  const day = Number(m[1]);
  const month = Number(m[2]);
  const yearText = m[3] ?? "";
  let year = Number(yearText);
  if (yearText.length === 2) year = expandTwoDigitYear(year);
  else if (year >= 2400) year -= 543;
  if (year < MIN_YEAR || year > MAX_YEAR) return { ok: false, reason: "invalid", field: "year" };
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return { ok: false, reason: "invalid", field: "date" };
  }
  return { ok: true, iso: `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}` };
}

/** ISO → วว/ดด/ปปปป · ค่าว่างหรือไม่ใช่ ISO ที่ถูกต้อง → "" */
export function formatDmy(iso: string): string {
  const m = ISO_RE.exec((iso ?? "").trim());
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return "";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/**
 * ช่วยพิมพ์เฉพาะตัวเลข: "1711" → "17/11", "17112026" → "17/11/2026"
 * - เติม "/" เมื่อมีตัวเลขของส่วนถัดไปตามมาเท่านั้น (ไม่เติมท้าย) เพื่อให้กด Backspace ลบได้ปกติ
 * - ถ้าผู้ใช้พิมพ์ตัวคั่นเอง (/ - .) จะนับเป็น "/" และข้ามไปส่วนถัดไป
 * - จำกัด วัน 2 หลัก · เดือน 2 หลัก · ปี 4 หลัก · ตัวอักษรอื่นถูกตัดทิ้ง
 */
export function autoSlashDmy(rawInput: string): string {
  const raw = normalizeDigits(rawInput ?? "");
  // วางแบบปีนำหน้า (2010-11-12 / 2010/11/12 / 2010.11.12) → สลับเป็น วว/ดด/ปปปป ก่อนพิมพ์ต่อ
  const ymd = /^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s*$/.exec(raw);
  if (ymd) return `${pad(Number(ymd[3]), 2)}/${pad(Number(ymd[2]), 2)}/${ymd[1]}`;
  const limits = [2, 2, 4];
  const parts: string[] = [""];
  let trailingSep = false;
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") {
      let i = parts.length - 1;
      if ((parts[i] ?? "").length >= (limits[i] ?? 4)) {
        if (i === 2) continue; // ปีเต็มแล้ว
        parts.push("");
        i += 1;
      }
      parts[i] = (parts[i] ?? "") + ch;
      trailingSep = false;
    } else if (ch === "/" || ch === "-" || ch === ".") {
      if (parts[parts.length - 1] === "" || parts.length >= 3) continue;
      parts.push("");
      trailingSep = true;
    }
  }
  const joined = parts.filter((p) => p !== "").join("/");
  return trailingSep ? `${joined}/` : joined;
}

/** ISO ตรวจช่วง: ว่าง = ผ่าน · เทียบแบบ string ได้เพราะ ISO เรียงตามตัวอักษร = เรียงตามวัน */
export function isWithin(iso: string, min?: string, max?: string): boolean {
  if (!iso) return true;
  if (min && iso < min) return false;
  if (max && iso > max) return false;
  return true;
}

export type EvaluateDmyResult = {
  /** ISO เมื่อถูกต้องและอยู่ในช่วง · นอกนั้น "" (ไม่ส่งค่าผิดเงียบๆ ให้ผู้เรียก) */
  iso: string;
  /** ข้อความผิดพลาดภาษาไทย หรือ null */
  error: string | null;
  /** พิมพ์ครบรูปแบบแล้ว (วว/ดด/ปปปป หรือ ปี 2 หลัก) */
  complete: boolean;
};

/**
 * ตัดสินข้อความที่พิมพ์ในช่อง — ใช้ร่วมกันระหว่างคอมโพเนนต์กับเทส
 * @param final true = ตอน blur (ข้อความไม่ครบถือว่าผิดรูปแบบ) · false = ระหว่างพิมพ์ (ยังไม่ครบ ไม่แจ้งผิด)
 */
export function evaluateDmyText(
  text: string,
  opts: { min?: string; max?: string; final?: boolean } = {},
): EvaluateDmyResult {
  const t = normalizeDigits(text).trim();
  if (t === "") return { iso: "", error: null, complete: false };
  const complete = DMY_RE.test(t);
  const r = parseDmy(t);
  if (r.ok) {
    if (opts.min && r.iso < opts.min) {
      return { iso: "", error: `ต้องไม่ก่อน ${formatDmy(opts.min)}`, complete };
    }
    if (opts.max && r.iso > opts.max) {
      return { iso: "", error: `ต้องไม่หลัง ${formatDmy(opts.max)}`, complete };
    }
    return { iso: r.iso, error: null, complete };
  }
  if (r.reason === "invalid" && r.field === "year") {
    return { iso: "", error: `ปีไม่ถูกต้อง (รับปี ${MIN_YEAR}–${MAX_YEAR} หรือ พ.ศ. ${MIN_YEAR + 543}–${MAX_YEAR + 543})`, complete };
  }
  if (r.reason === "invalid") {
    const m = DMY_RE.exec(t);
    const dd = m ? pad(Number(m[1]), 2) : "";
    const mm = m ? pad(Number(m[2]), 2) : "";
    return { iso: "", error: `วันที่ไม่ถูกต้อง (${dd}/${mm} ไม่มีจริง)`, complete };
  }
  // format ผิด: ระหว่างพิมพ์ยังไม่แจ้ง (ผู้ใช้พิมพ์ไม่เสร็จ) · ตอน blur แจ้ง
  return {
    iso: "",
    error: opts.final ? "รูปแบบต้องเป็น วว/ดด/ปปปป เช่น 17/11/2026" : null,
    complete,
  };
}

export type ResolveDmyResult = {
  /** ค่าที่ควรส่งให้ผู้เรียก · null = ไม่ส่ง (คงค่าล่าสุดที่ถูกต้องไว้) */
  emit: string | null;
  /** ข้อความผิดที่ควรแสดง (null = ไม่แสดง) */
  error: string | null;
  /** ข้อความที่พิมพ์ไว้ "ไม่ว่าง แต่ใช้ไม่ได้" (ผิด/ไม่ครบ/นอกช่วง/ปียังพิมพ์ไม่ครบ) */
  invalid: boolean;
  /** ตอน blur และถูกต้อง: ข้อความที่ควรเขียนทับช่อง (ปีเต็ม 4 หลัก) · นอกนั้น null */
  rewriteText: string | null;
};

/**
 * ตัดสินการพิมพ์ในช่องวันที่ในจุดเดียว (pure — DateInput เรียก, เทสได้)
 *  - ช่องว่าง → emit "" (ผู้ใช้ล้างเอง) ไม่ผิด
 *  - ระหว่างพิมพ์ (final=false) ปียังไม่ครบ 4 หลัก (เช่น 17/11/20) → ไม่ส่งค่า (กัน 2020-11-17 โผล่ชั่วคราว) ถือเป็น invalid รอ blur
 *  - blur (final=true) แล้วถูกต้อง → ส่งค่า + rewriteText = ปีเต็ม (17/11/26 → 17/11/2026)
 *  - ผิด: hold=true → ไม่ส่งค่า (ไม่ทับวันที่เดิมด้วย "") · hold=false → ส่ง "" (พฤติกรรมเดิม)
 */
export function resolveDmyInput(
  text: string,
  opts: { min?: string; max?: string; final?: boolean; hold?: boolean } = {},
): ResolveDmyResult {
  const t = normalizeDigits(text ?? "").trim();
  if (t === "") return { emit: "", error: null, invalid: false, rewriteText: null };
  const final = opts.final === true;
  if (!final && /^\d{1,2}[/\-.]\d{1,2}[/\-.]\d{1,3}$/.test(t)) {
    return { emit: null, error: null, invalid: true, rewriteText: null };
  }
  const r = evaluateDmyText(t, { min: opts.min, max: opts.max, final });
  if (r.iso) return { emit: r.iso, error: null, invalid: false, rewriteText: final ? formatDmy(r.iso) : null };
  return {
    emit: opts.hold ? null : "",
    error: final ? r.error : r.complete ? r.error : null,
    invalid: true,
    rewriteText: null,
  };
}
