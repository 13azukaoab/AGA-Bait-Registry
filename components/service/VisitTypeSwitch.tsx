"use client";

/**
 * VisitTypeSwitch — "การเข้าครั้งนี้: [บริการประจำเดือน] [ติดตามผล AG อย่างเดียว]" บนสุดของฟอร์ม /service
 * ตรรกะ/กติกาอยู่ที่ visitSwitch.ts (แบบ ก · เจ้าของอนุมัติ 10 ธ.ค. 2026) · ตัวนี้เป็นแค่ UI ปุ่มกลุ่ม (radiogroup)
 *   * ปุ่มปิด = aria-disabled (โฟกัสได้ อ่านเหตุผลได้) กดแล้วไม่เปลี่ยน · มีลิงก์ "ติดกล่อง AG ใหม่ในบริการประจำเดือน" เมื่อไม่มีกล่องค้าง
 */
import { cx } from "@/components/ui/cx";

import { HINT, SECTION } from "./styles";
import type { EntryMode } from "./visitSwitch";

const OPTION =
  "min-h-11 flex-1 cursor-pointer rounded-lg border px-3 py-2 text-left text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent";

export function VisitTypeSwitch({
  mode,
  disabledReason,
  onSelect,
  onGoToAg,
}: {
  mode: EntryMode;
  /** เหตุผลที่ปุ่มติดตามผลปิด (null = เปิด) */
  disabledReason: string | null;
  onSelect: (mode: EntryMode) => void;
  /** ลิงก์ "ติดกล่อง AG ใหม่ในบริการประจำเดือน" — เลื่อนไปส่วนกล่อง AG */
  onGoToAg: () => void;
}) {
  const followDisabled = disabledReason !== null;
  return (
    <section className={cx(SECTION, "py-2.5")} aria-label="การเข้าครั้งนี้" data-field="visit-mode">
      <h3 id="visit-mode-title" className="m-0 mb-1.5 text-[13px] font-semibold">
        การเข้าครั้งนี้
      </h3>
      <div role="radiogroup" aria-labelledby="visit-mode-title" className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          role="radio"
          aria-checked={mode === "routine"}
          onClick={() => onSelect("routine")}
          className={cx(
            OPTION,
            mode === "routine" ? "border-accent bg-accent-soft font-semibold text-accent-strong" : "border-border-strong bg-surface text-fg hover:bg-surface-2",
          )}
        >
          <span className="block">บริการประจำเดือน</span>
          <small className="block font-normal text-fg-muted">IG/IC + กล่อง AG (ถ้ามี)</small>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === "follow_up"}
          aria-disabled={followDisabled || undefined}
          onClick={() => {
            if (!followDisabled) onSelect("follow_up");
          }}
          className={cx(
            OPTION,
            mode === "follow_up" ? "border-accent bg-accent-soft font-semibold text-accent-strong" : "border-border-strong bg-surface text-fg hover:bg-surface-2",
            followDisabled && "cursor-not-allowed opacity-60 hover:bg-surface",
          )}
        >
          <span className="block">ติดตามผล AG อย่างเดียว</span>
          <small className="block font-normal text-fg-muted">ไม่ได้ทำ IG/IC</small>
        </button>
      </div>
      {followDisabled ? (
        <p className={cx(HINT, "mt-1.5")}>
          <span aria-hidden="true">🔒 </span>
          {disabledReason}
          {mode === "routine" ? (
            <>
              {" · "}
              <button type="button" onClick={onGoToAg} className="cursor-pointer text-accent-strong underline">
                ติดกล่อง AG ใหม่ในบริการประจำเดือน
              </button>
              {" · ติดกล่องนอกรอบใช้หน้า “กล่อง AG นอกรอบ” (/bait)"}
            </>
          ) : null}
        </p>
      ) : (
        <p className={cx(HINT, "mt-1.5")}>
          {mode === "follow_up"
            ? "ซ่อนส่วน IG/IC ทั้งหมด เหลือกล่อง AG · วันที่/ทีม/เวลาที่กรอกไว้ยังอยู่ · บันทึกแบบเดียวกับหน้ากล่อง AG นอกรอบ"
            : "เปิดฟอร์มกรอกแล้วเพิ่งรู้ว่าใบงานเป็นติดตามผล AG อย่างเดียว กดสลับได้เลย ไม่ต้องเริ่มใหม่"}
        </p>
      )}
    </section>
  );
}
