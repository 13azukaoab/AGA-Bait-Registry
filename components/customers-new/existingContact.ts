/**
 * อ่านข้อมูลติดต่อของลูกค้าเดิมตอนผูก Renew (customers.address / contact_name + customer_phones)
 *
 * Logic summary:
 *   * อ่านด้วย Supabase client ของผู้ใช้ — RLS ตัดสินสิทธิ์ (host/admin อ่านได้ตามขอบเขต)
 *   * อ่านไม่ได้/ผิดพลาด = null (หน้าจอถือว่าไม่รู้ข้อมูลเดิม: ไม่บังคับ ไม่เตือน — DB ตัดสินตอนบันทึก)
 *   * เบอร์เรียงตาม sort_order
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ExistingContact } from "./types";

interface CustomerRow {
  address: string | null;
  contact_name: string | null;
}
interface PhoneRow {
  phone: string;
  label: string | null;
  sort_order: number | null;
}

/** แปลงผลอ่านจาก DB เป็น ExistingContact (แยกไว้ให้เทสได้) */
export function toExistingContact(
  customerId: string,
  customer: CustomerRow,
  phones: readonly PhoneRow[],
): ExistingContact {
  return {
    customerId,
    address: (customer.address ?? "").trim(),
    contactName: (customer.contact_name ?? "").trim(),
    phones: [...phones]
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((p) => ({ phone: p.phone, label: p.label ?? "" })),
  };
}

export async function fetchExistingContact(
  supabase: SupabaseClient,
  customerId: string,
): Promise<ExistingContact | null> {
  const [c, p] = await Promise.all([
    supabase.from("customers").select("address, contact_name").eq("id", customerId).maybeSingle(),
    supabase
      .from("customer_phones")
      .select("phone, label, sort_order")
      .eq("customer_id", customerId)
      .order("sort_order", { ascending: true }),
  ]);
  if (c.error || p.error || !c.data) return null;
  return toExistingContact(customerId, c.data as CustomerRow, (p.data ?? []) as PhoneRow[]);
}
