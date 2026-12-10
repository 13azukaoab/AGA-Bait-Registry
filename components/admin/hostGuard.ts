/**
 * ด่านสิทธิ์ฝั่ง server ของ server action หน้า "จัดการผู้ใช้" / "ตั้งค่า" — เรียกต้นทุกคำขอ
 *
 *   * v0.15.0: `requireUserManagerAction()` = ด่าน host เดิม + RPC `is_owner_or_om()` (เฉพาะเจ้าของ/OM) — ใช้กับทุก action ที่
 *     จัดการบัญชีผู้ใช้/ตำแหน่ง และบันทึกเกณฑ์ Tier · PM ถูกปฏิเสธ FORBIDDEN ก่อนแตะ service role (action ผู้ใช้ข้าม RLS)
 *
 * Logic summary:
 *   * ไม่พึ่งการซ่อนปุ่ม/เมนู: ทุก action ต้องผ่าน `requireHostAction()` ก่อนแตะข้อมูล
 *   * ตรวจ 3 ชั้นด้วย session ของผู้เรียกเอง (ไม่ใช้ service role):
 *       1. ล็อกอินอยู่  2. RPC `is_host()` (ฐานข้อมูลตัดสิน)  3. โปรไฟล์ยังเปิดอยู่และ role = host
 *   * ล้มเหลว = คืน failure (UNAUTHENTICATED / FORBIDDEN / UPSTREAM_ERROR) ไม่โยน error
 *   * ⚠ ใช้ได้เฉพาะฝั่ง server (import `lib/supabase/server` → next/headers)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { fetchProfileByUserId } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

import { failure, type ActionFailure } from "./adminErrors";

export type HostContext = { ok: true; supabase: SupabaseClient; callerId: string };

export async function requireHostAction(): Promise<HostContext | ActionFailure> {
  const supabase = (await createClient()) as SupabaseClient;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("UNAUTHENTICATED");

  const { data: isHost, error } = await supabase.rpc("is_host");
  if (error) return failure("UPSTREAM_ERROR");
  if (isHost !== true) return failure("FORBIDDEN");

  const profile = await fetchProfileByUserId(supabase, user.id);
  if (!profile || !profile.isActive) return failure("UNAUTHENTICATED");
  if (profile.role !== "host") return failure("FORBIDDEN");

  return { ok: true, supabase, callerId: user.id };
}

/**
 * ด่านจัดการผู้ใช้ / เกณฑ์ Tier: host + เจ้าของหรือ OM เท่านั้น (ฐานข้อมูลตัดสินด้วย `is_owner_or_om()` — migration M66)
 * ล้ม = FORBIDDEN (ไม่ใช่ owner/om) · UPSTREAM_ERROR (RPC ตอบไม่ได้ — ปฏิเสธไว้ก่อน ไม่ปล่อยผ่าน)
 */
export async function requireUserManagerAction(): Promise<HostContext | ActionFailure> {
  const host = await requireHostAction();
  if (!host.ok) return host;
  const { data: ownerOm, error } = await host.supabase.rpc("is_owner_or_om");
  if (error) return failure("UPSTREAM_ERROR");
  if (ownerOm !== true) return failure("FORBIDDEN");
  return host;
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
