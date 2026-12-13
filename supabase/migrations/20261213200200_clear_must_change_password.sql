-- =====================================================================
-- S13-04b ล้างธง "ต้องเปลี่ยนรหัสผ่านครั้งแรก" จากฝั่ง server โดยประวัติการแก้ระบุผู้ใช้จริง — HQ#3 13 ธ.ค. 2026
--
-- สรุป logic:
--   * หมวด 1 ย้ายการล้างธงไปทำฝั่ง server ด้วย service role (คู่กับ 20261213200100 ที่ถอน complete_password_change
--     จาก authenticated) · update profiles ตรงด้วย service role ทำให้ audit_log.changed_by ว่าง (ไม่มี auth.uid())
--   * `clear_must_change_password(p_user_id)` — เรียกได้เฉพาะ service_role (GRANT + ตรวจซ้ำด้วย month_close_require_service)
--     ล้างธง true → false เฉพาะบัญชีที่ใช้งานอยู่ · คืน true เมื่อแก้ 1 แถว · false เมื่อไม่มีอะไรต้องแก้ (ล้างแล้ว / บัญชีปิด / ไม่พบ)
--   * audit: ธง must_change_password **ไม่อยู่ในรายการคอลัมน์ที่ profiles ลง audit มาตั้งแต่ออกแบบ**
--     (trigger audit_profiles_update ล่าสุด 20261115405000: ตำแหน่ง/role/เปิดปิด/ขอบเขต/ชื่อ/username/ชื่อเล่น)
--     → ตอนผู้ใช้ล้างเองด้วย complete_password_change ก็ไม่เคยลง audit · ฟังก์ชันนี้คงพฤติกรรมเดิม (ไม่มีแถว audit)
--     · ถ้าต้องการให้ลง audit พร้อมผู้ใช้จริง ต้องเพิ่มคอลัมน์ในเงื่อนไข trigger (เปลี่ยนการออกแบบ · รอ HQ/เจ้าของ)
--   * ⚠ ห้ามมี function ที่ expose ให้ anon/authenticated แล้วเรียก set_config ด้วยค่าจากผู้เรียก (ฟังก์ชันนี้ไม่เรียก set_config)
--   * ไม่แตะ audit_trigger / RLS · ไม่มี UPDATE ข้อมูลใน migration · เทส: supabase/tests/96_clear_must_change_password.test.sql
-- =====================================================================

CREATE FUNCTION public.clear_must_change_password(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_n int;
BEGIN
  PERFORM public.month_close_require_service();            -- เฉพาะ service_role
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required' USING ERRCODE = '22004';
  END IF;
  UPDATE public.profiles p
     SET must_change_password = false
   WHERE p.user_id = p_user_id AND p.is_active AND p.must_change_password;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n = 1;
END;
$$;

COMMENT ON FUNCTION public.clear_must_change_password(uuid) IS
  'S13-04b: ล้างธงเปลี่ยนรหัสครั้งแรกหลังผู้ใช้เปลี่ยนรหัสสำเร็จ · service_role เท่านั้น · คืน true เมื่อแก้ (ธงนี้ไม่ลง audit ตามการออกแบบเดิม)';
REVOKE ALL ON FUNCTION public.clear_must_change_password(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_must_change_password(uuid) TO service_role;
