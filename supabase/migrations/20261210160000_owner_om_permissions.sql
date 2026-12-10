-- =====================================================================
-- M66 จัดการผู้ใช้ + เกณฑ์ Tier = เจ้าของ (owner) / OM เท่านั้น — เจ้าของสั่ง 10 ธ.ค. 2026
--     "PM ไม่สามารถ จัดการผู้ใช้ได้ สร้างบัญชี · รีเซ็ตรหัสผ่าน · เปลี่ยนตำแหน่ง · ปิดบัญชี" · "ปรับ tier ด้วย ให้เฉพาะ OM"
--     · จัดการผู้ใช้ = "เจ้าของ + OM"
--     สัญญาข้อมูล: docs/2026-12-10_owner-om-permissions-contract.md
--
-- สรุป logic:
--   1. `is_owner_or_om()` — ผู้ใช้ปัจจุบันเป็นบัญชีใช้งานอยู่ role host ตำแหน่ง owner หรือ om
--      (STABLE · SECURITY DEFINER · ใช้ใน policy แบบ initplan `(SELECT is_owner_or_om())`)
--   2. จัดการผู้ใช้ (ตาราง profiles: เพิ่ม / แก้ชื่อ-ตำแหน่ง-role-เปิดปิด / ลบ) = owner / om
--      * policy profiles_insert / profiles_update / profiles_delete (จาก M65) เปลี่ยน is_host() → is_owner_or_om()
--      * อ่าน profiles เหมือนเดิม (host ทุกแถว · ทุกคนเห็นของตัวเอง)
--      * ทางแก้ข้อมูลตัวเอง (เปลี่ยนชื่อ/รหัส/onboarding) เป็น RPC SECURITY DEFINER เดิม → ไม่กระทบ
--      * กันยกระดับตัวเอง: pm แก้ profiles ไม่ได้เลย (รวมของตัวเอง) → เปลี่ยนตำแหน่งตัวเองเป็น om ไม่ได้
--      * pm (host) ที่สั่ง UPDATE profiles/positions ได้ **42501** (USING host · WITH CHECK owner/om) ไม่ใช่ 0 แถวเงียบ
--      * ⚠ สร้างบัญชี / รีเซ็ตรหัส / แบน-ปลดแบนที่ GoTrue ทำผ่าน service role (ข้าม RLS) → หน้าจอต้องตรวจ
--        `is_owner_or_om()` ฝั่ง server ด้วย (components/admin/hostGuard.ts · userActions.ts — แจ้งหมวด 1)
--   3. ตำแหน่ง (positions เพิ่ม/แก้/ลบ — กำหนดว่าตำแหน่งไหนได้ role อะไร) = owner / om (เป็นส่วนของการจัดการผู้ใช้
--      · pm แก้ role ของตำแหน่งได้ = ยกระดับคนอื่นทางอ้อม) · อ่านเหมือนเดิม
--   4. เกณฑ์ Tier (tier_rules เพิ่ม/แก้/ลบ) = owner / om · อ่านเหมือนเดิม
--      * policy tier_rules_insert/update/delete → is_owner_or_om()
--      * save_tier_rule_set เป็น SECURITY DEFINER (ข้าม RLS) → trigger `tier_rules_owner_om_guard` บังคับซ้ำ
--        เมื่อมีผู้ใช้ล็อกอิน (auth.uid() มีค่า) · งานระบบ/ผู้ดูแลฐานข้อมูล (ไม่มีผู้ใช้) ผ่าน
--        → ไม่ต้องแทนที่ save_tier_rule_set · preview_tier_rule_change (ดูอย่างเดียว) คงให้ host ทุกคน
--   5. สิทธิ์อื่นของ host (pm) คงเดิมทั้งหมด · ไม่แตะ audit_trigger
--   * error: 42501 (ไม่มีสิทธิ์) — รหัสเดิม
--   * ไม่มี UPDATE / DELETE ข้อมูล · เทส: supabase/tests/83_owner_om_permissions.test.sql
-- =====================================================================

CREATE FUNCTION public.is_owner_or_om()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT p.role = 'host' AND p.position_code IN ('owner', 'om')
       FROM public.profiles p WHERE p.user_id = auth.uid() AND p.is_active),
    false
  );
$$;
COMMENT ON FUNCTION public.is_owner_or_om() IS
  'M66: ผู้ใช้ปัจจุบันเป็นเจ้าของ (owner) หรือ OM ที่ใช้งานอยู่ — จัดการผู้ใช้ / ตำแหน่ง / เกณฑ์ Tier';
REVOKE ALL ON FUNCTION public.is_owner_or_om() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_owner_or_om() TO authenticated, service_role;

-- ---- profiles: เขียน = owner / om ----
ALTER POLICY "profiles_insert" ON public.profiles WITH CHECK (( SELECT is_owner_or_om() AS is_owner_or_om));
-- UPDATE: USING = host เห็นแถวเดิม · WITH CHECK = owner/om → pm ที่พยายามแก้ได้ **error 42501** แทน "0 แถวเงียบ"
--   (ป้องกันชั้นที่สอง: ทางรีเซ็ตรหัสของหน้าจออัปเดต must_change_password ก่อนเรียก service role —
--    error นี้ทำให้หยุดก่อนถึง GoTrue · ผลตรวจ security 10 ธ.ค.: pm รีเซ็ตรหัส OM แล้วยึดบัญชีได้ถ้าเป็น 0 แถวเงียบ)
ALTER POLICY "profiles_update" ON public.profiles
  USING (( SELECT is_host() AS is_host)) WITH CHECK (( SELECT is_owner_or_om() AS is_owner_or_om));
ALTER POLICY "profiles_delete" ON public.profiles USING (( SELECT is_owner_or_om() AS is_owner_or_om));

-- ---- positions: เขียน = owner / om ----
ALTER POLICY "positions_insert" ON public.positions WITH CHECK (( SELECT is_owner_or_om() AS is_owner_or_om));
ALTER POLICY "positions_update" ON public.positions
  USING (( SELECT is_host() AS is_host)) WITH CHECK (( SELECT is_owner_or_om() AS is_owner_or_om));   -- pm → 42501 ชัดเจน
ALTER POLICY "positions_delete" ON public.positions USING (( SELECT is_owner_or_om() AS is_owner_or_om));

-- ---- tier_rules: เขียน = owner / om (policy + trigger สำหรับ RPC แบบ SECURITY DEFINER) ----
ALTER POLICY "tier_rules_insert" ON public.tier_rules WITH CHECK (( SELECT is_owner_or_om() AS is_owner_or_om));
ALTER POLICY "tier_rules_update" ON public.tier_rules
  USING (( SELECT is_owner_or_om() AS is_owner_or_om)) WITH CHECK (( SELECT is_owner_or_om() AS is_owner_or_om));
ALTER POLICY "tier_rules_delete" ON public.tier_rules USING (( SELECT is_owner_or_om() AS is_owner_or_om));

CREATE FUNCTION public.tier_rules_owner_om_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_owner_or_om() THEN
    RAISE EXCEPTION 'tier rules can be changed by the owner or OM only' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.tier_rules_owner_om_guard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tier_rules_owner_om_guard() TO authenticated, service_role;

CREATE TRIGGER tier_rules_owner_om_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.tier_rules
  FOR EACH STATEMENT EXECUTE FUNCTION public.tier_rules_owner_om_guard();
