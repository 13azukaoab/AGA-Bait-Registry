"use client";

/**
 * เตือนก่อนออกจากหน้า /customers/new เมื่อมีแถวที่ยังไม่บันทึก
 *
 * Logic summary:
 *   * count = จำนวนแถวค้าง (countUnsavedCustomers) · count = 0 → ไม่ผูก listener ใด ๆ (บันทึกสำเร็จแล้ว count ลด → ถอดเอง)
 *   * ปิดแท็บ/รีเฟรช/พิมพ์ URL: `beforeunload` (เบราว์เซอร์แสดงกล่องยืนยันของตัวเอง ข้อความกำหนดเองไม่ได้)
 *   * คลิกลิงก์ในแอป (เมนู ฯลฯ): ดักคลิกที่ <a> ตอน capture บน document — ทำงานก่อน Next Link จึงยกเลิกได้
 *     ข้ามเมื่อ: กดคู่ ctrl/meta/shift/alt, คลิกปุ่มไม่ใช่ซ้าย, target=_blank, download, ลิงก์ข้ามโดเมน, ลิงก์ไปหน้า/ query เดิม
 *   * เปลี่ยนเดือน: ใช้ confirmLeave() ก่อน router.push
 *   * ไม่บันทึกอัตโนมัติ ไม่เก็บ localStorage · ปุ่มย้อนกลับของเบราว์เซอร์ (popstate) ไม่ดัก — มีแค่ beforeunload ตอนปิด/รีเฟรช
 */
import { useCallback, useEffect } from "react";

export function leaveMessage(count: number): string {
  return `มี ${count} แถวยังไม่บันทึก — ออกจากหน้านี้ข้อมูลจะหาย`;
}

export type AnchorLike = {
  href: string;
  target?: string;
  download?: boolean;
};

/** ลิงก์นี้ควรถูกดักเตือนไหม (pure — แยกมาเทส) */
export function shouldGuardLink(
  a: AnchorLike,
  ev: { button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean },
  current: { origin: string; pathname: string; search: string },
): boolean {
  if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return false;
  if (a.download) return false;
  if (a.target && a.target !== "_self") return false;
  let url: URL;
  try {
    url = new URL(a.href, current.origin);
  } catch {
    return false;
  }
  if (url.origin !== current.origin) return false;
  if (url.pathname === current.pathname && url.search === current.search) return false; // หน้าเดิม/แค่ #hash
  return true;
}

/** ผูกตัวเตือนเมื่อ count > 0 · คืนฟังก์ชัน confirmLeave() ให้ใช้ก่อนทำอะไรที่ทำให้ออกจากหน้า (เช่นเปลี่ยนเดือน) */
export function useLeaveGuard(count: number): () => boolean {
  useEffect(() => {
    if (count <= 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // เบราว์เซอร์บางตัวต้องมี
    };
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!el) return;
      const loc = window.location;
      const guard = shouldGuardLink(
        { href: el.href, target: el.target, download: el.hasAttribute("download") },
        e,
        { origin: loc.origin, pathname: loc.pathname, search: loc.search },
      );
      if (guard && !window.confirm(leaveMessage(count))) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [count]);

  return useCallback(() => count <= 0 || window.confirm(leaveMessage(count)), [count]);
}
