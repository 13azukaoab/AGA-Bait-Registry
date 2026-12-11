"use client";

/**
 * CalendarTab — แท็บ "ปฏิทิน" (host + admin + recorder · อ่านอย่างเดียว)
 *
 * Logic summary:
 *   * อ่านตาราง `appointments` ตรงๆ (กรอง `appt_date` ในเดือนที่เลือก · แบ่งหน้าด้วย `.range` · RLS กำหนดว่าเห็นแถวไหน)
 *   * ปฏิทินรายเดือน: แต่ละวันแสดงจำนวนงานที่นัดไว้ (นับทุกแถวที่มีวันนัด รวม "ทำแล้ว") · กดวัน = ดูรายการของวันนั้นแยกตามทีม
 *   * เฟส 1 ไม่มีเพดานงาน / แผนรายสัปดาห์ / ใบงาน / สรุป / โซน (เป็นเฟส 2) — ไม่มีปุ่มแก้ไขใดๆ ในแท็บนี้
 *   * เริ่มต้นเลือก "วันนี้" ถ้าอยู่ในเดือนที่ดู ไม่งั้นเลือกวันแรกที่มีงาน · โหลดไม่ได้ = แจ้งข้อผิดพลาด + ปุ่มลองใหม่
 *   * จอแคบ: ช่องวันกะทัดรัด 7 คอลัมน์ ไม่ทำให้หน้าเลื่อนซ้ายขวา (กล่องกริดมี overflow-x-auto เป็นด่านสำรอง)
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useMemo, useState } from "react";

import { Alert, Button, cx } from "@/components/ui";
import { monthChoices, monthLabel } from "@/lib/service/months";

import { fetchCalendar } from "./data";
import {
  KIND_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  appointmentErrorMessage,
  calendarCells,
  countByDay,
  formatDateWithWeekday,
  groupByTeam,
  statusOf,
  trimTime,
} from "./rules";
import type { CalendarItem, TeamOption } from "./types";

const WEEKDAY_HEAD = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."] as const;

export function CalendarTab({
  supabase,
  teams,
  currentMonth,
  today,
}: {
  supabase: SupabaseClient;
  teams: readonly TeamOption[];
  currentMonth: string;
  today: string;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState("");

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError("");
    void fetchCalendar(supabase, month).then((res) => {
      if (stale) return;
      setLoading(false);
      if (!res.ok) {
        setItems([]);
        setError(appointmentErrorMessage(res.error));
        return;
      }
      setItems(res.items);
      setTruncated(res.truncated);
      setSelected((cur) => {
        if (cur.startsWith(month)) return cur;
        if (today.startsWith(month)) return today;
        return res.items[0]?.appt_date ?? "";
      });
    });
    return () => {
      stale = true;
    };
  }, [supabase, month, reloadKey, today]);

  const counts = useMemo(() => countByDay(items), [items]);
  const cells = useMemo(() => calendarCells(month), [month]);
  const maxCount = useMemo(() => Math.max(1, ...counts.values()), [counts]);
  const dayItems = useMemo(() => items.filter((i) => i.appt_date === selected), [items, selected]);
  const groups = useMemo(() => groupByTeam(dayItems, teams), [dayItems, teams]);
  const teamCode = useMemo(() => new Map(teams.map((t) => [t.id, t.code])), [teams]);

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="cal-month" className="text-[11px] text-fg-muted">
            เดือน
          </label>
          <select
            id="cal-month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="min-h-11 min-w-[200px] rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            {monthChoices(currentMonth).map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
                {m === currentMonth ? " (เดือนนี้)" : ""}
              </option>
            ))}
          </select>
        </div>
        <p className="m-0 basis-full text-[12px] text-fg-muted sm:flex-1 sm:basis-0">
          ตัวเลขในแต่ละวัน = งานที่นัดไว้ (รวมทำแล้ว) · ดูอย่างเดียว แก้นัดที่แท็บ “โทรนัด”
        </p>
        <span className="num text-[12.5px] text-fg-muted">{loading ? "กำลังโหลด…" : `นัดทั้งเดือน ${items.length.toLocaleString("en-US")} งาน`}</span>
      </div>

      {truncated ? (
        <Alert variant="warn" title="รายการยาวเกินกว่าจะโหลดครบ" className="mt-3">
          โหลดนัดได้ไม่ครบทั้งเดือน — ตัวเลขบางวันอาจต่ำกว่าจริง แจ้งผู้ดูแลระบบ
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="danger" title="โหลดปฏิทินไม่ได้" className="mt-3">
          <p className="m-0">{error}</p>
          <Button className="mt-2 min-h-11" onClick={() => setReloadKey((k) => k + 1)}>
            ลองใหม่
          </Button>
        </Alert>
      ) : (
        <>
          <section aria-label={`ปฏิทิน ${monthLabel(month)}`} className="mt-3 rounded-xl border border-border bg-surface p-3">
            <h2 className="m-0 mb-2 text-[14px] font-semibold">{monthLabel(month)}</h2>
            <div className="overflow-x-auto">
              <div className="grid grid-cols-7 gap-1" role="grid" aria-busy={loading}>
                {WEEKDAY_HEAD.map((w) => (
                  <div key={w} role="columnheader" className="py-1 text-center text-[11.5px] font-semibold text-fg-muted">
                    {w}
                  </div>
                ))}
                {cells.map((d, i) =>
                  d === null ? (
                    <div key={`b${i}`} aria-hidden="true" className="min-h-[56px] rounded-lg border border-dashed border-border sm:min-h-[72px]" />
                  ) : (
                    <DayCell
                      key={d}
                      date={d}
                      count={counts.get(d) ?? 0}
                      max={maxCount}
                      isToday={d === today}
                      selected={d === selected}
                      onSelect={() => setSelected(d)}
                    />
                  ),
                )}
              </div>
            </div>
          </section>

          <section aria-live="polite" className="mt-3 rounded-xl border border-border bg-surface p-3" data-clarity-mask="True">
            {selected ? (
              <>
                <h2 className="m-0 mb-2 text-[14px] font-semibold">
                  {formatDateWithWeekday(selected)} · <span className="num">{dayItems.length}</span> งาน
                </h2>
                {dayItems.length === 0 ? (
                  <p className="m-0 text-[13px] text-fg-muted">ไม่มีงานที่นัดในวันนี้</p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {groups.map((g) => (
                      <div key={g.teamId || "none"} className="rounded-lg border border-border bg-surface-2 p-2.5">
                        <h3 className="m-0 mb-1.5 flex items-center gap-2 text-[13px] font-semibold">
                          {g.teamId ? `ทีม ${teamCode.get(g.teamId) ?? "?"}` : "ยังไม่ระบุทีม"}
                          <span className="num text-[12px] font-normal text-fg-muted">{g.items.length} งาน</span>
                        </h3>
                        <ol className="m-0 flex list-none flex-col gap-1 p-0">
                          {g.items.map((it) => (
                            <li key={it.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]">
                              <span className="num w-[52px] flex-none text-fg-muted">{trimTime(it.appt_time) || "—"}</span>
                              <span className="min-w-0 break-words font-medium">{it.customer_name}</span>
                              <span className="num text-fg-muted">{it.contract_no}</span>
                              {it.kind !== "routine" ? <span className="rounded-full bg-surface-3 px-2 py-px text-[11px] text-fg-muted">{KIND_LABEL[it.kind]}</span> : null}
                              {statusOf(it) === "done" ? (
                                <span className={cx("rounded-full px-2 py-px text-[11px]", STATUS_TONE.done)}>{STATUS_LABEL.done}</span>
                              ) : null}
                            </li>
                          ))}
                        </ol>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="m-0 text-[13px] text-fg-muted">{loading ? "กำลังโหลด…" : "เดือนนี้ยังไม่มีงานที่นัดไว้ — เลือกวันเพื่อดูรายการ"}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function DayCell({
  date,
  count,
  max,
  isToday,
  selected,
  onSelect,
}: {
  date: string;
  count: number;
  max: number;
  isToday: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${formatDateWithWeekday(date)} ${count} งาน`}
      className={cx(
        "flex min-h-[56px] min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-1 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent sm:min-h-[72px] sm:px-1.5",
        selected ? "border-2 border-accent bg-accent-soft" : "border-border bg-surface hover:border-accent",
      )}
    >
      <span className={cx("num text-[12.5px] font-bold", isToday ? "rounded-md bg-accent px-1.5 text-accent-fg" : "text-fg")}>{Number(date.slice(8, 10))}</span>
      {count > 0 ? (
        <>
          <span className="num text-[11.5px] font-semibold text-accent-strong">
            {count}
            <span className="hidden sm:inline"> งาน</span>
          </span>
          <span aria-hidden="true" className="mt-auto hidden h-1 w-full overflow-hidden rounded-full bg-surface-3 sm:block">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((count / max) * 100)}%` }} />
          </span>
        </>
      ) : null}
    </button>
  );
}
