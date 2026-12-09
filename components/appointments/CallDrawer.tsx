"use client";

/**
 * CallDrawer — ลิ้นชักลูกค้า = ฟอร์มเดียว (1 ผลการโทร · 2 ลงนัด · 3 ความพึงพอใจ) ตาม mockup ที่เจ้าของอนุมัติ
 *
 * Logic summary:
 *   * ใช้ <dialog> ของเบราว์เซอร์ (โฟกัสถูกกักในลิ้นชัก · Esc ปิดได้) · จอแคบเต็มจอ · ถ้ามีข้อมูลยังไม่บันทึกจะถามก่อนปิด
 *   * ลิ้นชักถือแถว "ปัจจุบัน" ของตัวเอง (`current`) และแจ้งแม่ผ่าน `onChange(prev, next)` เพื่อให้รายการอัปเดตโดยไม่ดึงใหม่ทั้งเดือน
 *   * บันทึก = นับเป็นการโทร 1 ครั้ง:
 *       - แถวที่ยังไม่เคยบันทึก (`appointment_id = null`): เรียก `ensure_routine_appointment` ก่อน แล้วเก็บ id ไว้ทันที
 *         (ถ้าขั้นบันทึกล้มเหลว กดบันทึกซ้ำจะไม่สร้างซ้ำ) แล้วค่อย `record_appointment_call` ด้วยทั้งฟอร์ม (rules.buildRecordArgs)
 *       - ลงนัด (นัดสำเร็จ): วัน + เวลา (เลือกจากรายการทุก 30 นาที) + ทีม (เสนอทีมแรกของสัญญา เปลี่ยนได้) · วันโทรกลับจะถูกล้าง
 *       - สถานะอื่น: วัน/เวลา/ทีมของนัดจะถูกล้าง · ตั้งวันโทรกลับได้
 *   * ปุ่ม "ทำบริการเสร็จแล้ว" (เฟส 1 Planner กดเอง ชั่วคราว) = `set_appointment_done(id)` · ยกเลิกได้ด้วย `set_appointment_done(id,false)`
 *   * ข้อ 3 ความพึงพอใจ = คะแนน 1–5 + ความเห็น ของ "บริการเดือนก่อน" (ป้ายบอกเดือน) กรอกได้ทุกสถานะตอนบันทึกผลโทร ไม่ต้องรอทำเสร็จ
 *     สัญญาไม่มีบริการเดือนก่อน (`has_prior_service = false`) → ปิดช่องพร้อมข้อความ "ยังไม่มีบริการเดือนก่อน"
 *     ปุ่มทำเสร็จกดไม่ได้ขณะมีข้อมูลที่ยังไม่บันทึกในฟอร์ม (กันค่าที่กรอกหายเงียบๆ)
 *   * ข้อความผิดพลาดแปลงเป็นไทยด้วย `appointmentErrorMessage` (AP001–AP009 / 23514 / 42501 / 22023)
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";

import { CustomerLink } from "@/components/links/CustomerLink";
import { Alert, Button, cx } from "@/components/ui";
import { DateInput } from "@/components/ui/DateInput";
import type { UserRole } from "@/lib/db/types";

import { ensureRoutine, recordCall, setDone } from "./data";
import {
  APPT_TIME_SLOTS,
  FORM_STATUSES,
  KIND_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  allPhones,
  appointmentErrorMessage,
  applyDbRow,
  buildRecordArgs,
  formFromRow,
  formatDate,
  formsEqual,
  isExpiringSoon,
  mustCallToday,
  ratedMonthBadge,
  statusOf,
  validateForm,
} from "./rules";
import type { AppointmentRow, CallForm, CallStatus, TeamOption } from "./types";

const LEAVE_TEXT = "มีข้อมูลที่ยังไม่ได้บันทึก — ปิดโดยไม่บันทึกไหม?";

const sectionTitle = "m-0 flex flex-wrap items-center gap-2 text-[13px] font-semibold text-fg";
const controlClass =
  "min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60";

export function CallDrawer({
  supabase,
  role,
  row,
  month,
  today,
  teams,
  plannerName,
  onChange,
  onClose,
  onToast,
}: {
  supabase: SupabaseClient;
  role: UserRole;
  row: AppointmentRow;
  month: string;
  today: string;
  teams: readonly TeamOption[];
  plannerName: string;
  onChange: (prev: AppointmentRow, next: AppointmentRow) => void;
  onClose: () => void;
  onToast: (message: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [current, setCurrent] = useState<AppointmentRow>(row);
  const [form, setForm] = useState<CallForm>(() => formFromRow(row, teams));
  const [baseline, setBaseline] = useState<CallForm>(form);
  const [busy, setBusy] = useState<"save" | "done" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const dlg = dialogRef.current;
    if (dlg && !dlg.open) dlg.showModal();
  }, []);

  const status = statusOf(current);
  const isDone = status === "done";
  /** false = สัญญาไม่มีบริการเดือนก่อน → ปิดช่องคะแนน/ความเห็น */
  const hasPrior = current.has_prior_service !== false;
  const dirty = !formsEqual(form, baseline);
  const phones = allPhones(current);
  const set = <K extends keyof CallForm>(key: K, value: CallForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  /** ปิดลิ้นชัก (ถามก่อนถ้ายังไม่บันทึก) */
  function requestClose() {
    if (dirty && !window.confirm(LEAVE_TEXT)) return;
    dialogRef.current?.close();
  }

  function resetFrom(next: AppointmentRow) {
    const f = formFromRow(next, teams);
    setForm(f);
    setBaseline(f);
  }

  /** ได้ id ของนัด (ถ้ายังไม่เคยบันทึก สร้างแถวประจำเดือนก่อน) */
  async function ensureId(): Promise<{ id: string; row: AppointmentRow } | null> {
    if (current.appointment_id) return { id: current.appointment_id, row: current };
    const res = await ensureRoutine(supabase, current.contract_id, month);
    if (!res.ok) {
      setError(appointmentErrorMessage(res.error));
      return null;
    }
    const withId: AppointmentRow = { ...current, appointment_id: res.id };
    onChange(current, withId);
    setCurrent(withId);
    return { id: res.id, row: withId };
  }

  async function save() {
    const problem = validateForm(form, isDone);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy("save");
    setError("");
    try {
      const ensured = await ensureId();
      if (!ensured) return;
      const res = await recordCall(supabase, buildRecordArgs(ensured.id, form, isDone, hasPrior));
      if (!res.ok) {
        setError(appointmentErrorMessage(res.error));
        return;
      }
      const next = applyDbRow(ensured.row, res.row);
      onChange(ensured.row, next);
      const scoreNote = res.row.satisfaction_score ? ` · คะแนนบริการเดือนก่อน ${res.row.satisfaction_score}/5` : "";
      onToast(
        isDone
          ? res.row.satisfaction_score
            ? `บันทึกคะแนน ${res.row.satisfaction_score}/5 ของ ${next.contract_no} แล้ว`
            : "บันทึกผลการโทรแล้ว (ยังไม่มีคะแนน)"
          : form.status === "scheduled"
            ? `นัดสำเร็จ: ${formatDate(form.apptDate)} ${form.apptTime} น.${scoreNote}`
            : `บันทึกผลการโทร "${STATUS_LABEL[form.status]}" แล้ว${scoreNote}`,
      );
      setBaseline(form);
      dialogRef.current?.close();
    } finally {
      setBusy(null);
    }
  }

  async function toggleDone(done: boolean) {
    if (!done && !window.confirm("ยกเลิกสถานะ \"ทำแล้ว\" ของงานนี้ใช่ไหม?")) return;
    setBusy("done");
    setError("");
    try {
      const ensured = await ensureId();
      if (!ensured) return;
      const res = await setDone(supabase, ensured.id, done);
      if (!res.ok) {
        setError(appointmentErrorMessage(res.error));
        return;
      }
      const next = applyDbRow(ensured.row, res.row);
      onChange(ensured.row, next);
      setCurrent(next);
      resetFrom(next);
      onToast(done ? `ทำบริการเสร็จแล้ว: ${next.contract_no}` : `ยกเลิก "ทำแล้ว" ของ ${next.contract_no} แล้ว`);
    } finally {
      setBusy(null);
    }
  }

  const teamChoices = teams.filter((t) => t.isActive || t.id === form.teamId);
  const scheduled = form.status === "scheduled";
  const dateMin = (existing: string) => (existing && existing < today ? existing : today);
  const customerName = current.customer_name;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onCancel={(e) => {
        // Esc: ถ้ายังไม่บันทึกให้ถามก่อน (ยกเลิกการปิดถ้าผู้ใช้ไม่ยืนยัน)
        if (dirty && !window.confirm(LEAVE_TEXT)) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) requestClose();
      }}
      aria-labelledby="call-drawer-title"
      className="fixed inset-y-0 right-0 m-0 ml-auto hidden h-dvh max-h-none w-[min(560px,100vw)] max-w-none flex-col border-l border-border bg-surface p-0 text-fg shadow-[var(--shadow)] backdrop:bg-black/40 open:flex"
    >
      {/* ---------- หัว: ข้อมูลลูกค้า ---------- */}
      <div className="flex items-start gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1" data-clarity-mask="True">
          <h2 id="call-drawer-title" className="m-0 text-[16px] font-semibold leading-snug break-words">
            <CustomerLink customerId={current.customer_id} role={role} newTab context={{ tab: "contracts", contractId: current.contract_id }}>
              {customerName}
            </CustomerLink>
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-fg-muted">
            <span className="num font-medium text-fg">{current.contract_no}</span>
            <span className={cx("rounded-full px-2.5 py-0.5 text-[11.5px]", STATUS_TONE[status])}>{STATUS_LABEL[status]}</span>
            {current.kind !== "routine" ? (
              <span className="rounded-full bg-surface-3 px-2.5 py-0.5 text-[11.5px] text-fg-muted">{KIND_LABEL[current.kind]}</span>
            ) : null}
            {isExpiringSoon(current, month) ? (
              <span className="rounded-full bg-warn-soft px-2.5 py-0.5 text-[11.5px] text-warn">
                สัญญาใกล้หมด (บริการถึง {current.last_service_month?.slice(0, 7)})
              </span>
            ) : null}
            {mustCallToday(current, today) ? (
              <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-[11.5px] text-danger">ต้องโทรวันนี้</span>
            ) : null}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
            {phones.length === 0 ? (
              <span className="text-fg-muted">ไม่มีเบอร์โทรในทะเบียน</span>
            ) : (
              phones.map((p) => (
                <a
                  key={p}
                  href={`tel:${p.replace(/[^\d+]/g, "")}`}
                  className="inline-flex min-h-11 items-center font-semibold text-accent-strong no-underline hover:underline focus-visible:outline-2 focus-visible:outline-accent md:min-h-0"
                >
                  {p}
                </a>
              ))
            )}
          </div>
          {current.customer_address ? <p className="m-0 mt-1 text-[12px] text-fg-muted break-words">{current.customer_address}</p> : null}
          <p className="m-0 mt-1 text-[12px] text-fg-muted">
            {current.branch_name} · {current.zone_name} · Planner: {plannerName || "ยังไม่มี"} · โทรแล้ว <span className="num">{current.call_count ?? 0}</span> ครั้ง
            {current.last_called_at ? ` · ล่าสุด ${formatDate(current.last_called_at.slice(0, 10))}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={requestClose}
          aria-label="ปิดลิ้นชัก"
          className="inline-flex size-11 flex-none cursor-pointer items-center justify-center rounded-lg text-fg-muted hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
        >
          ✕
        </button>
      </div>

      {/* ---------- ฟอร์มเดียว ---------- */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {isDone ? (
          <Alert variant="ok" title="ทำบริการแล้ว" className="mb-3">
            งานนี้ปิดแล้ว — ยังบันทึกคะแนนบริการเดือนก่อนได้ (ข้อ 3) · ถ้ากดผิด ยกเลิกสถานะ “ทำแล้ว” ได้ที่ปุ่มด้านล่าง
          </Alert>
        ) : null}

        <section aria-labelledby="h-call" className="mb-4">
          <h3 id="h-call" className={sectionTitle}>
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-accent text-[11px] text-accent-fg">1</span>
            ผลการโทร
          </h3>
          {isDone ? (
            <p className="m-0 mt-2 text-[12.5px] text-fg-muted">สถานะ: ทำแล้ว (เปลี่ยนไม่ได้จนกว่าจะยกเลิก “ทำแล้ว”)</p>
          ) : (
            <div role="radiogroup" aria-labelledby="h-call" className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {FORM_STATUSES.map((s: CallStatus) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={form.status === s}
                  onClick={() => set("status", s)}
                  className={cx(
                    "min-h-11 cursor-pointer rounded-lg border px-2 py-1.5 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                    form.status === s
                      ? "border-accent bg-accent-soft font-semibold text-accent-strong"
                      : "border-border-strong bg-surface text-fg hover:bg-surface-2",
                  )}
                >
                  {STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          )}

          {!isDone && !scheduled ? (
            <div className="mt-3 flex flex-col gap-1">
              <label htmlFor="cd-callback" className="text-[11px] text-fg-muted">
                วันโทรกลับ
              </label>
              <DateInput
                id="cd-callback"
                value={form.callbackDate}
                onChange={(v) => set("callbackDate", v)}
                min={dateMin(baseline.callbackDate)}
                aria-label="วันโทรกลับ"
                className={controlClass}
              />
            </div>
          ) : null}

          <div className="mt-3 flex flex-col gap-1">
            <label htmlFor="cd-note" className="text-[11px] text-fg-muted">
              หมายเหตุ / ประเด็น
            </label>
            <textarea
              id="cd-note"
              value={form.note}
              onChange={(e) => set("note", e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="เช่น ลูกค้าสะดวกหลัง 10 โมง"
              className={cx(controlClass, "min-h-[72px]")}
            />
          </div>
        </section>

        <section aria-labelledby="h-book" className="mb-4">
          <h3 id="h-book" className={sectionTitle}>
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-accent text-[11px] text-accent-fg">2</span>
            ลงนัด
          </h3>
          {!isDone && !scheduled ? (
            <p className="m-0 mt-2 rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] text-fg-muted">
              เลือก “นัดสำเร็จ” ในข้อ 1 เพื่อลงวันที่ เวลา และทีม
            </p>
          ) : (
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="cd-date" className="text-[11px] text-fg-muted">
                  วันที่นัด
                </label>
                <DateInput
                  id="cd-date"
                  value={form.apptDate}
                  onChange={(v) => set("apptDate", v)}
                  min={dateMin(baseline.apptDate)}
                  aria-label="วันที่นัด"
                  disabled={isDone}
                  className={controlClass}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="cd-time" className="text-[11px] text-fg-muted">
                  เวลา (ทุก 30 นาที)
                </label>
                <select
                  id="cd-time"
                  value={form.apptTime}
                  onChange={(e) => set("apptTime", e.target.value)}
                  disabled={isDone}
                  className={controlClass}
                >
                  <option value="">เลือกเวลา</option>
                  {APPT_TIME_SLOTS.map((t) => (
                    <option key={t} value={t}>
                      {t} น.
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label htmlFor="cd-team" className="text-[11px] text-fg-muted">
                  ทีม (เสนอทีมประจำสัญญา · เปลี่ยนได้)
                </label>
                <select id="cd-team" value={form.teamId} onChange={(e) => set("teamId", e.target.value)} disabled={isDone} className={controlClass}>
                  <option value="">ยังไม่ระบุทีม</option>
                  {teamChoices.map((t) => (
                    <option key={t.id} value={t.id}>
                      ทีม {t.code}
                      {t.isActive ? "" : " (ปิดใช้งาน)"}
                      {current.contract_team_ids?.includes(t.id) ? " · ประจำสัญญา" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </section>

        <section aria-labelledby="h-sat" className="mb-2">
          <h3 id="h-sat" className={sectionTitle}>
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-accent text-[11px] text-accent-fg">3</span>
            {ratedMonthBadge(current)}
          </h3>
          {hasPrior ? (
            <p className="m-0 mt-2 text-[12.5px] text-fg-muted">
              ถามลูกค้าถึงบริการเดือนก่อน (1 = น้อยสุด · 5 = มากสุด) · กรอกได้ตอนบันทึกผลการโทร ไม่ต้องรอทำบริการเสร็จ
            </p>
          ) : (
            <p className="m-0 mt-2 rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] text-fg-muted">ยังไม่มีบริการเดือนก่อน — ยังให้คะแนนไม่ได้</p>
          )}
          <div role="radiogroup" aria-labelledby="h-sat" className="mt-2 flex gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={form.score === n}
                aria-label={`${n} คะแนน`}
                disabled={!hasPrior}
                onClick={() => set("score", form.score === n ? null : n)}
                className={cx(
                  "size-11 cursor-pointer rounded-lg border text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
                  form.score === n ? "border-accent bg-accent text-accent-fg" : "border-border-strong bg-surface text-fg hover:bg-surface-2",
                )}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-fg-muted" style={{ maxWidth: 5 * 44 + 4 * 6 }}>
            <span>น้อยสุด</span>
            <span>มากสุด</span>
          </div>
          <div className="mt-3 flex flex-col gap-1">
            <label htmlFor="cd-comment" className="text-[11px] text-fg-muted">
              ความเห็นลูกค้า
            </label>
            <textarea
              id="cd-comment"
              value={form.comment}
              onChange={(e) => set("comment", e.target.value)}
              disabled={!hasPrior}
              rows={2}
              maxLength={1000}
              placeholder={hasPrior ? "เช่น ทีมมาตรงเวลา" : "ยังไม่มีบริการเดือนก่อน"}
              className={cx(controlClass, "min-h-[60px]")}
            />
          </div>
        </section>

        {error ? (
          <Alert variant="danger" className="mt-3">
            {error}
          </Alert>
        ) : null}
      </div>

      {/* ---------- ท้าย: ปุ่ม ---------- */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5 sm:py-3">
        {isDone ? (
          <Button variant="danger" className="min-h-11" loading={busy === "done"} disabled={busy !== null} onClick={() => void toggleDone(false)}>
            ยกเลิก “ทำแล้ว”
          </Button>
        ) : (
          <Button
            className="min-h-11"
            loading={busy === "done"}
            disabled={busy !== null || dirty}
            title={dirty ? "บันทึกผลการโทรที่แก้ไว้ก่อน แล้วค่อยกดทำบริการเสร็จแล้ว" : undefined}
            onClick={() => void toggleDone(true)}
          >
            ทำบริการเสร็จแล้ว
          </Button>
        )}
        <span className="flex-1" />
        <Button className="min-h-11" onClick={requestClose} disabled={busy !== null}>
          ยกเลิก
        </Button>
        <Button variant="save" onClick={() => void save()} loading={busy === "save"} disabled={busy !== null}>
          {isDone ? "บันทึกคะแนน" : "บันทึกผลการโทร"}
        </Button>
        <p className="m-0 hidden basis-full text-[11.5px] text-fg-muted sm:block">บันทึก = นับเป็นการโทร 1 ครั้ง · ทุกการแก้ไขลงประวัติ (audit log)</p>
      </div>
    </dialog>
  );
}
