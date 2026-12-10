# สัญญาข้อมูล — "พบปลวกนอกสถานี" (ในอาคาร / นอกอาคาร) สำหรับหมวด 1

> migration `supabase/migrations/20261210100000_offstation_findings.sql` · เทส `supabase/tests/77_offstation_findings.test.sql`
> mockup ที่เจ้าของอนุมัติ 10 ธ.ค. 2026: `docs/mockup/2026-12-10_service-findings-offstation.html` · เขียนโดยหมวด 2 · 10 ธ.ค. 2026
> ข้อมูลในเอกสารนี้ไม่มีข้อมูลลูกค้าจริง

## 1. ภาพรวม

- จุดที่พบปลวกแต่**ไม่ใช่สถานี** (ต้นไม้ · รั้ว/ไม้ · วงกบ · อื่นๆ) เก็บในตารางใหม่ `visit_offstation_findings` (แถวต่อจุดที่พบ ต่อการเข้า)
- **ไม่นับ F · ไม่มีเหยื่อ / % กิน · ไม่เข้า snapshot / Dashboard** — `station_checks` ไม่ถูกแตะ
- ปลวกสวน → เคมีผงเป็น "จำนวนจุด" (0.3 ก./จุด) · **รวมเข้ายอดเคมีผงของการเข้าอัตโนมัติ**
- ปลวกใต้ดิน → บันทึกได้แม้ยังไม่ติดกล่อง AG (เจ้าของยืนยัน) · ถ้ากด "ติดตั้งกล่อง AG ที่จุดนี้" ให้ผูกกับงานติดกล่องใหม่ (S) ของการเข้าเดียวกัน
- บันทึก/แก้ผ่าน `save_service_visit_points` เท่านั้น (คีย์ใหม่ `offstation_findings`) · เขียนตารางตรงไม่ได้

## 2. payload — `save_service_visit_points(p)` คีย์ใหม่

```jsonc
{
  // ... payload เดิมทุกช่อง (visit_id, contract_id, point_checks, works, timber_unknown ...)
  "works": [
    { "id": "<uuid ของงาน>", "kind": "added", "station_type": "AG", "station_nos": [3], "installs": [...] }
  ],
  "offstation_findings": [
    {
      "id": "<uuid>",               // ไม่บังคับ · ไม่ส่ง = รายการใหม่ · ส่ง id เดิม = แก้รายการนั้น
      "location_kind": "indoor",    // บังคับ: indoor ในอาคาร | outdoor นอกอาคาร
      "location_spot": "tree",      // บังคับ: tree ต้นไม้ | fence_wood รั้ว/ไม้ | wall_frame วงกบ/ผนัง | other อื่นๆ
      "location_note": "หน้าบ้าน",   // ไม่บังคับ · ≤ 80 ตัว · ตัดช่องว่างหัวท้าย (ว่าง = null)
      "termite_group": "garden",    // บังคับ: subterranean ใต้ดิน | garden สวน
      "powder_points": 3,           // ไม่บังคับ · เฉพาะ garden · จำนวนเต็ม 1–1000
      "ag_work_id": null            // ไม่บังคับ · เฉพาะ subterranean · = works[].id ของงาน added AG ในการเข้าเดียวกัน
    }
  ]
}
```

กติกาการส่ง:
- **มีคีย์ `offstation_findings` = ชุดทั้งหมดของการเข้านี้** — รายการที่มีอยู่แต่ไม่อยู่ในชุดถูกลบ · `[]` = ลบทั้งหมด
- **ไม่มีคีย์ (หรือส่ง `null`) = ไม่แตะของเดิม** (หน้าจอรุ่นเก่าที่ยังไม่รู้จักคีย์นี้ บันทึกต่อได้โดยไม่ลบข้อมูลนอกสถานีทิ้ง)
  → หน้าจอใหม่ **ส่งคีย์นี้ทุกครั้ง** (ตอนแก้การเข้าเดิม โหลดรายการเดิมมาแล้วส่งกลับพร้อม `id`)
- แก้การเข้าเดิม: ส่ง `id` เดิม → แก้เฉพาะรายการที่ค่าเปลี่ยนจริง (ไม่เกิดประวัติ "แก้ไข" ปลอม)
- ปุ่ม "ติดตั้งกล่อง AG ที่จุดนี้": สร้างงานใน `works` (`kind: "added"`, `station_type: "AG"`) โดยตั้ง `id` เอง แล้วใส่ id เดียวกันใน `ag_work_id`
- งานติดกล่องที่ผูกไว้ถูกเอาออกจาก `works` ภายหลัง → `ag_work_id` กลายเป็น `null` เอง (รายการพบปลวกยังอยู่) · แต่ถ้ายังส่ง `ag_work_id` เดิมมา → **OF002**
- ใช้ได้กับการบันทึกชดเชย (`makeup_for_month`) เหมือนกัน
- เพดาน 200 รายการต่อการเข้า

## 3. ตาราง `visit_offstation_findings` (อ่านตรงได้ · เขียนตรงไม่ได้)

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | uuid | |
| `visit_id` | uuid → `visits` | ลบการเข้า (`delete_service_visit`) → รายการหายตาม |
| `location_kind` | text | `indoor` / `outdoor` |
| `location_spot` | text | `tree` / `fence_wood` / `wall_frame` / `other` |
| `location_note` | text | ≤ 80 ตัว · null ได้ |
| `termite_group` | enum `termite_group` | `subterranean` / `garden` |
| `powder_points` | int | 1–1000 · เฉพาะ `garden` · null ได้ |
| `ag_work_id` | uuid → `station_works` | งานติดกล่อง AG ใหม่ของการเข้าเดียวกัน · null ได้ |
| `created_by` / `created_at` | | ระบบตั้งเอง (ผู้กรอกครั้งแรก) |

ประวัติลูกค้า (มุมมอง "เฉพาะนอกสถานี" ใน mockup):
```ts
supabase.from("visit_offstation_findings")
  .select("id, visit_id, location_kind, location_spot, location_note, termite_group, powder_points, ag_work_id, visits!inner(visit_date, contract_id)")
  .eq("visits.contract_id", contractId)
```
หากล่อง AG ที่ติดจากรายการนี้: `station_works.effects->'created'` ของ `ag_work_id` (เหมือนงานฝังเพิ่มอื่น)

## 4. ยอดเคมีผง

`v_service_materials` (ต่อการเข้า):
- `powder_points` / `powder_g` = **สถานี + นอกสถานี** (ความหมายเปลี่ยนจาก "สถานีอย่างเดียว" · ข้อมูลเดิมไม่มีรายการนอกสถานี ยอดเก่าจึงเท่าเดิมทุกตัว)
- คอลัมน์ใหม่ต่อท้าย `powder_points_offstation` = ส่วนที่ใช้นอกสถานี (รวมอยู่ใน `powder_points` แล้ว) → ยอดสถานี = `powder_points − powder_points_offstation`
- `material_usage_summary` (หน้า /material) รวมนอกสถานีให้เองผ่าน view นี้ — ไม่ต้องแก้หน้า
- ไม่ใช้ `visits.powder_chemical` (ช่องเก่า)

## 5. สิทธิ์ (บังคับที่ฐานข้อมูล · RLS)

| ตำแหน่ง | อ่าน | บันทึก (ผ่าน RPC) |
|---|---|---|
| host | ทุกแถว | ได้ |
| recorder (หัวหน้างาน) | การเข้าในขอบเขต | ได้ (สัญญาในขอบเขต) |
| admin | การเข้าในขอบเขต | ไม่ได้ (เหมือนผลบริการ · 42501) |
| viewer | **ไม่ได้** (0 แถว · PDPA) | ไม่ได้ |
| anon | ไม่มีสิทธิ์ (42501) | ไม่ได้ |

INSERT / UPDATE / DELETE ตรงผ่าน REST ไม่ได้ทุกตำแหน่ง (insert → 42501 · update/delete เปลี่ยน 0 แถว)

## 6. รหัส error

| code | เมื่อ | DETAIL |
|---|---|---|
| `OF001` | รายการไม่ครบ/ไม่ถูกต้อง: `id` / `ag_work_id` ไม่ใช่ uuid · ในอาคาร/นอกอาคาร · ตำแหน่ง · ชนิดปลวก ไม่ถูก · หมายเหตุเกิน 80 · เคมีผงกับปลวกใต้ดิน / ไม่ใช่จำนวนเต็ม 1–1000 · ผูก AG กับปลวกสวน (ข้อความไทยบอก "รายการที่ N") | ลำดับรายการ (เริ่ม 1) |
| `OF002` | `ag_work_id` ไม่ใช่งานติดกล่อง AG ใหม่ (S) ของการเข้านี้ | ลำดับรายการ |
| `22023` | `offstation_findings` ไม่ใช่ array / เกิน 200 · `id` ซ้ำในรายการ · `id` เป็นของการเข้าอื่น | |

error เดิมของ `save_service_visit_points` ไม่เปลี่ยน

## 7. ประวัติการแก้
แก้/ลบรายการลง `audit_log` (`table_name = 'visit_offstation_findings'`, `contract_id`, `month_key` ของวันที่เข้า, สาขา) ·
กรอกครั้งแรกไม่ลง (เหมือนผลตรวจสถานี — ดู `created_by` / `created_at`)

## 8. เรื่องแยก: "ใส่หลายจุดในแถวเดียว แยก IG/IC" (พบปลวก)
ไม่ต้องแก้ฐานข้อมูล — หน้าจอแตกเป็น `point_checks` แถวต่อจุดเอง (`{point_no, type, ...}` ซ้ำค่าเดียวกันทุกจุด) ·
เลขจุดซ้ำในรายการเดียว → 22023 เหมือนเดิม

## 9. (แยกงาน · M62) สาเหตุที่ไม่ได้เข้าตรวจภายใน — `20261210110000_internal_inspection_skip_reason.sql`

เจ้าของสั่ง 10 ธ.ค. 2026: ช่องตรวจภายใน (เฉพาะงานบริการประจำเดือน) **บังคับเลือก** — เข้าตรวจ = ปกติ · ไม่ได้เข้าตรวจ = ต้องมีสาเหตุ (หัวหน้างานพิมพ์)

- คอลัมน์ใหม่ `visits.internal_inspection_skip_reason` (text · ≤ 200 · ตัดช่องว่างหัวท้าย · ว่าง = null)
- payload `save_service_visit_points`: คีย์ใหม่ `"internal_inspection_skip_reason": "ลูกค้าไม่อยู่บ้าน"`
  - **ไม่มีคีย์ = ไม่แตะค่าเดิม** → หน้าจอใหม่ส่งทุกครั้งพร้อม `internal_inspection` (แก้การเข้าเดิม: ส่งค่าเดิมกลับ)
  - ไม่ใช่ข้อความ / ยาวเกิน 200 → `22023`
- กฎ (บังคับที่ฐานข้อมูล):
  - `visit_type = 'routine'` + `internal_inspection = false` + ไม่มีสาเหตุ → **`VI001`** "กรุณาระบุสาเหตุที่ไม่ได้เข้าตรวจภายใน"
  - `internal_inspection = true` หรือไม่ใช่ routine → สาเหตุถูกล้างเป็น null เอง (ไม่ error · สลับติ๊กไปมาได้)
  - การเข้าเก่าที่ "ไม่ได้เข้าตรวจ" แต่ยังไม่มีสาเหตุ **แก้เรื่องอื่นได้ตามปกติ** (เช่น ไม้ล่อ / หมายเหตุ) —
    จะถูกบังคับเมื่อเปลี่ยนช่องตรวจภายใน / ประเภทงาน หรือลบสาเหตุเดิมทิ้งเท่านั้น
  - `internal_inspection = null` ของงาน routine ฐานข้อมูลไม่บังคับ → **หน้าจอต้องบังคับให้เลือก** เข้าตรวจ / ไม่ได้เข้าตรวจ
- ⚠ ขึ้นระบบพร้อมหน้าจอใหม่: หลัง migration นี้ หน้าจอรุ่นเก่าที่ส่ง `internal_inspection: false` โดยไม่มีสาเหตุ จะบันทึกการเข้า routine ใหม่ไม่ได้ (VI001)
