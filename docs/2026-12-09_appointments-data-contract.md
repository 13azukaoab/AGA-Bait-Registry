# สัญญาข้อมูล — เมนู "นัดหมาย" เฟส 1 (สำหรับหมวด 1)

> migration `supabase/migrations/20261209100000_appointments.sql` · เทส `supabase/tests/74_appointments.test.sql`
> สเปค `docs/superpowers/specs/2026-12-09-appointments-design.md` §10 · เขียนโดยหมวด 2 · 9 ธ.ค. 2026
> ข้อมูลในเอกสารนี้ไม่มีข้อมูลลูกค้าจริง

## 1. ภาพรวม

- **ไม่มีการสร้างรายชื่อล่วงหน้า** — หน้าโทรนัดเรียก `list_month_appointments(เดือน)` ได้รายชื่อสดทุกครั้ง
  แถวที่ `appointment_id = null` = ยังไม่เคยบันทึก (สถานะแสดงเป็น "รอนัด")
- บันทึกครั้งแรกของแถวประจำเดือน: เรียก `ensure_routine_appointment(contract_id, เดือน)` ได้ `id` แล้วค่อยบันทึกผลการโทร
  (เรียกซ้ำ/สองคนกดพร้อมกันได้แถวเดียว)
- ผลการโทร (ฟอร์มเดียว รวมคะแนนความพึงพอใจ) = `record_appointment_call(...)`
- ปุ่ม "ทำบริการเสร็จแล้ว" = `set_appointment_done(id)` · ยกเลิก = `set_appointment_done(id, false)`
- งานพิเศษ (+ งานพิเศษ) = INSERT ตรงลงตาราง `appointments` (ดูข้อ 4)

## 2. สิทธิ์ (บังคับที่ฐานข้อมูล · RLS)

| ตำแหน่ง | อ่าน | เขียน (บันทึกโทร / ลงนัด / งานพิเศษ / ทำเสร็จ / ลบ) |
|---|---|---|
| host (PM/OM) | ทุกแถว | ทุกแถว |
| admin (Planner) | สัญญาในขอบเขตของตัวเอง (`division_scope`) | สัญญาในขอบเขต |
| recorder (หัวหน้างาน) | สัญญาในขอบเขต (ไว้ทำปฏิทิน) | **ไม่ได้** (REST ไม่เปลี่ยนแถว · RPC ได้ 42501) |
| viewer | **ไม่ได้เลย** (SELECT ได้ 0 แถว · RPC ได้ 42501) | ไม่ได้ |
| anon | ไม่มีสิทธิ์ (42501) | ไม่ได้ |

หน้าจอควรซ่อนเมนู/ปุ่มตามนี้ด้วย แต่ไม่ต้องพึ่งการซ่อน — ฐานข้อมูลบังคับเองแล้ว

## 3. ตาราง `appointments`

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | uuid | |
| `contract_id` | uuid | อ้างสัญญาเสมอ (งาน New ที่ยังไม่มีสัญญา → เปิดงานก่อน · M4) · **แก้ไม่ได้หลังสร้าง** |
| `kind` | text | `routine` งานประจำเดือน · `new` · `renew` · `complain` · `follow_up` ติดตามผล · แก้ไม่ได้ |
| `service_month` | date | วันที่ 1 ของรอบเดือน (เช่น `2026-12-01`) · แก้ไม่ได้ |
| `call_status` | text | `pending` รอนัด · `unreachable` ติดต่อไม่ได้ · `postponed` ขอเลื่อน · `issue` มีประเด็น · `scheduled` นัดสำเร็จ · `done` ทำแล้ว |
| `call_count` | int | +1 ทุกครั้งที่เรียก `record_appointment_call` |
| `last_called_at` | timestamptz | ตั้งโดย `record_appointment_call` |
| `callback_date` | date | วันโทรกลับ |
| `appt_date` | date | วันนัด · `scheduled` ต้องมี |
| `appt_time` | time | **ทุก 30 นาที** (`08:00`, `08:30` …) · ใส่ได้เมื่อมี `appt_date` · หน้าจอให้เลือกจากรายการ ไม่พิมพ์เอง |
| `team_id` | uuid → `teams` | ทีมที่ `is_active` เท่านั้นตอนตั้ง/เปลี่ยน |
| `planner_id` | uuid → `profiles.user_id` | Planner ผู้ดูแล · ว่างตอนสร้าง + ผู้สร้างเป็น admin → ตั้งเป็นผู้สร้างเอง · ต้องเป็นบัญชี admin/host ที่ใช้งานอยู่ |
| `note` | text | ≤ 1000 ตัว |
| `satisfaction_score` | smallint | 1–5 · รับผ่าน `record_appointment_call` เฉพาะงานที่ `done` |
| `satisfaction_comment` | text | ≤ 1000 ตัว |
| `satisfaction_at` | timestamptz | ระบบตั้งเมื่อคะแนน/ความเห็นเปลี่ยน |
| `done_at` / `done_by` | timestamptz / uuid | ระบบตั้งเมื่อ `call_status` เป็น `done` · ล้างเมื่อยกเลิก |
| `visit_id` | uuid → `visits` | **เฟส 2** (ปิดนัดอัตโนมัติ) · ตอนนี้ว่างเสมอ |
| `day_order` | int ≥ 1 | **เฟส 2** ลำดับในวัน |
| `created_by` / `created_at` / `updated_by` / `updated_at` | | ระบบตั้งเอง |

ปฏิทิน (แท็บดูอย่างเดียว) อ่านตารางตรงได้ เช่น
`select appt_date, team_id, count(*) from appointments where appt_date between … group by …`
(PostgREST: `/appointments?select=appt_date,appt_time,team_id,call_status&appt_date=gte.2026-12-01&appt_date=lt.2027-01-01`)

## 4. RPC

### `list_month_appointments(p_month date)` → ตาราง
ส่งวันไหนของเดือนก็ได้ (ตัดเป็นวันที่ 1 ให้) · host/admin/recorder · อื่น → 42501

ได้ 2 กลุ่มรวมกัน:
1. **ต้องนัด** (`is_due = true`, `kind = 'routine'`): สัญญา**ส่วนกลาง** status `active` / `expired_pending_collection` ไม่ยกเลิก
   เดือนนี้อยู่ในช่วง เดือนเริ่ม … เดือนเริ่ม + `term_months` − 1 (กติกาเดียวกับหน้า /service) และไม่ใช่เดือนที่พักสัญญา
2. **นัดอื่นของเดือน** (`is_due = false`): งานพิเศษทุกแถว + แถว routine ที่สัญญาหลุดรอบภายหลัง (เช่น ถูกยกเลิก)

| คอลัมน์ | |
|---|---|
| `appointment_id` | null = ยังไม่เคยบันทึก |
| `kind`, `is_due`, `service_month` | |
| `contract_id`, `contract_no`, `contract_status`, `start_date`, `term_months` | |
| `last_service_month` | เดือนบริการสุดท้ายของสัญญา → ใช้ตัวกรอง "สัญญาใกล้หมด" (เช่น `last_service_month <= เดือนนี้ + 1`) |
| `customer_id`, `customer_name`, `contact_name`, `customer_address`, `customer_phone` | `customer_phone` = เบอร์ในช่องเดิมของลูกค้า |
| `phones` | text[] เบอร์จาก `customer_phones` (เรียงตามลำดับ) · ว่าง = `{}` |
| `branch_id`, `branch_name`, `zone_id`, `zone_name`, `zone_sort` | ตัวกรองเขต/สาขา · ค้นทุกเขต |
| `contract_team_ids` | uuid[] ทีมประจำสัญญา (ไว้เสนอทีมเริ่มต้นตอนลงนัด) |
| `call_status` | null ไม่มี — แถวที่ยังไม่บันทึกได้ `pending` |
| `call_count` | แถวที่ยังไม่บันทึกได้ 0 |
| `last_called_at`, `callback_date`, `appt_date`, `appt_time`, `team_id`, `planner_id`, `note`, `satisfaction_score`, `satisfaction_comment`, `done_at`, `updated_at` | ค่าของแถวนัด (null ถ้ายังไม่บันทึก) |

เรียงตาม เขต → สาขา → ชื่อลูกค้า → เลขสัญญา → ประเภทงาน → id (ลำดับคงที่) · ตัวกรอง "ต้องโทรวันนี้" / Planner / สถานะ ทำฝั่งหน้าจอได้จากคอลัมน์ข้างบน

⚠ **ต้องดึงทีละหน้า** — ส่วนกลางราว 2,400 สัญญา/เดือน แต่ PostgREST ตัดเงียบที่ 1,000 แถวต่อคำขอ (ไม่มี error)
→ `supabase.rpc("list_month_appointments", { p_month }).range(from, from + 999)` วนจนได้น้อยกว่า 1,000 แถว
(ลำดับคงที่ ไม่ข้าม/ซ้ำแถวระหว่างหน้า)

### `ensure_routine_appointment(p_contract_id uuid, p_month date)` → แถว `appointments`
host/admin · สร้างแถว routine ถ้ายังไม่มี แล้วคืนแถว · สัญญาไม่ถึงรอบ/ไม่พบ/ไม่มีสิทธิ์ → **AP001**

### `record_appointment_call(p_id, p_call_status, p_callback_date, p_appt_date, p_appt_time, p_team_id, p_note, p_satisfaction_score, p_satisfaction_comment)` → แถว
host/admin · **ส่งค่าทั้งฟอร์ม** — ช่องที่ส่ง null = ล้างค่า (หมายเหตุตัดช่องว่างหัวท้าย · ว่าง = null)
- งานยังไม่ทำ: `p_call_status` ต้องเป็น `pending` / `unreachable` / `postponed` / `issue` / `scheduled` (อื่น → 22023 · `done` → AP005) · ส่งคะแนน → **AP006**
- งานทำแล้ว (`done`): `p_call_status` ส่ง null หรือ `done` (อื่น → AP005) · สถานะคงเดิม · รับคะแนน + ความเห็น = **การโทรครั้งสุดท้าย (Q13)**
- ทุกครั้ง `call_count + 1`, `last_called_at = now()`

### `set_appointment_done(p_id uuid, p_done boolean default true)` → แถว
host/admin · `true` = ทำแล้ว (ตั้ง `done_at`/`done_by`) · `false` = ยกเลิก → กลับเป็น `scheduled` ถ้ามีวันนัด ไม่งั้น `pending` (คะแนนคงไว้)

### งานพิเศษ (REST)
```ts
supabase.from("appointments").insert({ contract_id, kind: "complain", service_month: "2026-12-01", note })
```
แก้ไข/ลบแถว (เช่น เปลี่ยน Planner) ใช้ `update` / `delete` ตรงได้ (host/admin ในขอบเขต)

## 5. รหัส error (ข้อความไทยอยู่ใน `message` แล้ว)

| code | เมื่อ |
|---|---|
| `AP001` | สัญญาไม่ถึงรอบบริการเดือนนี้ หรือไม่ใช่สัญญาส่วนกลาง (หรือไม่พบ/ไม่มีสิทธิ์) — ให้ใช้ "+ งานพิเศษ" |
| `AP002` | Planner ไม่ใช่บัญชี admin/host ที่ใช้งานอยู่ |
| `AP003` | ทีมไม่ได้ใช้งานอยู่ |
| `AP004` | แก้ สัญญา / ประเภทงาน / รอบเดือน / ผู้สร้าง ไม่ได้ |
| `AP005` | ตั้ง "ทำแล้ว" ผ่านผลการโทร หรือเปลี่ยนสถานะงานที่ทำแล้ว |
| `AP006` | ให้คะแนนก่อนทำบริการ |
| `AP007` | ไม่พบนัด (หรือไม่มีสิทธิ์) |
| `23514` | ค่าผิดกติกา: เวลาไม่ลง 30 นาที · `scheduled` ไม่มีวัน · เวลาไม่มีวัน · คะแนนนอก 1–5 · ข้อความยาวเกิน · เดือนไม่ใช่วันที่ 1 |
| `23505` | แถว routine ซ้ำ (ใช้ `ensure_routine_appointment` แทน INSERT) |
| `42501` | ไม่มีสิทธิ์ |
| `22023` | ไม่ส่งเดือน / สถานะการโทรไม่รู้จัก |

## 6. ประวัติการแก้
ทุก insert/update/delete ลง `audit_log` (`table_name = 'appointments'`, `contract_id`, `month_key = 'YYYY-MM'`, สาขา)
→ ประวัติการโทรรายครั้งดูจากที่นี่ (เฟส 1 ยังไม่มีตาราง `appointment_calls`) · ตอนนี้อ่านได้เฉพาะ host

## 7. ยังไม่มีในเฟส 1
ปิดนัดอัตโนมัติจากผลบริการ (`visit_id`) · ลำดับในวัน · โซนประจำวัน · เพดานงาน · เป้ารอบเดือน · สรุป
