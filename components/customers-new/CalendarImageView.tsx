"use client";

/**
 * CalendarImageView — หน้าตาปฏิทิน "สำหรับถ่ายเป็นรูป" (ปุ่มคัดลอกหน้าตารางปฏิทิน)
 *
 * Logic summary:
 *   * วางนอกจอ ความกว้างคงที่ (ไม่ขึ้นกับขนาดหน้าจอ/มือถือ) แล้วให้ `captureCalendarPng` ถ่าย
 *   * หัวรูป = ชื่อ + ตัวกรอง + ยอดรวม · ไม่มีปุ่ม/ตัวกรองของหน้า
 *   * แสดง "ชื่อลูกค้าเต็มทุกงาน" (เจ้าของยอมรับเรื่อง PDPA สำหรับกลุ่มภายใน — 2 ธ.ค. 2026) ไม่ตัดบรรทัด ไม่ซ่อนเป็น +N
 *   * สีอ้าง CSS variable ทั้งหมด → ตามธีมที่ใช้อยู่ตอนกด
 */
import { forwardRef } from "react";

import { tierGroupOf, type CalendarJob, type TierGroup } from "./calendar";

const WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"] as const;

function tierStyle(group: TierGroup | null) {
  if (!group) return { background: "var(--surface-3)", color: "var(--fg-muted)", borderLeftColor: "var(--border-strong)" };
  return {
    background: `var(--tier-${group}-soft)`,
    color: `var(--tier-${group}-ink)`,
    borderLeftColor: `var(--tier-${group})`,
  };
}

export const CalendarImageView = forwardRef<
  HTMLDivElement,
  {
    title: string;
    total: number;
    weeks: (string | null)[][];
    byDay: Map<string, CalendarJob[]>;
  }
>(function CalendarImageView({ title, total, weeks, byDay }, ref) {
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed -left-[10000px] top-0 w-[1100px] bg-surface p-5 text-fg"
    >
      <div className="mb-3 flex items-baseline gap-3">
        <span className="text-[18px] font-semibold">{title}</span>
        <span className="ml-auto whitespace-nowrap text-[13px] text-fg-muted">รวม {total} งาน</span>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {WEEKDAYS.map((w) => (
          <div key={w} className="pb-0.5 text-center text-[13px] font-semibold text-fg-muted">
            {w}
          </div>
        ))}
        {weeks.flatMap((week, wi) =>
          week.map((iso, ci) => {
            if (!iso) return <div key={`${wi}-${ci}`} />;
            const list = byDay.get(iso) ?? [];
            const day = Number(iso.slice(8, 10));
            const weekend = ci === 0 || ci === 6;
            return (
              <div
                key={iso}
                className={`min-h-[96px] min-w-0 rounded-[7px] border border-border bg-surface px-1.5 pb-1.5 pt-1 ${weekend ? "border-dashed" : ""}`}
              >
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] font-semibold">{day}</span>
                  {list.length > 0 ? <span className="text-[14px] font-bold">{list.length} ราย</span> : null}
                </div>
                <div className="mt-1 flex flex-col gap-0.5">
                  {list.map((j) => (
                    <span
                      key={j.id}
                      className="block break-words rounded-[4px] border-l-[3px] px-1 text-[12px] leading-[1.45]"
                      style={tierStyle(tierGroupOf(j.tier))}
                    >
                      {j.time ? <b className="mr-[3px] font-bold tabular-nums">{j.time}</b> : null}
                      {j.customerName}
                    </span>
                  ))}
                </div>
              </div>
            );
          }),
        )}
      </div>
    </div>
  );
});
