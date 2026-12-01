/**
 * ฝั่งต่อ DB ของการนำเข้ารายชื่อผู้ขาย (PostgREST + service_role เท่านั้น · ห้าม role postgres)
 * ตาราง sellers ตามสัญญาหมวด 2 (migration 20261115420000): id · name · position · branch_id (nullable) · is_active · source · created_at/by
 * ตรรกะแผน/เขียนอยู่ที่ sellerImport.ts (มีเทสด้วย client ปลอม)
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ExistingSellerRow, SellerWriter } from "./sellerImport";

const PAGE = 1000;

/** branches.name → id */
export async function loadBranchIds(client: SupabaseClient): Promise<Map<string, string>> {
  const { data, error } = await client.from("branches").select("id, name").range(0, PAGE - 1);
  if (error) throw new Error(`อ่าน branches ไม่สำเร็จ: ${error.code ? `[${error.code}] ` : ""}${error.message}`);
  return new Map(((data ?? []) as { id: string; name: string }[]).map((b) => [b.name, b.id]));
}

/** sellers ที่มีอยู่ทั้งหมด (ทุก source · ทั้ง active และไม่ active — unique index ไม่สน is_active) */
export async function loadExistingSellers(client: SupabaseClient): Promise<ExistingSellerRow[]> {
  const out: ExistingSellerRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from("sellers").select("id, name, branch_id").order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`อ่าน sellers ไม่สำเร็จ: ${error.code ? `[${error.code}] ` : ""}${error.message}`);
    const rows = (data ?? []) as ExistingSellerRow[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

export function supabaseSellerWriter(client: SupabaseClient): SellerWriter {
  return {
    async insert(row) {
      const { error } = await client.from("sellers").insert(row);
      return { error: error ? { code: error.code, message: error.message } : null };
    },
  };
}
