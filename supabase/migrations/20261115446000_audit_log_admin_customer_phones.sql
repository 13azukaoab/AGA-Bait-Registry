-- M50c · admin เห็นประวัติแก้เบอร์โทรลูกค้า (customer_phones) + ไฟล์แนบสัญญา (contract_files) ในหน้าต่างประวัติ
--        (v0.13.0 · เจ้าของสั่ง 2 ธ.ค. 2026 "ให้ประวัติแก้ที่อยู่/ข้อมูลลูกค้าขึ้นในหน้าต่างประวัติด้วย"
--         + "ให้แอดมินเห็นประวัติไฟล์แนบด้วย")
--
-- Logic summary:
--   * แทนที่ policy `audit_log_admin_select` (M50 · 20261115440000) ด้วยชุดตารางใหม่ 5 ตาราง:
--       contracts · customers · contract_teams · customer_phones (เพิ่ม) · contract_files (เพิ่ม)
--     เงื่อนไขอื่นเหมือน M50 ทุกข้อ: role admin · ทุกสาขา · branch ว่างแสดงได้ · ทั้งแถว old/new_data
--   * เปลี่ยนจาก M50: admin จะเห็นเบอร์โทรเก่าที่ถูกแก้/ลบแล้ว (เจ้าของสั่ง · admin อ่านเบอร์ปัจจุบัน
--     ของลูกค้าทุกสาขาได้อยู่แล้วผ่าน customer_phones_select)
--   * ตารางอื่น (visits / stations / station_checks / profiles / sellers ฯลฯ) ยังไม่เปิด
--   * รูปแถว audit ของ customer_phones (จาก audit_trigger เดิม · ไม่แตะ):
--       row_id = customer_phones.id · branch_id = สาขาของลูกค้า · contract_id = NULL
--       old_data / new_data = ทั้งแถว {id, customer_id, phone, label, sort_order, created_at, updated_at}
--       → FE หาประวัติเบอร์ของลูกค้าด้วย new_data->>'customer_id' / old_data->>'customer_id'
--         (delete มีแค่ old_data · insert มีแค่ new_data)
--   * รูปแถว audit ของ contract_files: row_id = contract_files.id · contract_id = สัญญา · branch_id = สาขาของลูกค้า
--       old_data / new_data = ทั้งแถว {id, contract_id, kind, version, is_current, storage_path, file_name,
--       mime_type, size_bytes, was_compressed, reason, uploaded_by, uploaded_at}
--       · storage_path = path ใน bucket private 'contract-files' (ไม่ใช่ URL) · admin อ่าน contract_files
--         (รวม storage_path) และเปิดไฟล์ใน bucket ได้อยู่แล้ว (contract_files_select / contract_files_bucket_read)
--         → path ใน audit ไม่ให้สิทธิ์เพิ่ม · ไฟล์ที่ถูกลบจาก Storage แล้ว path เก่าเปิดไม่ได้
--   * host / recorder / viewer / anon ไม่เปลี่ยน · ไม่แตะ audit_trigger

DROP POLICY audit_log_admin_select ON public.audit_log;

CREATE POLICY audit_log_admin_select ON public.audit_log
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_app_role()) = 'admin'
    AND table_name IN ('contracts', 'customers', 'contract_teams', 'customer_phones', 'contract_files')
  );

COMMENT ON POLICY audit_log_admin_select ON public.audit_log IS
  'M50 + M50c: admin อ่านประวัติของ contracts / customers / contract_teams / customer_phones / contract_files ได้ทุกสาขา (ทั้งแถว) · ตารางอื่น 0 แถว';
