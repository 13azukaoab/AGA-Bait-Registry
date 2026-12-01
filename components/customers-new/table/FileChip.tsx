import { Chip } from "@/components/ui";

import { PdfIcon } from "../PdfIcon";

/** ปุ่มไฟล์แนบ: แนบแล้ว = "[ไอคอน] PDF ✓" (ข้อความคงที่ — เจ้าของตัดสิน) · ยังไม่แนบ = เตือนสีเหลือง */
export function FileChip({
  attached,
  extra,
  onClick,
}: {
  attached: boolean;
  extra: number;
  onClick: () => void;
}) {
  return (
    <Chip tone={attached ? "ok" : "pend"} onClick={onClick}>
      <PdfIcon />
      {attached ? "PDF ✓" : "แนบ"}
      {extra > 0 ? <span className="num">· SP {extra}</span> : null}
    </Chip>
  );
}
