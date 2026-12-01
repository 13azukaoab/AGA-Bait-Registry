"use client";

/**
 * ตำแหน่งของรายการเด้ง (dropdown) ที่วาดผ่าน portal ด้วย position: fixed ใต้ช่องกรอก
 * คำนวณตอนเปิดและทุกครั้งที่มีการเลื่อน (รวมเลื่อนในกล่องตาราง) / ย่อขยายจอ รายการจึงเกาะช่องเสมอ
 * ที่ว่างด้านล่างไม่พอ (< 260px) และด้านบนกว้างกว่า → พลิกขึ้นด้านบน
 */
import { useLayoutEffect, useState, type RefObject } from "react";

export type AnchoredBox = { left: number; width: number; top?: number; bottom?: number };

export function useAnchoredBox(
  anchor: RefObject<HTMLElement | null>,
  open: boolean,
  minWidth = 280,
): AnchoredBox | null {
  const [box, setBox] = useState<AnchoredBox | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const el = anchor.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const width = Math.min(Math.max(r.width, minWidth), window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      const below = window.innerHeight - r.bottom;
      const flipUp = below < 260 && r.top > below;
      setBox(
        flipUp ? { left, width, bottom: window.innerHeight - r.top + 2 } : { left, width, top: r.bottom + 2 },
      );
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor, open, minWidth]);

  return box;
}
