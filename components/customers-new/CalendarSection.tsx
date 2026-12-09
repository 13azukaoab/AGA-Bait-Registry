"use client";

/**
 * CalendarSection — ปฏิทินงานรายวันของเดือนที่เลือก (mockup `docs/mockup/admin-add-customer.html` ส่วน "ปฏิทินงานรายวัน")
 *
 * Logic summary:
 *   * รับรายการงาน (`CalendarJob`) ที่หน้าหลักแปลงมาแล้ว · จัดลงวัน/เรียงเวลา/กรองด้วย `calendar.ts` (pure)
 *   * ช่องวัน = ปุ่ม (aria-label "วันที่ · N งาน") · พื้นไล่เฉดตามจำนวนงาน (heat) · แต่ละงาน 1 บรรทัด "เวลา + ชื่อ" แถบสี Tier
 *   * กดวัน → popup (`Modal`) แสดงงานทั้งวัน · Esc/✕/กดฉากหลังปิด · โฟกัสกลับที่ช่องวันเดิม (<dialog> คืนให้เอง)
 *   * จอแคบ (<=620px): ช่องย่อเหลือวันที่ + จำนวน + จุดสี (ไม่โชว์ชื่อ) กันเลื่อนแนวนอน — ดูชื่อทั้งหมดใน popup
 *   * ตัวกรองทุกตัว (ประเภทงาน · ขนาด Tier · เขต/สาขา/ทีม) มีผลเท่ากัน: ช่องวัน ยอดรวม แบนเนอร์รอนัด (HQ 2 ธ.ค. 2026)
 *   * ตัวกรอง เขต/สาขา/ทีม (`calendarFilters.ts`) อยู่ใน URL (`?zone&branch&team`) — หน้าหลักเป็นคนเขียน URL ส่งค่ามาทาง `urlFilter`
 *     ยอดรวม/แบนเนอร์รอนัด/จำนวนต่อวัน ตามตัวกรองกลุ่มนี้ทั้งหมด
 *   * สีทั้งหมดอ้าง CSS variable (heat ผสมจาก --accent กับ --surface ด้วย color-mix · ไม่มี hex)
 */
import { createPortal } from "react-dom";
import { useCallback, useMemo, useRef, useState } from "react";

import { Button, Chip, Field, TierBadge, Toast, cx } from "@/components/ui";
import { formatDmy } from "@/lib/dates/dmy";
import { monthLabel } from "@/lib/service/months";

import {
  buildMonthWeeks,
  filterJobs,
  groupJobsByDay,
  heatLevel,
  tierGroupOf,
  type CalendarFilter,
  type CalendarJob,
  type TierGroup,
} from "./calendar";
import {
  applyLocationChange,
  branchChoicesForZone,
  filterJobsByLocation,
  normalizeLocationFilter,
  teamFilterOptions,
  type LocationFilter,
} from "./calendarFilters";
import { CalendarImageView } from "./CalendarImageView";
import {
  calendarImageFileName,
  calendarImageTitle,
  captureCalendarPng,
  deliverCalendarImage,
  downloadBlob,
  writeImageToClipboard,
} from "./calendarImage";
import { Modal } from "./Modal";
import type { MasterData } from "./types";

const WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"] as const;
/** ชื่อวันเต็มสำหรับ aria-label / หัว popup */
const WEEKDAYS_FULL = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"] as const;
const MAX_NAMES = 4;

/** สัดส่วนสี accent ผสมพื้น ต่อระดับ heat 0–4 */
const HEAT_PERCENT = [0, 9, 18, 30, 44] as const;

function heatBackground(level: 0 | 1 | 2 | 3 | 4): string {
  return level === 0 ? "var(--surface)" : `color-mix(in srgb, var(--accent) ${HEAT_PERCENT[level]}%, var(--surface))`;
}

function tierStyle(group: TierGroup | null) {
  if (!group) return { background: "var(--surface-3)", color: "var(--fg-muted)", borderLeftColor: "var(--border-strong)" };
  return {
    background: `var(--tier-${group}-soft)`,
    color: `var(--tier-${group}-ink)`,
    borderLeftColor: `var(--tier-${group})`,
  };
}

/** 'YYYY-MM-DD' → { day, weekday(0=อา) } (คำนวณแบบ UTC — เป็นวันที่ในปฏิทินล้วน) */
function dayInfo(iso: string) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return { day: d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

function dayLabel(iso: string): string {
  const { weekday } = dayInfo(iso);
  return `วัน${WEEKDAYS_FULL[weekday]}ที่ ${formatDmy(iso)}`;
}

/** ไอคอนคัดลอก (กระดาษซ้อน 2 แผ่น · เส้นแบบเดียวกับไอคอนอื่นของระบบ) */
function CopyIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="2.5" y="5" width="8" height="8.5" rx="1.5" />
      <path d="M5.5 5V3.5A1.5 1.5 0 0 1 7 2h5.5A1.5 1.5 0 0 1 14 3.5V9a1.5 1.5 0 0 1-1.5 1.5H11" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10" />
    </svg>
  );
}

function SaleChip({ type }: { type: CalendarJob["saleType"] }) {
  return type === "renew" ? (
    <span className="whitespace-nowrap rounded-[5px] px-2 py-px text-[12px] font-bold" style={{ background: "var(--renew-soft)", color: "var(--renew)" }}>
      Renew
    </span>
  ) : (
    <span className="whitespace-nowrap rounded-[5px] bg-accent-soft px-2 py-px text-[12px] font-bold text-accent-strong">New</span>
  );
}

const SALE_OPTIONS: { value: CalendarFilter["sale"]; label: string }[] = [
  { value: "all", label: "ทั้งหมด" },
  { value: "new", label: "New" },
  { value: "renew", label: "Renew" },
];
const TIER_OPTIONS: { value: CalendarFilter["tier"]; label: string }[] = [
  { value: "all", label: "ทั้งหมด" },
  { value: "s", label: "S" },
  { value: "m", label: "M" },
  { value: "l", label: "L" },
  { value: "xl", label: "XL" },
];

function SegGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  tierColor,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  tierColor?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      <span className="text-[12px] text-fg-muted">{label}</span>
      <div className="inline-flex flex-wrap gap-0.5 rounded-[9px] bg-surface-3 p-[3px] shadow-[0_0_0_1px_var(--border)]">
        {options.map((o) => {
          const on = o.value === value;
          const group = tierColor && o.value !== "all" ? (o.value as unknown as TierGroup) : null;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(o.value)}
              className={cx(
                "min-w-11 cursor-pointer rounded-[7px] px-3 py-1 text-[12.5px] leading-snug focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                on ? "font-semibold shadow-[var(--shadow)]" : "font-medium text-fg-muted hover:text-fg",
                on && !group && "bg-surface text-fg",
              )}
              style={
                group
                  ? on
                    ? { background: `var(--tier-${group})`, color: "var(--on-tier)" }
                    : { color: `var(--tier-${group})` }
                  : undefined
              }
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** เลือก เขต / สาขา / ทีม — หน้าตาเดียวกับ FilterBar ของตาราง · สูง 44px+ บนจอแคบ */
export function LocationFilters({
  value,
  master,
  jobs,
  onChange,
}: {
  value: LocationFilter;
  master: Pick<MasterData, "zones" | "branches" | "teams">;
  jobs: readonly Pick<CalendarJob, "teamIds">[];
  onChange: (next: LocationFilter) => void;
}) {
  const branches = branchChoicesForZone(master.branches, value.zoneId);
  const teams = teamFilterOptions(master.teams, jobs);
  // บนจอแคบ (<md) ช่องสูง ≥ 44px และกว้างเต็มแถว/ครึ่งแถว
  const selectClass = "max-md:min-h-11";
  return (
    <div className="flex flex-wrap items-end gap-3" role="group" aria-label="ตัวกรองเขต สาขา ทีม">
      <Field label="เขต" className="w-[120px] max-md:min-w-[140px] max-md:flex-1">
        {(c) => (
          <select
            {...c}
            className={cx(c.className, selectClass)}
            value={value.zoneId}
            onChange={(e) => onChange(applyLocationChange(value, { zoneId: e.target.value }))}
          >
            <option value="">ทั้งหมด</option>
            {master.zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="สาขา" className="w-[150px] max-md:min-w-[140px] max-md:flex-1">
        {(c) => (
          <select
            {...c}
            className={cx(c.className, selectClass)}
            value={value.branchId}
            onChange={(e) => onChange(applyLocationChange(value, { branchId: e.target.value }))}
          >
            <option value="">ทั้งหมด</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="ทีม" className="w-[170px] max-md:min-w-[140px] max-md:flex-1">
        {(c) => (
          <select
            {...c}
            className={cx(c.className, selectClass)}
            value={value.teamId}
            onChange={(e) => onChange(applyLocationChange(value, { teamId: e.target.value }))}
          >
            <option value="">ทั้งหมด</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        )}
      </Field>
    </div>
  );
}

export function CalendarSection({
  month,
  jobs,
  master,
  urlFilter,
  onFilterChange,
}: {
  month: string;
  jobs: CalendarJob[];
  master: Pick<MasterData, "zones" | "branches" | "teams">;
  /** ค่าดิบจาก URL (?zone&branch&team) — id ที่ไม่รู้จัก = ทั้งหมด */
  urlFilter: LocationFilter;
  /** หน้าหลักเขียนค่าใหม่ลง URL แล้วส่งกลับมาทาง `urlFilter` */
  onFilterChange: (next: LocationFilter) => void;
}) {
  const [filter, setFilter] = useState<CalendarFilter>({ sale: "all", tier: "all" });
  const [openDay, setOpenDay] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const { zoneId: urlZone, branchId: urlBranch, teamId: urlTeam } = urlFilter;
  const teamOptions = useMemo(() => teamFilterOptions(master.teams, jobs), [master.teams, jobs]);
  const location = useMemo(() => {
    const n = normalizeLocationFilter({ zoneId: urlZone, branchId: urlBranch, teamId: urlTeam }, master);
    // ทีมที่ไม่อยู่ในรายการให้เลือก (เช่น ทีมปิดแล้วที่ไม่มีงานในเดือนนี้) = ทั้งหมด — ให้ตรงกับที่ช่องเลือกแสดง
    return teamOptions.some((t) => t.id === n.teamId) ? n : { ...n, teamId: "" };
  }, [urlZone, urlBranch, urlTeam, master, teamOptions]);
  // ทุกตัวกรองมีผลเท่ากัน — ยอดรวม/รอนัด/นอกเดือน/ช่องวัน คิดจากรายการเดียวกัน
  const shown = useMemo(
    () => groupJobsByDay(filterJobs(filterJobsByLocation(jobs, location), filter), month),
    [jobs, location, filter, month],
  );
  const totals = shown;
  const weeks = useMemo(() => buildMonthWeeks(month), [month]);
  const filtering = filter.sale !== "all" || filter.tier !== "all";

  // ---- คัดลอกรูปปฏิทิน (ดู calendarImage.ts) ----
  const imageRef = useRef<HTMLDivElement | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [toast, setToast] = useState("");
  const [toastIcon, setToastIcon] = useState<"copy" | "download" | "warn">("copy");
  const closeToast = useCallback(() => setToast(""), []);
  const imageTitle = useMemo(
    () =>
      calendarImageTitle(month, {
        zoneName: master.zones.find((z) => z.id === location.zoneId)?.name,
        branchName: master.branches.find((b) => b.id === location.branchId)?.name,
        teamLabel: teamOptions.find((t) => t.id === location.teamId)?.label,
        sale: filter.sale,
        tier: filter.tier,
      }),
    [month, master, teamOptions, location, filter],
  );

  const copyImage = () => {
    if (capturing) return;
    setCapturing(true);
    setToast("");
    // เรียก makeBlob ทันทีใน click (ให้ ClipboardItem ได้ Promise ตั้งแต่ต้น — Safari ต้องการ)
    deliverCalendarImage({
      makeBlob: async () => {
        // รอ 2 เฟรมให้ภาพนอกจอ render ครบก่อนถ่าย
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        const node = imageRef.current;
        if (!node) throw new Error("capture-node-missing");
        return captureCalendarPng(node);
      },
      writeClipboard: writeImageToClipboard,
      download: (blob) => downloadBlob(blob, calendarImageFileName(month)),
    })
      .then((result) => {
        setToastIcon(result === "copied" ? "copy" : "download");
        setToast(
          result === "copied"
            ? "คัดลอกรูปปฏิทินแล้ว — เปิดไลน์แล้วกด Ctrl+V วางได้เลย"
            : `คัดลอกลงคลิปบอร์ดไม่ได้ จึงบันทึกเป็นไฟล์ ${calendarImageFileName(month)} แทน`,
        );
      })
      .catch(() => {
        setToastIcon("warn");
        setToast("สร้างรูปปฏิทินไม่สำเร็จ — ลองกดอีกครั้ง");
      })
      .finally(() => setCapturing(false));
  };

  const dayJobs = openDay ? (shown.byDay.get(openDay) ?? []) : [];

  return (
    <section
      aria-labelledby="cal-title"
      className="min-w-0 rounded-xl border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 max-[640px]:px-3">
        <h2 id="cal-title" className="m-0 text-[15px] font-semibold">
          ปฏิทินงานรายวัน (ตามวันที่บริการ){" "}
          <Chip tone="na" className="align-middle">
            {monthLabel(month)}
          </Chip>
        </h2>
        <span className="ml-auto text-[12px] text-fg-muted" aria-live="polite">
          รวม {totals.inMonth} งานในเดือนนี้
        </span>
        <Button variant="secondary" size="sm" loading={capturing} onClick={copyImage} className="gap-1.5">
          {capturing ? (
            "กำลังสร้างรูป…"
          ) : (
            <>
              <CopyIcon />
              คัดลอกหน้าตารางปฏิทิน
            </>
          )}
        </Button>
      </div>

      <div className="px-4 py-3 max-[640px]:px-3">
        {totals.pending > 0 || totals.outside > 0 ? (
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-r-lg border border-border border-l-4 border-l-warn bg-warn-soft px-3 py-2 text-[12.5px]">
            {totals.pending > 0 ? (
              <span>
                <b className="text-warn">รอนัดบริการ {totals.pending} งาน</b> — ยังไม่ลงวันที่บริการ จึงยังไม่ขึ้นในปฏิทิน
              </span>
            ) : null}
            {totals.outside > 0 ? (
              <span className="text-fg-muted">นัดบริการนอกเดือนนี้ {totals.outside} งาน (ไม่ขึ้นปฏิทินเดือนนี้)</span>
            ) : null}
          </div>
        ) : null}

        <div className="mb-3 flex flex-wrap items-end gap-x-5 gap-y-2">
          <SegGroup label="ประเภทงาน" value={filter.sale} options={SALE_OPTIONS} onChange={(sale) => setFilter((f) => ({ ...f, sale }))} />
          <SegGroup
            label="ขนาด (Tier)"
            value={filter.tier}
            options={TIER_OPTIONS}
            tierColor
            onChange={(tier) => setFilter((f) => ({ ...f, tier }))}
          />
          <LocationFilters value={location} master={master} jobs={jobs} onChange={onFilterChange} />
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2.5 text-[12px] text-fg-muted">
          <span>งานต่อวัน</span>
          <span className="inline-flex gap-0.5" aria-hidden="true">
            {([0, 1, 2, 3, 4] as const).map((l) => (
              <i key={l} className="block size-3.5 rounded-[3px] border border-border" style={{ background: heatBackground(l) }} />
            ))}
          </span>
          <span className="text-fg-faint">ไม่มี → หนาแน่น</span>
        </div>

        <div role="table" aria-label={`ปฏิทิน ${monthLabel(month)}`} className="min-w-0">
          <div role="row" className="grid grid-cols-7 gap-[5px] max-[620px]:gap-[3px]">
            {WEEKDAYS.map((w) => (
              <div key={w} role="columnheader" className="pb-1 pt-0.5 text-center text-[12px] font-semibold text-fg-muted">
                {w}
              </div>
            ))}
          </div>
          {weeks.map((week, wi) => (
            <div key={wi} role="row" className="mt-[5px] grid grid-cols-7 gap-[5px] max-[620px]:mt-[3px] max-[620px]:gap-[3px]">
              {week.map((iso, ci) => {
                if (!iso) return <div key={ci} role="cell" aria-hidden="true" />;
                const list = shown.byDay.get(iso) ?? [];
                const n = list.length;
                const { day, weekday } = dayInfo(iso);
                const weekend = weekday === 0 || weekday === 6;
                return (
                  <div key={ci} role="cell" className="min-w-0">
                    <button
                      type="button"
                      aria-label={`${dayLabel(iso)} ${n === 0 ? "ไม่มีงาน" : `${n} งาน`}`}
                      onClick={(e) => {
                        openerRef.current = e.currentTarget;
                        setOpenDay(iso);
                      }}
                      className={cx(
                        "grid h-full min-h-[108px] w-full min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_1fr] content-start gap-x-1.5 overflow-hidden rounded-[7px] border border-border px-1.5 pb-1.5 pt-[5px] text-left text-fg hover:outline-2 hover:-outline-offset-1 hover:outline-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                        "max-[620px]:min-h-[64px] max-[620px]:grid-cols-1 max-[620px]:grid-rows-[auto_auto_1fr] max-[620px]:px-1 max-[620px]:pb-1",
                        weekend && "border-dashed",
                      )}
                      style={{ background: heatBackground(heatLevel(n)) }}
                    >
                      <span className="self-baseline text-[12.5px] font-semibold leading-snug max-[620px]:text-[12px]">{day}</span>
                      <span className="self-baseline justify-self-end whitespace-nowrap text-[15px] font-bold leading-snug max-[620px]:justify-self-start max-[620px]:text-[13px]">
                        {n > 0 ? (
                          <>
                            {n}
                            <span className="text-[12px] font-medium text-fg-muted max-[620px]:hidden"> ราย</span>
                          </>
                        ) : null}
                      </span>
                      {/* จอกว้าง: เวลา + ชื่อ · จอแคบ: จุดสี Tier (ไม่ทำให้ช่องล้น) */}
                      <span className="col-span-full mt-[3px] flex min-w-0 flex-col gap-0.5 overflow-hidden max-[620px]:col-span-1 max-[620px]:hidden">
                        {list.slice(0, MAX_NAMES).map((j) => (
                          <span
                            key={j.id}
                            className="block truncate rounded-[4px] border-l-[3px] px-1 text-[12px] leading-[1.55]"
                            style={tierStyle(tierGroupOf(j.tier))}
                          >
                            {j.time ? <b className="mr-[3px] font-bold tabular-nums">{j.time}</b> : null}
                            {j.customerName}
                          </span>
                        ))}
                        {n > MAX_NAMES ? <span className="pl-[5px] text-[12px] text-fg">+{n - MAX_NAMES} ราย</span> : null}
                      </span>
                      {n > 0 ? (
                        <span className="col-span-full mt-0.5 hidden flex-wrap gap-[3px] max-[620px]:flex" aria-hidden="true">
                          {list.slice(0, 6).map((j) => (
                            <i
                              key={j.id}
                              className="block size-1.5 rounded-full"
                              style={{ background: j.tier ? `var(--tier-${tierGroupOf(j.tier)})` : "var(--fg-faint)" }}
                            />
                          ))}
                        </span>
                      ) : null}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* วางที่ body ผ่าน portal — ถ้าผู้ใช้สลับไปแท็บตารางระหว่างสร้างรูป กล่องที่ถ่ายจะไม่ถูกซ่อนตามแท็บ */}
      {capturing && typeof document !== "undefined"
        ? createPortal(
            <CalendarImageView ref={imageRef} title={imageTitle} total={totals.inMonth} weeks={weeks} byDay={shown.byDay} />,
            document.body,
          )
        : null}

      <Toast
        message={toast}
        icon={toastIcon === "copy" ? <CopyIcon /> : toastIcon === "download" ? <DownloadIcon /> : undefined}
        onClose={closeToast}
      />

      {openDay ? (
        <Modal
          title={`${dayLabel(openDay)} · ${dayJobs.length} งาน`}
          subtitle={filtering ? "ตามตัวกรองของปฏิทิน" : undefined}
          onClose={() => {
            setOpenDay(null);
            // <dialog> คืนโฟกัสให้เองอยู่แล้ว · เผื่อเบราว์เซอร์ที่ไม่คืน (ปุ่มเดิมยังอยู่ใน DOM)
            const el = openerRef.current;
            if (el?.isConnected) el.focus();
          }}
        >
          {dayJobs.length === 0 ? (
            <p className="m-0 py-3 text-[13px] text-fg-muted">วันนี้ไม่มีงาน{filtering ? "ตามตัวกรองที่เลือก" : ""}</p>
          ) : (
            <div className="-mx-4">
              <table className="w-full border-collapse whitespace-nowrap text-[12.5px]">
                <caption className="sr-only">งานทั้งหมดของ {dayLabel(openDay)}</caption>
                <thead className="sr-only">
                  <tr>
                    <th>เวลา</th>
                    <th>ลูกค้า</th>
                    <th className="max-[520px]:hidden">สาขา</th>
                    <th>Tier</th>
                    <th>ประเภท</th>
                  </tr>
                </thead>
                <tbody>
                  {dayJobs.map((j) => (
                    <tr key={j.id} className="border-b border-border last:border-b-0 hover:bg-surface-2">
                      <td className="w-[58px] px-3 py-[7px] align-top font-bold tabular-nums text-accent-strong">{j.time || "—"}</td>
                      <td className="whitespace-normal px-3 py-[7px]">
                        {j.customerName}
                        <div className="text-[11.5px] text-fg-muted">
                          {j.contractNo}
                          {j.imported ? " · นำเข้า" : ""}
                        </div>
                        {/* จอแคบ: ย้ายสาขามาไว้ใต้ชื่อ (ซ่อนคอลัมน์สาขา) กันตารางล้นกล่อง */}
                        {j.branchName ? <div className="hidden text-[11.5px] text-fg-muted max-[520px]:block">สาขา{j.branchName}</div> : null}
                      </td>
                      <td className="px-3 py-[7px] text-fg-muted max-[520px]:hidden">{j.branchName || "—"}</td>
                      <td className="px-3 py-[7px]">
                        {j.tier ? <TierBadge tier={j.tier} termMonths={j.termMonths} /> : <Chip tone="na">—</Chip>}
                      </td>
                      <td className="px-3 py-[7px]">
                        <SaleChip type={j.saleType} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      ) : null}
    </section>
  );
}
