import { Button } from "@/components/ui";

/** แถบบันทึกใต้ตาราง (อยู่นอกกล่องเลื่อนแนวนอน) + ข้อความเตือนไฟล์ที่รอบันทึก */
export function SaveBar({
  readyCount,
  draftCount,
  saving,
  pendingFileCount,
  onAddRow,
  onSaveAll,
}: {
  readyCount: number;
  draftCount: number;
  saving: boolean;
  pendingFileCount: number;
  onAddRow: () => void;
  onSaveAll: () => void;
}) {
  // แถบบันทึก: อยู่นอกกล่องเลื่อนแนวนอนของตาราง เพื่อให้เห็นปุ่มเสมอแม้เลื่อนตารางไปขวาสุด
  return (
    <div
      data-testid="save-bar"
      className="flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-border bg-surface px-3 py-2"
    >
      <Button variant="add" onClick={onAddRow}>
        เพิ่มแถว
      </Button>
      <span className="flex-1" />
      <span className="text-[12px] text-fg-muted">
        บันทึกได้ <b className="num">{readyCount}</b> จาก <b className="num">{draftCount}</b>{" "}
        แถว · แถวขอบแดงขาดข้อมูลจำเป็น · ยังไม่แนบไฟล์ = เตือน แต่บันทึกต่อได้
      </span>
      <Button
        data-tour="new-save"
        variant="save"
        loading={saving}
        disabled={draftCount === 0}
        onClick={onSaveAll}
      >
        บันทึกเข้าทะเบียน
      </Button>
      {pendingFileCount > 0 ? (
        <span className="basis-full text-right text-[12px] font-semibold text-warn" role="status">
          มีไฟล์รอบันทึก {pendingFileCount} ไฟล์ — กด &quot;บันทึกเข้าทะเบียน&quot; เพื่อบันทึกจริง
        </span>
      ) : null}
    </div>
  );
}
