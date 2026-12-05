# ปักหมุด Check-in งาน — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เว็บแอปมือถือ (PWA) ให้ช่างถ่ายการ์ดบริการ + หน้าบ้าน แล้วปักหมุด GPS ต่อสัญญา และหน้าตรวจหมุดสำหรับออฟฟิศ แยกขาดจาก Bait Registry

**Architecture:** repo ใหม่ `13azukaoab/AGA-Bait-Pin-Checkin` · Next.js App Router บน Vercel โปรเจกต์ใหม่ · Supabase โปรเจกต์ใหม่ (Postgres + RLS + Auth ผู้ตรวจ) · รูปอยู่ Cloudflare R2 (bucket ส่วนตัว, presigned PUT / signed GET) · ช่างไม่มีบัญชี · ไม่มีรหัสพื้นที่ (ลิงก์ส่วนกลางยืนยันตัวด้วยรหัสพนักงาน · ลิงก์ HUB ไม่ถามอะไร) → cookie ลงลายเซ็น → API route เขียนฐานข้อมูลด้วย service role เฉพาะสิ่งที่อนุญาต · AI อ่านการ์ดผ่านตัวกลาง `readCard()` เปลี่ยนผู้ให้บริการได้ (Claude / Gemini บน Vertex / Cloud Vision OCR) · ข้อมูลอ้างอิงสัญญาสร้างจาก Registry (อ่านอย่างเดียว) + Excel HUB แล้วนำเข้าด้วยสคริปต์

**Tech Stack:** Next.js (App Router) + TypeScript strict · Tailwind · zod · @supabase/supabase-js + @supabase/ssr · @aws-sdk/client-s3 + @aws-sdk/s3-request-presigner (R2) · @anthropic-ai/sdk · @google/genai (Vertex) · @google-cloud/vision · idb · @googlemaps/js-api-loader · Vitest + fake-indexeddb · Playwright · pgTAP (supabase test db) · Python pandas (อ่าน Excel HUB)

**Spec:** [`docs/superpowers/specs/2026-12-03-pin-checkin-design.md`](../specs/2026-12-03-pin-checkin-design.md) (อ่านคู่กันทุกครั้ง · mockup `docs/mockup/pin-checkin.html`)

## Global Constraints

- repo ใหม่เท่านั้น — **ห้ามแก้โค้ด / ฐานข้อมูล / Storage ของ Bait Registry** ยกเว้นสคริปต์อ่านอย่างเดียวใน `scripts/pin-reference/**` ของ repo Registry (Task 12–13)
- ต่อฐานข้อมูลผ่าน PostgREST ด้วย anon / authenticated / service_role เท่านั้น ห้าม role `postgres` (กฎ Registry)
- **RLS เปิดทุกตาราง** · anon อ่าน/เขียนอะไรไม่ได้เลย · ช่างไม่ต่อฐานข้อมูลตรง
- **ตารางอ้างอิงไม่มีคอลัมน์ราคา/มูลค่า และไม่มีเบอร์โทร** · สคริปต์สร้างรายการอ้างอิงคำนวณ tier แล้วทิ้งมูลค่าทันที
- ห้าม hardcode เกณฑ์ tier — คำนวณด้วย `tierOf()` ของ Registry `lib/rules/tier.ts` + แถว `tier_rules` ที่อ่านจาก Registry
- กุญแจหลัก = เลข CT รูปแบบ `CT\d{2}-\d{7}` · PC (`PC-\d{7}`) เก็บอย่างเดียว
- 1 สัญญา = 1 หมุดที่ใช้งาน · หมุด `approved` เดิมใช้ต่อจนหมุดใหม่ของสัญญาเดียวกันถูก `approved` แล้วเดิมจึงเป็น `superseded`
- GPS: `watchPosition` high accuracy **เริ่มตั้งแต่เปิดหน้างานนี้ จับต่อเนื่องจนกด "ตรวจแล้ว ส่ง" เก็บค่าแม่นสุด · หมุด = ค่าดีที่สุดตอนกดส่ง (อัตโนมัติ · v2 5 ธ.ค.)** (เพดาน 5 นาที) · ล็อกจอ = GPS หยุด · **> 50 ม.** = เตือน + ปุ่ม "แก้ตำแหน่ง" (แผนที่เต็มจอ ลากหมุด) · ห่างพิกัดอ้างอิง **> 3 กม.** = เตือน (ค่าเป็นค่าตั้งได้)
- รูป: การ์ดด้านยาว ~1600 px ~200 KB · หน้าบ้าน ~1280 px ~150 KB · JPEG
- เวลา: `card_photo_at`, `house_photo_at`, `pinned_at` จากนาฬิกาเครื่อง + `received_at` จาก server · `clock_skew_s = received_at − client_sent_at` (เวลาเครื่องตอนกดส่งจริง — งานที่ค้างออฟไลน์จึงไม่ถูกนับผิด) · ห่างเกิน **600 วินาที** = ธง `clock_skew` · เขตเวลา `Asia/Bangkok` · เก็บเป็น `timestamptz`
- แผนที่: Google Maps JavaScript API + ภาพดาวเทียม · **สร้างแผนที่ 1 ตัวต่อการเปิดแอป** (ห้ามสร้างใหม่ทุกงาน) · key แยกของเว็บนี้ ล็อก referrer
- UI ภาษาไทยทั้งหมด · ฟอนต์ Noto Sans Thai · สีอ้าง CSS variable ที่คัดจาก Registry `app/globals.css` — ห้าม hex ในโค้ด
- secret อยู่ใน env ของ Vercel เท่านั้น เจ้าของเป็นคนวาง · ห้าม commit `.env*` (ยกเว้น `.env.example` ไม่มีค่า)
- ข้อมูลลูกค้าจริง (Excel, JSON อ้างอิง, รูป golden set) อยู่ใน `fixtures/` ที่ gitignore เท่านั้น
- ชื่อตาราง/ฟิลด์/ตัวแปร/commit ภาษาอังกฤษ · commit ตาม Conventional Commits · stage ด้วยชื่อไฟล์ ห้าม `git add -A`
- Supabase local ของ repo ใหม่ใช้ **พอร์ตชุด 554xx** (`supabase/config.toml`) ไม่ชน Registry (543xx) · `db reset` / `supabase test db` ยังต้องขอคิว DB จาก HQ

## Review Focus

1. **ส่งซ้ำ / สองเครื่องปักสัญญาเดียวกัน** — เน็ตหลุดแล้วส่งซ้ำต้องได้หมุดเดียว (client_uuid) · สองเครื่องปักเลขเดียวกัน = 2 หมุด pending ผู้ตรวจเห็นทั้งคู่ อนุมัติตัวหนึ่งแล้วอีกตัวไม่หายเงียบ (Task 4, 6, 8)
2. **รหัสพนักงาน (ลิงก์ส่วนกลาง) ถูกปิด (`active=false`) ตอนช่างมีงานค้างในคิวออฟไลน์** — คิวต้องไม่หาย แอปบอก "ติดต่อหัวหน้างาน" แล้วส่งต่อได้เมื่อใส่รหัสที่ใช้ได้ (Task 5, 9)
3. **ปิด GPS / ไม่อนุญาตตำแหน่ง / ในอาคารไม่มีสัญญาณ** — ช่างยังลากหมุดบนแผนที่ได้ หมุดติดธง ไม่ค้างหน้าจอ (Task 9, 10)
4. **เลข CT พิมพ์/อ่านเพี้ยน** — ช่องว่าง ตัวเล็ก เลขไทย ตัว O แทนเลข 0 ขีดยาว ต้องปรับเป็นรูปแบบเดียวก่อนค้น · รูปแบบผิดแบบ `CT25-0001234-1` ต้องติดธงไม่ใช่ถูกตัดทิ้ง (Task 4)
5. **อัปรูปสำเร็จแต่ส่งหมุดไม่สำเร็จ (หรือกลับกัน)** — คิวส่งรูปก่อนแล้วค่อยส่งหมุด · server ตรวจว่ารูปมีจริง ไม่มี = ติดธง `photo_missing` ไม่ปฏิเสธหมุด (Task 6, 9)

---

## หมวดที่รับงาน · โมเดล · ลำดับ

| Task | หมวด | โมเดล | วัน | ต้องรอ |
|---|---|---|---|---|
| 1 ตั้ง repo | 3 INFRA | Sonnet | D1 (หลังตั้งระบบ) | เจ้าของสร้าง repo |
| 2 ต่อ Supabase/Vercel/R2/Maps | 3 INFRA | Sonnet | D1 | Task 1 + secret ที่เจ้าของวาง |
| 3 schema + RLS | 2 BE | Opus | D1 | Task 1 · คิว DB |
| 4 domain + API schema | 2 BE | Opus | D1 (ทำก่อน — FE รอ) | Task 1 |
| 5 session รหัสพนักงาน + rate limit | 2 BE | Opus | D1–D2 | 3, 4 |
| 6 API ช่าง | 2 BE | Opus | D2 | 3, 4, 5 |
| 7 ตัวอ่านการ์ด | 2 BE | Opus | D2 | 4 |
| 8 ผู้ตรวจ + ตรวจหมุด + ส่งออก | 2 BE | Opus | D2 | 3, 4 |
| 9 ไลบรารีฝั่งมือถือ | 1 FE | Sonnet | D1–D2 | 4 |
| 10 หน้าจอช่าง 2 หน้า + popup | 1 FE | Sonnet | D2 | 4, 9 (API จำลอง) |
| 11 หน้าตรวจ | 1 FE | Sonnet | D2–D3 | 4 |
| 12 ส่งออกรายการอ้างอิงส่วนกลาง | 4 DATA | Opus | D1 | — (repo Registry) |
| 13 รายการอ้างอิง HUB | 4 DATA | Opus | D1 | 12 (ใช้ `tier_rules.json`) |
| 14 นำเข้ารายการอ้างอิง + `technicians` | 4 DATA | Opus | D2 | 3, 12, 13 + ข้อมูลทีม 2027 |
| 15 golden set + เทียบผู้ให้บริการ | 4 DATA | Opus | D2–D3 | 7 + รูปเจ้าของ (≤ D2 12:00) |
| 16 คู่มือช่าง + ผู้ตรวจ | 5 DOC | Sonnet | D2–D3 | mockup |
| 17 ประตูปล่อย + ทดสอบหน้างาน | HQ | Opus | D3 | ทุก task |

> **วัน (อัปเดต 5 ธ.ค.):** D1 = วันที่เจ้าของตั้งระบบ §15 เสร็จ (นัดเดิม 4 ธ.ค. ไม่ได้ตั้ง → 7 ธ.ค. ไม่ทัน) · D4 12:00 = ปล่อย ถ้าผ่านประตูปล่อย Task 17

**เจ้าของพื้นที่ไฟล์ (repo ใหม่ · ห้ามข้าม):** INFRA = ไฟล์ตั้งค่าราก, `.github/**`, `public/**`, `app/layout.tsx`, `app/globals.css` · BE = `supabase/**`, `lib/domain/**`, `lib/server/**`, `app/api/**` · FE = `app/(tech)/**`, `app/review/**`, `lib/client/**`, `components/**`, `e2e/**` · DATA = `scripts/**` · DOC = `docs/**` · ทุก task จบรายงานแบบ 6.1 ให้ HQ (repo ใหม่อยู่นอก 7 phase ของ Registry → ไม่ขยับ %)

---

## โครงไฟล์ repo ใหม่

```
app/
  layout.tsx, globals.css                  INFRA  ฟอนต์ + CSS variable
  (tech)/pin/[group]/page.tsx              FE     แอปช่าง (group = central | hub)
  review/page.tsx, review/login/page.tsx   FE     หน้าตรวจ
  api/session/route.ts                     BE     ยืนยันตัว → cookie
  api/session/identify/route.ts            BE     รหัสพนักงาน → ทีม/ชื่อเล่น (ส่วนกลาง)
  api/contracts/lookup/route.ts            BE     ค้นเลขสัญญา
  api/review/coverage/route.ts             BE     แท็บ "ความครบ" (approved / reference ต่อสาขา + สัญญาที่ยังไม่มีหมุด)
  api/cron/purge-photos/route.ts           BE     ลบรูปที่เลย photos_purge_after (Vercel Cron รายวัน)
  api/uploads/presign/route.ts             BE     presigned PUT
  api/card/read/route.ts                   BE     AI อ่านการ์ด
  api/pins/route.ts                        BE     ส่งหมุด (idempotent)
  api/review/photo/route.ts                BE     signed GET (ผู้ตรวจ)
  api/review/export/route.ts               BE     CSV/JSON
lib/domain/   types.ts api.ts contractNo.ts geo.ts flags.ts review.ts export.ts   (pure · BE)
lib/server/   env.ts supabaseAdmin.ts session.ts rateLimit.ts r2.ts
              readCard/{index.ts,schema.ts,claude.ts,gemini.ts,visionOcr.ts,ocrParse.ts}
lib/client/   image.ts queue.ts geo.ts map.ts sender.ts apiClient.ts
components/   ui/** tech/** review/**
supabase/     config.toml  migrations/*.sql  tests/*.sql
scripts/      import-reference.ts  golden/run.ts  golden/score.ts
docs/         tech-guide.md reviewer-guide.md line-announcement.md
e2e/          tech-flow.spec.ts review-flow.spec.ts
```

---

## หมวด 3 INFRA

### Task 1: ตั้ง repo + เครื่องมือตรวจ + PWA (manifest · ไม่แคชแอปออฟไลน์)

**Files:**
- Create: `package.json`, `tsconfig.json` (strict), `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `playwright.config.ts`, `tailwind` config, `.gitignore`, `.env.example`, `app/layout.tsx`, `app/globals.css`, `public/manifest.webmanifest`, `public/offline.html` + `public/sw.js` (ถ้าเลือกทาง ก ใน Step 5), `public/icons/*`, `.github/workflows/ci.yml`, `README.md`
- Test: `app/__tests__/smoke.test.ts`

**Interfaces:**
- Produces: scripts `npm run typecheck` · `npm run lint` · `npm test` (vitest) · `npm run e2e` (playwright) · `npm run build`
- Produces: CSS variable ทุกตัวที่คัดจาก Registry `app/globals.css` (ชุดสีพื้น/ตัวอักษร/เส้น/accent/warn/danger/ok + tier) ทั้ง light/dark

- [ ] **Step 1:** สร้าง Next.js App Router + TS strict + Tailwind ด้วย `create-next-app` (ไม่ใช้ src/ · alias `@/*`)
- [ ] **Step 2:** `.gitignore` ต้องมี `/fixtures/`, `/golden/`, `.env*` และ `!.env.example`
- [ ] **Step 3:** `.env.example` (ชื่ออย่างเดียว ไม่มีค่า): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `ANTHROPIC_API_KEY`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `NEXT_PUBLIC_GOOGLE_MAPS_KEY`, `CARD_READER_PRIMARY`, `CARD_READER_FALLBACK`
- [ ] **Step 4:** `app/layout.tsx` โหลด Noto Sans Thai (`next/font/google`, subsets `thai`,`latin`) · `lang="th"` · `app/globals.css` คัด CSS variable จาก Registry (ไม่ hex ในไฟล์อื่น)
- [ ] **Step 5:** PWA: `manifest.webmanifest` (name "ปักหมุด AGA", `display: standalone`, `start_url: "/pin/central"` ปรับได้) · **ออฟไลน์ "ทางกลาง" (เจ้าของ 5 ธ.ค. · spec §9): ห้ามแคช app shell / JS / `/api/**` ให้เปิดแอปตอนออฟไลน์** · เลือก 1 ทาง (builder ตัดสิน): **ก (แนะนำ)** `sw.js` ตัวเล็กที่แคช `offline.html` ไฟล์เดียว แล้วตอบหน้านั้นเฉพาะเมื่อ navigation ล้ม (ข้อความ "ต้องมีสัญญาณเน็ตก่อนเริ่มงาน" + ปุ่ม "ลองใหม่" = reload · อ่านจำนวนงานรอส่งจาก IndexedDB ได้ถ้าทำง่าย) · **ข** ไม่มี service worker เลย (เบราว์เซอร์โชว์หน้าออฟไลน์ของมันเอง · ข้อความไทยขึ้นเฉพาะกรณี Task 10 `NoNetScreen`)
- [ ] **Step 6:** เขียน smoke test `smoke.test.ts`: import `metadata` จาก `app/layout.tsx` แล้ว `expect(metadata.title).toBeTruthy()`
- [ ] **Step 7:** CI `ci.yml`: Node 22 · `npm ci` → typecheck → lint → test → build (ไม่มี secret ใน CI)
- [ ] **Step 8:** Run `npm run typecheck && npm run lint && npm test && npm run build` → ผ่านทั้งหมด
- [ ] **Step 9:** Commit `chore: scaffold pin check-in app`

### Task 2: ต่อบริการจริง (หลังเจ้าของตั้งระบบ = D1)

**Files:**
- Create: `supabase/config.toml` (พอร์ต 55421 api / 55422 db / 55423 studio / 55424 inbucket · `project_id = "aga-bait-pin-checkin"`), `docs/setup.md` (เจ้าของ DOC แก้ทีหลังได้ — INFRA สร้างครั้งแรก)
- Test: `scripts/check-env.ts` (เป็นของ INFRA ไฟล์เดียวในโฟลเดอร์ scripts)

**Interfaces:**
- Produces: `npm run check:env` → พิมพ์ว่าตัวแปรไหนขาด (ไม่พิมพ์ค่า) exit 1 ถ้าขาดตัวบังคับ

- [ ] **Step 1:** `supabase init` แล้วแก้พอร์ตตามข้างบน · `supabase start` ได้โดยไม่ชน stack Registry (ขอคิว DB จาก HQ ก่อน start)
- [ ] **Step 2:** Vercel: link โปรเจกต์ใหม่ในทีม AGA · region `sin1` · ตรวจว่า env ครบใน Production + Preview ด้วย `vercel env ls` (ไม่ดึงค่าลงไฟล์)
- [ ] **Step 3:** R2 bucket: ปิด public access · CORS อนุญาต `PUT` จากโดเมน Vercel ของเว็บนี้ + `http://localhost:3000` เท่านั้น · header `Content-Type`
- [ ] **Step 4:** Google Cloud: ตรวจว่า Maps key ล็อก referrer = โดเมนเว็บนี้ + localhost · ล็อก API = Maps JavaScript API · quota รายวัน ~300 map loads · budget alert มีแล้ว
- [ ] **Step 5:** เขียน `scripts/check-env.ts` + test: env ว่าง → exit 1 และรายชื่อที่ขาด · ครบ → exit 0 · ไม่มีค่า secret ใน output
- [ ] **Step 6:** Deploy preview แรก → เปิดได้ · `curl -I https://<bucket>.r2.cloudflarestorage.com/<anykey>` ไม่ผ่าน signature → 403
- [ ] **Step 7:** Commit `chore: wire supabase, vercel, r2 config`

---

## หมวด 2 BE (Opus · skills: code-review-and-quality, security-review)

### Task 3: Schema + RLS + pgTAP

**Files:**
- Create: `supabase/migrations/20261204000100_core.sql`, `supabase/migrations/20261204000200_rls.sql`, `supabase/migrations/20261204000300_review_fn.sql`, `supabase/seed.sql` (areas + link_groups แบบไม่มีรหัสจริง)
- Test: `supabase/tests/rls.test.sql`, `supabase/tests/review_fn.test.sql`

> **ค่าโปรเจกต์ cloud (เจ้าของสร้าง 5 ธ.ค.):** ปิด "Grant API access to new tables automatically" · เปิด "Enable RLS on new tables automatically" → migration ต้องเขียน `grant` ให้ `anon`/`authenticated`/`service_role` เองทุกตารางและทุก function ที่ API ใช้ (ไม่เขียน = API มองไม่เห็นตาราง) · ใน pgTAP ทดสอบด้วยว่า `anon` อ่านตารางข้อมูลลูกค้าไม่ได้

**Interfaces:**
- Produces ตาราง (ตาม spec §13 + การตัดสินของแผนนี้):
  - `areas(code text pk check in ('central','hub_phuket','hub_khonkaen'), name text, link_group text)`
  - `link_groups(code text pk check in ('central','hub'), access_code_hash text null, code_rotated_at timestamptz)` · `access_code_hash is null` = ลิงก์นี้ไม่ต้องใส่รหัส · **seed: ทั้ง `central` และ `hub` = null** (ไม่มีรหัสพื้นที่ (เจ้าของตัดสิน 5 ธ.ค.: "มีรหัสพนักงานของบริษัท ประจำคนอยู่แล้ว แค่เขากรอก ระบบจะรู้ว่า ใครคือใครง่ายดีด้วย")) · ช่องนี้เก็บไว้เป็นทางถอยเท่านั้น (spec §13 · ผู้ดูแลฐานข้อมูลตั้งด้วย SQL · ไม่มีปุ่ม/API ตั้งรหัส)
  - `branches(id uuid pk, area_code text fk, name text unique)`
  - `technicians` · ทีม `OM`/`PM`/`SUP` = ตำแหน่งแทนทีม (เจ้าของ 5 ธ.ค.: "ใส่ได้ ใช้ชื่อตำแหน่งแทนทีม หมุดที่ปักจะขึ้นทีมเป็น OM / PM / หัวหน้างาน")
  - `technicians(employee_code text pk check (employee_code ~ '^AG-\d{5}$'), team text not null check (team ~ '^([A-OZ]|OM|PM|SUP)$'), nickname text not null, active boolean not null default true, imported_at timestamptz, source text not null default 'import' check (source in ('import','manual')), updated_by uuid, updated_at timestamptz)` (source/updated_* เพิ่ม 5 ธ.ค. · แท็บรายชื่อช่าง spec §11) — **ลิงก์ส่วนกลางเท่านั้น** (เจ้าของ 5 ธ.ค. "ส่วนกลางทุกอย่างเหมือน HUB ต่างกันแค่หน้าแรก · ให้ใส่รหัสพนักงาน ระบบจะรู้ว่าอยู่ทีมไหน") · นำเข้าโดย Task 14 จากข้อมูลทีม 2027 · RLS เปิด ไม่มี policy ให้ anon/authenticated (อ่าน/เขียนผ่าน service role ฝั่ง server เท่านั้น) · ไม่มีเบอร์โทร/ชื่อจริงเต็ม
  - `reference_contracts(contract_no text pk, pc_no text, area_code, branch_id fk, customer_name text, service_address text, tier text check in ('S','M','L','XL','XXL'), term_months smallint, sale_type text, start_date date, end_date date, status text check in ('active','ended','cancelled'), renewed_to_contract_no text, ref_lat float8, ref_lng float8, ref_precision text, source text check in ('registry','excel'), imported_at timestamptz)` — **ไม่มีคอลัมน์ราคา/โทร**
  - `pins(...)` ฟิลด์ตาม spec §13 (ตัด `card_expired_stamp` แล้ว) · `employee_code`/`team_code`/`tech_name` **nullable** + check: area ของ central → ต้องมีทั้ง 3 **หรือ** (`name_login = true` และ `typed_name`/`typed_team` not null · 3 ช่องเป็น null ได้จนผู้ตรวจจับคู่ · 5 ธ.ค. spec §5.1) · area ของ hub → ต้องเป็น null ทั้ง 3 และ `name_login = false` (ทีมของหมุด HUB = `area_code` · เจ้าของ 5 ธ.ค.) · หมุดส่วนกลาง: `team_code`/`tech_name` = ค่าจาก `technicians` ณ ตอนส่ง (server เติม · เก็บค่าตอนนั้นไว้ ถึงย้ายทีมทีหลังหมุดเก่าก็ไม่เปลี่ยน) · `employee_code` ไม่ทำ fk (พนักงานถูกลบออกจากตารางได้ หมุดเก่ายังอยู่) + `flags text[] not null default '{}'` + `card_photo_key`/`house_photo_key` nullable
  - `pin_reviews(id, pin_id fk, action text check in ('approve','edit','reject','match_tech','auto_approve','reopen'), old_data jsonb, new_data jsonb, by uuid, at timestamptz)`
  - (5 ธ.ค. · spec §5.1) `pins` เพิ่ม `name_login boolean not null default false`, `typed_name text check (char_length(typed_name) between 2 and 60)`, `typed_team text check (typed_team ~ '^([A-OZ]|OM|PM|SUP)$')`, `tech_verified_by uuid`, `tech_verified_at timestamptz` · SQL `match_pin_tech(p_pin uuid, p_employee_code text default null, p_typed_name text default null, p_typed_team text default null) returns pins` — ตรวจ `is_reviewer_for` · มีรหัส → เติม `employee_code`/`team_code`/`tech_name` จาก `technicians` (ไม่พบ → error) · ไม่มีรหัส = ยืนยันชื่อ (แก้ `typed_*` ได้) · ตั้ง `tech_verified_*` · ลบธง `name_login` ออกจาก `flags` (คอลัมน์ `name_login` คง true ไว้เป็นประวัติ) · เขียน `pin_reviews` action `match_tech`
  - `technician_audit(id, employee_code text, action text check in ('add','edit','deactivate','reactivate','unlock'), old_data jsonb, new_data jsonb, by uuid, at timestamptz default now())` · RLS: anon/authenticated อ่าน/เขียนไม่ได้ (เขียนผ่าน API ฝั่ง server เท่านั้น)
  - `reviewers(user_id uuid pk fk auth.users, display_name, role text check in ('reviewer','owner'), areas text[], branches uuid[])`
  - `rate_limits(key text, window_start timestamptz, count int, pk(key, window_start))`
  - `lookup_stats(day date, link_group text, kind text check in ('contract','employee'), ip_hash text, sid text, total int default 0, found int default 0, not_found int default 0, pk(day, link_group, kind, ip_hash, sid))` — นับรายวัน: `contract` = ค้นเลขสัญญา · `employee` = ลองรหัสพนักงาน (`sid` = รหัสเครื่องจาก cookie `pin_device` เพราะยังไม่มี session) · ไม่มีคอลัมน์เลขสัญญา/ชื่อ/รหัสพนักงาน · RLS: anon/authenticated อ่านไม่ได้ (เขียนผ่าน service role · ดูผ่าน SQL ของผู้ดูแล) · ลบแถวเก่ากว่า 90 วัน (job เดียวกับล้าง `rate_limits`)
  - SQL `is_reviewer_for(p_branch uuid) returns boolean` (SECURITY DEFINER, `search_path` ตายตัว)
  - (รอบ 9 · spec §11.1) `auto_approve_rules(id int pk default 1 check (id = 1), enabled boolean not null default true, max_accuracy_m numeric not null default 30, max_ref_distance_exact_m numeric not null default 300, max_ref_distance_approx_m numeric not null default 3000, require_ref_coord boolean not null default true, max_house_photo_distance_m numeric not null default 100, max_clock_skew_s int not null default 600, allow_text_edits boolean not null default true, require_house_photo boolean not null default true, auto_photo_retention_months int null check (auto_photo_retention_months > 0), updated_by uuid, updated_at timestamptz)` + seed 1 แถว · RLS: reviewer select ได้ · ไม่มี policy insert/update/delete (แก้ด้วย SQL) · `pins.auto_approved boolean not null default false`
  - SQL `review_pin(p_pin uuid, p_action text, p_patch jsonb, p_note text) returns pins` (รอบ 9 เพิ่ม action `reopen`: approved → pending · `auto_approved = false` · `reviewed_by/at = null` · `photos_purge_after = null` · ลง `pin_reviews`) — ตรวจสิทธิ์ด้วย `is_reviewer_for` · เขียน `pin_reviews` · approve แล้วหมุด `approved` เดิมของ contract_no เดียวกัน → `superseded` · reject ต้องมี note
  - unique partial index: `pins(contract_no) where status = 'approved'`

- [ ] **Step 1: เขียน pgTAP ที่ต้องล้มก่อน** (`rls.test.sql`):
  - `anon` select จาก `pins`, `reference_contracts`, `branches`, `link_groups`, `reviewers`, `technicians` = 0 แถว / permission denied · `authenticated` (แม้เป็น reviewer) select `technicians` = 0 แถว
  - insert `pins` area central ที่ไม่มี `employee_code` → check ล้ม · area hub ที่มี `employee_code` → check ล้ม · central `name_login=true` + `typed_name`/`typed_team` ไม่มี `employee_code` → ผ่าน · `name_login=true` แต่ไม่มี `typed_name` → ล้ม · hub `name_login=true` → ล้ม · `match_pin_tech` โดยคนที่ไม่ใช่ reviewer → error · จับคู่รหัสที่มี → 3 ช่องเติม + `pin_reviews` 1 แถว `match_tech` + `typed_name` เดิมไม่เปลี่ยน
  - `anon` insert `pins` → error
  - reviewer ขอบเขต branch A อ่าน pin ของ branch B ไม่ได้ (0 แถว) · ขอบเขตว่าง (`branches = '{}'`) + area ตรง = อ่านได้ทั้งพื้นที่
  - `columns_are('public','reference_contracts', ...)` = รายชื่อข้างบนตรงตัว (กันคอลัมน์ราคาเล็ดลอด)
  - authenticated ที่ไม่อยู่ใน `reviewers` อ่านอะไรไม่ได้
- [ ] **Step 2:** `review_fn.test.sql`: approve P1 (CT26-0000001) → approved · approve P2 เลขเดียวกัน → P2 approved, P1 superseded · reject ไม่มี note → error · approve P3 pending ไม่ทำให้ P2 เปลี่ยนก่อนถูก approve · ทุก action มีแถวใน `pin_reviews`
- [ ] **Step 3:** Run `supabase test db` (ขอคิว HQ) → FAIL
- [ ] **Step 4:** เขียน migration 3 ไฟล์ · RLS เปิดทุกตาราง · revoke ทุกสิทธิ์จาก anon · authenticated: select `pins`/`reference_contracts`/`branches`/`pin_reviews` ผ่าน `is_reviewer_for(branch_id)` · ไม่มี update/insert ตรง (ผ่าน `review_pin` เท่านั้น)
- [ ] **Step 5:** `supabase db reset && supabase test db` → PASS
- [ ] **Step 6:** Commit `feat: pin schema with rls and review function`

### Task 4: Domain pure functions + API schema (ทำก่อน — FE ใช้สร้าง API จำลอง)

**Files:**
- Create: `lib/domain/types.ts`, `lib/domain/api.ts`, `lib/domain/contractNo.ts`, `lib/domain/geo.ts`, `lib/domain/flags.ts`, `lib/domain/export.ts`
- Test: `lib/domain/*.test.ts`

**Interfaces:**
- Produces:
  - `normalizeContractNo(raw: string): { value: string; valid: boolean }` — trim · ตัวใหญ่ · เลขไทย→อารบิก · `O`/`o` ในส่วนตัวเลข → `0` · ขีดทุกแบบ (`–`,`—`,`−`) → `-` · ลบช่องว่าง · `valid` = ตรง `^CT\d{2}-\d{7}$`
  - `normalizePcNo(raw: string): { value: string; valid: boolean }` — `^PC-\d{7}$`
  - `distanceMeters(a: LatLng, b: LatLng): number` (haversine, R = 6371008.8)
  - `gpsQuality(accuracyM: number | null): 'good' | 'fair' | 'weak' | 'none'` — ≤20 good · ≤50 fair · >50 weak · null none
  - `computeFlags(input: FlagInput): PinFlag[]`
  - (รอบ 9 · spec §11.1) `autoApproveDecision(p: { flags: PinFlag[]; accuracyM: number | null; refDistanceM: number | null; refPrecision: string | null; houseToPinM: number | null; clockSkewS: number; hasHousePhoto: boolean; aiContractLowConf: boolean; aiReadContract: boolean; nameLogin: boolean }, rules: AutoApproveRules): { approve: boolean; reasons: string[] }` — pure · `rules` มาจากตาราง (ห้ามค่าคงที่ในโค้ด) · `enabled=false` → ไม่ผ่าน · ธงที่กัน: ทุก `PinFlag` **ยกเว้น** `ai_edited` (เมื่อ `allow_text_edits=true`) และ `gps_weak` / `far_from_reference` / `clock_skew` / `house_skipped` (4 ข้อนี้เทียบค่าจริงกับตารางแทน ไม่ใช้เกณฑ์คงที่ของ `computeFlags`) · `accuracyM` null หรือ > `max_accuracy_m` → ไม่ผ่าน · (เจ้าของเลือกแบบ 1 · 5 ธ.ค.) `refDistanceM` null (ไม่มีพิกัดเดิม) + `require_ref_coord` → ไม่ผ่าน "ไม่มีพิกัดเดิม" · `refPrecision` = `exact` และ `refDistanceM` > `max_ref_distance_exact_m` → ไม่ผ่าน "ห่างพิกัดเดิม 450 ม. เกิน 300 ม." · precision อื่น/null และ > `max_ref_distance_approx_m` → ไม่ผ่าน · มีรูปหน้าบ้าน และ `houseToPinM` null → ไม่ผ่าน "รูปหน้าบ้านไม่มีพิกัด" · `houseToPinM` > `max_house_photo_distance_m` → ไม่ผ่าน "รูปหน้าบ้านถ่ายห่างหมุด 180 ม." · `|clockSkewS|` > `max_clock_skew_s` → ไม่ผ่าน · `require_house_photo` และไม่มีรูปหน้าบ้าน → ไม่ผ่าน · `aiReadContract` = `ai_raw.contract_no` มีค่า · `aiContractLowConf` หรือไม่ใช่ AI อ่านเลข → ไม่ผ่าน · `nameLogin` → ไม่ผ่าน · `reasons` = รายการเหตุที่ไม่ผ่าน (แสดงในหน้าตรวจ)
  - `type PinFlag = 'not_in_reference' | 'ai_mismatch' | 'ai_edited' | 'gps_weak' | 'gps_none' | 'dragged' | 'far_from_reference' | 'clock_skew' | 'duplicate_contract' | 'house_skipped' | 'ref_ended' | 'renewed' | 'photo_missing' | 'invalid_contract_no' | 'tier_mismatch' | 'branch_mismatch'` · `branch_mismatch` = พบในทะเบียนแต่ `branch_id` ของงาน ≠ `reference_contracts.branch_id` (ช่างแก้สาขาเอง · 5 ธ.ค.) · ป้ายไทย "สาขาไม่ตรงทะเบียน" · `ai_edited` = `fields_edited` มี `customer_name` หรือ `service_address` (v2 5 ธ.ค. · ช่างแก้ชื่อ/ที่อยู่ที่ AI อ่าน) · ป้ายไทย "ช่างแก้ข้อมูลจาก AI" (เลขสัญญาที่แก้ใช้ `ai_mismatch` เดิม)
  - `tiersEquivalent(card: string | null, ref: string | null): boolean` — XXL เทียบเท่า XL (การ์ดพิมพ์ได้แค่ S/M/L/XL)
  - `normalizeEmployeeCode(raw: string): { value: string; valid: boolean }` — trim · ตัวใหญ่ · เลขไทย→อารบิก · ขีดทุกแบบ → `-` · ไม่มีขีด (`AG12345`) → เติมขีด · พิมพ์แค่ 5 หลัก → เติม `AG-` · `valid` = ตรง `^AG-\d{5}$` (รูปแบบรหัสตามข้อมูลทีม 2027 · ถ้าหมวด 4 พบว่าหลักไม่ใช่ 5 ให้แจ้ง HQ ก่อนแก้)
  - `normalizeTeam(raw: string): string | null` — ค่าทีมจากไฟล์รายชื่อ → รหัส: trim + ตัวใหญ่ · ตัวเดียว `A`–`O`/`Z` → ตัวนั้น · `OM` → `OM` · ขึ้นต้น `PM` (เช่น `Pm.xxx`) → `PM` · ขึ้นต้น `SUP` (เช่น `Sup.xxx`) → `SUP` · อื่น → null (ตัวนำเข้าหยุด) · **ส่วนหลังจุด (ชื่อคน) ทิ้ง ไม่เก็บในรหัสทีม**
  - `teamLabel(p: { areaCode: string; teamCode: string | null }): string` — central → `'ทีม ' + teamCode` ยกเว้น `SUP` → `'ทีม หัวหน้างาน'` (`OM`/`PM` แสดงตามรหัส) · hub_khonkaen → `'HUB.ขอนแก่น'` · hub_phuket → `'HUB.ภูเก็ต'` (HUB ละทีมเดียว · ทีมได้จากสาขาของงาน · เจ้าของ 5 ธ.ค.)
  - `toExportRows(pins: ApprovedPin[]): ExportRow[]` และ `toCsv(rows: ExportRow[]): string` — คอลัมน์ `contract_no,lat,lng,accuracy_m,precision,source,tech_name,team_code,pinned_at` (หมุด HUB: `tech_name` ว่าง · `team_code` = `HUB.ขอนแก่น`/`HUB.ภูเก็ต` จาก `teamLabel()`) · `precision='exact'` · `source='field_pin'` · BOM UTF-8 นำหน้า (Excel อ่านไทยได้)
  - `api.ts`: zod schema + type ของทุก request/response ใน Task 5–8 (`SessionReq`, `LookupRes`, `PresignReq/Res`, `CardReadRes`, `PinSubmit`, `PinSubmitRes`, `ExportQuery`) — **นี่คือสัญญาระหว่าง FE กับ BE**
  - `PinSubmit` ฟิลด์: `client_uuid` (uuid) · `branch_id` (**สาขาของงานนี้** ช่างเลือกต่องานในหน้า "งานนี้" · ไม่ได้มาจาก session/โปรไฟล์ · 5 ธ.ค.) · **ไม่มี `team_code`/`tech_name`/`employee_code` ใน payload** — server เติมเองจาก session (central: `technicians` ของ `employeeCode` ใน cookie · hub: null ทั้งหมด) (เจ้าของ 5 ธ.ค. "ส่วนกลางทุกอย่างเหมือน HUB ต่างกันแค่หน้าแรก · ให้ใส่รหัสพนักงาน ระบบจะรู้ว่าอยู่ทีมไหน") · payload ที่มี key เหล่านี้ → 400 (zod `.strict()`) · `contract_no` · `pc_no?` · `ai_raw?` · `ai_fields_low_conf: string[]` · `fields_edited: string[]` · `customer_name?` · `service_address?` (v2 · ค่าที่ช่างยืนยัน ค่า AI อยู่ใน `ai_raw`) · `tier?` · `area_sqm?` · `building_type?` · `sale_type?` · `term?` · `start_date?` · `end_date?` · `lat`/`lng` (nullable คู่กัน) · `accuracy_m?` · `gps_wait_s` · `dragged` · `drag_distance_m?` · `house_lat?`/`house_lng?` · `card_photo_key` · `house_photo_key?` · `house_skip_reason?` (ต้องมีถ้าไม่มี house_photo_key) · `card_photo_at` · `house_photo_at?` · `pinned_at` · `client_sent_at` (ใส่ตอนส่งจริงใน sender) · `replaces_pin_id?`

- [ ] **Step 1: เขียน test ที่ต้องล้ม**
  - `normalizeContractNo(' ct26-0001234 ')` → `{value:'CT26-0001234', valid:true}`
  - `normalizeContractNo('CT26–OO01234')` → `{value:'CT26-0001234', valid:true}`
  - `normalizeContractNo('CT๒๖-๐๐๐๑๒๓๔')` → `valid:true`, value `CT26-0001234`
  - `normalizeContractNo('CT25-0001234-1')` → `valid:false` (value คงไว้ ไม่ตัดทิ้ง)
  - `normalizeContractNo('CT25-00012345')` → `valid:false`
  - `distanceMeters({lat:13.7563,lng:100.5018},{lat:13.7563,lng:100.5018})` → `0` · กรุงเทพ→นครปฐม (13.8199,100.0621) ≈ 47,9xx ม. (`toBeCloseTo` ±500)
  - `gpsQuality(20)='good'`, `gpsQuality(20.1)='fair'`, `gpsQuality(50.1)='weak'`, `gpsQuality(null)='none'`
  - `computeFlags`: ไม่พบในรายการ → `not_in_reference` · AI CT ≠ CT ที่ส่ง → `ai_mismatch` · `fields_edited:['customer_name']` → `ai_edited` · `fields_edited:[]` → ไม่มี · accuracy 80 → `gps_weak` · ห่างพิกัดอ้างอิง 3,001 ม. → `far_from_reference` · 2,999 ม. → ไม่มี · `|received_at − client_sent_at| = 601 s` → `clock_skew` · 600 → ไม่มี · `pinned_at` เมื่อวาน (ค้างออฟไลน์) แต่ `client_sent_at` ตรงเวลา server → **ไม่มี** `clock_skew` · ref status ended → `ref_ended` · ref มี `renewed_to_contract_no` → `renewed` · ไม่มีรูปหน้าบ้าน → `house_skipped` · card tier `XL` ref `XXL` → ไม่มี `tier_mismatch` · card `M` ref `L` → `tier_mismatch`
  - (รอบ 9) `autoApproveDecision`: flags [] + acc 30 + rules ค่าเริ่มต้น → approve · acc 30.1 → ไม่ · flags ['ai_edited'] + ค่าเริ่มต้น (`allow_text_edits=true` · เจ้าของ 5 ธ.ค.) → approve · ['ai_edited'] + `allow_text_edits=false` → ไม่ · ['ai_mismatch'] → ไม่ · ['tier_mismatch'] → ไม่ · nameLogin → ไม่ · `enabled=false` → ไม่ · `max_accuracy_m` 50 + acc 40 → approve (อ่านจาก rules จริง) · (แบบ 1) exact + ระยะ 300 → approve · exact + 301 → ไม่ (เหตุผลมีตัวเลข) · approx + 2999 → approve · approx + 3001 → ไม่ · `max_ref_distance_approx_m` 5000 + approx 4000 (มีธง far_from_reference) → approve · ไม่มีพิกัดเดิม → ไม่ · ไม่มีพิกัดเดิม + `require_ref_coord=false` → approve · houseToPinM 100 → approve · 101 → ไม่ · มีรูปบ้านแต่ houseToPinM null → ไม่ · `max_house_photo_distance_m` 200 + 180 → approve · `max_clock_skew_s` 900 + skew 700 → approve · `require_house_photo=false` + ไม่มีรูปหน้าบ้าน (ธง house_skipped) → approve · ค่าเริ่มต้น + ไม่มีรูปหน้าบ้าน → ไม่
  - `toCsv` แถวชื่อไทย → เริ่มด้วย `﻿` และ header ตรงตามลำดับ
  - `PinSubmit.parse` ไม่มีทั้ง `house_photo_key` และ `house_skip_reason` → throw · payload มี `team_code` → throw (strict) · `normalizeEmployeeCode(' ag12345 ')` → `{value:'AG-12345', valid:true}` · `'12345'` → `AG-12345` valid · `'AG-๑๒๓๔๕'` → `AG-12345` valid · `'AG-1234'` → valid:false · `teamLabel({areaCode:'hub_khonkaen', teamCode:null})` = `'HUB.ขอนแก่น'` · central ได้ `'ทีม C'` · `teamLabel({areaCode:'central', teamCode:'SUP'})` = `'ทีม หัวหน้างาน'` · `normalizeTeam(' Pm.xxx ')` = `'PM'` · `normalizeTeam('Sup.xxx')` = `'SUP'` · `normalizeTeam('om')` = `'OM'` · `normalizeTeam('P')` = null · `lat` มีแต่ `lng` null → throw
- [ ] **Step 2:** Run `npx vitest run lib/domain` → FAIL
- [ ] **Step 3:** implement ตาม signature ข้างบน
- [ ] **Step 4:** Run `npx vitest run lib/domain` → PASS · `npm run typecheck` → PASS
- [ ] **Step 5:** Commit `feat: pin domain rules and api schema` · **แจ้ง HQ ทันที** ว่า `lib/domain/api.ts` พร้อม (FE เริ่ม Task 10–11 ได้)

### Task 5: Session รหัสพนักงาน + rate limit

**Files:**
- Create: `lib/server/env.ts`, `lib/server/supabaseAdmin.ts`, `lib/server/session.ts`, `lib/server/rateLimit.ts`, `lib/server/technicians.ts`, `app/api/session/route.ts`, `app/api/session/identify/route.ts`
- Test: `lib/server/session.test.ts`, `lib/server/rateLimit.test.ts`, `app/api/session/route.test.ts`, `app/api/session/identify/route.test.ts`

**Interfaces:**
- Consumes: `link_groups`, `rate_limits`, `technicians` (Task 3) · `SessionReq`, `normalizeEmployeeCode` (Task 4)
- Produces:
  - `hashAccessCode(code: string): Promise<string>` / `verifyAccessCode(code: string, hash: string): Promise<boolean>` — `node:crypto` scrypt + salt สุ่ม · เทียบด้วย `timingSafeEqual` · **ตอนปล่อยไม่มีลิงก์ไหนมีรหัส** (seed null ทั้งคู่) · โค้ดนี้มีไว้ให้ทางถอยใช้ได้ทันทีถ้าผู้ดูแลตั้ง hash ด้วย SQL (+ ตั้ง `code_rotated_at = now()`) · ทำให้เล็กที่สุด ไม่มี UI
  - `deviceId(req, res): string` — อ่าน/ตั้ง cookie `pin_device` (uuid สุ่ม · HttpOnly · 1 ปี) ใช้นับการลองรหัสพนักงานต่อเครื่องก่อนมี session
  - session ผูกกับกลุ่มลิงก์ + **(central) รหัสพนักงาน** · **ไม่ผูกสาขา** · ทีม/ชื่อไม่เก็บใน cookie (อ่านจาก `technicians` ทุกครั้งที่ต้องใช้ · ย้ายทีมแล้วหมุดถัดไปได้ทีมใหม่) (เจ้าของ 5 ธ.ค. "ส่วนกลางทุกอย่างเหมือน HUB ต่างกันแค่หน้าแรก · ให้ใส่รหัสพนักงาน ระบบจะรู้ว่าอยู่ทีมไหน") · ลิงก์ hub: FE เรียก `POST /api/session {group:'hub'}` เองตอนเปิดหน้าครั้งแรก ไม่มีหน้าให้กรอกอะไร (สาขาเลือกต่องาน · ส่งมากับ `PinSubmit.branch_id` · 5 ธ.ค.)
  - `signSession(s: TechSession): string` / `readSession(cookie: string | undefined): TechSession | null` — HMAC-SHA256 ด้วย `SESSION_SECRET` · `TechSession = { group: 'central'|'hub'; sid: string; rotatedAt: string; employeeCode: string | null; exp: number }` (central ต้องมี `employeeCode` · hub = null) · `rotatedAt` ใช้เฉพาะเมื่อลิงก์มีรหัส (ทางถอย) · อายุ **90 วัน**
  - `requireTechSession(req: Request): Promise<TechSession>` — cookie ไม่มี/ปลอม/หมดอายุ → `HttpError(401, 'no_session')` · (เฉพาะลิงก์ที่มีรหัส = ทางถอย) `rotatedAt` ไม่ตรง `link_groups.code_rotated_at` → `HttpError(401, 'code_changed')` · central: `employeeCode` ไม่อยู่ใน `technicians` หรือ `active=false` → `HttpError(401, 'employee_inactive')` (FE พาไปหน้าแรกพร้อมข้อความ "ติดต่อหัวหน้างาน" · งานในคิวไม่ลบ)
  - `findTechnician(code: string): Promise<{ team: string; nickname: string } | null>` ใน `lib/server/technicians.ts` — คืน null ทั้งกรณีไม่พบและ `active=false` (ไม่บอกว่าเป็นกรณีไหน กันไล่ดูว่ารหัสไหนมีจริง)
  - `checkRate(key: string, limit: number, windowSec: number): Promise<void>` — นับในตาราง `rate_limits` · เกิน → `HttpError(429)`
  - `recordLookup(p: { group; kind: 'contract'|'employee'; sid: string; ip: string; found: boolean }): Promise<void>` — upsert +1 ใน `lookup_stats` (`ip_hash` = HMAC-SHA256(ip, `SESSION_SECRET`)) · **ห้ามรับ/เก็บเลขสัญญาหรือชื่อ** · เขียนไม่สำเร็จต้องไม่ทำให้ lookup ล้ม (log error แล้วไปต่อ) · เหตุผล: เจ้าของรับความเสี่ยง 5 ธ.ค. ว่าลิงก์ HUB ไม่มีรหัสแต่ lookup ส่งชื่อลูกค้า และลิงก์ส่วนกลางใช้รหัสพนักงานอย่างเดียว → ต้องตรวจการไล่ค้น/ไล่เดารหัสได้ (spec §13) · `identify` เรียกทุกครั้ง (kind `employee` · sid = `deviceId`)
  - ค่าคงที่ (**เปลี่ยน 5 ธ.ค. · spec §5.1** · เดิม ~~ผิด 5 ครั้ง พัก 15 นาที~~): นับเฉพาะครั้งที่ไม่พบ (พบแล้วล้างตัวนับของเครื่อง) · **ผิดครั้งที่ 4 ต่อเครื่อง (24 ชม.) → `identify` ตอบ 404 `{error:'employee_unknown', name_mode:true}`** (FE เปลี่ยนเป็นโหมดชื่อ · ไม่พัก) · ตัวนับค้างที่ ≥4 → ผิดอีกครั้งตอบ `name_mode:true` ทันที · **ผิด 8 ครั้ง/ชม./เครื่อง หรือ 20 ครั้ง/ชม./IP → 429 `{error:'code_blocked', name_mode:true}` 1 ชม.** (แม้รหัสถูก · โหมดชื่อยังใช้ได้) · เปิด session โหมดชื่อ **5/วัน/เครื่อง · 20/วัน/IP** → 429 `name_limit` · (ทางถอย) ใส่รหัสพื้นที่ผิด 5 ครั้ง / 15 นาที / IP · ค้นเลขสัญญา **60 ครั้ง / ชม. / sid** · อ่านการ์ด **120 / วัน / sid** · ส่งหมุด **200 / วัน / sid** · presign **400 / วัน / sid**
  - **ลิงก์ที่ไม่มีรหัส (ตอนนี้ทั้ง `central` และ `hub` · `access_code_hash is null` · เจ้าของตัดสิน 5 ธ.ค.)** ใช้ด่านแทนรหัส: เปิด session ใหม่ **10 ครั้ง / วัน / IP** · ทุกตัวนับข้างบนนับซ้ำอีกชุดต่อ IP (key `ip:<ip>:…`) ด้วยเพดาน ×3 ของค่าต่อ sid (หลายเครื่องในสาขาเดียวอาจใช้ IP เดียวกัน) · เกินอันใดอันหนึ่ง → 429 · `requireTechSession` ไม่เช็ก `code_rotated_at` ของลิงก์ที่ไม่มีรหัส · central ยังมีด่านรหัสพนักงาน (`identify` + เช็ก `active` ทุก request)
  - `POST /api/session/identify` body `{employeeCode}` (central เท่านั้น · ไม่ต้องมี cookie) → 200 `{ employee_code, team, nickname }` · ไม่พบ/พ้นสภาพ → 404 `{error:'employee_unknown'}` เหมือนกันทั้งคู่ · รูปแบบผิด → 400 · ไม่ตั้ง cookie (แค่ให้ช่างยืนยัน "ใช่คุณไหม")
  - **`POST /api/session/name`** body `{name, team}` (central เท่านั้น · 5 ธ.ค. spec §5.1) → ต้องมีตัวนับผิดของเครื่อง ≥ 4 ไม่งั้น 403 `name_mode_locked` (กันข้ามด่านรหัส) · `name` trim 2–60 ตัวอักษร · `team` ตรง `^([A-OZ]|OM|PM|SUP)$` → 200 + cookie `pin_session` แบบเดียวกัน แต่ `TechSession` มี `mode:'name'`, `typedName`, `typedTeam` (ไม่มี `employeeCode`) · ใส่รหัสถูกภายหลัง → `POST /api/session` ปกติแทนที่ cookie เดิม
  - `POST /api/session` body `{group, code?, employeeCode?}` (central: ต้องมี `employeeCode` ที่ `findTechnician` เจอ ไม่งั้น 404 `employee_unknown` · ไม่ต้องส่ง `code` (ไม่มีรหัสพื้นที่ · spec §14 ข้อ 9 ตอบแล้ว 5 ธ.ค. · `code` จำเป็นเฉพาะถ้าเปิดทางถอย) · hub: ห้ามส่ง `employeeCode` → 400 · ลิงก์ไม่มีรหัส: ไม่ต้องส่ง `code`) → 200 + `Set-Cookie: pin_session=…; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=7776000`

- [ ] **Step 1: test ที่ต้องล้ม:** `central` + `employeeCode` ที่ active ไม่ส่ง `code` → 200 cookie อ่านกลับได้ group + employeeCode ตรง · cookie ที่แก้ 1 ตัวอักษร → `readSession` = null · `exp` ผ่านไปแล้ว → null · `hub` ไม่ส่ง `code` → 200 · `hub` เปิด session ครั้งที่ 11 ใน 1 วันจาก IP เดียว → 429 · (ทางถอย) ตั้ง hash ของ central ใน test → ไม่ส่ง `code` → 401 · รหัสถูก → 200 · ผิดครั้งที่ 6 ใน 15 นาที → 429 · เปลี่ยน `code_rotated_at` → `requireTechSession` 401 `code_changed` · ค้นเลขสัญญาจาก `hub` หลาย sid แต่ IP เดียวเกินเพดานต่อ IP → 429 · `recordLookup` 3 ครั้ง (พบ 1 ไม่พบ 2) → แถวเดียว total 3 / found 1 / not_found 2 · แถวไม่มีเลขสัญญา และ `ip_hash` ≠ IP ตรง · `identify` รหัสที่มี → 200 ทีม/ชื่อ ตรง · รหัสที่ `active=false` และรหัสที่ไม่มี → 404 body เหมือนกันทุกตัวอักษร · `identify` รหัสผิดครั้งที่ 6 จากเครื่องเดียวใน 15 นาที → 429 และรหัสถูกก็ 429 จนครบ 15 นาที · 5 เครื่องคนละ `pin_device` แต่ IP เดียว ผิดรวมครั้งที่ 16 → 429 · `identify` ทุกครั้งเพิ่มแถว `lookup_stats` kind `employee` (ไม่มีรหัสพนักงานในแถว) · `POST /api/session` central ไม่ส่ง `employeeCode` → 400 · cookie central แล้วตั้ง `active=false` → `requireTechSession` 401 `employee_inactive` · hub ส่ง `employeeCode` → 400 · (5 ธ.ค.) ผิดครั้งที่ 3 → 404 ไม่มี `name_mode` · ผิดครั้งที่ 4 → 404 `name_mode:true` · ผิดครั้งที่ 9 ใน 1 ชม. จากเครื่องเดียว → 429 `code_blocked` และรหัสถูกก็ 429 · 6 เครื่อง IP เดียว ผิดรวมครั้งที่ 21 → 429 · `POST /api/session/name` ก่อนผิดครบ 4 → 403 · หลังผิดครบ 4 → 200 cookie `mode:'name'` · ชื่อ 1 ตัวอักษร → 400 · ทีม `X1` → 400 · เปิดโหมดชื่อครั้งที่ 6 ใน 1 วันจากเครื่องเดียว → 429
- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** implement · `supabaseAdmin()` ใช้ service role เฉพาะฝั่ง server (`import 'server-only'`)
- [ ] **Step 4:** Run → PASS
- [ ] **Step 5:** Commit `feat: employee code session with rate limits`

### Task 6: API ฝั่งช่าง (ค้นเลข · ความคืบหน้า · presign · ส่งหมุด)

**Files:**
- Create: `lib/server/r2.ts`, `app/api/contracts/lookup/route.ts`, `app/api/uploads/presign/route.ts`, `app/api/pins/route.ts` (~~`app/api/progress/route.ts`~~ ตัด 5 ธ.ค. v3 — ช่างไม่มีหน้าความคืบหน้าแล้ว ยอดอยู่ในคำตอบ `POST /api/pins`)
- Test: `app/api/**/route.test.ts` (Supabase local + R2 จำลองด้วย mock `S3Client`)

**Interfaces:**
- Consumes: `requireTechSession`, `checkRate` (Task 5) · `normalizeContractNo`, `computeFlags`, schema ใน `api.ts` (Task 4)
- Produces:
  - `GET /api/contracts/lookup?no=` → `LookupRes = { found: false } | { found: true; contract_no; branch_id; branch_name; customer_name; service_address; status; renewed_to_contract_no; pinned_at: string | null }` — ค้นเฉพาะสาขาในกลุ่มลิงก์ของ session · เลขไม่ valid → 400 ไม่ค้น · **session `mode:'name'` (5 ธ.ค. spec §5.1) → `{ found; contract_no; branch_id; branch_name; status; pinned_at }` เท่านั้น ไม่มี `customer_name`/`service_address`/`renewed_to_contract_no`**
  - ~~`GET /api/progress`~~ **ตัด 5 ธ.ค. (v3)** · เดิม: `{ link: { pinned; total }; branches: { branch_id; name; pinned; total }[] }` ทุกสาขาในกลุ่มลิงก์ของ session (ไม่รับ `branch_id` เพราะสาขาเลือกต่องาน · 5 ธ.ค.) · total = reference `status='active'` · pinned = contract_no ที่มีหมุด `pending|approved` (นับไม่ซ้ำ) · FE เลือกเองว่าจะโชว์สาขาไหน
  - `POST /api/uploads/presign` `{client_uuid, kind:'card'|'house'}` → `{ key, url }` · key = `pins/{area_code}/{yyyy-mm}/{client_uuid}-{kind}.jpg` · `ContentType: image/jpeg` · อายุ URL 15 นาที · `ContentLength` ≤ 1,000,000 bytes
  - `presignPut(key: string, maxBytes: number): Promise<string>` · `presignGet(key: string, ttlSec = 300): Promise<string>` · `objectExists(key: string): Promise<boolean>` ใน `lib/server/r2.ts`
  - `POST /api/pins` (`PinSubmit`) → `{ id, status: 'pending', flags, duplicate: boolean, team_count: number, branch_count: number }` — **ยอดสะสมสำหรับ popup (v3 5 ธ.ค.):** `team_count` = จำนวน `contract_no` ไม่ซ้ำของหมุดที่ `status <> 'rejected'` ทีมเดียวกัน (central = `team_code` · hub = `area_code` ของสาขางาน) · `branch_count` = แบบเดียวกันแต่ `branch_id` เดียวกัน **รวมทุกทีม** · นับสะสมตั้งแต่เริ่มโครงการ (เจ้าของยืนยัน 5 ธ.ค. · spec §14 ข้อ 14 · ไม่ใช่รายวัน) · **ส่งกลับแค่ตัวเลข 2 ค่า ไม่มีชื่อ/รายชื่อ** · `client_uuid` ซ้ำ → คืนยอดปัจจุบันด้วย · `client_uuid` ซ้ำ → คืนหมุดเดิม 200 ไม่สร้างใหม่ · `branch_id` นอกกลุ่มลิงก์ → 403 · คำนวณ `area_code` จาก branch · central: เติม `employee_code` จาก session + `team_code`/`tech_name` จาก `findTechnician` ณ ตอนนี้ (ไม่พบ/พ้นสภาพ → 401 `employee_inactive` · คิวในเครื่องคงไว้) · hub: 3 ช่องนี้ = null · **central `mode:'name'` (5 ธ.ค.): 3 ช่อง = null · `name_login=true` · `typed_name`/`typed_team` จาก session · ธง `name_login` · `team_count` ใช้ `coalesce(team_code, typed_team)`** · `received_at = now()` · **(รอบ 9 · spec §11.1) อ่าน `auto_approve_rules` แล้วเรียก `autoApproveDecision` หลังคำนวณธง (ส่ง `refDistanceM` = haversine หมุด↔`ref_lat/lng` · `refPrecision` = `reference_contracts.ref_precision` · `houseToPinM` = haversine `house_lat/lng`↔หมุด) → ผ่าน = insert `status='approved'`, `auto_approved=true`, `reviewed_at=received_at`, `photos_purge_after` = `received_at + auto_photo_retention_months` หรือ **null (ค่าเริ่มต้น = ไม่ลบ · เจ้าของ 5 ธ.ค.)** + `pin_reviews` action `auto_approve` (by null) ใน transaction เดียว · มีหมุด approved ของเลขเดียวกันอยู่แล้ว = ธง `duplicate_contract` จึงไม่ผ่าน (ไม่ชน unique index)** · response เพิ่ม `auto_approved: boolean` (ฝั่งช่างไม่แสดง) · `objectExists` ทั้ง 2 key ไม่มี → ธง `photo_missing` · มีหมุด pending/approved ของเลขเดียวกันอยู่แล้ว → ธง `duplicate_contract` · พบในทะเบียนแต่ `branch_id` ≠ สาขาในทะเบียน → ธง `branch_mismatch` (ไม่บล็อก)

- [ ] **Step 1: test ที่ต้องล้ม:**
  - lookup เลขของสาขา HUB จาก session `central` → `{found:false}`
  - lookup พบ → มี `branch_id` ตรงกับทะเบียน · ส่งหมุดที่ `branch_id` ต่างจากทะเบียน → flags มี `branch_mismatch` · ส่ง `branch_id` นอกกลุ่มลิงก์ → 403
  - lookup พบ → response **ไม่มี key ชื่อ** `value`, `value_total`, `price`, `phone` (ตรวจ `Object.keys`)
  - lookup ครั้งที่ 61 ใน 1 ชม. → 429
  - lookup ทุกครั้ง (ทั้งพบ/ไม่พบ) เรียก `recordLookup` kind `contract` (Task 5) · ถูก 429 ไม่นับ
  - ส่งหมุด `client_uuid` เดิม 2 ครั้ง → แถวใน `pins` = 1 · response ครั้งที่ 2 `id` เดิม
  - ส่งหมุดเลขเดียวกันคนละ `client_uuid` → 2 แถว ตัวที่ 2 มีธง `duplicate_contract`
  - `objectExists` คืน false → ธง `photo_missing` และ status 200
  - cookie ไม่มี → 401 ทุก route
  - (แบบ 1 · 5 ธ.ค.) ref exact ห่าง 450 ม. → `pending` · ref ไม่มีพิกัด → `pending` · รูปหน้าบ้านห่างหมุด 180 ม. → `pending`
  - (รอบ 9) หมุดที่ไม่มีธง + acc 12 → `status='approved'`, `auto_approved=true`, `pin_reviews` 1 แถว `auto_approve` · acc 45 (ไม่มีธง gps_weak) → `pending` · ธง `dragged` → `pending` · ตั้ง `enabled=false` ในตาราง → `pending` ทุกหมุด
  - (5 ธ.ค.) session `mode:'name'` lookup พบ → `Object.keys` ไม่มี `customer_name`, `service_address` · ส่งหมุด → `name_login=true`, `typed_name` ตรง session, `employee_code` null, flags มี `name_login`
  - presign `kind:'card'` → key ขึ้นต้น `pins/central/2026-12/`
  - ส่งหมุดจาก session central ของ `AG-00001` (ทีม C) → แถวมี `employee_code:'AG-00001'`, `team_code:'C'`, `tech_name` = ชื่อเล่นในตาราง · ย้าย `AG-00001` ไปทีม D แล้วส่งอีก → หมุดใหม่ D หมุดเก่ายัง C · หมุดจาก hub → 3 ช่องเป็น null
- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** Run → PASS
  - test เพิ่ม (v3): ส่งหมุด CT A (ทีม C) 2 ครั้งแบบปักซ้ำ → `team_count` บวกครั้งเดียว · หมุดที่ถูก reject ไม่นับ · หมุด pending นับ · `branch_count` นับรวมหมุดทีมอื่นในสาขาเดียวกัน · response ไม่มี key อื่นนอกจากที่กำหนด (zod strict)
- [ ] **Step 5:** Commit `feat: tech api for lookup, uploads and pins`

### Task 7: ตัวอ่านการ์ด (หลายผู้ให้บริการ + ส่งต่อเมื่อไม่ชัด)

**Files:**
- Create: `lib/server/readCard/schema.ts`, `index.ts`, `claude.ts`, `gemini.ts`, `visionOcr.ts`, `ocrParse.ts`, `app/api/card/read/route.ts`
- Test: `lib/server/readCard/*.test.ts` (provider จำลอง — **CI ไม่เรียก API จริง**)

**Interfaces:**
- Consumes: `normalizeContractNo`, `normalizePcNo` (Task 4) · `requireTechSession`, `checkRate` (Task 5) · lookup query (Task 6)
- Produces:
  - `CardFields` (zod ใน `schema.ts`) ช่องละ `{ value: string | null; confidence: number }` (0–1): `contract_no, pc_no, branch, customer_name, service_address, tier, area_sqm, building_type, sale_type, term, start_date, end_date` (spec §7 · ไม่มีช่องตรา)
  - `interface CardReader { id: string; read(jpeg: Uint8Array): Promise<CardReadRaw> }` · `CardReadRaw = { fields: CardFields; usage: { inputTokens?: number; outputTokens?: number; units?: number }; latencyMs: number }`
  - `readerFromId(id: string): CardReader` รองรับ id: `claude-haiku-5-5`, `claude-sonnet-5-5`, `gemini:<model>`, `vision-ocr`
  - `readCard(jpeg, opts: { primary: string; fallback?: string; lookup: (no: string) => Promise<boolean> }): Promise<CardReadResult>` — อ่านด้วย primary · **ส่งต่อ fallback เมื่อ** CT ไม่ valid หรือ `confidence < 0.8` หรือ `lookup` = false · `CardReadResult = { fields: CardFields; readerUsed: string[]; lowConfidence: string[] }` (ช่อง confidence < 0.8)
  - `POST /api/card/read` (multipart `image`) → `CardReadRes` · ใช้ `CARD_READER_PRIMARY` / `CARD_READER_FALLBACK` จาก env (ค่าตัดสินหลัง Task 15) · error ผู้ให้บริการ → 200 `{ fields: null, error: 'reader_unavailable' }` ให้ช่างพิมพ์เอง (ไม่ 500)
  - `claude.ts`: `@anthropic-ai/sdk` · `messages.create` · รูป base64 `image/jpeg` · `output_config: { format: json_schema ของ CardFields, effort: 'low' }` · ห้าม `tool_choice` any/tool (400 บนรุ่น 5.5) · ตรวจ `stop_reason === 'refusal'` → ถือว่าอ่านไม่ได้ · ถ้าเป็น `claude-sonnet-5-5` ใส่ beta `server-side-fallback-2026-07-01` + `fallbacks: 'default'`
  - `gemini.ts`: `@google/genai` แบบ Vertex (`vertexai: true`, project/location จาก env) · ขอ JSON ตาม schema เดียวกัน · **ห้ามใช้ Gemini API key แบบ free tier**
  - `visionOcr.ts` + `ocrParse.ts`: `@google-cloud/vision` `documentTextDetection` → ข้อความ → `parseCardText(text: string): CardFields` (regex หา CT/PC · tier จากตัวอักษรเดี่ยว S/M/L/XL ใกล้คำ "ขนาด" · ที่เหลือ confidence 0.3)
  - คำสั่ง (prompt) ภาษาไทยอธิบายหัวการ์ด 2 แบบฟอร์ม + บอกว่า "สถานที่ทำบริการ" ไม่ใช่ "ที่อยู่" + ตอบ null ถ้าไม่เห็น — **เริ่มแบบไม่มีรูปตัวอย่างในคำสั่ง** (spec §7)

- [ ] **Step 1: test ที่ต้องล้ม:**
  - primary คืน CT `CT26-0001234` conf 0.95 + lookup true → `readerUsed = ['p']` เรียก fallback 0 ครั้ง
  - primary คืน CT conf 0.6 → เรียก fallback · `readerUsed = ['p','f']` · ใช้ผล fallback
  - primary CT valid แต่ lookup false → เรียก fallback
  - primary throw → ใช้ fallback · ทั้งคู่ throw → route คืน `{fields:null, error:'reader_unavailable'}` 200
  - `parseCardText('สัญญาเลขที่ PC-0001234/CT25-0001234 ... ขนาด L')` → contract_no `CT25-0001234`, pc_no `PC-0001234`, tier `L`
  - `parseCardText('PC-0001234CT25-0001234')` (ติดกันไม่มีตัวคั่น) → แยกได้ทั้งคู่
  - claude adapter (mock SDK): request ไม่มี `tool_choice` · มี `output_config.format` · stop_reason refusal → throw `ReaderRefused`
- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** Run → PASS
- [ ] **Step 5:** Commit `feat: pluggable card reader with fallback`

### Task 8: ผู้ตรวจ — login · ตรวจหมุด · รูป · ส่งออก

**Files:**
- Create: `app/api/review/photo/route.ts`, `app/api/review/export/route.ts`, `lib/server/reviewerAuth.ts`
- Test: route tests + `supabase/tests/review_fn.test.sql` (เพิ่มกรณี)

**Interfaces:**
- Consumes: `review_pin` (Task 3) · `presignGet` (Task 6) · `toExportRows`, `toCsv` (Task 4)
- Produces:
  - login ผู้ตรวจ = Supabase Auth **ของโปรเจกต์ปักหมุด** อีเมล + รหัสผ่าน (รอบแรกไม่เชื่อมบัญชี Registry · เจ้าของ 5 ธ.ค. · spec §12.1 = งานอนาคต) · ปิด sign-up สาธารณะ · **ผู้ตรวจรอบแรก = เจ้าของคนเดียว** (อีเมลเดียวกับที่ใช้ใน Registry) สิทธิ์ผูกด้วย **user id ของบัญชีนั้น**ในแถว `reviewers` role `owner` — บัญชีอื่นแม้ login ได้ก็อ่านอะไรไม่ได้จนกว่ามีแถว (test: authenticated ที่ไม่อยู่ใน `reviewers` → 0 แถว / 403) · หน้า FE เรียก `review_pin` ผ่าน supabase-js ด้วย session ผู้ตรวจ (RLS บังคับ)
  - `requireReviewer(req): Promise<{ userId; role: 'reviewer'|'owner' }>` — อ่าน session Supabase จาก cookie (`@supabase/ssr`) แล้วเช็กแถว `reviewers`
  - `GET /api/review/photo?key=` → 302 ไป signed GET อายุ 300 วิ · ตรวจว่า key เป็นของหมุดที่ผู้ตรวจคนนี้มีสิทธิ์ (ผ่าน RLS query `pins`)
  - `GET /api/review/export?format=csv|json&area=` → เฉพาะ `status='approved'` ในขอบเขตผู้ตรวจ
  - ~~`POST /api/owner/rotate-code`~~ **ตัดออก 5 ธ.ค.** — ไม่มีรหัสพื้นที่แล้ว (เจ้าของตัดสิน 5 ธ.ค.: "มีรหัสพนักงานของบริษัท ประจำคนอยู่แล้ว แค่เขากรอก ระบบจะรู้ว่า ใครคือใครง่ายดีด้วย") · ปิดสิทธิ์ช่าง = `technicians.active=false` (Task 14 / ผู้ดูแลฐานข้อมูล) · ทางถอยตั้งรหัสด้วย SQL ตาม runbook
  - **`GET /api/review/coverage?area=`** (แท็บ "ความครบ" · เจ้าของยืนยัน 5 ธ.ค. "เพิ่ม" · spec §11) → `{ areas: { code; name; approved; total; branches: { branch_id; name; approved; total }[] }[] }` · `approved` = `contract_no` ไม่ซ้ำที่ `status='approved'` · `total` = reference `status='active'` · ในขอบเขตผู้ตรวจ · `GET /api/review/coverage/missing?branch_id=&format=json|csv` → สัญญาในรายการอ้างอิงที่ยังไม่มีหมุด approved (`contract_no, customer_name, service_address`)
  - **เก็บรูป 3 เดือนหลังตรวจ (เจ้าของ 5 ธ.ค. · spec §10):** `review_pin` approve/reject ตั้ง `photos_purge_after = now() + interval '3 months'` (ตรวจใหม่ = นับใหม่) · (รอบ 9) หมุดผ่านอัตโนมัติ: `auto_photo_retention_months` null (ค่าเริ่มต้น) = ไม่ลบรูป · ตั้งค่าแล้ว = `received_at + N เดือน` (Task 6) · `reopen` → null · `GET /api/cron/purge-photos` (Vercel Cron `0 20 * * *` UTC = 03:00 ไทย · เช็ก `CRON_SECRET`) → ลบ object R2 ของหมุดที่ `photos_purge_after < now()` และ `photos_purged_at is null` ทีละไม่เกิน 500 · ลบสำเร็จ → ตั้ง `photos_purged_at` + ล้าง key · ลบไม่สำเร็จ → ข้ามไว้รอบหน้า (ไม่ตั้ง purged) · หมุด pending ไม่ถูกลบ · พิกัด/ข้อมูลหมุดไม่ลบ · `/api/review/photo` ของหมุดที่ลบแล้ว → 410 `photo_purged`
  - **(5 ธ.ค. · spec §5.1/§11) `POST /api/review/match-tech`** `{pin_id, employee_code?}` หรือ `{pin_id, typed_name, typed_team}` → เรียก `match_pin_tech` · `GET /api/review/technicians/lookup?code=` → ทีม/ชื่อเล่น (ให้ผู้ตรวจดูก่อนยืนยัน)
  - **แท็บ "รายชื่อช่าง"** (ผู้ตรวจเท่านั้น · `requireReviewer` แล้วใช้ service role · ตาราง `technicians` ยังปิดการอ่านตรงของ authenticated): `GET /api/review/technicians?q=&team=` · `POST /api/review/technicians` (เพิ่ม · `source='manual'` · รหัสซ้ำ → 409) · `PATCH /api/review/technicians/:code` (ทีม/ชื่อเล่น/active) · `GET /api/review/blocks` (เครื่อง/IP ที่ถูกปิดช่องรหัส · แสดง hash ย่อ 6 ตัว + เวลา ไม่มี IP จริง) · `POST /api/review/blocks/unlock` `{key}` → ลบแถว `rate_limits` ของ key นั้น · ทุก POST/PATCH เขียน `technician_audit`
  - ปุ่ม "ถูกต้องทั้งหมดที่เลือก" = เรียก `review_pin` ทีละหมุด (FE วนเรียก · สูงสุด 50 ต่อครั้ง) — ไม่ทำ RPC แบบกลุ่มในรอบนี้

- [ ] **Step 1: test ที่ต้องล้ม:** (v3) approve → `photos_purge_after` ≈ now+3 เดือน · pending → null · (รอบ 9) auto_approved + retention null → `photos_purge_after` null และ cron ไม่ลบ · retention 6 → received_at+6 เดือน · reopen → null · cron ลบเฉพาะที่เลยกำหนด ตั้ง `photos_purged_at` · cron ไม่มี `CRON_SECRET` → 401 · coverage นับเฉพาะ approved ไม่ซ้ำ + ผู้ตรวจเห็นเฉพาะขอบเขตตัวเอง · คนที่ไม่อยู่ใน `reviewers` เรียก export → 403 · (5 ธ.ค.) คนที่ไม่อยู่ใน `reviewers` เรียก `/api/review/technicians` → 403 · เพิ่มช่าง → `technician_audit` 1 แถว `add` · ปิดใช้ → session ของรหัสนั้น 401 `employee_inactive` · unlock → `identify` ของเครื่องนั้นไม่ 429 แล้ว  photo key ของหมุดนอกขอบเขต → 404 · export csv มีเฉพาะ approved และ header ตาม Task 4
- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** Run → PASS · `supabase test db` → PASS
- [ ] **Step 5:** Commit `feat: reviewer auth, photo access, export, coverage and photo retention`

---

## หมวด 1 FE (Sonnet · skills: webapp-testing · หน้าตาตาม mockup ที่อนุมัติแล้ว)

### Task 9: ไลบรารีฝั่งมือถือ (ย่อรูป · คิวออฟไลน์ · GPS · แผนที่ตัวเดียว)

**Files:**
- Create: `lib/client/image.ts`, `lib/client/queue.ts`, `lib/client/sender.ts`, `lib/client/geo.ts`, `lib/client/map.ts`, `lib/client/apiClient.ts`
- Test: `lib/client/*.test.ts` (Vitest + `fake-indexeddb` + timer จำลอง)

**Interfaces:**
- Consumes: schema/type ใน `lib/domain/api.ts` (Task 4)
- Produces:
  - `resizeJpeg(file: Blob, maxEdge: number, targetBytes: number): Promise<Blob>` — card `(1600, 200_000)` · house `(1280, 150_000)` · ลด quality ทีละขั้นจาก 0.85 ถึงต่ำสุด 0.5 · อ่าน EXIF orientation (`createImageBitmap(..., {imageOrientation:'from-image'})`)
  - `queue`: `enqueue(job: QueuedJob): Promise<void>` · `listJobs(): Promise<QueuedJob[]>` · `markStep(client_uuid, step: 'card_uploaded'|'house_uploaded'|'pin_sent', data?): Promise<void>` · `removeJob(client_uuid)` · `QueuedJob = { client_uuid; submit: PinSubmit (ยกเว้น photo keys); cardJpeg: Blob; houseJpeg: Blob | null; steps; lastError?: string; createdAt }`
  - `runSender(api: ApiClient): Promise<{ sent: number; failed: number; blocked: null | 'employee_inactive' | 'code_changed' }>` — ทีละงาน ลำดับ: presign+PUT การ์ด → presign+PUT หน้าบ้าน → POST pin · step ที่ทำแล้วไม่ทำซ้ำ · 401 `employee_inactive` (หรือ `code_changed` ถ้าเปิดทางถอย) → หยุด คืน `blocked` ตามนั้น **ไม่ลบงาน** · 401 `no_session` → ขอ session ใหม่เองเงียบๆ (hub) / คืน `blocked:'employee_inactive'` ให้ยืนยันรหัสพนักงานใหม่ (central) · เรียกเมื่อ `online` event, เปิดแอป, และทุก 60 วิ (เฉพาะตอนแอปเปิดอยู่ · ไม่มี background sync เพราะไม่มี service worker แคชแอป · spec §9 ทางกลาง) · **งานเขียนลงเครื่องก่อนเริ่มส่ง และ `removeJob` ทันทีที่ POST pin สำเร็จ** (ในเครื่องค้างเฉพาะงานที่ยังส่งไม่ถึง · PDPA) (เฉพาะตอนแอปเปิดอยู่ · ไม่มี background sync เพราะไม่มี service worker แคชแอป · spec §9) · **งานเขียนลงเครื่องก่อนเริ่มส่ง และ `removeJob` ทันทีที่ POST pin สำเร็จ** (ในเครื่องค้างเฉพาะงานที่ยังส่งไม่ถึง · PDPA)
  - `startGpsSession(opts?: { goodM?: number; capMs?: number }): GpsSession` — **เริ่มตอนเปิดขั้นถ่ายการ์ด** (spec §8 · เจ้าของตัดสิน 5 ธ.ค.) · `watchPosition` ต่อเนื่อง เก็บ fix ที่ accuracy ดีที่สุด · default goodM 20 ม. · capMs 300,000 (5 นาที แล้วหยุดเอง) · `GpsSession = { best(): PositionFix | null; waitForGood(maxWaitMs = 20_000): Promise<PositionFix | null>; stop(): void }` · `waitForGood` คืนทันทีถ้า best ≤ goodM ไม่งั้นรอถึง maxWaitMs แล้วคืน best · `PositionFix = { lat; lng; accuracyM; waitedS; samples: number }` (`waitedS` = วินาทีที่รอในขั้นปักหมุด → `gps_wait_s`) · ปฏิเสธสิทธิ์/ไม่มี GPS → `best()`=null ไม่ throw · `visibilitychange` กลับมาเห็น → watch ใหม่โดยคง best เดิม · ต้องเรียก `stop()` ตอนกดส่ง/ล้างงาน/ออกจากหน้า (v2)
  - `getMap(container: HTMLElement): Promise<google.maps.Map>` — **สร้างครั้งเดียวต่อการเปิดแอป** แล้วย้าย DOM node ไปยัง container ใหม่ · `mapTypeId: 'hybrid'` · คืนตัวเดิมทุกครั้งที่เรียก
  - `ApiClient` = fetch wrapper ตาม `api.ts` (ใช้ได้ทั้งจริงและ mock)
  - `sentHistory`: ส่งสำเร็จแล้วเก็บ `{contract_no, sent_at}` ล่าสุด 50 รายการ (**ไม่เก็บชื่อลูกค้า/รูป** · spec §9 ทางกลาง)ใน IndexedDB (**v3: ไม่มีหน้าแสดงประวัติแล้ว** · ใช้เตือนเลขซ้ำในเครื่องตอนออฟไลน์ (lookup ไม่ได้) · ไม่มี API อ่านย้อนจาก server) · `listSent(): Promise<SentItem[]>` · sender ใส่ `client_sent_at = new Date().toISOString()` ตอน POST

- [ ] **Step 1: test ที่ต้องล้ม:**
  - enqueue 1 งาน → ปิด/เปิด DB ใหม่ (fake-indexeddb instance เดิม) → `listJobs()` ยังมี
  - PUT การ์ดสำเร็จแต่ POST pin ล้ม → รอบถัดไปไม่ PUT การ์ดซ้ำ (นับ call = 1)
  - POST pin คืน 401 `employee_inactive` → `blocked:'employee_inactive'` และ `listJobs().length === 1`
  - POST pin คืน 200 → งานถูกลบ (รวม Blob รูป) และ `listSent()` มีรายการนั้น · รายการใน `listSent()` ไม่มี key `customer_name`
  - `startGpsSession`: fix 50 ม. → 10 ม. → 30 ม. → `best()` = 10 ม. · best 18 ม. แล้ว → `waitForGood()` คืนทันที (waitedS 0) · best 35 ม. ไม่มีค่าดีขึ้น → `waitForGood()` คืน 35 ม. ที่ 20 วิ · PERMISSION_DENIED → `best()` null · ครบ 5 นาที → `clearWatch` ถูกเรียก · `stop()` → `clearWatch` ถูกเรียกและไม่รับ fix เพิ่ม · hidden→visible → watch ใหม่ best เดิมยังอยู่
  - `getMap` เรียก 3 ครั้ง → constructor `google.maps.Map` ถูกเรียก 1 ครั้ง
- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** Run → PASS
- [ ] **Step 5:** Commit `feat: client image, offline queue, gps and single map`

### Task 10: หน้าจอช่าง 2 หน้า + popup (`/pin/central`, `/pin/hub`) — v3 (เจ้าของ 5 ธ.ค.: เข้าระบบ · งานนี้หน้าเดียว · popup บันทึกเสร็จ)

**Files:**
- Create: `app/(tech)/pin/[group]/page.tsx`, `components/tech/{StartScreen,JobScreen,SavedPopup,NoNetScreen}.tsx` + ส่วนย่อยของ JobScreen `components/tech/job/{MiniMap,PhotoPair,CheckPanel,FullMapEditor,BranchPicker,HubBranchBadge,QueueBadge}.tsx`, `components/tech/useTechProfile.ts` (localStorage: (central) employeeCode + team/nickname ที่ยืนยันแล้วไว้โชว์ + lastBranchId · (hub) `hubBranchId` (จำข้ามวัน · ไม่มีวันที่)), `e2e/tech-flow.spec.ts`, `e2e/mockApi.ts`
- Test: `e2e/tech-flow.spec.ts` (Playwright + API จำลอง + geolocation จำลอง)

**Interfaces:**
- Consumes: Task 9 ทั้งหมด · endpoint ตาม `api.ts`
- Produces: หน้าจอตาม mockup กดได้ `docs/mockup/pin-checkin-app.html` (v3 · section `s-start`, `s-job` + `#pop`) — **เจ้าของ 5 ธ.ค.: ตัดหน้า 3 "หากบันทึกครบ ก็ แสดง pop up บันทึกเสร็จแล้วก็พอ"** · ต่องานใช้หน้าเดียว (job → popup → job ใหม่) · **ไม่มี DoneScreen / ไม่มีปุ่ม "งานถัดไป" / ไม่มีหน้าความคืบหน้าฝั่งช่าง**
  - **เปิดลิงก์:** (ออฟไลน์ทางกลาง · spec §9 · เจ้าของ 5 ธ.ค.) เรียก API เบาๆ ก่อน (เช่น ตรวจ session) ล้มเพราะไม่มีเน็ต → **`NoNetScreen`** "ต้องมีสัญญาณเน็ตก่อนเริ่มงาน" + ปุ่ม "ลองใหม่" + (มีงานรอส่ง) "มีงานรอส่ง N งาน · ยังอยู่ในเครื่อง" · ผ่าน → `useTechProfile` บอกว่าเข้าระบบแล้ว (central = มี session รหัสพนักงาน · hub = มี `hubBranchId`) → **JobScreen งานใหม่ทันที** · ไม่ใช่ → StartScreen (เจ้าของ 5 ธ.ค. "เมื่อเขาเข้าลิ้งค์ มา ใหม่ ก็แค่จำ การ login และสามารถไปหน้า 2 ได้เลย") · ไม่กู้ popup เดิม · ไม่เก็บร่างงานที่ยังไม่กดส่ง
  - **StartScreen `/pin/central`** (ครั้งแรกครั้งเดียว · เครื่องจำ) (เจ้าของ 5 ธ.ค. "ส่วนกลางทุกอย่างเหมือน HUB ต่างกันแค่หน้าแรก · ให้ใส่รหัสพนักงาน ระบบจะรู้ว่าอยู่ทีมไหน จะได้ไม่ต้องเลือกทีม"): **ช่องรหัสพนักงานช่องเดียว** (ไม่มีรหัสพื้นที่) (`AG-` นำหน้าให้แล้ว · `inputmode="numeric"` 5 หลัก) → กด "ตรวจรหัส" → `POST /api/session/identify` → การ์ดยืนยัน **"ทีม X · ชื่อเล่น ✓ ใช่คุณไหม"** ปุ่ม "ใช่ เริ่มงาน" (→ `POST /api/session`) / "ไม่ใช่ ใส่ใหม่" · 404 → "ไม่พบรหัสนี้ หรือรหัสใช้ไม่ได้แล้ว — ติดต่อหัวหน้างาน" · 429 → "ลองผิดหลายครั้ง พัก 15 นาทีแล้วลองใหม่ หรือติดต่อหัวหน้างาน" (ปุ่มล็อก) · ไม่มีตารางเลือกทีม ไม่มีช่องชื่อ · **(5 ธ.ค. · spec §5.1) `identify` ตอบ `name_mode:true` → StartScreen สลับเป็นโหมด "เข้าด้วยชื่อ" เอง:** ข้อความ "ใส่รหัสไม่ผ่านครบ 4 ครั้ง · พิมพ์ชื่อแทนได้ ออฟฟิศจะตรวจให้ทีหลัง" · ช่องชื่อ (บังคับ) + ปุ่มทีม 19 ปุ่ม (A–O, Z, OM, PM, หัวหน้างาน · ตาราง 4 คอลัมน์ ปุ่มสูง ≥ 48px) · "เริ่มงาน" (→ `POST /api/session/name`) กดได้เมื่อมีชื่อ+ทีม · ลิงก์ "ลองใส่รหัสอีกครั้ง" · 429 `code_blocked` → ช่องรหัสปิด เหลือโหมดชื่อ · JobScreen มุมขวาบน "ชื่อ · ทีม X · ยังไม่ยืนยัน" · lookup ไม่มีชื่อลูกค้า → ช่องชื่อลูกค้าใช้ค่า AI อย่างเดียว ไม่มีป้าย "ตรงทะเบียน" · มุมขวาบนของ JobScreen "ทีม X · ชื่อเล่น" แตะ = เปลี่ยนคน (มีงานรอส่ง → ล็อก "มีงานรอส่ง N งาน · ส่งให้เสร็จก่อนเปลี่ยนคน")
  - **StartScreen `/pin/hub` = "วันนี้ไปสาขาไหน"** (เจ้าของ 5 ธ.ค. "HUB ให้เข้าเลือก สาขาที่เขาไป เพราะจะได้รู้ว่า ข้อมูลมาจาสาขาไหน แต่ไม่ต้องกรอก รหัสพนักงาน"): 6 ปุ่มใหญ่ 2 กลุ่ม (HUB.ขอนแก่น: ขอนแก่น · โคราช · อุดรธานี | HUB.ภูเก็ต: ภูเก็ต · พังงา · กระบี่) · ปุ่มเริ่ม "เริ่มงาน · สาขา X" ล็อกจนเลือก · ขอ session เงียบๆ (ไม่มีรหัส/ชื่อ/ทีม) · บันทึก `hubBranchId` · **วันใหม่ใช้สาขาเดิมต่อ ไม่ถาม StartScreen ซ้ำ** (เจ้าของ 5 ธ.ค. · spec §14 ข้อ 12) · มุมขวาบนของ JobScreen "HUB.… · สาขา X ⇄" แตะ = เปลี่ยนสาขาที่จำไว้ (StartScreen) · `PinSubmit` ของ hub ไม่ส่ง team/name
  - **GPS:** `startGpsSession()` ตอนเปิด JobScreen · ป้าย GPS ซ้อนบนแผนที่เล็กแสดงค่าดีที่สุดตลอด · `house_lat/lng` = `best()` ตอนถ่ายรูปหน้าบ้าน · **หมุด = `best()` ตอนกด "ตรวจแล้ว ส่ง"** (หรือตำแหน่งที่ลากใน FullMapEditor) · ไม่ใช้ `waitForGood()` (เวลาถ่ายรูป + ตรวจข้อมูลพอให้ GPS นิ่ง) · `gps_wait_s` = 0 · `stop()` ตอนกดส่ง/ล้างงาน/unmount
  - **JobScreen (หน้าเดียว):** บนสุด `MiniMap` สูง ~170 px (map DOM เดิมจาก `getMap` · หมุดล็อก ลากไม่ได้ · ยังไม่มีตำแหน่ง = ไม่โชว์หมุด) + ปุ่ม **"✎ แก้ตำแหน่ง"** → `FullMapEditor` เต็มจอ (ลากหมุด · "← กลับ" / **"✓ ใช้ตำแหน่งนี้"** กลับหน้างาน ไม่ส่ง · back ของ Android = กลับ · ปุ่มใช้ตำแหน่งล็อกถ้ายังไม่มี GPS และยังไม่ลาก) · หัว: `QueueBadge` **"💾 รอส่ง N งาน"** (จาก `listJobs()` · ซ่อนเมื่อ 0) + ทีม/ชื่อ (central) หรือ HUB/สาขาที่จำไว้ (hub) + ปุ่ม ↺ ล้างงาน (dialog ยืนยันถ้ามีข้อมูล)
  - `PhotoPair`: 2 กล่องสี่เหลี่ยมจัตุรัสคู่กัน — ซ้าย **รูปการ์ด** · ขวา **รูปหน้าบ้าน** (`<input type="file" accept="image/*" capture="environment">`) · มีรูปแล้ว = ภาพเต็มกล่อง + แถบ "✓ … · แตะถ่ายใหม่" · การ์ดกำลังอ่าน = ทับ "กำลังอ่านการ์ด…" · ใต้กล่องขวา "ถ่ายไม่ได้ →" = เลือกเหตุผล (`ลูกค้าไม่อนุญาต` · `ไม่มีหน้าบ้าน/อยู่ในอาคาร` · `อื่นๆ`) → กล่องเหลือง "ข้ามรูปหน้าบ้าน: …"
  - `CheckPanel` (กล่องตรวจข้อมูล): เลขสัญญา (`CTyy-` เลือก + 7 หลัก) · ชื่อลูกค้า · ที่อยู่ · สาขา — **ทุกช่องพิมพ์แก้ได้** · ป้ายต่อช่อง `AI อ่าน` / `แก้แล้ว · AI อ่านว่า "…"` / `พิมพ์เอง` · พื้นช่อง: AI = เขียว · แก้แล้ว/ความมั่นใจ < 0.8 = เหลือง · AI อ่านเสร็จ → เติมเฉพาะช่องที่ยังว่าง · พิมพ์แล้ว**อัปเดตเฉพาะป้าย/ผลค้น ไม่ render ทั้งกล่อง** (กันคีย์บอร์ดหุบ) · ผลค้นใต้เลขสัญญา "พบในทะเบียน / ไม่อยู่ในรายการ / สิ้นสุดแล้วตามทะเบียน / ต่อสัญญาเป็น … แล้ว / เคยปักแล้วเมื่อ …" · เคยปักแล้ว → "ปักใหม่แทนที่" (ส่ง `replaces_pin_id`) หรือ "ยกเลิกงานนี้" · **ไม่มีเน็ต** → ข้าม AI ให้พิมพ์เอง
  - payload: `ai_raw` = ค่าที่ AI อ่านเดิม · `contract_no`/`customer_name`/`service_address` = ค่าที่ช่างยืนยัน · `fields_edited` = ช่องที่ต่างจาก `ai_raw` (เฉพาะช่องที่ AI มีค่า)
  - สาขา **central = `BranchPicker`**: ปุ่มสาขาเรียงแถว (wrap) เฉพาะสาขาในลิงก์ · ค่าเริ่มต้น `lastBranchId` · lookup พบ → ตั้ง `branch_id` ตามทะเบียน · ช่างกดสาขาอื่น → เหลือง "ไม่ตรงทะเบียน · ออฟฟิศจะเห็นป้าย" · ไม่พบ + ยังไม่เลือก → ปุ่มส่งล็อก · ส่งสำเร็จ → `lastBranchId` = สาขานี้
  - สาขา **hub = `HubBranchBadge`**: ป้าย "📍 สาขา X · HUB.…" + ปุ่ม **"เปลี่ยน"** (dialog 6 สาขา · **เปลี่ยนเฉพาะงานนี้** งานใหม่กลับเป็น `hubBranchId`) · ค่าเริ่มต้น = `hubBranchId` · **lookup พบสาขาอื่นไม่สลับเอง** → เหลือง "ไม่ตรงทะเบียน (ทะเบียน: สาขา Y)" + ปุ่มลัด "ใช้สาขา Y" · ส่งได้ (server ติด `branch_mismatch`)
  - ปุ่มเดียวล่างจอ **"✓ ตรวจแล้ว ส่ง"**: ล็อกจนครบ + บรรทัดใต้ปุ่ม "ยังขาด: …" (รูปการ์ด · รูปหน้าบ้านหรือเหตุผล · เลขสัญญา 7 หลัก · ตัดสินเลขซ้ำ · สาขา · ตำแหน่ง (ไม่มี GPS → "กด แก้ตำแหน่ง")) · ห่างพิกัดอ้างอิง > 3 กม. → dialog ยืนยันอีกครั้งก่อนส่ง · กด → enqueue แล้ว `runSender()` ทันที → **SavedPopup**
  - **SavedPopup** (แทน DoneScreen): server รับครบ → ✓ เขียว **"บันทึกเสร็จแล้ว"** + เลขสัญญา + ชื่อลูกค้า · สาขา + ยอดสะสมจาก `PinSubmitRes` **"{ทีม X | HUB.…} เก็บข้อมูลได้แล้ว `team_count` ราย · สาขา Y `branch_count` ราย"** · ยังไม่ครบ (ออฟไลน์/ส่งไม่ผ่าน) → 💾 เหลือง **"บันทึกในเครื่องแล้ว รอส่ง"** ไม่มียอด · ปิดเอง **30 วิ** (เจ้าของ 5 ธ.ค. "เมื่อกี้ไวมาก อ่านไม่ทัน") ทั้งเขียวและเหลือง (แถบนับถอยหลัง 30 วิ · `prefers-reduced-motion` = ไม่เคลื่อนไหวแต่ยังปิดเอง) หรือแตะ "ตกลง · เริ่มงานใหม่" (ปุ่มเดียว · แตะพื้นหลัง / Esc / back ของ Android **ไม่ปิด** — back ขณะ popup ขึ้นให้ถูกกลืน) → **JobScreen งานใหม่** (GPS เริ่มใหม่ · สาขา = เดิม) · `role="dialog"` + `aria-live="polite"` + focus ปุ่มตกลง · refresh ระหว่าง popup → JobScreen งานใหม่
  - `blocked` (เกิดได้เฉพาะ `/pin/central` · `/pin/hub` ได้ 401 `no_session` → ขอ session ใหม่เองเงียบๆ แล้วส่งคิวต่อ) · `employee_inactive` → StartScreen ช่องรหัสพนักงาน + "รหัสพนักงานนี้ใช้ไม่ได้แล้ว — ติดต่อหัวหน้างาน · งานรอส่ง N งานยังอยู่ในเครื่อง"

- [ ] **Step 1: เขียน e2e ที่ต้องล้ม:**
  - `/pin/hub` เปิดครั้งแรก → StartScreen 6 ปุ่ม 2 กลุ่ม เรียง ขอนแก่น โคราช อุดรธานี | ภูเก็ต พังงา กระบี่ · ไม่มีช่องรหัส/ชื่อ/ทีม · ปุ่มเริ่มล็อกจนเลือก → เลือก "โคราช" → JobScreen ป้าย "สาขาโคราช · HUB.ขอนแก่น" → ส่ง → mock ได้ POST ที่ `branch_id` = โคราช และไม่มี `team_code`/`tech_name`
  - `/pin/hub` reload วันเดียวกัน → JobScreen ทันที (ไม่ถามสาขา) · ตั้งนาฬิกาเป็นวันถัดไป (เวลาไทย) → StartScreen โดยปุ่ม "โคราช" ถูกเลือกไว้แล้ว
  - `/pin/hub` กด "เปลี่ยน" → เลือกภูเก็ต → ส่ง → payload `branch_id` = ภูเก็ต · งานใหม่หลัง popup กลับเป็นโคราช · lookup ตอบสาขาอื่น → ป้ายเหลือง "ไม่ตรงทะเบียน" และ `branch_id` ยังเป็นสาขาที่เลือก
  - ไหลครบ (`/pin/central`) start (พิมพ์ `12345` → "ทีม C · ชื่อเล่น ✓ ใช่คุณไหม" → ใช่) → job → "ตรวจแล้ว ส่ง" → popup "บันทึกเสร็จแล้ว" + "ทีม C เก็บข้อมูลได้แล้ว 128 ราย" + "สาขา… 24 ราย" (ค่าจาก mock) → 30 วิ popup หาย (ใช้ `page.clock` เร่งเวลา ไม่รอจริง) → JobScreen ว่าง (ไม่มีรูป/เลข) · ไม่มีปุ่ม "งานถัดไป" ในหน้า · mock ได้ POST pin 1 ครั้ง **ไม่มี** `team_code`/`tech_name`/`employee_code` ใน payload (server เติม)
  - reload `/pin/central` หลังเข้าระบบ → JobScreen ทันที · reload ตอน popup ยังขึ้น → JobScreen งานใหม่ ไม่มี popup
  - `/pin/central` ใส่รหัสที่ mock ตอบ 404 → "ติดต่อหัวหน้างาน" และปุ่มเริ่มงานไม่โผล่ · ไม่มีปุ่มเลือกทีม A–O และไม่มีช่องชื่อ
  - API ตอบ 401 `employee_inactive` ตอนส่ง → กลับหน้าแรกพร้อม "ติดต่อหัวหน้างาน" + "งานรอส่ง 1 งาน"
  - geolocation ถูกปฏิเสธ → ปุ่มส่งล็อก บอก "กด แก้ตำแหน่ง" → เต็มจอ ลากหมุด → "ใช้ตำแหน่งนี้" → ส่งได้ · payload `lat` ไม่ null และ `dragged:true`
  - GPS ดี ไม่แตะแผนที่เลย → ส่งได้ · payload `lat/lng` = fix ที่แม่นที่สุด และ `dragged:false`
  - AI อ่านชื่อ "ก" แล้วช่างแก้เป็น "ข" → ป้าย "แก้แล้ว · AI อ่านว่า ก" · payload `customer_name:'ข'` · `ai_raw.customer_name:'ก'` · `fields_edited` มี `customer_name`
  - เปิดหน้าแล้วตัดเน็ตก่อนกดส่ง (`context.setOffline(true)`) → popup เหลือง "บันทึกในเครื่องแล้ว รอส่ง" ไม่มีตัวเลขยอด → JobScreen ใหม่มีป้าย "รอส่ง 1 งาน" · กลับออนไลน์ → ส่งเอง ป้ายหาย และ IndexedDB ไม่มีงานนั้นแล้ว
  - เปิดลิงก์ตอน API ตรวจ session ล้ม (route abort) → `NoNetScreen` "ต้องมีสัญญาณเน็ตก่อนเริ่มงาน" ไม่เห็นหน้า ①/② · ปลด route แล้วกด "ลองใหม่" → JobScreen (หรือ StartScreen ถ้ายังไม่เข้าระบบ)
  - ~~`/pin/central` mock `identify` ตอบ 429 → "พัก 15 นาที"~~ (5 ธ.ค.) mock `identify` 404 3 ครั้ง → ยังเป็นช่องรหัส · ครั้งที่ 4 `name_mode:true` → เห็นช่องชื่อ + ปุ่มทีม · "เริ่มงาน" กดไม่ได้จนพิมพ์ชื่อ+เลือกทีม → JobScreen มุมขวาบนมีคำว่า "ยังไม่ยืนยัน" · reload → JobScreen ทันที · "ลองใส่รหัสอีกครั้ง" → ช่องรหัสกลับมา · mock 429 `code_blocked` → ช่องรหัสปิด เหลือปุ่มโหมดชื่อ · หน้าแรกไม่มีช่องรหัสพื้นที่
  - central งานแรกของเครื่อง + เลขไม่พบในทะเบียน → ปุ่มส่งล็อก บอก "เลือกสาขาของงานนี้ก่อน" · เลือกแล้วส่งได้ · งานใหม่ปุ่มสาขาเลือกค่าเดิมไว้ให้ · เลขพบในทะเบียนสาขาอื่น → ปุ่มสาขาเปลี่ยนตามทะเบียนเอง · ช่างกดเปลี่ยน → "ไม่ตรงทะเบียน · ออฟฟิศจะเห็นป้าย"
- [ ] **Step 2:** Run `npm run e2e -- tech-flow` → FAIL
- [ ] **Step 3:** implement ตาม mockup · Tailwind + CSS variable · ไม่ใช้ไลบรารี UI สำเร็จรูป
- [ ] **Step 4:** Run → PASS · ตรวจด้วยตาในจอมือถือ 375×812 (browser ของแอป Claude)
- [ ] **Step 5:** Commit `feat: tech pin flow screens`

### Task 11: หน้าตรวจ

**Files:**
- Create: `app/review/login/page.tsx`, `app/review/page.tsx`, `components/review/{PinList,PinDetail,Filters,BulkApprove,CoverageTab,TechniciansTab,MatchTech}.tsx`, `e2e/review-flow.spec.ts`

**Interfaces:**
- Consumes: `review_pin` RPC (Task 3) · `/api/review/photo`, `/api/review/export`, `/api/review/coverage` (Task 8) · `getMap` (Task 9) · `PinFlag` (Task 4)
- Produces: หน้าตาตาม mockup แท็บ 3
  - ตัวกรอง: พื้นที่ · สาขา · สถานะ · ธง (ทุก `PinFlag` แสดงเป็นป้ายไทย) · รายละเอียดหมุดแสดงช่องใน `fields_edited` เป็น ~~ค่า AI~~ → ค่าที่ช่างแก้ (v2)
  - รายละเอียด: รูปการ์ด + หน้าบ้าน (ผ่าน `/api/review/photo`) · แผนที่ตัวเดียว เลื่อนไปทีละหมุด แสดงหมุดช่าง + พิกัดอ้างอิง + ระยะห่าง · ผู้ปัก (`teamLabel` + ชื่อ · หมุด HUB แสดง "ทีม HUB.ขอนแก่น/ภูเก็ต") / เวลา/ความแม่นยำ
  - ปุ่ม ถูกต้อง · แก้เลขสัญญา/ย้ายหมุด · ปฏิเสธ (ต้องใส่เหตุผล)
  - **ถูกต้องทีละหลายหมุด:** เลือกได้เฉพาะหมุดที่ `flags` ว่าง · สูงสุด 50
  - ปุ่มส่งออก CSV/JSON
  - **2 แท็บ: "ตรวจหมุด" · "ความครบ"** (v3 · เจ้าของยืนยัน 5 ธ.ค.) — `CoverageTab`: การ์ดต่อพื้นที่ (ส่วนกลาง · HUB.ขอนแก่น · HUB.ภูเก็ต) แสดง approved / total + แถบ % · แถวสาขากดได้ → รายชื่อสัญญาที่ยังไม่มีหมุด (แสดง 50 แรก + "…และอีก N") + ปุ่มส่งออก CSV · คีย์ลัด J/K/A/E/R ทำงานเฉพาะแท็บตรวจหมุด
  - หมุดที่รูปถูกลบตามกำหนด 3 เดือน → แสดง "ลบรูปตามกำหนดเก็บ 3 เดือน" แทนรูป
  - **(5 ธ.ค. · spec §5.1/§11) หมุด "เข้าด้วยชื่อ":** ป้าย "เข้าด้วยชื่อ · ยังไม่ยืนยันตัว" + ตัวกรอง · รายละเอียดมีกล่อง "ชื่อที่ช่างพิมพ์ · ทีมที่เลือก" + ช่องรหัส `AG-` → ปุ่ม "ตรวจรหัส" (เห็นทีม/ชื่อเล่น) → "จับคู่" · หรือ "ยืนยันชื่อนี้ (ไม่มีรหัส)" (แก้ชื่อ/ทีมได้) · จับคู่แล้วป้ายหาย เลือกหลายหมุดได้
  - **(รอบ 9 · spec §11.1) ผ่านอัตโนมัติ:** หัวหน้าแสดง "รอคุณตรวจ N · ผ่านอัตโนมัติ M" · ตัวกรอง "ผ่านอัตโนมัติ" · ป้ายเทา "ผ่านอัตโนมัติ · เวลา" · หมุด pending แสดง `reasons` ว่าทำไมไม่ผ่านอัตโนมัติ · ปุ่ม "ย้อนเป็นรอตรวจ" (`review_pin` action `reopen`) + "ปฏิเสธ"
  - **แท็บที่ 3 "รายชื่อช่าง"** (`components/review/TechniciansTab.tsx`): ค้นรหัส/ชื่อเล่น · กรองทีม · ตาราง รหัส/ทีม/ชื่อเล่น/สถานะ/ที่มา (นำเข้า/เพิ่มเอง) · ปุ่ม เพิ่ม · แก้ · ปิดใช้/เปิดใช้ (ถามยืนยัน) · กล่อง "เครื่องที่ถูกปิดช่องรหัส" + ปุ่มปลดล็อก · ประวัติล่าสุด 20 รายการจาก `technician_audit`
  - **ไม่มีปุ่มเปลี่ยนรหัสพื้นที่** (ตัด 5 ธ.ค. · ไม่มีรหัสพื้นที่แล้ว) · ไม่มีหน้า `/owner` แยก (เจ้าของสั่ง 5 ธ.ค.: หน้าน้อยที่สุด) · ออฟฟิศมี 2 หน้า: login + review

- [ ] **Step 1: e2e ที่ต้องล้ม:** (v3) แท็บความครบ: approve 1 หมุด → ตัวเลขสาขานั้น +1 · กดสาขา → เลขสัญญาที่ approve แล้วไม่อยู่ในรายชื่อยังไม่มีหมุด · login (ผู้ใช้ทดสอบใน Supabase local) → เห็นหมุด pending · กดถูกต้อง → หายจากตัวกรอง "รอตรวจ" · ปฏิเสธไม่ใส่เหตุผล → ปุ่มกดไม่ได้ · bulk เลือกหมุดที่มีธงไม่ได้ · export ได้ไฟล์ขึ้นต้น BOM · (รอบ 9) หมุด auto_approved อยู่ในตัวกรอง "ผ่านอัตโนมัติ" ไม่อยู่ใน "รอตรวจ" · กดย้อน → ไปอยู่ "รอตรวจ" และตัวเลขความครบสาขานั้น −1 · ตรวจใหม่กดถูกต้อง → อยู่ "ถูกต้องแล้ว" ไม่กลับเข้า "ผ่านอัตโนมัติ" (M ไม่เพิ่ม) · (5 ธ.ค.) หมุด `name_login` → จับคู่รหัส → ป้ายหาย · แท็บรายชื่อช่าง: เพิ่ม `AG-99999` → อยู่ในตาราง "เพิ่มเอง" · ปิดใช้ → สถานะ "ปิดใช้"
- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** Run → PASS
- [ ] **Step 5:** Commit `feat: review page and owner code rotation`

---

## หมวด 4 DATA (Opus · skills: code-review-and-quality)

### Task 12: ส่งออกรายการอ้างอิงส่วนกลาง (repo Registry · อ่านอย่างเดียว)

**Files (repo `AGA-Bait-Registry`):**
- Create: `scripts/pin-reference/export-central.ts`, `scripts/pin-reference/buildRows.ts`, `scripts/pin-reference/README.md`
- Test: `scripts/pin-reference/buildRows.test.ts`

**Interfaces:**
- Consumes: Registry `lib/rules/tier.ts` `tierOf(annual, rules, month?)` + `lib/rules/term.ts` `annualValueForTerm(valueTotal, termMonths)` · ตาราง `contracts`, `customers`, `branches`, `tier_rules` ผ่าน PostgREST (GET เท่านั้น)
- Produces:
  - `buildReferenceRows(input: { contracts; customers; branches; tierRules; today: string }): ReferenceRow[]` — ตรงกับคอลัมน์ `reference_contracts` (Task 3) · `status`: `active` / `ended` (end_date < today) / `cancelled` · `renewed_to_contract_no` จาก `contracts.renewed_from_contract_id` (หาสัญญาที่ต่อจากตัวนี้) · `service_address` = `customers.address` · **ไม่มี value_total / phone ใน output**
  - ไฟล์ `fixtures/pin-reference/central.json` + `fixtures/pin-reference/tier_rules.json` + `fixtures/pin-reference/branches.json` (gitignore อยู่แล้ว)
  - รัน: `npx tsx scripts/pin-reference/export-central.ts` อ่าน `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` จาก env (HQ ตั้งตอนรัน — ห้ามเขียนลงไฟล์)

- [ ] **Step 1: test ที่ต้องล้ม** (`buildRows.test.ts` ข้อมูลสมมติ):
  - 50,000 / 36 เดือน → tier `S` (ตรงกรณีบังคับ Registry: 50,000/3 ปี → S3) · 150,000 / 12 → `XL`
  - ทุกแถว `Object.keys` ไม่มี `value_total`, `phone`
  - สัญญา A ต่อเป็น B → แถว A `renewed_to_contract_no = B.contract_no`
  - end_date ก่อน today → `ended` · ยังรวมอยู่ใน output
  - สัญญา status cancelled → `cancelled`
- [ ] **Step 2:** Run `npx vitest run scripts/pin-reference` → FAIL
- [ ] **Step 3:** implement · `export-central.ts` ใช้เฉพาะ `.select()` ของ supabase-js · ใส่ assertion ในโค้ดว่า method เป็น GET
- [ ] **Step 4:** Run → PASS · Registry `npm run typecheck && npm run lint` → PASS
- [ ] **Step 5:** Commit (repo Registry · stage ชื่อไฟล์) `feat: read-only pin reference export`

### Task 13: รายการอ้างอิง HUB จาก Excel OCT.26

**Files (repo Registry):**
- Create: `scripts/pin-reference/parse_hub_excel.py`, `scripts/pin-reference/build-hub.ts`
- Test: `scripts/pin-reference/test_parse_hub_excel.py` (pytest · ไฟล์ Excel สมมติที่สร้างใน test) · `scripts/pin-reference/build-hub.test.ts`

**Interfaces:**
- Consumes: `fixtures/OCT.26_เขต 8 …xlsx`, `…เขต 10 …xlsx`, `…เขต 11 …xlsx` · `tier_rules.json` (Task 12) · `tierOf` / `annualValueForTerm`
- Produces:
  - `parse_hub_excel.py <out.json> <xlsx...>` → `fixtures/pin-reference/hub_raw.json` แถวละ `{branch, contract_no, customer_name, address, start_date, end_date, value_total}` · อ่านเฉพาะแผ่น **ภูเก็ต กระบี่ พังงา ขอนแก่น โคราช อุดรธานี** · หาแถวหัวจากเซลล์ "เลขที่สัญญา" · แถวข้อมูล = มีเลขลำดับเป็นตัวเลข · trim ทุกช่อง · วันที่รับทั้ง Excel date และ `dd/mm/yyyy` · ไม่อ่านคอลัมน์เบอร์โทร
  - `build-hub.ts` → `fixtures/pin-reference/hub.json` รูปแบบเดียวกับ central (`source:'excel'`) · term_months จากวันเริ่ม–สิ้นสุด · tier ด้วย `tierOf` · **ทิ้ง value_total** · เลข CT ไม่ valid คงไว้พร้อม log รายการ
- [ ] **Step 1: test ที่ต้องล้ม:** Excel สมมติที่หัวตารางอยู่แถว 4 และแถว 5 อ่านได้ทั้งคู่ · แถวหมายเหตุใต้ตารางที่มีเลข CT แต่ไม่มีเลขลำดับ → ข้าม · `" CT26-0001234"` → trim · แผ่น "อุบลราชธานี" ไม่ถูกอ่าน · output ไม่มีคอลัมน์โทร · `build-hub` output ไม่มี `value_total`
- [ ] **Step 2:** Run `python -m pytest scripts/pin-reference -q` และ vitest → FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** Run → PASS · รันกับไฟล์จริง: **174 แถว · CT ผิดรูปแบบ 2 (พังงา 1 · ขอนแก่น 1) · ended 27** (ตัวเลข spec §6 · ไม่ตรง = หยุดแจ้ง HQ)
- [ ] **Step 5:** Commit (repo Registry) `feat: hub pin reference from oct26 excel`

### Task 14: นำเข้ารายการอ้างอิง (repo ใหม่)

**Files:**
- Create: `scripts/import-reference.ts`
- Test: `scripts/import-reference.test.ts` (Supabase local)

**Interfaces:**
- Consumes: `central.json`, `hub.json`, `branches.json`, `technicians.json` (path เป็น argument) · ตาราง Task 3
- `technicians.json` (หมวด 4 ทำจาก**ข้อมูลทีม 2027** · เก็บใน `fixtures/pin-reference/` ห้าม commit) แถวละ `{employee_code, team, nickname, active}` เท่านั้น — ไม่มีชื่อจริงเต็ม/เบอร์โทร/เลขบัตร · **ต้นทาง (5 ธ.ค.):** `fixtures/2026-12-05_รายชื่อ-รหัส พนักงานระบบเหยื่อ.csv` (gitignore · มีชื่อจริง ห้ามเปิดชื่อในแชต/commit) · 32 แถว คอลัมน์ รหัส/ชื่อ/ชื่อเล่น/ทีม · **encoding cp874 (Windows Thai) ไม่ใช่ UTF-8** → ตัวแปลงต้องอ่าน cp874 (หรือแปลงเป็น UTF-8 ก่อน) และทิ้งคอลัมน์ "ชื่อ" (ชื่อจริงเต็ม) · รหัสทุกแถวตรง `^AG-\d{5}$` แล้ว · **6 แถวตำแหน่ง (OM / PM / Sup.) นำเข้าด้วย** (spec §14 ข้อ 10 ตอบแล้ว 5 ธ.ค.) · คอลัมน์ทีมแปลงด้วย `normalizeTeam()` (Task 4) → `OM`/`PM`/`SUP`
- Produces: `npx tsx scripts/import-reference.ts --central <file> --hub <file> --branches <file> [--technicians <file>]` — (`--technicians`: upsert ตาม `employee_code` · คนที่หายจากไฟล์รอบนี้ **และ `source='import'`** → `active=false` (ไม่ลบ · คนลาออกส่งต่อไม่ได้ · คนที่ผู้ตรวจเพิ่มเอง `source='manual'` ไม่โดนปิด · 5 ธ.ค.) · รหัสที่มีในไฟล์ → `source='import'` · รหัสไม่ตรง `^AG-\d{5}$` หรือทีมที่ `normalizeTeam()` แปลงไม่ได้ → หยุดทั้งไฟล์ · รหัสซ้ำในไฟล์ → หยุด) · upsert `branches` (เฉพาะสาขาของ 3 พื้นที่ · ชื่อตรง Registry) แล้ว upsert `reference_contracts` ตาม `contract_no` · **ไม่ลบแถวที่ไม่มาในรอบนี้** · พิมพ์สรุป เพิ่ม/แก้/คงเดิม ต่อพื้นที่ · zod `.strict()` → key แปลก (เช่น `value_total`) = หยุดทั้งไฟล์
- [ ] **Step 1: test ที่ต้องล้ม:** นำเข้า 2 รอบไฟล์เดิม → จำนวนแถวเท่าเดิม · รอบ 2 แก้ชื่อ 1 แถว → แก้ 1 · แถวมี `value_total` → throw และ DB ไม่เปลี่ยน (transaction) · สาขานอก 3 พื้นที่ → ข้ามพร้อม log · `technicians` รอบ 2 ไม่มี `AG-00002` → แถวนั้น `active=false` · มี key `phone` → throw · รหัส `AG-1234` → throw · ทีม `Pm.xxx` → เก็บ `PM` (ไม่มีชื่อคนในตาราง) · ทีม `X` → throw
- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** implement
- [ ] **Step 4:** Run → PASS · รันกับ cloud ใหม่ (HQ ยืนยันกับเจ้าของก่อน — นำเข้าข้อมูลลูกค้าจริงขึ้น cloud)
- [ ] **Step 5:** Commit `feat: reference contract import script`

### Task 15: golden set + เทียบผู้ให้บริการ AI

**Files:**
- Create: `scripts/golden/run.ts`, `scripts/golden/score.ts`, `scripts/golden/README.md`
- Test: `scripts/golden/score.test.ts`

**Interfaces:**
- Consumes: `readerFromId`, `readCard` (Task 7) · รูปเจ้าของ `fixtures/golden-cards/*.jpg` (repo Registry · ส่ง path เป็น argument) · คำตอบ `golden/answers.json` (gitignore · หมวด 4 ทำจากรูปเทียบรายการอ้างอิง ถามเจ้าของเฉพาะใบไม่แน่ใจ)
- Produces:
  - `scoreRun(answers: GoldenAnswer[], results: GoldenResult[]): Score` — `ctExact` (สัดส่วน CT ตรงทุกตัวหลัง normalize) · `ctExactByStyle` (แยกตามแบบถ่าย 1–8 ของ spec §7) · ความแม่นรายช่อง · `costUsdPerCard` (จาก usage × ราคาที่ส่งเข้า) · `p50/p95 latencyMs`
  - `npx tsx scripts/golden/run.ts --images <dir> --answers <file> --readers claude-haiku-5-5,claude-sonnet-5-5,gemini:<model>,vision-ocr --cascade claude-haiku-5-5>claude-sonnet-5-5` → ตารางผล + `golden/report-<date>.md` (ไม่ commit — มีชื่อลูกค้า)
  - ราคาต่อ token อยู่ใน `scripts/golden/prices.json` (กรอกจากหน้าราคาจริงตอนรัน · ไม่เดา)
- [ ] **Step 1: test ที่ต้องล้ม:** 10 คำตอบ ผลตรง 9 → `ctExact = 0.9` · ผล `' ct26-0001234'` นับว่าตรงกับ `CT26-0001234` · ผล null นับว่าผิด
- [ ] **Step 2:** Run → FAIL · **Step 3:** implement · **Step 4:** Run → PASS
- [ ] **Step 5:** รันจริงเมื่อได้รูป (≤ D2 12:00) — **ขอ HQ อนุมัติงบเรียก API ก่อน** · เริ่มแบบไม่มีรูปตัวอย่างในคำสั่ง
- [ ] **Step 6:** ส่ง HQ: ตาราง ctExact / ค่าใช้จ่ายต่อใบ / ความเร็ว ของแต่ละตัว + แบบ cascade → HQ สรุปให้เจ้าของเลือก → ตั้ง `CARD_READER_PRIMARY` / `CARD_READER_FALLBACK`
- [ ] **Step 7:** Commit `feat: golden set runner and scoring`

---

## หมวด 5 DOC (Sonnet)

### Task 16: คู่มือช่าง + ผู้ตรวจ + ข้อความประกาศ

**Files:**
- Create: `docs/tech-guide.md` (1 หน้า · พิมพ์/ส่งรูปได้), `docs/reviewer-guide.md`, `docs/line-announcement.md`
- Modify: `docs/setup.md` (ต่อจาก INFRA)

- [ ] **Step 1:** คู่มือช่าง: เปิดลิงก์ + ติดตั้งลงจอ (Android Chrome "เพิ่มไปยังหน้าจอหลัก") · ใส่รหัสพนักงานครั้งแรก + ตรวจชื่อ "ใช่คุณไหม" (ลิงก์ส่วนกลาง · ลิงก์ HUB ไม่ต้องใส่อะไร) · **ปักตอนมาถึง ก่อนเริ่มงาน** · ถ่ายการ์ดยังไง (วางราบ แสงพอ เห็นหัวการ์ดครบ) · ยืนตรงไหนตอนปัก (หน้าประตูทางเข้า) · GPS ไม่ดีทำยังไง · ไม่มีเน็ตทำยังไง · **ห้ามล้างข้อมูลเบราว์เซอร์ก่อน "รอส่ง 0"** · ขึ้น "ติดต่อหัวหน้างาน" ทำยังไง (ลิงก์ส่วนกลาง · งานในเครื่องไม่หาย)
- [ ] **Step 2:** คู่มือผู้ตรวจ: ความหมายป้ายธงทุกตัว (`PinFlag`) · เมื่อไหร่กดถูกต้อง/แก้/ปฏิเสธ · ถูกต้องทีละหลายหมุด · ส่งออก · เปลี่ยนรหัส
- [ ] **Step 3:** ข้อความประกาศ LINE: ลิงก์ส่วนกลาง + `<รหัส>` เป็นที่ว่างให้เจ้าของเติมเอง · ลิงก์ HUB ส่งแค่ลิงก์ · ย้ำ "ห้ามส่งต่อนอกกลุ่ม"
- [ ] **Step 4:** ให้ HQ ตรวจภาษา · Commit `docs: tech and reviewer guides`

---

## HQ

### Task 17: ประตูปล่อย + ทดสอบหน้างาน (D3)

- [ ] **Step 1:** ทุก repo: `npm run typecheck && npm run lint && npm test && npm run e2e` + `supabase test db` → ผ่าน (รันเองจริง)
- [ ] **Step 2:** ตรวจความปลอดภัยบน cloud: anon key `GET /rest/v1/pins` → 0 แถว/401 · `GET /rest/v1/reference_contracts` → 0 แถว/401 · URL รูป R2 ไม่ลงลายเซ็น → 403 · Maps key จากโดเมนอื่น → ถูกปฏิเสธ · โควตารายวัน + budget alert ตั้งแล้ว
- [ ] **Step 3:** golden set: ตัวที่เจ้าของเลือก `ctExact ≥ 0.95` — **ไม่ถึง = ไม่ปล่อย** (เจ้าของตัดสิน 3 ธ.ค.) แจ้งเจ้าของทันที
- [ ] **Step 4:** ทดสอบหน้างาน 1–2 ทีม: วัดเวลาต่องาน (เป้า ~45 วิ · เกิน 60 วิ = แก้ก่อนปล่อย) · ทดสอบเน็ตหลุดตอนกดส่งจริง 1 งาน (ส่งเองเมื่อสัญญาณกลับ · ในเครื่องไม่ค้าง) + เปิดแอปตอนไม่มีเน็ต (ขึ้นข้อความ "ต้องมีสัญญาณเน็ตก่อนเริ่มงาน") · ผู้ตรวจ (เจ้าของ) ตรวจหมุดทดสอบครบวงจร + ส่งออก
- [ ] **Step 5:** ตรวจว่านำเข้า `technicians` แล้ว (นับคน active ตรงกับข้อมูลทีม 2027 · ลองรหัสสมมติไม่ผ่าน) · ไม่มีรหัสพื้นที่ให้ตั้ง → ประกาศ LINE (Task 16) → ปล่อย D4 12:00
- [ ] **Step 6:** push / merge ทุก branch เมื่อเจ้าของยืนยันเท่านั้น · อัปเดต `task.md`

**ถ้าไม่ทัน ตัดตามลำดับ (spec §16):** เตือนระยะห่าง (`far_from_reference`) → ปุ่มส่งออก (ใช้สคริปต์แทน) → แท็บ "ความครบ" (Task 8 coverage + Task 11 CoverageTab · เจ้าของยืนยันให้มีแล้ว **ตัดต้องถามเจ้าของก่อน** · ยอดสะสมใน popup คงไว้) · **ห้ามตัด:** รหัสพนักงาน/สิทธิ์/rate limit (Task 3, 5 · เกณฑ์เจ้าของอนุมัติ 5 ธ.ค.: ผิด 8/ชม./เครื่อง หรือ 20/ชม./IP → ปิดช่องรหัส 1 ชม. · โหมดชื่อ 5/วัน/เครื่อง · 20/วัน/IP) · **แท็บ "รายชื่อช่าง" (Task 8 technicians API + Task 11 TechniciansTab · เจ้าของ 5 ธ.ค. อยู่ในรอบแรก)**, คิวงานที่ส่งไม่ถึง (Task 9 · spec §9 ทางกลาง), หน้าตรวจขั้นพื้นฐาน (Task 8, 11)
