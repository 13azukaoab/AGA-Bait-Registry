# ตรวจความปลอดภัยทั้งระบบ — 13 ธ.ค. 2026 (รายงานอย่างเดียว ไม่ได้แก้)

> ผู้ตรวจ: subagent หมวด 2 (BE) · branch `be/security-scan-2026-12` (จาก `main` 1b5f8fa)
> วิธีตรวจ: อ่านโค้ดใน repo + อ่าน **catalog** ของฐานข้อมูล cloud (`zgjbcihiyvnjwcttnrtf`) แบบอ่านอย่างเดียว
> (`pg_proc`, `pg_policies`, `pg_class`, `pg_default_acl`, `pg_trigger`, `storage.buckets`) + Supabase advisors + `npm audit --omit=dev`
> **ไม่ได้อ่านข้อมูลลูกค้า/สัญญาแม้แต่แถวเดียว** · ไม่ได้เขียนอะไรลง cloud · ไม่ได้รัน db reset/test
> ต่อจากรายงานรอบก่อน `docs/security/คะแนนความปลอดภัย-2026-11-27.md` (SEC-01 – SEC-13 · สถานะล่าสุดอยู่ท้ายไฟล์นี้)

---

## สรุปบนสุด

| ระดับ | จำนวน |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 2 |
| Low | 6 |
| Info | 8 |

**ภาพรวม:** ด่านหลักแข็งแรง — RLS เปิดครบ 36 ตาราง · viewer อ่านตาราง PDPA 5 ตัวไม่ได้ (policy ทุกตัวเป็น allowlist `host/admin/recorder`) · anon เรียก function ไม่ได้เลย (0 ตัว) และอ่านได้แค่ `v_branch_summary` (ตั้งใจ · DECISIONS 2.82) · SECURITY DEFINER ที่ authenticated เรียกได้ 65 ตัว **ทุกตัวตรวจสิทธิ์ของตัวเอง หรือเป็น helper ที่คืนค่าของผู้เรียกเอง** ไม่พบตัวที่ viewer/recorder/admin ใช้ข้ามสิทธิ์ได้ · ไม่มี dynamic SQL ที่รับค่าผู้ใช้ · route ฝั่ง server ตรวจสิทธิ์ที่ DB ก่อนใช้ service role ทุกเส้น · ไม่พบ secret ใน repo

**เรื่องที่ควรทำ:** (1) ถอนสิทธิ์ TRUNCATE/TRIGGER/REFERENCES ที่ authenticated ยังถืออยู่บน 15 ตาราง (ข้าม RLS ได้ถ้ามีช่องให้รัน SQL) (2) เปิด MFA ให้เจ้าของ/OM (บัญชีที่สร้างผู้ใช้/รีเซ็ตรหัสคนอื่นได้)

---

## ตารางข้อค้นพบ (เรียงตามความรุนแรง)

| # | ระดับ | เรื่อง | ที่อยู่ | สถานการณ์โจมตี (ทำได้จริงแค่ไหน) | วิธีแก้ | ทำรวมใน migration เดียวได้? |
|---|---|---|---|---|---|---|
| S13-01 | **Medium** | role `authenticated` ยังถือสิทธิ์ `TRUNCATE` + `TRIGGER` + `REFERENCES` บน 15 ตาราง และ default ACL ของ `postgres` ใน schema `public` ยังแจก `Dxtm` (TRUNCATE/REFERENCES/TRIGGER/MAINTAIN) ให้ anon + authenticated กับทุกตารางที่สร้างใหม่ | ตาราง: `branches, contract_files, contract_teams, contracts, customer_types, customers, positions, profiles, station_checks, stations, teams, tier_rules, visit_teams, visits, zones` · `pg_default_acl` (owner postgres, type r) | `TRUNCATE` **ไม่ผ่าน RLS และไม่ยิง trigger ราย row (audit_log ไม่บันทึก)** · ตอนนี้ PostgREST/pg_graphql ไม่มีคำสั่ง TRUNCATE ให้เรียก จึงยังใช้โจมตีจากเว็บไม่ได้ · แต่ถ้าวันหน้ามี function INVOKER ที่ทำ dynamic SQL หรือเปิดช่องรัน SQL อื่น ผู้ใช้ทุกคน (รวม viewer) ล้างตาราง `customers`/`contracts` ได้ทั้งตารางโดยไม่มีร่องรอย · ตารางใหม่ที่สร้างหลังจากนี้ก็จะได้สิทธิ์นี้อัตโนมัติ (anon ด้วย) | ดู SQL ร่าง A ด้านล่าง | **ได้** (ไม่กระทบแอป — แอปไม่ใช้ 3 สิทธิ์นี้) |
| S13-02 | **Medium** | ไม่มี MFA ให้บัญชีเจ้าของ/OM · `[auth.mfa] enroll_enabled = false` | `supabase/config.toml:301-308` · Auth ของ cloud (ตรวจจาก catalog ไม่ได้ ต้องดูหน้า Dashboard) | เจ้าของ/OM สร้างบัญชี รีเซ็ตรหัสคนอื่น (ได้รหัสชั่วคราวกลับมา) แก้เกณฑ์ Tier และผ่าน service role ทาง `lib/admin/userAdmin.ts` ได้ · รหัสผ่านหลุดครั้งเดียว (ฟิชชิง/จดไว้/ใช้ซ้ำเว็บอื่น) = คนนอกคุมระบบทั้งหมด รวมข้อมูลลูกค้า | เปิด TOTP MFA ใน Supabase Auth · บังคับ `aal2` เฉพาะบัญชี `is_owner_or_om()` (เช็ก `auth.jwt()->>'aal' = 'aal2'` ใน `is_owner_or_om()` หรือในด่าน `requireUserManagerAction`) · ต้องมีหน้าลงทะเบียน MFA (งาน FE) | **ไม่** — ต้องให้เจ้าของตัดสิน + มีงานหน้าจอ |
| S13-03 | Low | Leaked password protection ปิดอยู่ (advisor WARN) | Supabase Auth ของ cloud | ผู้ใช้ตั้งรหัสที่เคยหลุดในเว็บอื่น (อยู่ในรายการ HaveIBeenPwned) ได้ → เสี่ยงถูกเดารหัสจากรายการรหัสหลุด · มีกติกา ≥ 8 ตัว + ตัวเล็ก/ใหญ่/ตัวเลข (`config.toml:183-186`) ช่วยลดอยู่แล้ว | เปิด "Leaked password protection" ใน Auth → Providers → Email · **เป็นฟีเจอร์แพ็กเกจ Pro** → ผูกกับแผนอัปเกรด Supabase Pro ที่พักไว้ | ไม่ใช่ migration (ตั้งค่า) · ต้องให้เจ้าของตัดสินเรื่องแพ็กเกจ |
| S13-04 | Low | ผู้ใช้ข้ามการ "บังคับเปลี่ยนรหัสครั้งแรก" ได้เอง: เรียก `POST /rest/v1/rpc/complete_password_change` ตรง → `must_change_password` กลายเป็น false โดยไม่ได้เปลี่ยนรหัส | function `public.complete_password_change()` (SECURITY DEFINER · authenticated เรียกได้) · เรียกจาก `app/(auth)/change-password/actions.ts:59` | ผู้ใช้ที่ได้รหัสชั่วคราวจาก OM (OM เห็นรหัสนี้) ข้ามหน้าบังคับเปลี่ยนแล้วใช้รหัสเดิมต่อ → OM/คนที่เห็นรหัสชั่วคราวเข้าบัญชีนั้นได้ตลอด · audit_log บอกไม่ได้ว่าใครแก้จริง (ความรับผิดชอบรายคนหาย) · ผู้โจมตีคือเจ้าของบัญชีเอง จึงต่ำ | ทางที่ 1 (แนะนำ): ให้ server action ล้าง flag ด้วย service role หลัง `updateUser` สำเร็จ แล้ว `REVOKE EXECUTE ON FUNCTION public.complete_password_change() FROM authenticated` · ทางที่ 2: เก็บเวลาออกรหัสชั่วคราวใน profiles แล้วให้ function เช็ก `auth.users.updated_at` > เวลานั้น (เปราะ เพราะ updated_at ขยับด้วยเหตุอื่น) | **ไม่** — ต้องแก้โค้ดคู่กัน (BE+FE) ห้าม REVOKE อย่างเดียว (หน้าเปลี่ยนรหัสจะพัง) |
| S13-05 | Low | `v_paused_branch_summary` เป็น SECURITY DEFINER view (advisor ERROR) — ข้าม RLS ของ `contracts`/`customers` · ผู้ล็อกอินทุกตำแหน่ง **รวม viewer** อ่านได้ | view `public.v_paused_branch_summary` · `supabase/migrations/20261115300001_contract_pause.sql:749-780` | ไม่มีชื่อ/ที่อยู่/เบอร์ลูกค้า (ไม่ใช่ PII) แต่ถ้าสาขามีสัญญาพักแค่ 1 ใบ viewer เห็น **มูลค่าสัญญาเต็มของใบนั้น** · anon อ่านไม่ได้ (REVOKE แล้ว) · **= SEC-06 รอบก่อน ยังเปิดอยู่ (รอเจ้าของตัดสิน)** | ทาง ก: เจ้าของรับรองว่า viewer เห็นยอดพักรายสาขาได้ (ขยายคำตัดสิน 2.82) แล้วปิดเรื่อง · ทาง ข: `ALTER VIEW ... SET (security_invoker = true)` แล้ว viewer จะเห็นค่าว่าง (ต้องเช็กหน้าที่ใช้ view นี้ก่อน) | ทาง ข รวมได้ แต่ **ต้องให้เจ้าของเลือกก่อน** |
| S13-06 | Low | `v_branch_summary` เป็น SECURITY DEFINER view และ GRANT ให้ `anon` — คนนอกที่มี anon key (อยู่ใน JS ของเว็บ) อ่านยอดรายสาขารายเดือนได้ทุกแถว รวมคอลัมน์ที่หน้า `/summary` ไม่ได้ใช้ (`source`, `value_annual`) | view `public.v_branch_summary` · `supabase/migrations/20261104100327_summary_view.sql:21` · `20261111100100_snapshot_rules_and_closing.sql:39` · ใช้ที่ `app/(public)/summary/data.ts` + `app/api/health/route.ts` | **ตั้งใจ** (หน้า `/summary` เปิดสาธารณะ · DECISIONS 2.82 · ไม่มี PII รายลูกค้า) · เหลือแค่ (1) คอลัมน์เกิน 2 ตัวหลุดออกไปด้วย (2) `/api/health` พึ่ง view นี้ ถ้าวันหน้าเจ้าของปิด `/summary` จะลืมว่า health ยังเปิด view ไว้ | ทางเลือก: (ก) คงไว้ แค่บันทึกว่าตั้งใจ · (ข) ตัด `source`, `value_annual` ออกจาก view (ต้องเช็กโค้ดที่ใช้ view นี้ก่อน) · (ค) ทำ function `health_ping()` คืนค่า 1 ให้ anon แล้วให้ `/api/health` ใช้แทน | (ค) รวมได้ · (ข) ต้องเจ้าของยืนยัน |
| S13-07 | Low | Next.js 15.5.28 ยังมี advisory moderate 3 ข้อ + postcss ภายใน Next ระดับ high (`npm audit --omit=dev`: 1 low · 1 moderate · 1 high) | `package-lock.json:7776-7778` (`node_modules/next` 15.5.28) | postcss ใช้ตอน build (ผู้โจมตีต้องคุมไฟล์ CSS ในโปรเจกต์ = ไม่เกิด) · advisory ของ Next เรื่อง Edge runtime / self-hosted / image optimization เข้าเงื่อนไขน้อย (deploy บน Vercel) · **= SEC-03 รอบก่อน ยังเปิด** (branch next 15.5.29 ของหมวด 3 ยังไม่ merge) | อัป `next` เป็นรุ่น 15.5.x ล่าสุดที่ `npm audit` บอกว่าแก้แล้ว (ไม่ข้าม major) → tsc + lint + vitest + build | ไม่ใช่ migration (INFRA) |
| S13-08 | Low | CSP มีแค่ `frame-ancestors 'none'` ยังไม่มี `script-src` ฯลฯ · คุกกี้ session ของ `@supabase/ssr` ไม่ใช่ HttpOnly (ออกแบบให้ JS อ่าน) | `lib/security/headers.ts:16-23` | ตอนนี้ไม่พบช่อง XSS (React escape ให้ · `dangerouslySetInnerHTML` 4 จุด: script คงที่ 2 จุด + `dashSvg` ที่ผ่าน `esc()` ทุกข้อความ — `components/customer-detail/dashSvg.ts:12`) · แต่ถ้าวันหน้ามีช่อง XSS จะขโมย session ได้ทันที ไม่มี CSP กั้นชั้นที่ 2 | ทำ CSP แบบ `Content-Security-Policy-Report-Only` ก่อน (มี inline script ธีม/เมนู → ใช้ nonce หรือ hash) แล้วค่อยบังคับ · ต้องเผื่อ Sentry + Clarity | ไม่ใช่ migration (INFRA+FE) |
| S13-09 | Info | `save_tier_rule_set` ตรวจแค่ `is_host()` (ข้อความว่า "เฉพาะผู้ดูแลระบบ (host)") ทั้งที่ M66 กำหนดว่าเกณฑ์ Tier แก้ได้เฉพาะเจ้าของ/OM | function `public.save_tier_rule_set(jsonb)` | **ไม่รั่ว** — trigger `tier_rules_owner_om_guard` (BEFORE … FOR EACH STATEMENT) ปฏิเสธ PM ด้วย 42501 อยู่แล้วแม้เรียกผ่าน DEFINER · แค่ PM ได้ข้อความผิดแบบ และด่านอยู่ไกลจากจุดตรวจหลัก | เปลี่ยนด่านต้นฟังก์ชันเป็น `is_owner_or_om()` + ข้อความ "เฉพาะเจ้าของ/OM" (ทำแบบเดียวกันกับ `preview_tier_rule_change` ถ้าต้องการให้ PM ดูผลกระทบไม่ได้ — ถามเจ้าของ) | **ได้** (ไม่เปลี่ยนผลลัพธ์จริง) |
| S13-10 | Info | admin/recorder อ่าน `customers`/`contracts`/`stations`/`visits`/`station_checks`/`contract_files`/`customer_phones`/`visit_teams` ได้ **ทุกสาขา** (policy SELECT เช็กแค่ตำแหน่ง ไม่เช็ก `contract_in_scope`) · ส่วนการเขียนเช็กขอบเขตครบ | `pg_policies` `*_select` ของตารางข้างต้น · migration `20261210150000_rls_initplan_merge.sql` | **ตรง SPEC §5** (admin/recorder "ทุกเขต ทุกสาขา" สำหรับการดู · แก้ได้เฉพาะหน่วยงานตัวเอง · SPEC v1.9 "ผู้ใช้ทุกคนเห็นทุกเขต") จึงไม่ใช่ช่องโหว่ · แต่ถ้าวันหน้าต่างจังหวัดใช้ระบบจริงและอยากให้แต่ละหน่วยงานไม่เห็นลูกค้าของกันและกัน ต้องแก้ policy | บันทึกไว้เป็นเรื่องให้เจ้าของทบทวนตอนขยายต่างจังหวัด (PDPA: เห็นเท่าที่จำเป็น) | — |
| S13-11 | Info | `touch_last_login()` ผู้ใช้เรียกเองได้ตลอด → `last_login` ไม่ใช่หลักฐานการล็อกอินจริง | function `public.touch_last_login()` | ผู้ใช้แต่งเวลาล็อกอินล่าสุดของ **ตัวเอง** ได้เท่านั้น · ไม่มีผลกับสิทธิ์ | ถ้าจะใช้ `last_login` ตรวจสอบ ให้ดู `auth.users.last_sign_in_at` แทน | — |
| S13-12 | Info | SECURITY DEFINER ราว 38 ตัวตั้ง `search_path = public` ไม่มี `pg_temp` (= SEC-12 รอบก่อน) | เช่น `service_work_gate`, `is_host`, `current_app_role`, `initialize_contract_stations` | ผู้ใช้ผ่าน PostgREST สร้าง temp object ไม่ได้ จึงโจมตีไม่ได้จริง | ตัวใหม่ใช้ `public, pg_temp` ต่อไป · ไม่ต้องย้อนแก้ | — |
| S13-13 | Info | `lib/supabase/admin.ts` ยังไม่มี `import "server-only"` (= SEC-10 ยังเปิด) | `lib/supabase/admin.ts:1-16` | มีด่าน `typeof window` + เทส `noAdminImportBypass` + key ไม่ขึ้นต้น `NEXT_PUBLIC_` แล้ว | เพิ่ม `import "server-only"` | ไม่ใช่ migration |
| S13-14 | Info | `window.open("", "_blank")` ไม่ตัด `opener` (= SEC-13 ยังเปิด) | `components/customers-new/files.ts:185-205` | ปลายทางเป็น signed URL ของ Storage เอง เสี่ยงต่ำมาก | ตั้ง `win.opener = null` | ไม่ใช่ migration |
| S13-15 | Info | ตาราง `org_person_lines` / `org_team_lines` เปิด RLS แต่ไม่มี policy (advisor INFO) | 2 ตาราง | **ตั้งใจ** — authenticated ไม่มีสิทธิ์ SELECT/INSERT/UPDATE/DELETE เลย (ตรวจจาก `has_table_privilege` แล้ว) · เขียนได้ทาง `set_person_manager` / `set_team_supervisor` (ตรวจ `can_edit_org_lines()` = OM/เจ้าของ) · อ่านทาง `org_chart_nodes()` (ตรวจ host/admin/recorder) | ไม่ต้องแก้ · ถ้าอยากให้ advisor เงียบ เพิ่ม policy `USING (false)` | ได้ (ไม่จำเป็น) |
| S13-16 | Info | helper ตรวจขอบเขต (`branch_in_scope`, `contract_in_scope`, `station_in_scope`, `visit_in_scope`, `contract_files_writable`, `contract_month_paused`) viewer เรียกได้ → ถาม "id นี้อยู่ในขอบเขตไหม/มีจริงไหม" ได้ | 6 functions | ต้องรู้ UUID ก่อน (เดาไม่ได้) · คืนแค่ true/false · `contract_month_paused` เป็น allowlist แล้ว (SEC-05 ปิด) | คงไว้ — **ห้าม REVOKE** เพราะ policy ของตาราง/Storage เรียกใช้ด้วยสิทธิ์ผู้ใช้ | — |

---

## ร่าง SQL (ยังไม่ได้รัน · ให้หมวด 2 ทำเป็น migration ใหม่ + pgTAP)

**A. ถอนสิทธิ์ที่ไม่ใช้ (S13-01) — รวมก้อนเดียวได้**
```sql
-- ตารางที่มีอยู่
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
-- ตารางที่สร้างใหม่ในอนาคต (owner postgres)
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLES FROM anon, authenticated;
-- (MAINTAIN มีใน PG17 — ถ้า cloud เป็น PG15 ให้ตัด MAINTAIN ออก)
-- pgTAP: has_table_privilege('authenticated', 'public.customers', 'TRUNCATE') = false ทุกตาราง
```
service_role ไม่แตะ (สคริปต์นำเข้าอาจใช้ — ตรวจก่อนถ้าจะถอนด้วย)

**B. ข้อความด่าน Tier (S13-09) — รวมได้**
```sql
-- ใน CREATE OR REPLACE FUNCTION public.save_tier_rule_set(p jsonb) … (คัดลอกตัวล่าสุดทั้งตัว)
IF NOT public.is_owner_or_om() THEN
  RAISE EXCEPTION 'บันทึกเกณฑ์ Tier ได้เฉพาะเจ้าของหรือ OM' USING ERRCODE = '42501';
END IF;
```

**C. health ไม่พึ่ง view (S13-06 ทาง ค) — รวมได้ แต่ต้องแก้ `app/api/health/route.ts` คู่กัน**
```sql
CREATE FUNCTION public.health_ping() RETURNS integer
  LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$ SELECT 1 $$;
REVOKE ALL ON FUNCTION public.health_ping() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.health_ping() TO anon;
```

**D. view ยอดพัก (S13-05 ทาง ข) — รอเจ้าของเลือก**
```sql
ALTER VIEW public.v_paused_branch_summary SET (security_invoker = true);
```

**E. เปลี่ยนรหัสครั้งแรก (S13-04) — ต้องแก้โค้ดคู่กัน ห้ามรันเดี่ยว**
```sql
REVOKE EXECUTE ON FUNCTION public.complete_password_change() FROM authenticated;
GRANT  EXECUTE ON FUNCTION public.complete_password_change() TO service_role;  -- หรือเขียน profiles ตรงด้วย service role
-- ฝั่ง server action: หลัง supabase.auth.updateUser({password}) สำเร็จ → admin client update profiles set must_change_password=false where user_id = <user.id จาก getUser()>
```

> **กับดัก: อย่า REVOKE function DEFINER 65 ตัวแบบเหมา** (ตามที่ advisor แนะนำ)
> - helper ที่ policy เรียก (`is_host`, `current_app_role`, `is_owner_or_om`, `current_division_scope`, `*_in_scope`, `contract_files_writable`, `scope_branch_ids`) ต้องคง EXECUTE ให้ authenticated — policy รันด้วยสิทธิ์ผู้เรียก ถอนแล้วทุกหน้าจะ error
> - helper ที่มีด่าน GUC (`service_work_*`, `service_ag_removal_*`, `service_points_finish`, `service_pre_existing_ag_sync`) ถูกเรียกจาก `save_service_visit` / `save_service_visit_points` / `delete_service_visit` ซึ่งเป็น SECURITY INVOKER → ถอนแล้วบันทึกผลบริการพัง
> - function trigger ไม่มี EXECUTE ให้ authenticated อยู่แล้ว ไม่ต้องทำอะไร

---

## (1) SECURITY DEFINER ที่ authenticated เรียกได้ — จัดกลุ่มทั้ง 65 ตัว

ตรวจจาก `pg_proc` บน cloud: function DEFINER ใน `public` ทั้งหมด ~125 ตัว · authenticated เรียกได้ **65** · anon เรียกได้ **0** · ทุกตัวมี `search_path` ตั้งไว้ · **dynamic SQL: 0 ตัว** (ตัวที่ติดคำค้น `format(` คือ `pause_contract` ใช้ทำข้อความ error เท่านั้น ไม่ใช่ `EXECUTE`)

| กลุ่ม | functions | ตรวจสิทธิ์เอง? | ผล |
|---|---|---|---|
| helper คืนค่าของผู้เรียกเอง / ใช้ใน policy | `current_app_role`, `current_division_scope`, `is_host`, `is_owner_or_om`, `can_edit_org_lines`, `can_close_month_part`, `scope_branch_ids`, `branch_in_scope`, `contract_in_scope`, `station_in_scope`, `visit_in_scope`, `contract_files_writable`, `contract_month_paused` | อิง `auth.uid()` · คืน boolean/ค่าของตัวเอง | **OK** (ห้าม REVOKE — S13-16) |
| ค่าตั้งระบบอ่านอย่างเดียว | `go_live_month`, `allow_unlinked_renew_until`, `workload_hours_per_person`, `existing_customer_contact_mode`, `require_contact_on_existing`, `snapshot_month_is_closed` | ไม่ต้อง (ค่าไม่ลับ) | **OK** |
| แก้ข้อมูลของตัวเองเท่านั้น | `complete_onboarding`, `skip_onboarding`, `touch_last_login`, `mark_notifications_read`, `complete_password_change` | `WHERE user_id = auth.uid()` | OK · ยกเว้น `complete_password_change` → **S13-04** · `touch_last_login` → S13-11 |
| สัญญา/สถานี (เขียน) | `cancel_contract`, `close_contract`, `reopen_contract`, `pause_contract`, `resume_contract`, `initialize_contract_stations`, `collect_ig_stations` / `skip_ig_collection` (→ `ig_collection_apply`), `set_station_point_label`, `save_customer_contact`, `sellers_ensure` | ตรวจตำแหน่งก่อน (ไม่ให้ลองว่ามี id) + `contract_in_scope`/`station_in_scope` | **OK** |
| ตกบริการ | `resolve_missed_service`, `reopen_missed_service`, `save_missed_service_note`, `customer_contact_is_cross_team` | ตำแหน่ง + ขอบเขต | **OK** |
| บันทึกบริการ (ด่าน GUC) | `service_work_gate`, `service_work_apply`, `service_work_set_detail`, `service_work_set_installs`, `service_work_undo`, `service_ag_removal_capture/guard/restore`, `service_points_finish`, `service_pre_existing_ag_sync` | **2 ชั้น**: GUC `aga.service_visit` / `aga.service_points` ต้องตรงกับ id (ตั้งได้เฉพาะใน `save_service_visit*` ซึ่งเป็น INVOKER · client ตั้ง GUC เองผ่าน PostgREST ไม่ได้ และ GUC อยู่แค่ใน transaction เดียว) **+** `is_host()` หรือ recorder + `contract_in_scope` | **OK** (ห้าม REVOKE) |
| ปิดเดือน / Dashboard sync | `get_central_readiness`, `list_post_close_edits`, `list_month_closures`, `set_month_closer`, `start_sync_log`, `finish_sync_log`, `get_sync_status` | `month_close_actor_can` / `is_host` / แยก service_role กับคนกด · `finish_sync_log` ปิดได้เฉพาะรอบที่ตัวเองเปิด | **OK** |
| ตั้งค่า / ผู้ดูแล | `save_tier_rule_set`, `preview_tier_rule_change`, `save_workload_threshold`, `list_notification_read_status`, `audit_actor_names` | `is_host` / host+admin | OK · `save_tier_rule_set` → S13-09 (trigger กันให้แล้ว) |
| ผังองค์กร | `org_chart_nodes`, `org_orphans` (→ `org_chart_nodes`), `set_person_manager`, `set_team_supervisor` | host/admin/recorder อ่าน · OM/เจ้าของ เขียน | **OK** |

**ฟังก์ชันที่ตั้ง GUC (`set_config`):** ทุกตัวตั้งค่าคงที่หรือ id ที่ผ่านการตรวจแล้วเป็น `uuid::text` — ไม่มีตัวไหนรับ "ชื่อ GUC" จากผู้เรียก · ตัวที่อันตรายที่สุดคือ `month_close_as_actor` (ตั้ง `request.jwt.claim.sub` = ผู้ปิดเดือน) **authenticated เรียกไม่ได้** (ใช้จาก `close_month_part`/`resync_month_part` ที่ service role เรียกเท่านั้น) → OK · ตัวที่ตั้ง `aga.*` (`save_service_visit`, `delete_service_visit`, `save_service_visit_points`, `record_appointment_call`, `save_job_opening`, `link_renewal_contract`, `close_unlinked_renewal`, `rename_customer_for_contract`, `save_makeup_service_visit`, `set_station_point_label`) ล้างค่าคืนท้ายฟังก์ชัน และค่าที่ตั้งเป็น id ที่ตรวจสิทธิ์ก่อนแล้ว

## (2) SECURITY DEFINER views
- `v_branch_summary` → S13-06 (anon อ่านได้ ตั้งใจ · ไม่มี PII)
- `v_paused_branch_summary` → S13-05 (= SEC-06 · ยอดรวม ไม่มี PII · viewer อ่านได้)
- view อื่น 6 ตัวเป็น `security_invoker=true` และ anon อ่านไม่ได้ → OK

## (3) ตาราง RLS ไม่มี policy
`org_person_lines`, `org_team_lines` → ตั้งใจ (RPC อย่างเดียว · ไม่มี GRANT ให้ authenticated) → S13-15

## (4) Auth
- สมัครเองปิดแล้ว (`enable_signup = false` · cloud ตรวจไว้ 27 พ.ย. = SEC-01 ปิด)
- กติการหัส ≥ 8 + เล็ก/ใหญ่/ตัวเลข · เปลี่ยนรหัสเองต้องใส่รหัสเดิม + ตัด session อื่น (SEC-04 ปิด · `app/(auth)/change-password/actions.ts`)
- Leaked password protection ปิด → S13-03 · MFA ปิด → S13-02
- `safeRedirectPath` กัน open redirect (`//host`, `/\host`) แล้ว (`lib/auth/access.ts:118`)
- ตั้งค่า Auth บน cloud (MFA/leaked password/อายุ session) อ่านจาก catalog ไม่ได้ — **ตรวจจาก `config.toml` + advisor เท่านั้น** ต้องดูหน้า Supabase Dashboard ยืนยัน

## (5) API routes / server actions / cron
| เส้นทาง | ด่าน | ใช้ service role? | ผล |
|---|---|---|---|
| `/api/cron/sync`, `/api/cron/storage-cleanup` | `isAuthorizedCronRequest` — ไม่มี `CRON_SECRET` = ปฏิเสธ · เทียบ `timingSafeEqual` (`lib/dashboard/cronAuth.ts:10-20`) · middleware ข้าม `/api/cron` โดยตั้งใจ | ใช่ หลังผ่านด่าน | OK |
| `/api/dashboard/sync` | Origin/Sec-Fetch-Site + `getUser()` + `rpc('is_host')` · ส่งด้วย JWT ผู้ใช้ (ไม่ใช้ service role) | ไม่ | OK |
| `/api/months/close` | `requireUser` (Origin + getUser) → `closeMonthForUser` ตรวจ `can_close_month_part` ที่ DB ก่อนสร้าง admin client · actor = `user.id` จาก `getUser()` ไม่รับจาก body (`lib/admin/monthCloseAdmin.ts:29-50`) | ใช่ หลังผ่านด่าน | OK |
| `/api/months/resync`, `/api/months/closer` | `requireHost` + DB ตรวจซ้ำ (`set_month_closer` เช็ก `is_host`) | resync ใช่ / closer ไม่ | OK |
| `/api/health` | สาธารณะ · anon key · ตอบแค่สถานะ | ไม่ | OK (ดู S13-06 ค) |
| server action จัดการผู้ใช้ (`components/admin/userActions.ts`) | ทุก action เริ่ม `requireUserManagerAction()` = host + `is_owner_or_om` (`components/admin/hostGuard.ts:45-52`) · `lib/admin/userAdmin.ts:103-125` ตรวจซ้ำ (host + โปรไฟล์ active + owner/OM) ก่อนแตะ GoTrue · **DB ก็บังคับเอง**: `profiles_update` WITH CHECK `is_owner_or_om()` · `profiles_owner_guard` กันแก้บัญชีเจ้าของ | เฉพาะ GoTrue (สร้าง/รีเซ็ต/แบน) | **OK — ด่าน M66 อยู่ทั้ง server และ DB** |
| server action ตั้งค่า / login / logout / change-password | ใช้ client ของผู้ใช้ผ่าน RLS | ไม่ | OK |

## (6) Storage
- 2 bucket: `contract-files`, `missed-service-evidence` — **private ทั้งคู่** · จำกัด 5 MB · PDF/PNG/JPEG เท่านั้น
- policy อ่าน: host/admin/recorder + ไฟล์ต้องผูกกับแถวในตาราง (หรือเป็นของตัวเองที่อัปโหลดภายใน 1 ชม.) → viewer อ่านไม่ได้
- policy เขียน/ลบ: `contract_files_writable(storage_contract_id(name))` / recorder ต้อง `contract_in_scope`
- signed URL อายุ **60 วินาที** (`components/customers-new/files.ts:32`, `components/customer-detail/tabs/FilesTab.tsx:38`) → OK
- รายการลบไฟล์ใช้คิว `storage_deletion_queue` + cron (CRON_SECRET) → OK

## (7) Header / secret / dependency
- header: X-Frame-Options DENY · CSP `frame-ancestors 'none'` · nosniff · Referrer-Policy · Permissions-Policy · `poweredByHeader: false` → ดี · ขาด CSP เต็ม → S13-08
- secret: `git grep` รูปแบบ JWT/`sb_secret_`/`ghp_`/`github_pat_`/`sk-`/`AIza`/private key → **ไม่พบค่าจริง** (เจอแค่ `.env.example` ค่าตัวอย่าง + JWT สมมติในไฟล์เทส + ข้อความในเอกสาร) · ไฟล์ env ที่ track มีแค่ `.env.example` · `.gitignore` ครอบ `.env*`, `*.local`, `*secret*`, `*key*.env*`
- `npm audit --omit=dev`: 3 รายการ (1 low · 1 moderate next · 1 high postcss ใน next) → S13-07
- เซิร์ฟเวอร์/cron ต่อ DB ผ่าน PostgREST (anon/authenticated/service_role) เท่านั้น ไม่พบการต่อ role `postgres` ในโค้ดแอป → ตรงกฎ CLAUDE.md

---

## สถานะข้อค้นพบรอบก่อน (27 พ.ย.)

| รหัส | เรื่อง | สถานะ 13 ธ.ค. |
|---|---|---|
| SEC-01 | สมัครสมาชิกเองได้ | ปิด (cloud `disable_signup = true` · config.toml แก้แล้ว) |
| SEC-02 | ไม่มี security header | ปิดบางส่วน — header หลักครบ · CSP เต็มยังไม่ทำ (→ S13-08) |
| SEC-03 | Next.js/postcss advisory | **ยังเปิด** (→ S13-07) |
| SEC-04 | เปลี่ยนรหัสไม่ถามรหัสเดิม | ปิด |
| SEC-05 | `contract_month_paused` denylist | ปิด (เป็น allowlist แล้ว) |
| SEC-06 | `v_paused_branch_summary` | **ยังเปิด รอเจ้าของ** (→ S13-05) |
| SEC-07 | หน้า `/` scaffold | ปิด (redirect /login) |
| SEC-08 | X-Powered-By | ปิด |
| SEC-09 | ACAO `*` ที่ `/` | ปิด (ตาม SEC-07) |
| SEC-10 | `server-only` | **ยังเปิด** (→ S13-13) |
| SEC-11 | cron ส่ง error ดิบ | ปิด |
| SEC-12 | search_path ไม่มี pg_temp | ยังเป็นแบบเดิม (ข้อมูล · → S13-12) |
| SEC-13 | `window.open` opener | **ยังเปิด** (→ S13-14) |

---

## แบ่งงาน

**รวมเป็น migration เดียวได้เลย (หมวด 2 · ไม่เปลี่ยนพฤติกรรมแอป):** A (S13-01) · B (S13-09) · C (S13-06 ค · ต้องแก้ `/api/health` ในรอบเดียวกัน) — ต้องมี pgTAP + ขอคิว DB จาก HQ + เจ้าของยืนยันก่อนส่งขึ้น cloud ตามกฎปกติ

**ต้องให้เจ้าของตัดสินก่อน:**
1. **MFA ให้เจ้าของ/OM** (S13-02) — เปิดไหม · บังคับเฉพาะ OM/เจ้าของ หรือทุก host
2. **Leaked password protection** (S13-03) — ผูกกับการอัปเกรด Supabase Pro (แผนเดิม: รอพื้นที่ ~75%) · จะอัปเร็วขึ้นเพื่อเรื่องนี้ไหม
3. **`v_paused_branch_summary`** (S13-05 = SEC-06) — viewer เห็นยอดพักรายสาขาได้ไหม (ทาง ก คงไว้ / ทาง ข ปิด)
4. **`v_branch_summary`** (S13-06) — ตัดคอลัมน์ `source`, `value_annual` ที่หน้า public ไม่ใช้ออกไหม
5. **ขอบเขตการดูข้อมูลลูกค้าข้ามหน่วยงาน** (S13-10) — ตอนนี้ admin/recorder เห็นทุกสาขาตาม SPEC · ทบทวนเมื่อเปิดใช้ต่างจังหวัดจริง

**งานโค้ด (ไม่ใช่ migration):** S13-04 (BE+FE คู่กับ SQL E) · S13-07 อัป next (INFRA) · S13-08 CSP Report-Only (INFRA+FE) · S13-13/S13-14 (BE/FE เล็ก)

## ข้อจำกัดของการตรวจรอบนี้
- ตั้งค่า Auth บน cloud (MFA, leaked password, อายุ session/refresh token) อ่านจาก SQL ไม่ได้ — อิง advisor + `config.toml`
- ไม่ได้ลองยิงคำขอจริงกับ production (ตรวจจากนิยามใน catalog + โค้ด) · ข้อสรุปเรื่อง GUC อิงพฤติกรรมของ PostgREST ที่ไม่ให้ client ตั้ง GUC เอง
- ไม่ได้ตรวจ repo Dashboard (Netlify) และ repo แอปปักหมุด
- `npm audit` อิง lockfile ของ worktree นี้ (= main 1b5f8fa)
