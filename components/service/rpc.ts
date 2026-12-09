/**
 * ตัวเรียก RPC ของหน้ากรอกข้อมูลทำบริการ (ฝั่ง client · Supabase client ของผู้ใช้จริง · RLS ทำงาน)
 *
 * Logic summary:
 *   * `initialize_contract_stations(p_contract_id, p_ig_nos, p_ic_nos, p_transfer_station_ids)` — ครั้งเดียวต่อสัญญา
 *       ตอบ SV007 (ตั้งไปแล้ว — เช่น กดซ้ำหลังบันทึกผลไม่สำเร็จ) ถือว่าผ่าน แล้วให้ผู้เรียกโหลดสถานีใหม่ต่อ
 *   * `save_service_visit(p jsonb)` — 1 การเรียก = 1 transaction (สร้าง/แก้การเข้า · ทีม · ผลตรวจ · งานซ่อม) — หน้า /bait
 *   * `save_service_visit_points(p jsonb)` — หน้า /service (เลขจุดตามการ์ดงาน · ทั้งปกติและชดเชย)
 *   * `delete_service_visit(p_visit_id)` — ย้อนผลงานซ่อมแล้วลบการเข้า
 *   * ทุกฟังก์ชันคืน `{ ok: true } | { ok: false, error: ServiceError }` (แปลเป็นไทยแล้ว · บั๊กหน้าจอ console.error ดิบ)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { SavePayload } from "./buildPayload";
import { buildMakeupPayload } from "./makeup";
import { describeServiceError, type DbErrorLike, type ServiceError } from "./errors";
import type { PointSavePayload } from "./pointPayload";
import type { InitPlan } from "./setup";

export type RpcResult = { ok: true; alreadyDone?: boolean } | { ok: false; error: ServiceError };

function fail(error: DbErrorLike): RpcResult {
  const described = describeServiceError(error);
  if (described.isBug) console.error("[service] RPC error", error);
  return { ok: false, error: described };
}

export async function initializeStations(
  supabase: SupabaseClient,
  contractId: string,
  plan: InitPlan,
): Promise<RpcResult> {
  const { error } = await supabase.rpc("initialize_contract_stations", {
    p_contract_id: contractId,
    p_ig_nos: plan.igNos,
    p_ic_nos: plan.icNos,
    p_transfer_station_ids: plan.transferIds,
  });
  if (!error) return { ok: true };
  if (error.code === "SV007") return { ok: true, alreadyDone: true };
  return fail(error);
}

export async function saveServiceVisit(supabase: SupabaseClient, payload: SavePayload): Promise<RpcResult> {
  const { error } = await supabase.rpc("save_service_visit", { p: payload });
  return error ? fail(error) : { ok: true };
}

/**
 * หน้า /service: `save_service_visit_points(p jsonb)` — เลขจุดตามการ์ดงาน (contract 2026-12-09 §4 · ผลคืนเหมือน save_service_visit)
 * client ไม่ผูก schema type จึงเรียกด้วยชื่อ string ได้เลย
 */
export async function saveServiceVisitPoints(supabase: SupabaseClient, payload: PointSavePayload): Promise<RpcResult> {
  const { error } = await supabase.rpc("save_service_visit_points", { p: payload });
  if (!error) return { ok: true };
  const described = describeServiceError(error);
  if (described.isBug) console.error("[service] points RPC error code", error.code ?? "unknown");
  return { ok: false, error: described };
}

/**
 * บันทึกบริการชดเชย (DECISIONS 2.96): payload เลขจุด + makeup_for_month → `save_service_visit_points`
 * (RPC ส่งต่อให้ save_makeup_service_visit ด้วยกติกาชดเชยเดิม · contract 2026-12-09 §4)
 * ผูกการเข้าเข้ากับเดือนที่ตกใน transaction เดียว · error แปลเป็นไทย · log เฉพาะรหัส error (ไม่ log ข้อความดิบ/ข้อมูลลูกค้า — PDPA)
 */
export async function saveMakeupServiceVisit(supabase: SupabaseClient, payload: PointSavePayload, missedMonth: string): Promise<RpcResult> {
  const { error } = await supabase.rpc("save_service_visit_points", { p: buildMakeupPayload(payload, missedMonth) });
  if (!error) return { ok: true };
  const described = describeServiceError(error);
  if (described.isBug) console.error("[service] makeup RPC error code", error.code ?? "unknown");
  return { ok: false, error: described };
}

export async function deleteServiceVisit(supabase: SupabaseClient, visitId: string): Promise<RpcResult> {
  const { error } = await supabase.rpc("delete_service_visit", { p_visit_id: visitId });
  return error ? fail(error) : { ok: true };
}
