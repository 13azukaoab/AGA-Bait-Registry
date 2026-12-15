/**
 * ย้ายสาขาลูกค้า — เรียก RPC `move_customer_branch` (ใช้ Supabase client ของผู้ใช้ที่ล็อกอิน ไม่ใช้ service role)
 *
 * Logic summary:
 *   * ย้ายทั้งลูกค้า (ทุกสัญญาเปลี่ยนสาขาตาม) · สิทธิ์จริงตัดสินที่ DB (เจ้าของ/OM ทุกสาขา · admin ต้องมีทั้งสองสาขาในขอบเขต · อื่นๆ 42501)
 *   * พารามิเตอร์/ข้อความ error อยู่ที่ `branchGuard.ts` (pure · เทสแล้ว) — ไฟล์นี้แค่เรียก RPC + อ่านผล
 *   * ผลสำเร็จ: `changed` = false เมื่อสาขาเดิม = สาขาใหม่ (DB ไม่ทำอะไร) · `forcedClosedMonths` = เดือนที่ปิดแล้วที่ถูกข้าม (ต้องสั่งคำนวณ snapshot ใหม่)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { buildMoveParams, describeMoveError, type MoveFailure, type MoveProfile } from "./branchGuard";

export type MoveResult =
  | {
      ok: true;
      changed: boolean;
      fromBranchId: string | null;
      toBranchId: string | null;
      forcedClosedMonths: string[];
    }
  | { ok: false; failure: MoveFailure };

/** อ่านผลของ RPC (jsonb) — รูปแบบแปลก = ถือว่าสำเร็จแต่ไม่รู้รายละเอียด (DB ไม่ error แปลว่าย้ายแล้ว) */
export function parseMoveResult(data: unknown): Extract<MoveResult, { ok: true }> {
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  const months = Array.isArray(row?.forced_closed_months)
    ? (row.forced_closed_months as unknown[]).filter((m): m is string => typeof m === "string")
    : [];
  return {
    ok: true,
    changed: row?.changed !== false,
    fromBranchId: str(row?.from_branch_id),
    toBranchId: str(row?.to_branch_id),
    forcedClosedMonths: months,
  };
}

export async function moveCustomerBranch(
  supabase: SupabaseClient,
  profile: Pick<MoveProfile, "role" | "positionCode">,
  input: { customerId: string; newBranchId: string; reason: string; force?: boolean },
): Promise<MoveResult> {
  const { data, error } = await supabase.rpc("move_customer_branch", buildMoveParams(profile, input));
  if (error) return { ok: false, failure: describeMoveError(error, profile) };
  return parseMoveResult(data);
}
