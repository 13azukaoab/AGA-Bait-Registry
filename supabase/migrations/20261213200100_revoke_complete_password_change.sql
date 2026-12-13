-- =====================================================================
-- !!! DEPLOY TOGETHER WITH THE FE CHANGE — ห้ามส่งขึ้น cloud ก่อนแก้ FE !!!
--   ต้องแก้ app/(auth)/change-password/actions.ts ให้ล้างธงด้วย service role
--   (lib/supabase/admin.ts) หลัง supabase.auth.updateUser({ password }) สำเร็จ
--   แทนการเรียก rpc("complete_password_change") ด้วยสิทธิ์ผู้ใช้
--   ถ้าส่ง migration นี้ก่อน → หน้าเปลี่ยนรหัสครั้งแรกจะ error (42501) ผู้ใช้ใหม่ติดหน้านี้
--
-- M-SEC13b (20261213200100): ปิดช่องข้ามการ "บังคับเปลี่ยนรหัสครั้งแรก" (S13-04)
--
-- สรุป logic:
--   * เดิม authenticated เรียก complete_password_change() ตรงผ่าน REST ได้
--     → ล้าง must_change_password ได้โดยไม่ต้องเปลี่ยนรหัสจริง
--   * หลังไฟล์นี้: เฉพาะ service_role เรียกได้ (server action เรียกหลังเปลี่ยนรหัสสำเร็จเท่านั้น)
--   * ตัวฟังก์ชันอิง auth.uid() → ถ้าเรียกด้วย service role ต้องเขียน profiles ตรง
--     (UPDATE profiles SET must_change_password = false WHERE user_id = <id จาก getUser()>)
--     ฟังก์ชันนี้จึงคงไว้เพื่อความเข้ากันได้ ไม่ลบ
-- =====================================================================

REVOKE EXECUTE ON FUNCTION public.complete_password_change() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.complete_password_change() TO service_role;
