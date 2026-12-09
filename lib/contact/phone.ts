/**
 * เบอร์โทรลูกค้า (pure function — ใช้ร่วมกันได้ทุกหน้า · เทสที่ phone.test.ts)
 *
 * Logic summary:
 *   * รูปแบบที่ DB ยอมรับ (customer_phones): `^[0-9+() ,/.-]{8,40}$` และมีตัวเลขอย่างน้อย 1 ตัว → `isValidPhone`
 *   * จัดรูปแบบไทยตอนออกจากช่อง (blur) เท่านั้น ห้ามขวางตอนพิมพ์ → `formatThaiPhone`
 *       - 02 + 7 หลัก  → 02-xxx-xxxx (กรุงเทพฯ)
 *       - 0[3-7]x + 6 หลัก (9 หลัก) → 0xx-xxx-xxx (ต่างจังหวัด)
 *       - 0[689]x + 7 หลัก (10 หลัก) → 0xx-xxx-xxxx (มือถือ)
 *     ข้อความที่ไม่เข้ารูปแบบ (เช่น ใส่ 2 เบอร์ในช่องเดียว, +66…, ต่อภายใน) คงไว้ตามที่พิมพ์ — แค่ตัดช่องว่างหัวท้าย
 *   * เบอร์ซ้ำเทียบเฉพาะตัวเลข (081-234-5678 = 0812345678)
 */

/** ข้อจำกัดตรงกับ DB / migration 20261115430000 */
export const PHONE_MAX_COUNT = 10;
export const PHONE_LABEL_MAX = 40;

const PHONE_RE = /^[0-9+() ,/.-]{8,40}$/;

export interface PhoneEntry {
  phone: string;
  label: string;
}

export const digitsOf = (s: string): string => s.replace(/\D/g, "");

/** เบอร์ที่ผ่านรูปแบบของ DB (ตัดช่องว่างหัวท้ายก่อนเช็ก) */
export function isValidPhone(phone: string): boolean {
  const p = phone.trim();
  return PHONE_RE.test(p) && /[0-9]/.test(p);
}

/** จัดรูปแบบเบอร์ไทย · ไม่เข้ารูปแบบ = คืนค่าที่ตัดช่องว่างหัวท้ายแล้วตามเดิม */
export function formatThaiPhone(raw: string): string {
  const trimmed = raw.trim();
  // จัดรูปเฉพาะเมื่อมีแต่ตัวเลขกับตัวคั่นธรรมดา (ไม่แตะ + , / . ที่อาจหมายถึงหลายเบอร์/รหัสประเทศ)
  if (!/^[0-9 ()-]+$/.test(trimmed)) return trimmed;
  const d = digitsOf(trimmed);
  if (d.length === 9 && d.startsWith("02")) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
  if (d.length === 9 && /^0[3-7]/.test(d)) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 10 && /^0[689]/.test(d)) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return trimmed;
}

/** ตัดแถวเบอร์ว่าง (ไม่มีเบอร์ และไม่มีป้ายชื่อ) ออก */
export function withoutBlankPhones(list: readonly PhoneEntry[]): PhoneEntry[] {
  return list.filter((p) => p.phone.trim() !== "" || p.label.trim() !== "");
}

/** ตัดเบอร์ซ้ำ (เทียบเฉพาะตัวเลข) เก็บตัวแรกไว้ · เบอร์ที่ไม่มีตัวเลขเลยไม่ถือว่าซ้ำกัน */
export function dedupePhones<T extends { phone: string }>(list: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const p of list) {
    const d = digitsOf(p.phone);
    if (d !== "" && seen.has(d)) continue;
    if (d !== "") seen.add(d);
    out.push(p);
  }
  return out;
}

/** ตำแหน่ง (index) ของเบอร์ที่ซ้ำกับเบอร์ก่อนหน้าในรายการ */
export function duplicatePhoneIndexes(list: readonly { phone: string }[]): number[] {
  const seen = new Set<string>();
  const dup: number[] = [];
  list.forEach((p, i) => {
    const d = digitsOf(p.phone);
    if (d === "") return;
    if (seen.has(d)) dup.push(i);
    else seen.add(d);
  });
  return dup;
}
