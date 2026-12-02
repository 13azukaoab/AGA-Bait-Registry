/**
 * historyLoad — ตัวคุมการโหลดประวัติให้ "ไม่ค้าง" (pure — ทดสอบได้)
 *
 * Logic summary:
 *   * ห่อฟังก์ชันโหลดด้วย try/catch + เวลาสูงสุด (timeout) → ผลลัพธ์มีแค่ ข้อมูล / "denied" / "error" เสมอ
 *   * "error" = เครือข่ายล้ม / โหลดไม่สำเร็จ / หมดเวลา → หน้าต่างขึ้นข้อความ + ปุ่มลองใหม่ (ไม่วนยิงซ้ำเอง)
 *   * "denied" = ไม่มีสิทธิ์อ่าน (รหัส 42501 / 401 / 403) → ข้อความแจ้งสิทธิ์
 */
export type HistoryLoadResult<T> = T | "denied" | "error";

export const HISTORY_TIMEOUT_MS = 20_000;

/** error จาก PostgREST ที่แปลว่า "ไม่มีสิทธิ์" (ไม่ใช่เครือข่ายล้ม) */
export function isPermissionError(err: { code?: string | null; status?: number | null } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42501" || err.status === 401 || err.status === 403;
}

export async function guardedLoad<T>(
  load: () => Promise<T | "denied" | "error">,
  timeoutMs: number = HISTORY_TIMEOUT_MS,
): Promise<HistoryLoadResult<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"error">((resolve) => {
    timer = setTimeout(() => resolve("error"), timeoutMs);
  });
  try {
    return await Promise.race([load(), timeout]);
  } catch {
    return "error";
  } finally {
    if (timer) clearTimeout(timer);
  }
}
