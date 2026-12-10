"use client";

/**
 * VisitTypeSwitch — "การเข้าครั้งนี้: [บริการประจำเดือน] [ติดตามผล AG อย่างเดียว]" บนสุดของฟอร์ม /service
 * ตรรกะ/กติกาอยู่ที่ visitSwitch.ts (แบบ ก · เจ้าของอนุมัติ 10 ธ.ค. 2026) · ตัวนี้เป็นแค่ UI ปุ่มกลุ่ม (radiogroup)
 *   * ปุ่มทั้งสองกดได้เสมอ (v0.14.5 — รับงานต่อมา ไม่รู้ว่ามีกล่อง AG เดิมไหม จึงไม่ปิดปุ่มติดตามผลแม้ไม่มีกล่องค้าง/ยังไม่ตั้งสถานี)
 */
import { cx } from "@/components/ui/cx";

import { HINT, SECTION } from "./styles";
import type { EntryMode } from "./visitSwitch";

const OPTION =
  "min-h-11 flex-1 cursor-pointer rounded-lg border px-3 py-2 text-left text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent";

export function VisitTypeSwitch({ mode, onSelect }: { mode: EntryMode; onSelect: (mode: EntryMode) => void }) {
  return (
    <section className={cx(SECTION, "py-2.5")} aria-label="การเข้าครั้งนี้" data-field="visit-mode">
      <h3 id="visit-mode-title" className="m-0 mb-1.5 text-[13px] font-semibold">
        การเข้าครั้งนี้
      </h3>
      <div role="radiogroup" aria-labelledby="visit-mode-title" className="flex flex-col gap-2 sm:flex-row">
        {(
          [
            { value: "routine", label: "บริการประจำเดือน", sub: "IG/IC + กล่อง AG (ถ้ามี)" },
            { value: "follow_up", label: "ติดตามผล AG อย่างเดียว", sub: "ไม่ได้ทำ IG/IC" },
          ] as const
        ).map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={mode === o.value}
            onClick={() => onSelect(o.value)}
            className={cx(
              OPTION,
              mode === o.value ? "border-accent bg-accent-soft font-semibold text-accent-strong" : "border-border-strong bg-surface text-fg hover:bg-surface-2",
            )}
          >
            <span className="block">{o.label}</span>
            <small className="block font-normal text-fg-muted">{o.sub}</small>
          </button>
        ))}
      </div>
      <p className={cx(HINT, "mt-1.5")}>
        {mode === "follow_up"
          ? "ซ่อนส่วน IG/IC ทั้งหมด เหลือกล่อง AG · วันที่/ทีม/เวลาที่กรอกไว้ยังอยู่ · บันทึกแบบเดียวกับหน้ากล่อง AG นอกรอบ"
          : "เปิดฟอร์มกรอกแล้วเพิ่งรู้ว่าใบงานเป็นติดตามผล AG อย่างเดียว กดสลับได้เลย ไม่ต้องเริ่มใหม่"}
      </p>
    </section>
  );
}
