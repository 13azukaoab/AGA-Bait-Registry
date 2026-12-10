# สัญญาข้อมูล — จัดการผู้ใช้ / ตำแหน่ง / เกณฑ์ Tier = เจ้าของ + OM เท่านั้น (สำหรับหมวด 1)

> migration `supabase/migrations/20261210160000_owner_om_permissions.sql` · เทส `supabase/tests/83_owner_om_permissions.test.sql`
> เจ้าของสั่ง 10 ธ.ค. 2026: "PM ไม่สามารถ จัดการผู้ใช้ได้ สร้างบัญชี · รีเซ็ตรหัสผ่าน · เปลี่ยนตำแหน่ง · ปิดบัญชี" ·
> "ปรับ tier ด้วย ให้เฉพาะ OM" · จัดการผู้ใช้ = "เจ้าของ + OM" · เขียนโดยหมวด 2

## 1. ใครทำอะไรได้
| งาน | owner (เจ้าของ) | om | pm (host อื่น) | admin / recorder / viewer |
|---|---|---|---|---|
| จัดการผู้ใช้: สร้างบัญชี · รีเซ็ตรหัส · เปลี่ยนชื่อ/ตำแหน่ง · ปิด-เปิด · ลบ | ✅ | ✅ | ❌ | ❌ |
| แก้ตารางตำแหน่ง (positions) | ✅ | ✅ | ❌ | ❌ |
| บันทึกเกณฑ์ Tier (`save_tier_rule_set` / `tier_rules`) | ✅ | ✅ | ❌ | ❌ |
| ดูผลกระทบเกณฑ์ (`preview_tier_rule_change`) · อ่านเกณฑ์ / ผู้ใช้ / ตำแหน่ง | เหมือนเดิม | เหมือนเดิม | เหมือนเดิม | เหมือนเดิม |
| งาน host อื่นทั้งหมด (สาขา ทีม ลูกค้า สัญญา ปิดเดือน ฯลฯ) | ✅ | ✅ | ✅ (คงเดิม) | ตามเดิม |

## 2. หน้าจอรู้ได้อย่างไร
- RPC ใหม่ **`is_owner_or_om()`** → `boolean` (ผู้ใช้ปัจจุบันเป็นบัญชีใช้งานอยู่ role host ตำแหน่ง `owner` หรือ `om`)
- หรืออ่านจากโปรไฟล์ตัวเอง: `profiles.position_code IN ('owner', 'om')` และ `role = 'host'` และ `is_active`
- ใช้ซ่อน/ปิดเมนู **"จัดการผู้ใช้"** และส่วน **ตั้งค่าเกณฑ์ Tier** สำหรับ pm (ปุ่มซ่อนเป็นแค่ UX — ฐานข้อมูลบังคับเองแล้ว)

## 3. ⚠ จุดที่หมวด 1 ต้องแก้ (ทางที่ข้าม RLS)
สร้างบัญชี / รีเซ็ตรหัส / แบน-ปลดแบน ใน `lib/admin/userAdmin` ใช้ **service role** (ฐานข้อมูลตรวจไม่ได้ว่าใครสั่ง) →
- `components/admin/hostGuard.ts`: เพิ่มด่านใหม่ (เช่น `requireUserManagerAction()`) = ด่าน host เดิม **+ RPC `is_owner_or_om()` ต้องเป็น true** (ไม่ใช่ → `FORBIDDEN`)
- `components/admin/userActions.ts`: **ทุก action** (`createUserAction` · `resetPasswordAction` · `setActiveAction` · `updateUserAction` · อื่นที่เกี่ยวกับผู้ใช้) เปลี่ยนจาก `requireHostAction()` → ด่านใหม่
- `components/settings/settingsActions.ts`: action บันทึกเกณฑ์ Tier ใช้ด่านใหม่ด้วย (ฐานข้อมูลปฏิเสธอยู่แล้ว — ด่านนี้ให้ข้อความไทยที่ถูก)
- `lib/admin/userAdmin.ts`: ด่านภายใน (`requireHostCaller`) ของ `deleteUser` / `changeUsername` / `resetPassword` / `createUser` / `setBanned` เปลี่ยนเป็น owner/om ด้วย (ยังไม่มีคนเรียก delete/changeUsername แต่ถ้าเรียกจะข้าม RLS)
- `resetPassword`: ถือว่า "อัปเดต must_change_password ได้ 0 แถว" = ล้มเหลว (`.select('user_id')` + ตรวจจำนวน) ก่อนเรียก service role
- หน้า `/admin/users` + เมนู: ซ่อนสำหรับ pm · ถ้าเปิด URL ตรง ให้แสดง "ไม่มีสิทธิ์"
- ⚠ **ด่านหน้าจอข้อนี้ต้องขึ้นพร้อม/ก่อน migration** (ผลตรวจ security 10 ธ.ค.: ก่อนแก้ pm รีเซ็ตรหัสของ OM แล้วได้รหัสชั่วคราวไปเข้าบัญชี OM ได้ · ฐานข้อมูลปิดทางนี้แล้วชั้นหนึ่งตามข้อ 4)

## 4. error
- ฐานข้อมูลตอบ **42501** (รหัสเดิม) เมื่อ pm บันทึกเกณฑ์ Tier หรือเพิ่มโปรไฟล์/ตำแหน่ง
- pm แก้/ปิด/รีเซ็ต profiles หรือแก้ positions → **42501** ("new row violates row-level security policy") ไม่ใช่ 0 แถวเงียบ → ทางรีเซ็ตรหัสเดิมหยุดที่ขั้นตั้ง must_change_password ก่อนถึง service role · ลบ profiles โดย pm = 0 แถว (ไม่ error)
- ข้อความไทยแนะนำ: "เฉพาะเจ้าของหรือ OM เท่านั้น"

## 5. หมายเหตุ
- pm แก้โปรไฟล์ตัวเองตรงไม่ได้เช่นกัน (กันยกระดับตัวเองเป็น om) — ทางแก้ข้อมูลตัวเองเดิม (เปลี่ยนชื่อ/รหัส/onboarding) เป็น RPC ใช้ได้ตามเดิม
- ตำแหน่ง `owner` ยังแก้จากแอปไม่ได้ตามกฎเดิม (PS001/PS002) — เฉพาะผู้ดูแลฐานข้อมูล
