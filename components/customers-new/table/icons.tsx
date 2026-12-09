/** ไอคอนเส้นของปุ่มท้ายแถว (สีตาม currentColor — ผู้ใช้กำหนดสีด้วย token ที่ปุ่ม) */
import type { ReactNode } from "react";

function Icon({ name, children }: { name: string; children: ReactNode }) {
  return (
    <svg
      data-icon={name}
      aria-hidden="true"
      viewBox="0 0 16 16"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function TrashIcon() {
  return (
    <Icon name="trash">
      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.6 9.5h6.8L12 4M6.6 6.8v4.2M9.4 6.8v4.2" />
    </Icon>
  );
}

/** ดินสอ — ปุ่มแก้ไขสัญญา */
export function PencilIcon() {
  return (
    <Icon name="pencil">
      <path d="M10.5 2.5l3 3L5.5 13.5 2 14l.5-3.5 8-8zM9 4l3 3" />
    </Icon>
  );
}

/** หน้าปัดนาฬิกา — ปุ่มดูประวัติการแก้ไข */
export function HistoryIcon() {
  return (
    <Icon name="history">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.5V8H5.2" />
    </Icon>
  );
}
