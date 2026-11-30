"use client";

/**
 * DateInput — ช่องวันที่ที่แสดง/รับ วว/ดด/ปปปป (DD/MM/YYYY) เสมอ ไม่ว่าเบราว์เซอร์ตั้งภาษาอะไร
 *
 * ทำไม: <input type="date"> แสดงตามภาษาเบราว์เซอร์ (en-US = mm/dd/yyyy) → แอดมินคีย์ 01/12 แล้วกลายเป็น 12 ม.ค.
 *
 * สัญญากับผู้เรียก (เหมือน input เดิม):
 *  - `value` = "YYYY-MM-DD" หรือ ""  ·  `onChange(iso)` ส่ง ISO เฉพาะเมื่อวันที่ถูกต้องและอยู่ใน min/max
 *  - ระหว่างพิมพ์ไม่ครบ / พิมพ์ผิด / อยู่นอกช่วง → ส่ง "" (ไม่ส่งค่าผิดเงียบๆ และไม่ค้างค่าเก่า)
 *    เพื่อให้การเช็ก required ของฟอร์มจับได้ · พร้อมแสดงข้อความผิดใต้ช่อง (role="alert", aria-invalid)
 *
 * ส่วนประกอบ:
 *  1) ช่องข้อความ (inputMode numeric) — พิมพ์ตัวเลขล้วนแล้วเติม "/" ให้ (autoSlashDmy) รับปี พ.ศ./ปี 2 หลัก (lib/dates/dmy.ts)
 *  2) ปุ่มปฏิทิน — เปิด <input type="date"> ที่ซ่อนไว้ด้วย showPicker() (ผู้ใช้ไม่ได้อ่านค่าจากตัวซ่อน)
 *  3) ข้อความ text ซิงก์จาก `value` เมื่อผู้เรียกเปลี่ยนค่า (เช่นระบบเติมวันสิ้นสุดให้) — ยกเว้นตอนที่ค่าตรงกับที่พิมพ์อยู่แล้ว
 *
 * หมายเหตุ: ตรวจผิดรูปแบบตอน blur หรือเมื่อพิมพ์ครบแล้ว · ช่องว่างไม่ถือว่าผิด (required ให้ผู้เรียกตัดสิน)
 */

import { useEffect, useId, useRef, useState } from "react";

import { autoSlashDmy, evaluateDmyText, formatDmy } from "@/lib/dates/dmy";

import { cx } from "./cx";

export type DateInputProps = {
  /** ISO `YYYY-MM-DD` หรือ "" */
  value: string;
  /** ส่ง ISO เมื่อถูกต้อง · "" เมื่อล้าง/ไม่ครบ/ผิด/นอกช่วง */
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  id?: string;
  name?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  title?: string;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  onBlur?: () => void;
  /** สีขอบเมื่อไม่ผิด: "warn" = เตือน (เช่น ค่าที่ระบบเติมให้/ยังไม่กรอก) · ผิดจริงเป็นสีแดงเสมอ */
  tone?: "default" | "warn";
  /**
   * โหมดแถวตาราง: ไม่แสดงข้อความผิดใต้ช่อง (กันแถวสูงขึ้น) — ใช้ขอบแดง + aria-invalid
   * + ข้อความใน sr-only (aria-describedby) + tooltip (title) แทน
   */
  compact?: boolean;
};

// className เดียวกับช่องวันที่เดิมใน NewContractsClient (INPUT) — ตัด w-full ออกเพราะอยู่ใน flex กับปุ่มปฏิทิน
export const DATE_INPUT_BASE =
  "min-w-0 flex-1 rounded-md border bg-surface px-1.5 py-1 text-[13px] text-fg placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent disabled:bg-surface-2 disabled:text-fg-faint";

export function DateInput({
  value,
  onChange,
  min,
  max,
  id,
  name,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalidProp,
  title,
  className,
  disabled,
  required,
  onBlur,
  tone = "default",
  compact = false,
}: DateInputProps) {
  const [text, setText] = useState(() => formatDmy(value));
  const [error, setError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const errId = useId();

  // ซิงก์จากผู้เรียก: ถ้า value ต่างจากที่ข้อความปัจจุบันแปลได้ → แสดงตาม value (เช่นระบบเติมให้ / รีเซ็ตฟอร์ม)
  useEffect(() => {
    const current = evaluateDmyText(text, { min, max }).iso;
    if (value !== current) {
      setText(formatDmy(value));
      setError(null);
    }
    // text ตั้งใจไม่อยู่ใน deps: ซิงก์เฉพาะตอนผู้เรียกเปลี่ยน value (ไม่ทับสิ่งที่กำลังพิมพ์)
    // min/max ไม่ใส่ใน deps: การเปลี่ยนช่วงจัดการแยกด้านล่าง (ตรวจข้อความเดิมซ้ำ ไม่รีเซ็ตข้อความ)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // min/max เปลี่ยน → ตรวจข้อความปัจจุบันใหม่ แล้วส่งผล (นอกช่วงแล้ว = แจ้งผิด + ส่ง "") ไม่ค้าง ISO เดิมเงียบๆ
  const prevRange = useRef({ min, max });
  useEffect(() => {
    if (prevRange.current.min === min && prevRange.current.max === max) return;
    prevRange.current = { min, max };
    const r = evaluateDmyText(text, { min, max });
    setError(r.complete ? r.error : null);
    if (r.iso !== value) onChange(r.iso);
    // เจตนาให้รันเฉพาะตอน min/max เปลี่ยน
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [min, max]);

  function handleText(raw: string) {
    const next = autoSlashDmy(raw);
    setText(next);
    const r = evaluateDmyText(next, { min, max });
    // แสดงข้อผิดทันทีเมื่อพิมพ์ครบรูปแบบ · ยังไม่ครบ = ล้างข้อผิดเก่า รอ blur
    setError(r.complete ? r.error : null);
    if (r.iso !== value) onChange(r.iso);
  }

  function handleBlur() {
    const r = evaluateDmyText(text, { min, max, final: true });
    setError(r.error);
    if (r.iso !== value) onChange(r.iso);
    onBlur?.();
  }

  function openPicker() {
    const el = pickerRef.current;
    if (!el || disabled) return;
    try {
      el.showPicker();
    } catch {
      // เบราว์เซอร์เก่าที่ไม่มี showPicker → ลองโฟกัส/คลิกให้ปฏิทินเด้งแทน
      el.focus();
      el.click();
    }
  }

  function handlePicked(iso: string) {
    // ปฏิทินของเบราว์เซอร์ถูกจำกัดด้วย min/max อยู่แล้ว แต่ตรวจซ้ำกันกรณีเบราว์เซอร์ไม่บังคับ
    const text2 = formatDmy(iso);
    const r = evaluateDmyText(text2, { min, max, final: true });
    setText(text2);
    setError(r.error);
    if (r.iso !== value) onChange(r.iso);
  }

  const invalid = ariaInvalidProp || error !== null;

  return (
    <div className="relative">
      <div className="flex items-center gap-1">
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          id={id}
          name={name}
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-describedby={error ? errId : undefined}
          aria-required={required || undefined}
          title={compact && error ? error : title}
          disabled={disabled}
          placeholder="วว/ดด/ปปปป"
          maxLength={10}
          value={text}
          onChange={(e) => handleText(e.target.value)}
          onBlur={handleBlur}
          className={cx(DATE_INPUT_BASE, "num", invalid ? "border-danger" : tone === "warn" ? "border-warn" : "border-border-strong", className)}
        />
        <button
          type="button"
          aria-label="เลือกจากปฏิทิน"
          title="เลือกจากปฏิทิน"
          disabled={disabled}
          onClick={openPicker}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-fg-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-fg-faint md:min-h-7 md:min-w-7"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
        </button>
      </div>
      {/* ตัวเลือกวันที่ของเบราว์เซอร์ — ซ่อน ไม่ให้ผู้ใช้อ่านค่า ใช้เปิดปฏิทินอย่างเดียว */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(e) => handlePicked(e.target.value)}
        className="pointer-events-none absolute bottom-0 right-0 h-px w-px opacity-0"
      />
      {error ? (
        <p
          id={errId}
          role="alert"
          className={compact ? "sr-only" : "mt-0.5 text-[12px] leading-snug text-danger"}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
