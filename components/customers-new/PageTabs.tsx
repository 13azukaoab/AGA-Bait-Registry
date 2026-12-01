import type { KeyboardEvent, ReactNode } from "react";

import { cx } from "@/components/ui";

import { NEW_JOBS_TABS, panelId, tabForKey, tabId, type NewJobsTab } from "./tabRoute";

/** แถบแท็บของหน้าเปิดงาน (หน้าตาเดียวกับแท็บหน้าตั้งค่า) · ←/→/Home/End เลื่อนและเลือกแท็บ */
export function PageTabs({ tab, onChange }: { tab: NewJobsTab; onChange: (next: NewJobsTab) => void }) {
  function onKeyDown(e: KeyboardEvent) {
    const next = tabForKey(tab, e.key);
    if (!next) return;
    e.preventDefault();
    onChange(next);
    document.getElementById(tabId(next))?.focus();
  }
  return (
    <div role="tablist" aria-label="มุมมองงานที่เปิด" className="flex gap-1 overflow-x-auto border-b border-border">
      {NEW_JOBS_TABS.map((t) => {
        const on = tab === t.key;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={tabId(t.key)}
            aria-controls={panelId(t.key)}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.key)}
            onKeyDown={onKeyDown}
            className={cx(
              "-mb-px flex-none cursor-pointer whitespace-nowrap border-b-2 px-4 py-2.5 text-[13px] max-md:min-h-11",
              "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
              on ? "border-accent font-semibold text-accent-strong" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * เนื้อหาของแท็บ — แท็บที่ไม่ได้เลือกถูกซ่อนด้วย `hidden` แต่ **ไม่ถอดออก** (แถวร่าง/แถวที่กำลังแก้/ตัวกรองปฏิทินคงอยู่)
 * class จัดวางอยู่ที่กล่องใน ไม่ให้ไปทับ `hidden`
 */
export function TabPanel({ tab, active, children }: { tab: NewJobsTab; active: NewJobsTab; children: ReactNode }) {
  return (
    <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} hidden={tab !== active}>
      <div className="flex min-w-0 flex-col gap-3">{children}</div>
    </div>
  );
}
