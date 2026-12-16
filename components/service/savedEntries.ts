/**
 * "กรอกแล้ว" — ดูว่าตัวเองกรอกอะไรไปล่าสุด (/service · pure function ล้วน)
 *
 * Logic summary:
 *   * ข้อมูลต่อสัญญา = การเข้าแบบบริการประจำเดือน (routine · ไม่ใช่ชดเชย) ของเดือนที่เลือก
 *     (`visits.created_at` / `created_by`) — ชุดเดียวกับที่ทำให้ขึ้น "กรอกแล้ว" · งานซ่อม/ติดตามผลไม่นับ
 *   * **เวลาคือตอนบันทึกครั้งแรกของการเข้านั้น** — `visits` ไม่มีเวลาแก้ล่าสุด (trigger ตรึง created_at ตอน UPDATE ·
 *     ประวัติการแก้ใน audit_log หัวหน้างานอ่านไม่ได้) แก้ไขภายหลังจึงไม่เลื่อนลำดับ
 *   * สัญญาที่มีหลายการเข้า ใช้ครั้งที่บันทึกล่าสุด · "เฉพาะที่ฉันกรอก" = มีอย่างน้อย 1 การเข้าที่ฉันบันทึก
 *     แล้วเรียง/แสดงตามครั้งล่าสุด **ของฉัน**
 *   * เรียงใหม่→เก่า · ไม่รู้เวลา = ท้ายสุด · เวลาเท่ากันเรียงตามเลขสัญญา
 *   * เวลาแสดงเป็นเวลาไทย (+07:00 ตายตัว ไม่ขึ้นกับเครื่องผู้ใช้)
 *   * ข้อความหลังบันทึก (`savedToast`): "บันทึกแล้ว · <ลูกค้า> <เลขสัญญา> · HH:MM" + (M72) " · ปกติ N จุด · พบปลวก X"
 *     เมื่อมีสรุป IG/IC (นิยาม N / X ที่ igIcNormal.ts `igIcSaveSummary`) · ติดตามผล AG อย่างเดียวไม่มีส่วนท้าย
 */
import { summaryText, type IgIcSaveSummary } from "./igIcNormal";
import type { ContractListItem } from "./types";

export interface VisitSave {
  /** ISO timestamp (visits.created_at) */
  at: string;
  /** visits.created_by · null = ข้อมูลนำเข้า/ไม่รู้ผู้บันทึก */
  by: string | null;
}

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const SAVED_PREFIX = "บันทึกแล้ว · ";

const timeOf = (s: VisitSave | null): number => {
  const t = s ? Date.parse(s.at) : Number.NaN;
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
};

/** การบันทึกล่าสุด · ระบุ `byUserId` = เฉพาะของคนนั้น */
export function latestSave(saves: readonly VisitSave[] | undefined, byUserId?: string): VisitSave | null {
  let best: VisitSave | null = null;
  for (const s of saves ?? []) {
    if (byUserId !== undefined && s.by !== byUserId) continue;
    if (best === null || timeOf(s) > timeOf(best)) best = s;
  }
  return best;
}

/** รายชื่อแท็บ "กรอกแล้ว": เฉพาะรายที่มีบริการประจำเดือนแล้ว เรียงบันทึกล่าสุดก่อน */
export function doneEntries(
  items: readonly ContractListItem[],
  mine: { userId: string; only: boolean },
): ContractListItem[] {
  const by = mine.only ? mine.userId : undefined;
  return items
    .filter((c) => c.routineCountInMonth > 0)
    .map((item) => ({ item, save: latestSave(item.saves, by) }))
    .filter((x) => !mine.only || x.save !== null)
    .sort((a, b) => {
      const ta = timeOf(a.save);
      const tb = timeOf(b.save);
      if (ta !== tb) return ta > tb ? -1 : 1;
      return a.item.contractNo.localeCompare(b.item.contractNo);
    })
    .map((x) => x.item);
}

const bangkokIso = (ms: number): string => new Date(ms + BANGKOK_OFFSET_MS).toISOString();

/** "dd/mm HH:MM" เวลาไทย · ค่าที่อ่านไม่ได้ = "" */
export function formatSaveStamp(at: string): string {
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) return "";
  const iso = bangkokIso(ms);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`;
}

/** "บันทึก dd/mm HH:MM · ชื่อ" · ไม่รู้ชื่อ = เวลาอย่างเดียว · ไม่มีเวลา = "" */
export function saveLabel(save: VisitSave | null, names: Readonly<Record<string, string>>): string {
  const stamp = save ? formatSaveStamp(save.at) : "";
  if (!stamp) return "";
  const name = save?.by ? names[save.by] : undefined;
  return name ? `บันทึก ${stamp} · ${name}` : `บันทึก ${stamp}`;
}

/** ข้อความหลังบันทึกสำเร็จ (เวลาไทยจากนาฬิกาเครื่องผู้ใช้) · มีสรุป IG/IC = ต่อท้าย "· ปกติ N จุด · พบปลวก X" */
export function savedToast(customerName: string, contractNo: string, now: Date, summary?: IgIcSaveSummary | null): string {
  const who = [customerName, contractNo].filter(Boolean).join(" ");
  return `${SAVED_PREFIX}${who} · ${bangkokIso(now.getTime()).slice(11, 16)}${summary ? summaryText(summary) : ""}`;
}

export const isSavedToast = (message: string): boolean => message.startsWith(SAVED_PREFIX);

/** id ผู้บันทึกที่ยังไม่รู้ชื่อ (ไม่ซ้ำ) */
export function unnamedSaverIds(
  items: readonly ContractListItem[],
  known: Readonly<Record<string, string>>,
): string[] {
  const ids = new Set<string>();
  for (const c of items) {
    for (const s of c.saves ?? []) if (s.by && known[s.by] === undefined) ids.add(s.by);
  }
  return [...ids];
}
