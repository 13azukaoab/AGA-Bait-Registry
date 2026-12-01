/**
 * ค่าคงที่ร่วมของตารางเปิดงาน (class ของ th/td/กล่องตาราง/ช่องกรอก)
 * แยกออกจาก NewContractsClient.tsx เพื่อให้ TableHeader / SavedRow / DraftTableRow ใช้ชุดเดียวกัน
 */

export const INPUT =
  "w-full min-w-0 rounded-md border bg-surface px-1.5 py-1 text-[13px] text-fg placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent disabled:bg-surface-2 disabled:text-fg-faint";
// sticky top-0: หัวตารางค้างบนสุดของกล่องเลื่อน (ดูกล่อง TABLE_BOX) · พื้นทึบ + เงาเส้นล่าง เพราะ border-collapse ทำให้ border ของ th เลื่อนหายตอน sticky
export const TH =
  "sticky top-0 z-10 whitespace-nowrap border-b border-border bg-surface-2 px-2 py-2 text-left text-[12px] font-semibold text-fg-muted shadow-[inset_0_-1px_0_var(--border)]";
// กล่องตาราง: เลื่อนแนวตั้งในกล่อง (หัวตารางค้าง) เฉพาะจอที่ "กว้าง >= md และสูง >= 800px" เท่านั้น
// เหตุผล: จอโน้ตบุ๊กเตี้ย (~590px) กล่องที่ถูกจำกัดความสูงจะไม่พอดีจอ ขอบล่าง/แถบเลื่อนอยู่ใต้รอยพับ
//   ล้อเมาส์เลื่อนในกล่องก่อนแล้วหน้าถึงขยับ → ดูเหมือนตารางกับปฏิทินแย่งกันเลื่อน/ทับกัน (เลื่อนซ้อนกัน)
// จอสูงพอ: max-h = ความสูงจอ − topbar − ขอบเล็กน้อย (1.5rem) → เลื่อนหน้าให้กล่องชนบนแล้วเห็นขอบล่างครบ
// จอเตี้ย / มือถือ: ไม่จำกัดความสูง ปล่อยหน้าเลื่อนปกติ (เลื่อนแนวนอนยังอยู่ในกล่อง) หัวตารางจึงไม่ค้าง
// หมายเหตุ: class ต้องเขียนเต็มในสตริง (ห้ามต่อสตริง) เพื่อให้ Tailwind สแกนเจอ
// @container: ให้แถวย่อย "ข้อมูลติดต่อ" ใช้ความกว้างที่มองเห็นของกล่อง (100cqw) แล้ว sticky left-0 ไม่เลื่อนหายตอนเลื่อนแนวนอน (ContactFields.tsx)
export const TABLE_BOX =
  "@container relative overflow-x-auto [@media(min-width:768px)_and_(min-height:800px)]:max-h-[calc(100dvh-var(--topbar-h)-1.5rem)] [@media(min-width:768px)_and_(min-height:800px)]:overflow-y-auto rounded-[var(--radius-card)] border border-border bg-surface";
export const TD = "border-b border-border px-1.5 py-1 align-middle";

export const border = (bad: boolean) => (bad ? "border-danger" : "border-border-strong");
