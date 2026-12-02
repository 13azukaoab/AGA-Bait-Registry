/**
 * ค่าคงที่ร่วมของตารางเปิดงาน (class ของ th/td/กล่องตาราง/ช่องกรอก)
 * แยกออกจาก NewContractsClient.tsx เพื่อให้ TableHeader / SavedRow / DraftTableRow ใช้ชุดเดียวกัน
 */

export const INPUT =
  "w-full min-w-0 rounded-md border bg-surface px-1.5 py-1 text-[13px] text-fg placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent disabled:bg-surface-2 disabled:text-fg-faint";
// sticky top-0: หัวตารางค้างบนสุดของกล่องเลื่อน (ดูกล่อง TABLE_BOX) · พื้นทึบ + เงาเส้นล่าง/ขวา เพราะ border-collapse ทำให้ border ของ th เลื่อนหายตอน sticky
// หัวคอลัมน์ทุกช่องจัดกึ่งกลาง (ห้ามใส่ text-left/right ซ้อนที่ th) · เซลล์ข้อมูลจัดตามชนิดข้อมูลที่ td เอง
export const TH =
  "sticky top-0 z-10 whitespace-nowrap border-b border-r border-border bg-surface-2 px-2 py-2 text-center text-[12px] font-semibold text-fg-muted shadow-[inset_-1px_0_0_var(--border),inset_0_-1px_0_var(--border)] last:border-r-0 last:shadow-[inset_0_-1px_0_var(--border)]";
// กล่องตาราง (เจ้าของ 2 ธ.ค. 2026: "หน้าพอดีจอ ไม่มีแถบเลื่อนซ้อน เลื่อนเฉพาะในตาราง"):
//   md ขึ้นไป: หน้าสูงพอดีจอ (page.tsx) · กล่องตารางกินพื้นที่ที่เหลือ (flex-1) แล้วเลื่อนเอง ทั้งแนวตั้ง/แนวนอน หัวตาราง sticky
//   min-h-[12rem]: จอเตี้ยมากจนตารางเหลือน้อยกว่านี้ → หน้าเลื่อนได้เองแทน (ไม่ให้ตารางแคบจนใช้ไม่ได้)
//   มือถือ (< md): ไม่จำกัดความสูง ปล่อยหน้าเลื่อนปกติ
// หมายเหตุ: class ต้องเขียนเต็มในสตริง (ห้ามต่อสตริง) เพื่อให้ Tailwind สแกนเจอ
// @container: ให้แถวย่อย "ข้อมูลติดต่อ" ใช้ความกว้างที่มองเห็นของกล่อง (100cqw) แล้ว sticky left-0 ไม่เลื่อนหายตอนเลื่อนแนวนอน (ContactFields.tsx)
export const TABLE_BOX =
  "@container relative overflow-x-auto md:min-h-[12rem] md:flex-1 md:overflow-y-auto rounded-[var(--radius-card)] border border-border bg-surface";
// เส้นตั้งคั่นคอลัมน์ = --border · เส้นนอนคั่นแถว = --border-strong (ชัดกว่า) · เซลล์สุดท้ายไม่มีเส้นขวา (กล่องมีขอบแล้ว)
export const TD =
  "border-b border-r border-b-border-strong border-r-border px-1.5 py-1 align-middle last:border-r-0";

export const border = (bad: boolean) => (bad ? "border-danger" : "border-border-strong");
