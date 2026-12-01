"use client";

/**
 * QuickAppointment — ชิป "รอนัด" ที่กดแล้วเปิดกล่องนัดบริการด่วน (ใช้ในช่อง "วันที่บริการ" ของ SavedRow)
 *
 * Logic summary:
 *   * ชิปเป็นปุ่ม (aria-haspopup="dialog" · aria-expanded) — กดแล้วเปิดกล่อง วันที่ / เวลา / ทีม
 *     ขนาดที่เห็นเท่า Chip ปกติทุกจอ · จอ < md ขยายพื้นที่แตะเป็น ~44px ด้วย ::after ที่มองไม่เห็น (บน/ล่างข้างละ 11px)
 *     ล็อกไม่ได้เมื่อ `blockReason` มีค่า (สัญญาปิด/ยกเลิกที่ไม่ใช่ host หรือมีแถวอื่นกำลังแก้) → ปุ่มปิด + title บอกเหตุผล
 *   * กล่องวาดผ่าน portal ที่ document.body ด้วย position: fixed (คำนวณจากตำแหน่งชิป) เหมือน SellerInput
 *     ไม่ให้กล่องเลื่อนของตารางตัดทิ้ง · จอ < 768px เปลี่ยนเป็น bottom sheet + ฉากหลังมืด
 *   * โฟกัส: เปิดแล้วโฟกัสที่กล่อง · Esc ปิดแล้วคืนโฟกัสให้ชิป · กดนอกกล่องปิด (ยกเว้นตอนกำลังบันทึก)
 *   * บันทึกผ่าน `onSubmit` (ผู้เรียกใช้ทางเดียวกับการแก้สัญญา: RLS + audit + AG008) · สำเร็จ = ปิดกล่อง
 *     ผู้เรียกแสดง toast + router.refresh · AG008 (conflict) แสดงปุ่ม "โหลดแถวใหม่"
 *   * `QuickAppointmentForm` แยกเป็นส่วนแสดงผลล้วน (ไม่มี portal) เพื่อเทสด้วย renderToStaticMarkup
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button, cx } from "@/components/ui";
import { DateInput } from "@/components/ui/DateInput";

import { SERVICE_TIME_SLOTS } from "../draftRow";
import {
  QUICK_APPOINTMENT_TITLE,
  validateQuickAppointment,
  type QuickAppointmentInput,
  type QuickAppointmentResult,
} from "../quickAppointment";
import { TeamPicker } from "../TeamPicker";
import type { SavedContract, TeamOption } from "../types";

const FIELD =
  "w-full min-w-0 rounded-md border border-border-strong bg-surface px-2 py-1.5 text-[13px] text-fg focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent max-md:min-h-11 max-md:text-[14px]";

export const QUICK_NOTE = "บันทึกทันที · ไม่ต้องกดแก้ทั้งแถว";

function CalendarIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2" y="3" width="12" height="11" rx="2" />
      <path d="M2 6.5h12M5.5 1.8v2.6M10.5 1.8v2.6" />
    </svg>
  );
}

/** ส่วนแสดงผลของกล่อง (ไม่มี portal / ไม่มี logic ตำแหน่ง) */
export function QuickAppointmentForm({
  contractNo,
  customerName,
  teams,
  initial,
  saving,
  error,
  conflict,
  reloading,
  onSubmit,
  onCancel,
  onReload,
}: {
  contractNo: string;
  customerName: string;
  teams: readonly TeamOption[];
  initial: { teamIds: readonly string[] };
  saving: boolean;
  /** error จากการบันทึก (ฝั่ง server) */
  error: string | null;
  conflict: boolean;
  reloading: boolean;
  onSubmit: (input: QuickAppointmentInput) => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  const [date, setDate] = useState("");
  const [dateInvalid, setDateInvalid] = useState(false);
  const [time, setTime] = useState("");
  const [teamIds, setTeamIds] = useState<string[]>([...initial.teamIds]);
  const [tried, setTried] = useState(false);

  const dateError = tried ? validateQuickAppointment({ date, dateInvalid }) : null;

  function submit() {
    setTried(true);
    if (validateQuickAppointment({ date, dateInvalid })) return;
    onSubmit({ date, dateInvalid, time, teamIds });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col gap-3"
    >
      <h3 className="m-0 text-[13px] font-semibold text-fg">
        นัดบริการ · <span className="num">{contractNo}</span> · {customerName}
      </h3>

      <label className="flex flex-col gap-1 text-[12px] text-fg-muted">
        วันที่บริการ
        <DateInput
          compact
          aria-label="วันที่บริการ"
          value={date}
          onChange={setDate}
          onValidityChange={setDateInvalid}
          aria-invalid={dateError !== null}
          disabled={saving}
          className="max-md:min-h-11"
        />
        {dateError ? (
          <span role="alert" className="text-[12px] text-danger">
            {dateError}
          </span>
        ) : null}
      </label>

      <label className="flex flex-col gap-1 text-[12px] text-fg-muted">
        เวลาบริการ
        <select
          aria-label="เวลาบริการ"
          value={time}
          disabled={saving}
          onChange={(e) => setTime(e.target.value)}
          className={cx(FIELD, "num")}
        >
          <option value="">— ไม่ระบุ</option>
          {SERVICE_TIME_SLOTS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-col gap-1 text-[12px] text-fg-muted">
        <span>ทีม (ไม่บังคับ)</span>
        <TeamPicker teams={teams} value={teamIds} label="ทีมที่ดูแล" onChange={setTeamIds} />
      </div>

      {error ? (
        <div role="alert" className="rounded-md bg-danger-soft px-2 py-1.5 text-[12px] text-danger">
          {error}
          {conflict ? (
            <Button size="sm" className="ml-2" loading={reloading} onClick={onReload}>
              โหลดแถวใหม่
            </Button>
          ) : null}
        </div>
      ) : null}
      {saving ? (
        <p role="status" className="m-0 text-[12px] text-fg-muted">
          กำลังบันทึก…
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <Button type="button" disabled={saving} onClick={onCancel} className="max-md:min-h-11">
          ยกเลิก
        </Button>
        <Button type="submit" variant="primary" loading={saving} className="max-md:min-h-11">
          บันทึกนัด
        </Button>
      </div>
      <p className="m-0 text-[11.5px] text-fg-faint">{QUICK_NOTE}</p>
    </form>
  );
}

type Box = { left: number; top?: number; bottom?: number; width: number };

export function QuickAppointment({
  s,
  teams,
  blockReason,
  onSubmit,
  onReload,
  label = "รอนัด",
  ariaSuffix = "",
}: {
  s: SavedContract;
  teams: readonly TeamOption[];
  /** มีค่า = กดไม่ได้ (ข้อความเหตุผลเป็น title) */
  blockReason: string | null;
  onSubmit: (s: SavedContract, input: QuickAppointmentInput) => Promise<QuickAppointmentResult>;
  /** โหลดสัญญาใบนี้ใหม่หลัง AG008 — คืน error (null = สำเร็จ) */
  onReload: (s: SavedContract) => Promise<string | null>;
  /** ข้อความบนชิป (ช่องสถานะใช้ "รอนัดบริการ") */
  label?: string;
  /** ต่อท้ายชื่อปุ่ม เมื่อแถวเดียวมีชิปมากกว่าหนึ่งจุด */
  ariaSuffix?: string;
}) {
  const chipRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);

  // ถ้าถูกล็อกระหว่างเปิด (เช่นเริ่มแก้แถวอื่น) ปิดกล่องเอง
  useEffect(() => {
    if (blockReason && open && !saving) setOpen(false);
  }, [blockReason, open, saving]);

  function close(returnFocus = true) {
    setOpen(false);
    setError(null);
    setConflict(false);
    if (returnFocus) chipRef.current?.focus();
  }

  // ตำแหน่งกล่อง (fixed) — คำนวณตอนเปิด + ตามการเลื่อน/ย่อขยายจอ · < 768px = bottom sheet
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const isMobile = window.innerWidth < 768;
      setMobile(isMobile);
      const el = chipRef.current;
      if (isMobile || !el) {
        setBox(null);
        return;
      }
      const r = el.getBoundingClientRect();
      const width = Math.min(320, window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      const below = window.innerHeight - r.bottom;
      const flipUp = below < 380 && r.top > below;
      setBox(
        flipUp
          ? { left, width, bottom: window.innerHeight - r.top + 4 }
          : { left, width, top: r.bottom + 4 },
      );
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  // โฟกัสกล่องตอนเปิด · Esc ปิด · กดนอกกล่องปิด
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        e.stopPropagation();
        close();
      }
    }
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (saving) return;
      if (panelRef.current?.contains(t) || chipRef.current?.contains(t)) return;
      close(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
    // close ใช้ state setter + ref เท่านั้น ไม่ต้องใส่เป็น dependency
  }, [open, saving]);

  async function submit(input: QuickAppointmentInput) {
    setSaving(true);
    setError(null);
    setConflict(false);
    const res = await onSubmit(s, input);
    setSaving(false);
    if (res.ok) {
      close(false);
      return;
    }
    setError(res.error);
    setConflict(res.conflict === true);
  }

  async function reload() {
    setReloading(true);
    const err = await onReload(s);
    setReloading(false);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setConflict(false);
  }

  const blocked = blockReason !== null;
  const chipClass = cx(
    "relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-warn-soft px-2.5 py-0.5 text-[11.5px] text-warn",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    "max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-[11px] max-md:after:content-['']",
    blocked
      ? "cursor-not-allowed opacity-50"
      : "cursor-pointer transition-shadow hover:shadow-[inset_0_0_0_1px_currentColor]",
    open && "shadow-[inset_0_0_0_2px_currentColor] font-semibold",
  );

  return (
    <>
      <span title={blockReason ?? QUICK_APPOINTMENT_TITLE} className="inline-flex">
        <button
          ref={chipRef}
          type="button"
          disabled={blocked}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`นัดบริการสัญญา ${s.contractNo}${ariaSuffix}`}
          title={blockReason ?? QUICK_APPOINTMENT_TITLE}
          onClick={() => setOpen((v) => !v)}
          className={chipClass}
        >
          <CalendarIcon />
          {label}
        </button>
      </span>
      {open && typeof document !== "undefined"
        ? createPortal(
            <>
              {mobile ? <div aria-hidden="true" className="fixed inset-0 z-40 bg-black/40" /> : null}
              <div
                ref={panelRef}
                role="dialog"
                aria-modal={mobile || undefined}
                aria-labelledby={titleId}
                tabIndex={-1}
                style={mobile || !box ? undefined : { left: box.left, width: box.width, top: box.top, bottom: box.bottom }}
                className={cx(
                  "fixed z-50 border border-border-strong bg-surface p-3 text-fg shadow-lg focus:outline-none",
                  mobile
                    ? "inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-xl pb-[max(1rem,env(safe-area-inset-bottom))]"
                    : "rounded-lg",
                )}
              >
                <span id={titleId} className="sr-only">
                  นัดบริการสัญญา {s.contractNo}
                </span>
                <QuickAppointmentForm
                  contractNo={s.contractNo}
                  customerName={s.customerName}
                  teams={teams}
                  initial={{ teamIds: s.teamIds }}
                  saving={saving}
                  error={error}
                  conflict={conflict}
                  reloading={reloading}
                  onSubmit={(input) => void submit(input)}
                  onCancel={() => close()}
                  onReload={() => void reload()}
                />
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}
