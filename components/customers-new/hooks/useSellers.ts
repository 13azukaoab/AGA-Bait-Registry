import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

import { toSellerOption, type SellerOption, type SellerRow } from "@/lib/sellers/match";

import type { MasterData } from "../types";

/**
 * รายชื่อผู้ขายสำหรับเดาชื่อในช่อง "ผู้ขาย" — โหลดครั้งเดียวต่อหน้า (ยกมาจาก NewContractsClient ตรงๆ)
 */
export function useSellers(supabase: SupabaseClient, master: MasterData): SellerOption[] {
  // 2.143: รายชื่อผู้ขายสำหรับเดาชื่อ — โหลดครั้งเดียวต่อหน้า · RLS: host/admin อ่านได้ (recorder/viewer อ่านไม่ได้)
  // โหลดทั้งหมดรวม inactive (DB ไม่เพิ่มชื่อที่มีอยู่แม้ปิดใช้งาน จึงไม่ควรขึ้นป้าย "ใหม่") · อ่านไม่ได้/ผิดพลาด/ว่าง = ไม่มีคำแนะนำ ช่องผู้ขายเป็นช่องข้อความธรรมดา (ไม่ขึ้นป้าย "ใหม่")
  const [sellers, setSellers] = useState<SellerOption[]>([]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase
          .from("sellers")
          .select("id,name,position,branch_id,is_active");
        if (cancelled || error || !data) return;
        const names = new Map(master.branches.map((b) => [b.id, b.name]));
        setSellers((data as SellerRow[]).map((r) => toSellerOption(r, names)));
      } catch {
        // ไม่มีตาราง/ไม่มีสิทธิ์/ออฟไลน์ → คงเป็นช่องข้อความธรรมดา
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, master.branches]);
  return sellers;
}
