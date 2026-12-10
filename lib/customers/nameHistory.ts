/**
 * ประวัติการเปลี่ยนชื่อลูกค้า (`customer_name_history` · v0.14.8) — ตัวช่วยกลางของ "ค้นด้วยชื่อเดิม" และ "ชื่อตอนเปิดสัญญา"
 *
 * Logic summary:
 *   * ค้นด้วยชื่อเดิม: `findFormerNameMatches` ค้น `old_name` (ILIKE · มี index trigram) → รายการ { customerId, oldName }
 *     หน้าค้นหารวมกับลูกค้าที่ชื่อปัจจุบันตรง (`mergeCustomerMatches`) แล้วแสดงป้าย "เดิมชื่อ …" เฉพาะรายที่เจอจากชื่อเดิมอย่างเดียว
 *   * ชื่อตอนเปิดสัญญา: `nameAt(ชื่อปัจจุบัน, ประวัติ, เวลาเปิดสัญญา)` = ชื่อ `old_name` ของการเปลี่ยนชื่อ "ครั้งแรกหลังเวลานั้น"
 *     (ไม่มีการเปลี่ยนหลังเวลานั้น = ใช้ชื่อปัจจุบัน) → สัญญาที่เปิดก่อนเปลี่ยนชื่อแสดงหมายเหตุ "ตอนเปิดสัญญาใช้ชื่อ …"
 *   * อ่านได้เฉพาะ host/admin/recorder (viewer ไม่ได้ · PDPA) — อ่านไม่ได้ = ไม่ค้น/ไม่แสดง ไม่ทำให้หน้าพัง
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export interface NameChange {
  id: string;
  oldName: string;
  newName: string;
  /** สัญญาที่ใช้แก้ชื่อ (null = แก้ทางอื่น) */
  contractId: string | null;
  changedBy: string | null;
  /** ISO timestamp */
  changedAt: string;
}

export interface FormerNameMatch {
  customerId: string;
  oldName: string;
}

/** ชื่อลูกค้าในช่วงเวลา `atIso` (ชื่อก่อนการเปลี่ยนครั้งแรกหลังเวลานั้น · ไม่มี = ชื่อปัจจุบัน) */
export function nameAt(currentName: string, changes: readonly Pick<NameChange, "oldName" | "changedAt">[], atIso: string): string {
  const after = changes
    .filter((c) => c.changedAt > atIso)
    .sort((a, b) => (a.changedAt < b.changedAt ? -1 : a.changedAt > b.changedAt ? 1 : 0));
  return after[0]?.oldName ?? currentName;
}

/** ค้น `old_name` (ILIKE) · คำค้นต้อง sanitize แล้ว · ผิดพลาด = ว่าง (ค้นด้วยชื่อปัจจุบันยังทำงาน) */
export async function findFormerNameMatches(supabase: SupabaseClient, q: string, limit: number): Promise<FormerNameMatch[]> {
  const { data, error } = await supabase.from("customer_name_history").select("customer_id, old_name").ilike("old_name", `%${q}%`).limit(limit);
  if (error) return [];
  const seen = new Set<string>();
  const out: FormerNameMatch[] = [];
  for (const r of (data ?? []) as { customer_id: string; old_name: string }[]) {
    if (seen.has(r.customer_id)) continue;
    seen.add(r.customer_id);
    out.push({ customerId: r.customer_id, oldName: r.old_name });
  }
  return out;
}

/**
 * รวมลูกค้าที่ชื่อปัจจุบันตรง + ที่เจอจากชื่อเดิม (ไม่ซ้ำ · ชื่อปัจจุบันมาก่อน)
 * `former` = เฉพาะรายที่เจอจากชื่อเดิม "อย่างเดียว" (ชื่อปัจจุบันไม่ตรง) → ไว้แสดงป้าย "เดิมชื่อ …"
 */
export function mergeCustomerMatches(
  byName: readonly string[],
  byFormer: readonly FormerNameMatch[],
): { ids: string[]; former: Map<string, string> } {
  const ids = [...byName];
  const have = new Set(byName);
  const former = new Map<string, string>();
  for (const f of byFormer) {
    if (have.has(f.customerId)) continue;
    have.add(f.customerId);
    ids.push(f.customerId);
    former.set(f.customerId, f.oldName);
  }
  return { ids, former };
}
