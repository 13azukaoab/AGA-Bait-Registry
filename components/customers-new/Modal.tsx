"use client";

/**
 * Modal — กล่องโต้ตอบกลางจอ (ใช้ <dialog> ของเบราว์เซอร์: โฟกัสถูกกักในกล่อง, Esc ปิดได้, ฉากหลังกั้นการกด)
 * ปิดด้วยปุ่ม ✕ / Esc / กดฉากหลัง · ของใช้เฉพาะหน้าเปิดงาน (ถ้าจะใช้ซ้ำหลายหน้า แจ้ง FE ย้ายไป components/ui)
 *
 * เลย์เอาต์ (v0.13.5): กล่องสูงไม่เกินจอ (100dvh − 24px) เป็น flex คอลัมน์ · หัวกล่อง + แถบปุ่มล่าง (`footer`) อยู่กับที่
 * เลื่อนได้จุดเดียวคือเนื้อหากลาง (เดิมใช้ max-h 70vh ในกล่องที่ยังเลื่อนได้เองด้วย จึงเห็น scroll bar ซ้อน 2 ชั้น)
 */
import { useEffect, useRef, type ReactNode } from "react";

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  /** แถบท้ายกล่อง (เช่น ปุ่มปิด) — อยู่นอกพื้นที่เลื่อน เห็นตลอด */
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (dlg && !dlg.open) dlg.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        // คลิกที่ตัว dialog เอง (= ฉากหลัง) ปิด · คลิกในเนื้อหาไม่ปิด
        if (e.target === ref.current) ref.current?.close();
      }}
      aria-labelledby="modal-title"
      className="m-auto max-h-[calc(100dvh-24px)] w-[min(640px,calc(100vw-24px))] flex-col overflow-hidden rounded-xl open:flex border border-border bg-surface p-0 text-fg shadow-[var(--shadow)] backdrop:bg-black/40"
    >
      <div className="flex shrink-0 items-start gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 id="modal-title" className="m-0 text-[15px] font-semibold">
            {title}
          </h2>
          {subtitle ? <p className="m-0 mt-0.5 text-[12px] text-fg-muted">{subtitle}</p> : null}
        </div>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          aria-label="ปิด"
          className="cursor-pointer rounded px-2 py-0.5 text-fg-muted hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
      {footer ? <div className="shrink-0">{footer}</div> : null}
    </dialog>
  );
}
