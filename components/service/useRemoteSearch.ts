"use client";

/**
 * useRemoteSearch — ค้นสัญญาที่ฐานข้อมูลตามคำค้นในช่องค้นหา (ใช้ร่วม /service และ /bait)
 *
 * Logic summary:
 *   * หน่วง 300 มิลลิวินาทีหลังพิมพ์ · คำสั้นเกินไป (ilikePattern = null) ไม่ยิง
 *   * ผลผูกกับคำค้นที่ใช้ → คืน null ถ้าผลยังไม่ตรงคำปัจจุบัน (กันโชว์ผลของคำเก่า) = "กำลังค้น"
 *   * `version` เปลี่ยน = ค้นคำเดิมใหม่ (หลังให้/ยกเลิกสิทธิ์บริการหลังหมดสัญญา) · ระหว่างรอแสดงผลเดิมไว้ ไม่กระพริบ "กำลังค้น"
 *   * ค้นพัง (throw) = ผลที่มี error · ไม่ log คำค้น (อาจเป็นชื่อลูกค้า)
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

import { todayBangkok } from "@/lib/service/months";

import { ilikePattern, searchAllZones, type ZoneSearchResult } from "./zoneSearch";

export function useRemoteSearch(
  supabase: SupabaseClient,
  query: string,
  month: string,
  enabled = true,
  version = 0,
): ZoneSearchResult | null {
  const [found, setFound] = useState<{ query: string; month: string; result: ZoneSearchResult } | null>(null);

  useEffect(() => {
    if (!enabled || ilikePattern(query) === null) return;
    let stale = false;
    const timer = setTimeout(() => {
      searchAllZones(supabase, query, month, todayBangkok())
        .catch((): ZoneSearchResult => ({ hits: [], more: false, error: "search_failed" }))
        .then((result) => {
          if (!stale) setFound({ query, month, result });
        });
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [supabase, query, month, enabled, version]);

  return found && found.query === query && found.month === month ? found.result : null;
}
