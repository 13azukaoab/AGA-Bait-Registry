"use client";

/**
 * BranchInput — ช่องสาขาของตารางเปิดงาน (พิมพ์แล้วกรอง · เลือกจากรายการ)
 *
 * Logic summary:
 *   * ใช้รายการของระบบเอง (portal + position: fixed เกาะช่องเสมอ) แทน <datalist> ของเบราว์เซอร์
 *     ซึ่งเรากำหนดตำแหน่งไม่ได้ และเคยลอยไปกลางจอในตารางที่เลื่อนได้
 *   * โฟกัสช่องที่ว่างหรือมีชื่อสาขาครบอยู่แล้ว (ยังไม่พิมพ์) = เห็นทุกสาขาไว้เลือก/เปลี่ยน · พิมพ์ = กรองตามคำ
 *   * ↑↓ เลื่อน · Enter เลือก · Esc ปิด · Tab ออกจากช่องพร้อมข้อความที่พิมพ์
 *   * `grouped` (M70): จัดรายการเป็นกลุ่ม ส่วนกลาง / HUB.ขอนแก่น / HUB.ภูเก็ต พร้อมหัวกลุ่ม (กรองตามคำที่พิมพ์ ลำดับกลุ่มคงที่)
 *   * การตัดสินว่าชื่อถูกต้องไหมอยู่ที่ `resolveBranch` (ผู้เรียกใส่ขอบแดงเอง) · readOnly = ช่องข้อความธรรมดา
 */
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cx } from "@/components/ui";

import { branchGroupLabel, sortByBranchGroup } from "./branchGuard";
import { resolveBranch, suggestBranches, type BranchOption } from "./branchMatch";
import { moveActive } from "./SellerInput";
import { useAnchoredBox } from "./useAnchoredBox";

/** รายการที่เสนอ: ยังไม่พิมพ์และค่าปัจจุบันว่าง/เป็นชื่อสาขาอยู่แล้ว = ทุกสาขา · นอกนั้น = กรองตามคำ */
export function branchChoices(value: string, typed: boolean, branches: readonly BranchOption[]): BranchOption[] {
  if (!typed && (value.trim() === "" || resolveBranch(value, branches))) return [...branches];
  return suggestBranches(value, branches, branches.length);
}

export function BranchInput({
  value,
  onChange,
  branches,
  readOnly,
  title,
  invalid,
  className,
  grouped,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (name: string) => void;
  branches: readonly BranchOption[];
  readOnly?: boolean;
  title?: string;
  invalid?: boolean;
  className?: string;
  /** แสดงรายการเป็นกลุ่ม ส่วนกลาง / HUB (ใช้กับรายการที่กรองเหลือเฉพาะสาขาที่เปิดงานได้) */
  grouped?: boolean;
  "aria-label"?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(-1);

  const rawChoices = focused ? branchChoices(value, typed, branches) : [];
  const choices = grouped ? sortByBranchGroup(rawChoices) : rawChoices;
  const open = focused && !dismissed && !readOnly && choices.length > 0;
  const box = useAnchoredBox(inputRef, open, 220);

  // รายการยาว: เลื่อนให้เห็นตัวที่ไฮไลต์
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${baseId}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, baseId]);

  function choose(b: BranchOption) {
    onChange(b.name);
    setTyped(false); // กดช่องซ้ำหลังเลือก = เห็นทุกสาขาอีกครั้ง
    setDismissed(true);
    setActive(-1);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (readOnly) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (choices.length === 0) return;
      e.preventDefault();
      setDismissed(false);
      setActive((a) => moveActive(a, e.key as "ArrowDown" | "ArrowUp", choices.length));
    } else if (e.key === "Enter") {
      // กำลังประกอบคำด้วย IME (Android/ไทย) — Enter เป็นของ IME
      if (e.nativeEvent.isComposing) return;
      const picked = choices[active] ?? (choices.length === 1 ? choices[0] : undefined);
      if (open && picked) {
        e.preventDefault();
        choose(picked);
      }
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setDismissed(true);
      setActive(-1);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        role={readOnly ? undefined : "combobox"}
        aria-label={ariaLabel}
        aria-expanded={readOnly ? undefined : open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete={readOnly ? undefined : "list"}
        aria-activedescendant={open && active >= 0 ? `${baseId}-opt-${active}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        placeholder="พิมพ์ชื่อสาขา…"
        readOnly={readOnly}
        title={title}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(true);
          setDismissed(false);
          setActive(-1);
        }}
        onFocus={(e) => {
          e.currentTarget.select();
          setTyped(false);
          setDismissed(false);
          setActive(-1);
          setFocused(true);
        }}
        onClick={() => setDismissed(false)}
        onBlur={() => setFocused(false)}
        onKeyDown={handleKeyDown}
        className={className}
      />
      {open && box && typeof document !== "undefined"
        ? createPortal(
            <ul
              id={listId}
              role="listbox"
              aria-label="รายชื่อสาขา"
              // กันช่องเสียโฟกัสตอนกดรายการ/ลากแถบเลื่อนของรายการ
              onMouseDown={(e) => e.preventDefault()}
              style={{ left: box.left, width: box.width, top: box.top, bottom: box.bottom }}
              className="fixed z-50 m-0 max-h-60 list-none overflow-y-auto rounded-md border border-border-strong bg-surface p-0 text-[13px] text-fg shadow-lg"
            >
              {choices.map((b, i) => {
                const group = grouped ? branchGroupLabel(b) : null;
                const showHeading = group !== null && (i === 0 || branchGroupLabel(choices[i - 1]!) !== group);
                return (
                <Fragment key={b.id}>
                {showHeading ? (
                  <li
                    role="presentation"
                    className="sticky top-0 bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-fg-muted"
                  >
                    {group}
                  </li>
                ) : null}
                <li
                  id={`${baseId}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onClick={() => choose(b)}
                  onMouseEnter={() => setActive(i)}
                  className={cx(
                    "flex min-h-11 cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 md:min-h-8",
                    i === active ? "bg-accent-soft" : "hover:bg-surface-2",
                  )}
                >
                  <span className="min-w-0 truncate">{b.name}</span>
                  <span className="shrink-0 text-[11px] text-fg-muted">{b.zoneName}</span>
                </li>
                </Fragment>
                );
              })}
            </ul>,
            document.body,
          )
        : null}
    </>
  );
}
