"use client";

/**
 * SellerInput — ช่อง "ผู้ขาย" แบบเดาชื่อ (combobox ARIA 1.2) ของหน้าเปิดงาน (DECISIONS 2.143)
 *
 * Logic summary:
 *  - พิมพ์ครบ 2 ตัวอักษร → เดาชื่อจากรายชื่อผู้ขาย (lib/sellers/match.ts) สูงสุด 8 รายการ
 *    คนในสาขาของแถวขึ้นก่อน (ป้าย "สาขานี้") แล้วตามด้วยสาขาอื่น · แสดง "ชื่อ · ตำแหน่ง · สาขา"
 *  - เลือกรายการ (เมาส์/แตะ/Enter) → onPick(seller, "pick") ผู้เรียกเติมชื่อ + ตำแหน่ง
 *  - ออกจากช่อง (blur) ถ้า "พิมพ์ชื่อเปลี่ยน" (ต่างจากตอนโฟกัสเข้า) และไม่ได้เลือกจากรายการ และชื่อตรงกับผู้ขายที่มีอยู่ (ตามกฎของฐานข้อมูล: ตัดช่องว่าง/ตัวพิมพ์เล็ก-ใหญ่)
 *    และไม่กำกวม → onPick(seller, "blur") ผู้เรียกเติมเฉพาะตำแหน่ง (ไม่แก้ชื่อที่พิมพ์)
 *  - ชื่อที่ไม่มีในรายชื่อ (ทุกสาขา) = ใช้ได้ ขึ้นป้าย "ใหม่" (เต็ม: "ชื่อใหม่ — จะเพิ่มเข้ารายชื่อ")
 *    ระบบเพิ่มให้ตอนบันทึก (ฝั่งฐานข้อมูล) · ถ้าโหลดรายชื่อไม่ได้/ไม่มีสิทธิ์ (options ว่าง) = ช่องข้อความธรรมดา ไม่ขึ้นป้าย
 *  - Tab ไม่เลือกอะไรให้ (ออกจากช่องพร้อมข้อความที่พิมพ์) · Esc ปิดรายการ · ↑ ↓ เลื่อน · Enter เลือกรายการที่ไฮไลต์
 *
 * รายการ dropdown วาดผ่าน portal ที่ document.body ด้วย position: fixed (คำนวณจากตำแหน่งช่อง)
 * เพื่อไม่ถูกกล่องตารางที่เลื่อนได้ (overflow-auto + หัวตาราง sticky) ตัดทิ้ง · เลื่อน/ย่อขยายจอ = คำนวณตำแหน่งใหม่
 * เปิดขึ้นด้านบนของช่องเมื่อพื้นที่ด้านล่างไม่พอ
 */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cx } from "@/components/ui";
import {
  formatSellerLabel,
  isNewSellerName,
  matchSellers,
  sellerToAutofillOnBlur,
  type SellerMatch,
  type SellerOption,
} from "@/lib/sellers/match";

/** ความยาวชื่อสูงสุด (ตรงกับกฎ SL001 ของฐานข้อมูล) */
export const SELLER_NAME_MAX = 80;
const MIN_CHARS = 2;
const LIMIT = 8;
const NEW_NAME_HINT = "ชื่อใหม่ — จะเพิ่มเข้ารายชื่อ";

/** เลื่อนไฮไลต์: ↓ ไปรายการถัดไป (วนกลับต้น) · ↑ ถอยหลัง (วนไปท้าย) · -1 = ยังไม่ไฮไลต์ */
export function moveActive(current: number, key: "ArrowDown" | "ArrowUp", count: number): number {
  if (count <= 0) return -1;
  if (key === "ArrowDown") return current < 0 || current >= count - 1 ? 0 : current + 1;
  return current <= 0 ? count - 1 : current - 1;
}

export type SellerInputProps = {
  value: string;
  onChange: (name: string) => void;
  /** pick = เลือกจากรายการ (เติมชื่อ+ตำแหน่ง) · blur = พิมพ์ตรงชื่อที่มี (เติมเฉพาะตำแหน่ง) */
  onPick: (seller: SellerOption, source: "pick" | "blur") => void;
  /** รายชื่อผู้ขายทั้งหมดรวมที่ปิดใช้งาน (inactive ไม่ถูกเสนอในรายการ แต่นับเป็นชื่อที่มีอยู่ — ว่าง = ไม่มีคำแนะนำ) */
  options: readonly SellerOption[];
  /** branch_id ของแถว (null = ยังไม่รู้สาขา) */
  branchId: string | null;
  invalid?: boolean;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
};

type Box = { left: number; width: number; top?: number; bottom?: number };

export function SellerInput({
  value,
  onChange,
  onPick,
  options,
  branchId,
  invalid,
  placeholder,
  disabled,
  className,
  "aria-label": ariaLabel,
}: SellerInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  /** ค่าตอนโฟกัสเข้าช่อง + เลือกจากรายการใน session โฟกัสนี้หรือยัง — ใช้ตัดสินว่า blur ต้องเติมตำแหน่งไหม */
  const valueAtFocus = useRef(value);
  const pickedFromList = useRef(false);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const hintId = `${baseId}-hint`;
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<Box | null>(null);

  const matches = useMemo<SellerMatch[]>(
    () => matchSellers(value, options, { branch: branchId, limit: LIMIT, minChars: MIN_CHARS }),
    [value, options, branchId],
  );
  const open = focused && !dismissed && !disabled && matches.length > 0;
  const isNew = options.length > 0 && isNewSellerName(value, options);

  // ตำแหน่ง dropdown (fixed) — คำนวณตอนเปิด และตามการเลื่อน/ย่อขยายจอ
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const width = Math.min(Math.max(r.width, 280), window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      const below = window.innerHeight - r.bottom;
      const flipUp = below < 260 && r.top > below;
      setBox(
        flipUp
          ? { left, width, bottom: window.innerHeight - r.top + 2 }
          : { left, width, top: r.bottom + 2 },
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

  // ไฮไลต์ที่ค้างอยู่ต้องไม่เกินจำนวนรายการ
  useEffect(() => {
    setActive((a) => (a >= matches.length ? -1 : a));
  }, [matches.length]);

  function choose(m: SellerMatch) {
    pickedFromList.current = true;
    onPick(m, "pick");
    setDismissed(true);
    setActive(-1);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (matches.length === 0) return;
      e.preventDefault();
      if (dismissed) {
        // เปิดรายการที่ปิดไว้อีกครั้ง
        setDismissed(false);
        setActive(e.key === "ArrowDown" ? 0 : matches.length - 1);
        return;
      }
      setActive((a) => moveActive(a, e.key as "ArrowDown" | "ArrowUp", matches.length));
    } else if (e.key === "Enter") {
      // กำลังประกอบคำด้วย IME (Android/ไทย) — Enter เป็นของ IME ไม่ใช่การเลือกรายการ
      if (e.nativeEvent.isComposing) return;
      // กันกด Enter แล้วส่งฟอร์มเมื่อกำลังเลือกจากรายการ
      if (open && active >= 0 && matches[active]) {
        e.preventDefault();
        choose(matches[active]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(true);
        setActive(-1);
      }
    }
    // Tab: ไม่ทำอะไร — ออกจากช่องพร้อมข้อความที่พิมพ์ (ไม่เลือกรายการให้)
  }

  function handleBlur() {
    setFocused(false);
    setDismissed(false);
    setActive(-1);
    // เติมตำแหน่งเฉพาะเมื่อพิมพ์ชื่อเปลี่ยนจริง + ไม่ได้เลือกจากรายการ + ไม่ใช่ชื่อ inactive (ดู sellerToAutofillOnBlur)
    const seller = sellerToAutofillOnBlur({
      valueAtFocus: valueAtFocus.current,
      value,
      pickedFromList: pickedFromList.current,
      options,
      branchId,
    });
    if (seller) onPick(seller, "blur");
  }

  return (
    // min-w: ช่องชื่อไม่ถูกบีบจนอ่านไม่ออกเมื่อมีป้าย "ใหม่" ต่อท้าย
    <div className="flex min-w-[150px] items-center gap-1">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${baseId}-opt-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={isNew && !open ? hintId : undefined}
        autoComplete="off"
        maxLength={SELLER_NAME_MAX}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        title={isNew ? NEW_NAME_HINT : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setDismissed(false);
          setActive(-1);
        }}
        onFocus={() => {
          valueAtFocus.current = value;
          pickedFromList.current = false;
          setFocused(true);
        }}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className={cx("min-w-0 flex-1", className)}
      />
      {/* ป้าย "ใหม่" แสดงเมื่อรายการแนะนำปิดแล้ว (ระหว่างพิมพ์บางส่วนยังไม่รู้ว่าเป็นชื่อใหม่จริงไหม) */}
      {isNew && !open ? (
        <>
          <span
            aria-hidden="true"
            title={NEW_NAME_HINT}
            className="shrink-0 whitespace-nowrap rounded-full bg-accent-soft px-1.5 py-0.5 text-[11px] text-accent-strong"
          >
            ใหม่
          </span>
          <span id={hintId} className="sr-only">
            {NEW_NAME_HINT}
          </span>
        </>
      ) : null}
      {open && box && typeof document !== "undefined"
        ? createPortal(
            <ul
              id={listId}
              role="listbox"
              aria-label="รายชื่อผู้ขายที่ตรงกัน"
              // กันช่องเสียโฟกัสตอนกดรายการ (ไม่งั้น blur จะเกิดก่อน click)
              onMouseDown={(e) => e.preventDefault()}
              style={{ left: box.left, width: box.width, top: box.top, bottom: box.bottom }}
              className="fixed z-50 m-0 max-h-64 list-none overflow-y-auto rounded-md border border-border-strong bg-surface p-0 text-[13px] text-fg shadow-lg"
            >
              {matches.map((m, i) => (
                <li
                  key={m.id}
                  id={`${baseId}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onClick={() => choose(m)}
                  onMouseEnter={() => setActive(i)}
                  className={cx(
                    "flex min-h-11 cursor-pointer items-center gap-2 px-2.5 py-1.5 md:min-h-8",
                    i === active ? "bg-accent-soft" : "hover:bg-surface-2",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{formatSellerLabel(m)}</span>
                  {m.isSameBranch ? (
                    <span className="shrink-0 rounded-full bg-ok-soft px-1.5 py-0.5 text-[11px] text-ok">
                      สาขานี้
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}
