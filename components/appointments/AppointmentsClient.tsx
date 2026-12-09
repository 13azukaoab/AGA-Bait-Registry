"use client";

/**
 * AppointmentsClient — โครงหน้า "นัดหมาย" เฟส 1 : แท็บตามตำแหน่ง + ข้อความแจ้งผล
 *
 * Logic summary:
 *   * แท็บ "โทรนัด": host + admin (เขียนได้) · แท็บ "ปฏิทิน": host + admin + recorder (อ่านอย่างเดียว)
 *     recorder เห็นเฉพาะปฏิทิน (ไม่มีแท็บโทรนัด) · viewer ถูกส่งออกที่ server แล้ว (page.tsx)
 *   * เป็นแค่ด่านซ่อน UI — การเขียน/อ่านจริงบังคับที่ฐานข้อมูลด้วย RLS + RPC
 *   * แท็บใช้ปุ่มแบบ tablist (ลูกศรซ้าย/ขวาสลับแท็บ) · เนื้อหาแท็บที่ไม่ได้เปิดไม่ถูกวาด (แท็บโทรนัดโหลดข้อมูลเมื่อเปิดเข้ามา)
 */
import { useCallback, useMemo, useState, type KeyboardEvent } from "react";

import { Toast, cx } from "@/components/ui";
import type { UserRole } from "@/lib/db/types";
import { createClient } from "@/lib/supabase/client";

import { CalendarTab } from "./CalendarTab";
import { CallsTab } from "./CallsTab";
import type { TeamOption } from "./types";

type TabId = "calls" | "calendar";

const TAB_LABEL: Record<TabId, string> = { calls: "โทรนัด", calendar: "ปฏิทิน" };

export function tabsForRole(role: UserRole): TabId[] {
  if (role === "host" || role === "admin") return ["calls", "calendar"];
  if (role === "recorder") return ["calendar"];
  return [];
}

export function AppointmentsClient({
  role,
  teams,
  currentMonth,
  today,
}: {
  role: UserRole;
  teams: TeamOption[];
  currentMonth: string;
  today: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const tabs = tabsForRole(role);
  const [tab, setTab] = useState<TabId>(tabs[0] ?? "calendar");
  const [toast, setToast] = useState("");
  const closeToast = useCallback(() => setToast(""), []);

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = tabs.indexOf(tab);
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    if (next) {
      setTab(next);
      document.getElementById(`tab-${next}`)?.focus();
    }
  }

  return (
    <div>
      <header className="mb-3">
        <h1 className="m-0 text-[18px] font-semibold">นัดหมาย</h1>
        <p className="m-0 mt-0.5 text-[12.5px] text-fg-muted">
          {role === "recorder"
            ? "ปฏิทินงานที่นัดไว้ (ดูอย่างเดียว)"
            : "โทรนัดลูกค้าที่ถึงรอบบริการ ลงวัน-เวลา-ทีม และดูปฏิทินงานที่นัดไว้"}
        </p>
      </header>

      <div role="tablist" aria-label="แท็บย่อยของนัดหมาย" onKeyDown={onTabKey} className="mb-3 flex gap-1 border-b border-border">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-selected={tab === t}
            aria-controls="appt-panel"
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
            className={cx(
              "-mb-px min-h-11 cursor-pointer border-b-2 px-4 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent",
              tab === t ? "border-accent font-semibold text-accent-strong" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>

      <section id="appt-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={-1}>
        {tab === "calls" && tabs.includes("calls") ? (
          <CallsTab supabase={supabase} role={role} teams={teams} currentMonth={currentMonth} today={today} onToast={setToast} />
        ) : (
          <CalendarTab supabase={supabase} teams={teams} currentMonth={currentMonth} today={today} />
        )}
      </section>

      <Toast message={toast} onClose={closeToast} />
    </div>
  );
}
