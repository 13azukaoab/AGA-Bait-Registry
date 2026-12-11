/**
 * ไอคอนผลการโทร (สไตล์ Tabler · เส้น 2px · 24px) — SVG ในไฟล์ ไม่เพิ่ม dependency
 * ใช้กับปุ่มผลการโทรในลิ้นชัก (CallDrawer) · สีมาจาก currentColor (กำหนดด้วย STATUS_ICON ใน rules.ts)
 */
import type { CallStatus } from "./types";

const P = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const PATHS: Record<CallStatus, React.ReactNode> = {
  // clock
  pending: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 3" />
    </>
  ),
  // phone-off
  unreachable: (
    <>
      <path d="M3 21 21 3" />
      <path d="M5.831 14.161A15.946 15.946 0 0 1 3 5a2 2 0 0 1 2-2h4l2 5-2.5 1.5c.363.75.806 1.45 1.318 2.09M16.5 15.5 19 14l2 2v3a2 2 0 0 1-2 2 15.9 15.9 0 0 1-6.7-1.8" />
    </>
  ),
  // calendar-time
  postponed: (
    <>
      <path d="M11.795 21H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4" />
      <circle cx="18" cy="18" r="4" />
      <path d="M15 3v4M7 3v4M3 11h16M18 16.496V18l1 1" />
    </>
  ),
  // alert-triangle
  issue: (
    <>
      <path d="M12 9v4M10.363 3.591 2.257 17.125a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636-2.87L13.637 3.59a1.914 1.914 0 0 0-3.274 0z" />
      <path d="M12 16h.01" />
    </>
  ),
  // circle-check
  scheduled: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  done: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
};

export function StatusIcon({ status, className }: { status: CallStatus; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" className={className} {...P}>
      {PATHS[status]}
    </svg>
  );
}
