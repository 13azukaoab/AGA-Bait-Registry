-- =====================================================================
-- M65 RLS เร็วขึ้น โดยสิทธิ์เท่าเดิมทุกตัว — เจ้าของสั่ง 10 ธ.ค. 2026 "สั่งหมวด 2 เลย" (ค้นหาช้าลง)
--
-- ปัญหา (HQ วัดบน cloud): policy เรียก current_app_role() / is_host() / branch_in_scope(...) ทุกแถว
--   → ค้นลูกค้า 2,632 แถว: ไม่ผ่าน RLS 6.6 ms · ผ่าน RLS (host) 221 ms · advisor: multiple_permissive_policies 44 · auth_rls_initplan 5
--
-- สรุป logic (ไฟล์ส่วน policy สร้างอัตโนมัติจาก scripts/rls-perf/generate_policies.py — อ่าน policy ที่ใช้อยู่จริง
--   ซึ่งตรงกับ cloud 10 ธ.ค. 2026 (md5 544b2d1d… · 89 ตัว) แล้วแปลงแบบกลไก ไม่เขียนเงื่อนไขใหม่ด้วยมือ):
--   1. รวม permissive policy ต่อ (ตาราง, คำสั่ง) เหลือตัวเดียว ชื่อ <ตาราง>_<select|insert|update|delete>
--      * USING = OR ของ USING ทุกตัวที่ใช้กับคำสั่งนั้น (รวม FOR ALL) · WITH CHECK = OR ของ WITH CHECK
--        (ตัวที่ไม่มี WITH CHECK ใช้ USING แทน) — ตรงกับกติกาของ Postgres สำหรับ permissive หลายตัว จึงสิทธิ์เท่าเดิม
--      * แยก *_host_write FOR ALL ออกเป็นรายคำสั่งไปโดยปริยาย
--   2. ห่อฟังก์ชันที่ไม่ขึ้นกับแถวด้วย (SELECT …) → Postgres คำนวณครั้งเดียวต่อคำสั่ง (initplan):
--      current_app_role() · is_host() · auth.uid() · current_setting(...)
--   3. branch_in_scope(X) → COALESCE((X) = ANY ((SELECT scope_branch_ids())::uuid[]), false)
--      * scope_branch_ids() = id สาขาทุกสาขาใน division_scope ของผู้ใช้ (คำนวณครั้งเดียว) · X ว่าง/ไม่มีสาขา = false เหมือนเดิม
--      * contract_in_scope / visit_in_scope / station_in_scope ยังเรียกต่อแถว (ต้องเป็น SECURITY DEFINER กัน RLS วนซ้ำ)
--        แต่ถูกเรียกเฉพาะ admin/recorder เพราะเงื่อนไขตำแหน่ง (ห่อแล้ว) อยู่ข้างหน้า
--   4. ไม่เปลี่ยนตาราง/ข้อมูล/ฟังก์ชันเดิม · ไม่แตะ audit_trigger · เพิ่มฟังก์ชันใหม่ scope_branch_ids() ตัวเดียว
--   * ยืนยันสิทธิ์เท่าเดิม: supabase/tests/82_rls_perf_equivalence.test.sql — นิพจน์เดิม (จาก cloud) เทียบกับ policy ใหม่
--     ทีละผู้ใช้ทดสอบ 9 แบบ × ตาราง × คำสั่ง × USING/WITH CHECK + โครงสร้าง (permissive ≤ 1 · ห่อครบ) + pgTAP เดิมทั้งชุด
--   * วัดเวลา: scripts/rls-perf/bench.sql (ข้อมูลสมมติจำนวนใกล้ cloud · EXPLAIN ANALYZE ในบทบาท authenticated)
-- =====================================================================

CREATE FUNCTION public.scope_branch_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(array_agg(b.id), '{}'::uuid[])
    FROM public.branches b
   WHERE b.division = ANY (public.current_division_scope());
$$;
COMMENT ON FUNCTION public.scope_branch_ids() IS
  'M65: id สาขาในขอบเขต (division_scope) ของผู้ใช้ปัจจุบัน — ใช้ใน policy แทน branch_in_scope(คอลัมน์) ให้คำนวณครั้งเดียวต่อคำสั่ง';
REVOKE ALL ON FUNCTION public.scope_branch_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.scope_branch_ids() TO authenticated, service_role;

-- =====================================================================
-- policy (สร้างอัตโนมัติ — ห้ามแก้ด้วยมือ · แก้ที่ generate_policies.py แล้วสร้างใหม่)
-- =====================================================================
