/** นับแถวร่างที่แนบ PDF ไว้แล้วแต่ยังไม่ได้กด "บันทึกเข้าทะเบียน" (ไฟล์ยังไม่ถูกอัปโหลด) */
export function countPendingFiles(drafts: ReadonlyArray<{ pendingPdf?: unknown }>): number {
  return drafts.filter((d) => Boolean(d.pendingPdf)).length;
}
