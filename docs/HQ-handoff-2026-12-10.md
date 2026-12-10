# HQ handoff — 10 ธ.ค. 2026 (บ่าย) · จาก HQ#2 → HQ ใหม่

> เจ้าของสั่งเปิด HQ ใหม่เพราะ HQ#2 ตอบเป็นภาษาอังกฤษบ่อย (session ยาว + โหมด caveman)
> **กฎข้อแรก: ทุกข้อความถึงเจ้าของเป็นภาษาไทยเสมอ** (CLAUDE.md หัวข้อ "ภาษาและการสื่อสาร") · อย่าเปิด caveman เอง
> อ่านก่อน: `CLAUDE.md` · `task.md` (หัวไฟล์) · `docs/แบ่งงาน-5-หมวด.md` · ไฟล์นี้

## 1. session ที่เกี่ยวข้อง
| ชื่อ | id |
|---|---|
| หมวด 1 (FE) | `local_94e3ac43-f750-404b-b992-46a923a17df7` |
| หมวด 2 (BE) | `local_a427ada9-3015-4b3d-b1d2-9a14b230646f` |
| หมวด 4 (DATA) | `local_3ff09b63-2d0a-4c3c-a65a-e628f0b1ad0a` |
| แอปปักหมุด (sub) | `local_b0f7b3bd-f61c-473c-a103-e92b28877e5a` (Done_) |
| แถบ band | `local_80c5ee5e-0853-40f7-8891-e43405a27bdd` |
| HQ#2 (เดิม) | `local_2b6a8f7c-03cf-44cf-a238-ab72be51f373` |

## 2. สถานะที่ขึ้นเว็บแล้ว (ตรวจจริง)
- **Registry v0.14.4** — main `ac25f5f` push 12:30 · เว็บขึ้น 12:32 · cloud migration ล่าสุด `20261210110000` (M61 พบปลวกนอกสถานี `visit_offstation_findings` + M62 `visits.internal_inspection_skip_reason`)
  - 0.14.0 นัดหมาย (9 ธ.ค. 23:00 · migration `20261209100000`) · 0.14.1 หลายจุดในแถวเดียว · 0.14.2 ปุ่มสลับ "ติดตามผล AG อย่างเดียว" · 0.14.3 ตรวจภายในบังคับเลือก+สาเหตุ · 0.14.4 พบปลวกนอกสถานี
- **แอปปักหมุด v1.5.1** — repo `AGA-Bait-Pin-Checkin` main `7088fd7` (11:25) · Supabase `xskocbqptebyklptsijk` migration `20261210000100_pin_suspect_tag`
  - 1.5.0: พิกัดจับใหม่ตอนถ่ายรูปหน้าบ้าน · ป้าย 🚩 สงสัย · แก้/ย้ายหมุดปลอดภัย (ระยะ+เตือน) · 1.5.1: แท็บประวัติเวอร์ชันในหน้าตรวจ
  - หมุด CT26-0008582 (เคโมพลาสต์) แก้แล้วเป็น 13.811278, 100.534986 (ห่างพิกัดเดิม 17 ม. · ลิงก์ Maps ตรง)
- แถบ: "รุ่นที่กำลังทำ" ใน task.md = 0.14.5 · storage 124 MB/1 GB · DB 49 MB/500 MB (13:28)

## 3. งานที่กำลังทำ
**v0.14.5 — ติดตามผล AG กดได้เสมอ + กล่อง AG เดิม (เจ้าของอนุมัติ "ทำตามนี้ เริ่ม F1 ได้")**
- เหตุ: ลูกค้ารับงานต่อมา (เช่น CT14-0007250) ไม่มีกล่อง AG ในระบบ + ยังไม่ตั้งสถานี → ปุ่มติดตามผลถูกปิด
- หมวด 1: branch `fe/service-ag-followup-0.14.5` (จาก ac25f5f · worktree `.claude/worktrees/fe-service-search`) ครึ่งแรกเสร็จ (ปุ่มกดได้เสมอ · โหมดติดตามผลตั้ง IG/IC ได้ผ่าน initialize_contract_stations) · รอ contract
- หมวด 2: กำลังทำ "กล่อง AG เดิม (ติดตั้งก่อนเข้าระบบ)" ไม่นับเป็น S · F1 · follow_up ตั้งสถานีได้ · contract `docs/2026-12-10_ag-pre-existing-contract.md` · **คิว DB local ให้หมวด 2 แล้ว** · หมวด 1 ต่อคิวหลัง
- ระหว่างรอ: หัวหน้างาน "ข้าม" การ์ดติดตามผลของลูกค้าที่ไม่มีกล่องในระบบ
- deploy ต้องให้เจ้าของยืนยันเวลา (ตอนหัวหน้างานไม่ได้กรอก)

## 4. นัด/งานค้างของเจ้าของ
- **10 ธ.ค. 17:30 นำเข้าสัญญาเก่า 66 ใบ** (เจ้าของรันเอง · ต้องใส่ service key เอง agent ห้ามพิมพ์): `powershell -ExecutionPolicy Bypass -File "C:\Users\advan\Claude_Cowork\backfill-logs\2026-12-09_run-old66-nopair.ps1"` จาก repo root · ref `zgjbcihiyvnjwcttnrtf` · เจ้าของส่งตัวเลข dry-run ให้ HQ ดูก่อนพิมพ์ "ตกลง" · สคริปต์ merge เข้า main แล้ว (00eb334) · หลังนำเข้า: รวมลูกค้าชื่อซ้ำ 3 กลุ่ม (รามอินทรา CT25-0021973/0022002 · พุทธมณฑล CT25-0026605/0026606 · พระราม 2 CT25-0021362/0021363) = ย้ายสัญญาไปลูกค้ารายเดียว แล้วลบรายว่าง → **ถามเจ้าของยืนยันก่อนลบ** · CT25-0030135 หลัง 10 ธ.ค. เข้าเป็น closed เอง
- คำถามถึงหัวหน้างาน (เจ้าของยังไม่ได้ตอบว่าจะให้ร่าง LINE): การ์ด 9 ธ.ค. ที่มีเปลี่ยนไม้แก้แล้วหรือยัง (9 ธ.ค. ลงไม้ได้ 0 ราย เพราะบั๊กก่อน 16:2x) · พบปลวก 0/302 ราย · ติดตามผล AG ยังไม่มีเลย
- สถิติกรอก (ถึง 11:33): 9 ธ.ค. บ่าย ฐิติกร 62 / วีระพงษ์ 61 (15 ราย/ชม.) · 10 ธ.ค. เช้า ฐิติกร 71 (32/ชม.) / วีระพงษ์ 108 (34/ชม.) · เจ้าของชอบดูเป็น**ตาราง markdown** ไม่เอาบล็อกโค้ด
- รอข้อมูล: ราคา CT25-0029117 / CT26-0030587 (ลง 0 บาท) · แอดมิน: มูลค่า CT26-0025863 · สาขา CT26-0019425 · ยืนยันชีท 3 · แก้ Excel NOV 9 สัญญา · เจ้าของส่ง Excel สัญญาหมด 131 ใบให้แอดมิน
- ยังไม่ได้ทำ: หน้าประวัติลูกค้าแสดงรายการนอกสถานี (contract §3 พร้อม · ฟังก์ชัน `offstationSummaryText` มีแล้ว) · ทดสอบมือถือจริง (ปักหมุดตอนถ่ายรูป · /service ใหม่ · นัดหมาย) · บัญชีแอดมินคนที่ 4 ตั้ง division_scope central
- LINE: ยังไม่มีปลั๊กอิน LINE · ทางเลือก LINE OA Messaging API (งานใหม่) หรือร่างข้อความให้คัดลอก · มีโปรเจกต์ "Complaint Bait Agent (LINE)" ในเครื่อง

## 5. กำหนดการ
- 14 ธ.ค. นัดหมายใช้จริง + ปิด Clarity (นัด Outlook 09:00)
- 15 ธ.ค. แผนที่โซนแยกทีมจากหมุดจริง
- 28 ธ.ค. scheduled task `dec26-unserviced-contracts-check` 09:03
- **29 ธ.ค. 13:00–15:00 สแกนความปลอดภัย Claude Security** (นัด Outlook แล้ว · เจ้าของติดตั้งปลั๊กอินเอง · 30 ธ.ค. เจ้าของลา)
- ก่อน 1 ม.ค. 2027 ไฟล์ legacy OCT/NOV.26 ครบ 43 สาขา (ไม่งั้น Auto Sync ล้มทุกวัน)
- 4 ม.ค. 2027 เปิดใช้เต็มรูปแบบ

## 6. วิธี deploy ที่ใช้ได้จริง (Registry)
1. merge branch เข้า main ในเครื่อง → `npx tsc --noEmit` · `npm run lint` · `npx vitest run`
   - ⚠ main checkout ไม่มี `pdf-lib` ใน node_modules → `mergeContract.test.ts` + `npm run build` ในเครื่องพังเป็นเรื่องเดิม (Vercel ติดตั้งเองจาก package.json · ขึ้นได้ปกติ)
2. migration ที่ `CREATE OR REPLACE` ฟังก์ชันเดิม (audit_trigger · save_service_visit_points · view) → เทียบ body กับ cloud ก่อน (md5 หลังตัด whitespace/คอมเมนต์ · cloud ไม่มีคอมเมนต์บางจุด) ต้องต่อจากฉบับบน cloud
3. ส่ง cloud: รวมไฟล์เป็น `BEGIN; <migration> ; INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES (...); COMMIT;` แล้ว `npx supabase db query --remote --yes -f <file>` (`db push --remote` ค้างที่ login role) · หรือ MCP apply_migration แล้ว UPDATE version ให้ตรงชื่อไฟล์
4. ตรวจตาราง/RLS/policy/ฟังก์ชันบน cloud → `git push origin main` → วน curl หน้า /login หาเลขรุ่น
5. **ทุก deploy:** แก้ "รุ่นที่กำลังทำ" ใน task.md + `bash ".claude/scripts/refresh-storage-usage.sh"` + แจ้งเจ้าของ (ถ้าเจ้าของไม่อยู่ใช้ PushNotification)
- `.env.local` ใน main ชี้ production → ห้ามรัน dev จาก main
- DB local: หมวด 1 ทิ้งข้อมูลทดสอบไว้ (uitest.hst · PT26-9001/9002 · PT25-9003/9004) ลบ/reset ได้เมื่อจำเป็น

## 7. ไฟล์ที่ HQ#2 แตะแต่ยังไม่ push
- `CLAUDE.md` (กฎภาษาไทย) · `task.md` (บรรทัดรุ่นที่กำลังทำ) · ไฟล์นี้ · `docs/mockup/2026-12-10_service-findings-offstation.html` · `docs/mockup/2026-12-10_service-visit-ag-switch.html` → commit ในเครื่องแล้ว (ดู git log) ยังไม่ push (push ได้พร้อม deploy รอบหน้า)
- ตาราง 7 phase ใน task.md ยังไม่ได้อัปเดตตั้งแต่ 2 ธ.ค. → HQ ใหม่ควรอัปเดต
