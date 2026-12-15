/**
 * ตรรกะ pure ของ "บันทึกเวลาใช้งานล่าสุด" (`profiles.last_login`) — ใช้ใน `middleware.ts`
 *
 * Logic summary:
 *   * ผู้ใช้อยู่ในระบบได้นานด้วยการต่ออายุ session โดยไม่ต้องกรอกรหัสใหม่ จึงบันทึกจาก
 *     การเปิดแอปด้วย ไม่ใช่เฉพาะตอนล็อกอิน (เจ้าของตัดสิน)
 *   * จำกัดไม่ให้เขียนถี่: จำไว้ในคุกกี้ค่า `userId:epochMs` — เบราว์เซอร์หนึ่งบันทึก
 *     ไม่เกินครั้งละ 12 ชม. ต่อบัญชี
 *   * อ่านคุกกี้ไม่ออก / เป็นของบัญชีอื่น / เวลาอยู่ในอนาคต = บันทึกใหม่
 *   * คุกกี้นี้ไม่ใช้ตัดสินสิทธิ์ใดๆ — ผู้ใช้แก้เองได้ก็กระทบแค่เวลาของบัญชีตัวเอง
 */

/** ชื่อคุกกี้กันการบันทึกถี่ */
export const LAST_ACTIVE_COOKIE = "aga_last_active";

/** ระยะห่างขั้นต่ำระหว่างการบันทึก 2 ครั้ง (12 ชม. · หน่วยวินาที) — ใช้เป็น maxAge ของคุกกี้ด้วย */
export const LAST_ACTIVE_MAX_AGE_SECONDS = 12 * 60 * 60;

/** ค่าคุกกี้ของการบันทึกครั้งนี้ */
export function buildCookieValue(userId: string, now: number): string {
  return `${userId}:${now}`;
}

/** ถึงเวลาบันทึกใหม่หรือยัง (`now` = epoch มิลลิวินาที) */
export function shouldTouch(
  cookieValue: string | undefined,
  userId: string,
  now: number,
): boolean {
  if (!cookieValue) return true;

  const separator = cookieValue.lastIndexOf(":");
  if (separator < 0 || cookieValue.slice(0, separator) !== userId) return true;

  const stamp = cookieValue.slice(separator + 1);
  if (!/^\d+$/.test(stamp)) return true;

  const age = now - Number(stamp);
  return age < 0 || age >= LAST_ACTIVE_MAX_AGE_SECONDS * 1000;
}
