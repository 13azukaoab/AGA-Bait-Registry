/**
 * คะแนนความพึงพอใจ 1–5 แบบดาว (v0.15.2)
 * - ระบายสี "หลังคลิกเท่านั้น" (เจ้าของสั่ง: คลิกแล้วค่อยระบาย ไม่เอาชี้แล้วระบาย) · ชี้เมาส์ = เคอร์เซอร์มือ + วงจางๆ เท่านั้น ไม่เปลี่ยนสีดาว/ป้าย
 * - ดาวที่เลือก = เติมสีเหลืองอำพันทึบ + ขอบเข้มขึ้น · ที่ไม่ติด = เส้นขอบเทาไม่เติม · ป้ายใต้ดาวแสดงความหมายของค่าที่เลือก
 * - role=radiogroup · roving tabindex · ลูกศรเลื่อน+ตั้งค่า · คลิกดาวเดิมซ้ำ = ล้างคะแนน · ค่าที่ส่งออก 1–5 หรือ null
 */
import { useRef } from "react";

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
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabbable = value ?? 1;

  const move = (n: number) => {
    const next = Math.min(5, Math.max(1, n));
    onChange(next);
    refs.current[next - 1]?.focus();
  };

  return (
    <div>
      <div role="radiogroup" aria-labelledby={labelledBy} className="mt-2 flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => {
          const lit = value !== null && n <= value;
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
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                  e.preventDefault();
                  move(n + 1);
                } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                  e.preventDefault();
                  move(n - 1);
                }
              }}
              className="flex size-11 cursor-pointer items-center justify-center rounded-lg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
            >
              <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false">
                <path
                  d="m12 17.75-6.172 3.245 1.179-6.873-4.993-4.867 6.9-1.002L12 2l3.086 6.253 6.9 1.002-4.993 4.867 1.179 6.873z"
                  style={{
                    fill: lit ? "var(--warn)" : "none",
                    stroke: lit ? "color-mix(in srgb, var(--warn) 70%, var(--fg))" : "var(--fg-faint)",
                  }}
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          );
        })}
      </div>
      <div className="mt-1 min-h-[18px] text-[12px] text-fg-muted" aria-live="polite">
        {value ? `${value} · ${SCORE_LABELS[value]}` : disabled ? "" : "แตะดาวเพื่อให้คะแนน · แตะซ้ำเพื่อล้าง"}
      </div>
    </div>
  );
}
