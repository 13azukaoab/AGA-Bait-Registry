/**
 * คะแนนความพึงพอใจ 1–5 แบบดาว (v0.15.2)
 * - role=radiogroup · ดาวแต่ละดวง role=radio พร้อม aria-label · roving tabindex · ลูกศร (←↓ ลด · →↑ เพิ่ม) เลื่อน+ตั้งค่า
 * - hover/focus โชว์ป้ายคำอธิบาย (1 ไม่พอใจมาก … 5 พอใจมาก) · คลิกดาวเดิมซ้ำ = ล้างคะแนน
 * - สีดาวใช้ token --warn (สว่าง) / --border-strong (ไม่สว่าง) · ค่าที่ส่งออก 1–5 หรือ null เหมือนเดิม
 */
import { useRef, useState } from "react";

import { cx } from "@/components/ui";

export const SCORE_LABELS: Record<number, string> = { 1: "ไม่พอใจมาก", 2: "ไม่พอใจ", 3: "เฉยๆ", 4: "พอใจ", 5: "พอใจมาก" };

export function ScoreStars({
  value,
  onChange,
  disabled,
  labelledBy,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  disabled?: boolean;
  labelledBy: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const shown = hover ?? value;
  const tabbable = value ?? 1;

  const move = (n: number) => {
    const next = Math.min(5, Math.max(1, n));
    onChange(next);
    refs.current[next - 1]?.focus();
  };

  return (
    <div>
      <div role="radiogroup" aria-labelledby={labelledBy} className="mt-2 flex gap-1" onMouseLeave={() => setHover(null)}>
        {[1, 2, 3, 4, 5].map((n) => {
          const lit = shown !== null && n <= shown;
          return (
            <button
              key={n}
              ref={(el) => {
                refs.current[n - 1] = el;
              }}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${n} ดาว · ${SCORE_LABELS[n]}`}
              tabIndex={n === tabbable ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(value === n ? null : n)}
              onMouseEnter={() => setHover(n)}
              onFocus={() => setHover(n)}
              onBlur={() => setHover(null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                  e.preventDefault();
                  move(n + 1);
                } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                  e.preventDefault();
                  move(n - 1);
                }
              }}
              className="flex size-11 cursor-pointer items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false" className={cx("transition-colors", lit ? "text-warn" : "text-border-strong")}>
                <path
                  d="m12 17.75-6.172 3.245 1.179-6.873-4.993-4.867 6.9-1.002L12 2l3.086 6.253 6.9 1.002-4.993 4.867 1.179 6.873z"
                  fill={lit ? "currentColor" : "none"}
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          );
        })}
      </div>
      <div className="mt-1 min-h-[18px] text-[12px] text-fg-muted" aria-live="polite">
        {shown ? `${shown} · ${SCORE_LABELS[shown]}` : disabled ? "" : "แตะดาวเพื่อให้คะแนน · แตะซ้ำเพื่อล้าง"}
      </div>
    </div>
  );
}
