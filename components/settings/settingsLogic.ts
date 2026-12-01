/**
 * ตรรกะ pure ของแท็บ "ประเภทลูกค้า" "ทีม" และเกณฑ์ Workload หน้าตั้งค่า — ไม่แตะ DB/React
 *
 * Logic summary:
 *   * ทีม: รหัสทีม (code) 1–4 ตัว a-z A-Z 0-9 · ไม่ซ้ำแบบไม่สนตัวพิมพ์ (กัน `sup`/`Sup` — DB unique index ยังสนตัวพิมพ์
 *     จึงตรวจที่ client + server) · สร้างแล้วแก้รหัสไม่ได้ · ประเภททีมต้องเลือก (TEAM_KINDS) ·
 *     จำนวนคนภาคสนาม 0–99 (`teams.headcount`) · **0 = แสดง "—"** (ชม./คน หารศูนย์ไม่ได้ M25)
 *   * ทีมระบบ (is_system · M47 ลบ Sup แล้ว ตอนนี้ไม่มีทีมระบบ — คงกลไกไว้): ลบ/ปิดไม่ได้ · เปลี่ยนรหัส/ประเภทไม่ได้ (แก้ชื่อ/จำนวนคนได้)
 *   * ประเภทลูกค้า: code / label / group_label / sort_order + is_active (ปิดใช้) + hint (≤ 120 ตัวอักษร · M38)
 *     ปิดใช้ = ไม่โผล่ใน dropdown แต่ลูกค้าเดิมคงค่าเดิม (`selectableTypes`) · hint เว้นว่าง = null
 *     ชื่อไม่ซ้ำทั้งระบบ (ไม่สนเว้นวรรค/ตัวพิมพ์) · หมวด = group_label ที่เรียงตาม sort_order ต่ำสุดของสมาชิก
 *     · ลำดับใหม่ส่ง RPC `reorder_customer_types` เป็น "รหัสทุกตัวตามลำดับใหม่" ครั้งเดียว
 *   * Workload: ชม./คน/เดือน > 0 และ ≤ 300 ทศนิยมไม่เกิน 2 ตำแหน่ง (ตรง WL001)
 */
import { TEAM_KINDS, type TeamKind } from "@/lib/service/teamKind";

export const CONFIRM_PHRASE = "ยืนยันแก้ไข";

/** เทียบชื่อซ้ำ: ไม่สนช่องว่าง/ตัวพิมพ์ */
export function normName(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

// ---------------------------------------------------------------------------
// Workload
// ---------------------------------------------------------------------------

export const WORKLOAD_MAX = 300;

export function validateWorkload(hours: number | null): string | null {
  if (hours === null) return "กรอกเป็นตัวเลข";
  if (hours <= 0 || hours > WORKLOAD_MAX) return `ต้องมากกว่า 0 และไม่เกิน ${WORKLOAD_MAX} ชม./คน/เดือน`;
  if (Math.abs(hours * 100 - Math.round(hours * 100)) > 1e-6) return "ทศนิยมได้ไม่เกิน 2 ตำแหน่ง";
  return null;
}

// ---------------------------------------------------------------------------
// ทีม
// ---------------------------------------------------------------------------

export type TeamRow = {
  id: string;
  code: string;
  name: string;
  kind: TeamKind;
  isSystem: boolean;
  isActive: boolean;
  headcount: number;
  /** จำนวนสัญญาที่ใช้งานอยู่ผูกกับทีมนี้ (null = อ่านไม่ได้) */
  activeContracts: number | null;
  /** เกณฑ์ Workload ที่ตั้งเฉพาะทีม (teams.workload_hours) · null = ใช้ค่ากลาง */
  workloadHours: number | null;
  /** ค่าที่ใช้จริง จาก RPC `team_workload_hours` (ห้ามคิดเอง) · null = อ่านไม่ได้ */
  effectiveWorkloadHours: number | null;
};

// ---------------------------------------------------------------------------
// เกณฑ์ Workload รายทีม (DECISIONS 2.88 · BE M42)
//   teams.workload_hours NULL = ใช้ค่ากลาง · บันทึกผ่าน RPC save_team_workload_hours เท่านั้น
// ---------------------------------------------------------------------------

/** ข้อความในตาราง: ตั้งเฉพาะทีม = แสดงค่าทีม · ไม่ตั้ง = "ใช้ค่ากลาง (N ชม.)" */
export function teamWorkloadLabel(t: Pick<TeamRow, "workloadHours" | "effectiveWorkloadHours">): {
  custom: boolean;
  text: string;
} {
  const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  if (t.workloadHours !== null) return { custom: true, text: `${fmt(t.workloadHours)} ชม.` };
  return {
    custom: false,
    text: t.effectiveWorkloadHours === null ? "ใช้ค่ากลาง" : `ใช้ค่ากลาง (${fmt(t.effectiveWorkloadHours)} ชม.)`,
  };
}

/** ช่องกรอก → ค่าที่จะส่ง: ติ๊กใช้ค่ากลาง = null · ไม่ติ๊ก = ตัวเลข (ผิด = null พร้อม error จาก validateTeamWorkloadDraft) */
export function teamWorkloadDraftValue(text: string, useCentral: boolean): number | null {
  if (useCentral) return null;
  const s = text.replace(/[,\s]/g, "");
  if (s === "" || !/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** ตรวจฟอร์ม: ใช้ค่ากลาง = ผ่านเสมอ · ไม่ใช้ = ต้องเป็นตัวเลขในช่วง (ตรง WL001 / CHECK ของ DB) */
export function validateTeamWorkloadDraft(text: string, useCentral: boolean): string | null {
  if (useCentral) return null;
  return validateWorkload(teamWorkloadDraftValue(text, false));
}

/** ตรวจ input ของ server action: null = ใช้ค่ากลาง (ผ่าน) · อื่นๆ ต้องเป็นเลขจริงในช่วง */
export function validateTeamWorkloadInput(hours: unknown): boolean {
  if (hours === null) return true;
  return typeof hours === "number" && Number.isFinite(hours) && validateWorkload(hours) === null;
}

/** แปลงผลคืนของ RPC `save_team_workload_hours` (RETURNS TABLE → array หรือ object แถวเดียว) · รูปแบบแปลก = null */
export function parseSaveTeamWorkloadResult(
  data: unknown,
): { workloadHours: number | null; effectiveHours: number } | null {
  const row: unknown = Array.isArray(data) ? data[0] : data;
  if (typeof row !== "object" || row === null) return null;
  const r = row as { workload_hours?: unknown; effective_hours?: unknown };
  const effective = r.effective_hours === null || r.effective_hours === undefined ? NaN : Number(r.effective_hours);
  if (!Number.isFinite(effective)) return null;
  if (r.workload_hours === null || r.workload_hours === undefined) return { workloadHours: null, effectiveHours: effective };
  const own = Number(r.workload_hours);
  return Number.isFinite(own) ? { workloadHours: own, effectiveHours: effective } : null;
}

/** ข้อความไทยของ error ที่มีเฉพาะการแก้เกณฑ์ทีม (TM007) · อื่นๆ ใช้ตัวแปลกลาง (WL001/AG004/TM006/42501) */
export const TM007_MESSAGE = 'ต้องยืนยันก่อนแก้เกณฑ์ Workload ของทีม — พิมพ์คำว่า "ยืนยันแก้ไข" ให้ตรง';

export const TEAM_CODE_PATTERN = /^[A-Za-z0-9]{1,4}$/;
export const TEAM_NAME_MAX = 60;
export const HEADCOUNT_MAX = 99;

export function parseHeadcount(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n <= HEADCOUNT_MAX ? n : null;
}

/** headcount 0 = "—" (ไม่ใช่ 0 คน — หารศูนย์ไม่ได้) */
export function headcountLabel(n: number): string {
  return n > 0 ? String(n) : "—";
}

export type TeamDraft = { code: string; name: string; kind: TeamKind | ""; headcount: string };
export type TeamErrors = Partial<Record<"code" | "name" | "kind" | "headcount", string>>;

export function validateTeam(
  d: TeamDraft,
  mode: "create" | "edit",
  existingCodes: readonly string[],
): TeamErrors {
  const errors: TeamErrors = {};
  if (mode === "create") {
    const code = d.code.trim();
    if (!TEAM_CODE_PATTERN.test(code)) errors.code = "รหัสทีมเป็นตัวอักษร/ตัวเลข 1–4 ตัว";
    else if (existingCodes.some((c) => c.toLowerCase() === code.toLowerCase())) {
      errors.code = "รหัสทีมนี้มีอยู่แล้ว (ไม่สนตัวพิมพ์เล็ก/ใหญ่)";
    }
  }
  const name = d.name.trim();
  if (name === "") errors.name = "กรอกชื่อ / คำอธิบายทีม";
  else if (name.length > TEAM_NAME_MAX) errors.name = `ยาวได้ไม่เกิน ${TEAM_NAME_MAX} ตัวอักษร`;
  if (d.kind === "" || !TEAM_KINDS.includes(d.kind)) errors.kind = "เลือกประเภททีม";
  if (parseHeadcount(d.headcount) === null) errors.headcount = `กรอกจำนวนเต็ม 0–${HEADCOUNT_MAX} (0 = ยังไม่ระบุ)`;
  return errors;
}

/** ทีมนี้ปิดใช้งานได้ไหม (ทีมระบบปิดไม่ได้ — DB กันซ้ำด้วย TM002) */
export function canDeactivate(t: Pick<TeamRow, "isSystem">): boolean {
  return !t.isSystem;
}

/** ปุ่มลบทีมแสดงเมื่อไม่ใช่ทีมระบบ — ว่ามีงานผูกหรือไม่ให้ DB ตัดสิน (TM001) ไม่เดาจากตัวเลขในตาราง */
export function canOfferDelete(t: Pick<TeamRow, "isSystem">): boolean {
  return !t.isSystem;
}

// ---------------------------------------------------------------------------
// ประเภทลูกค้า
// ---------------------------------------------------------------------------

export type CustomerTypeRow = {
  code: string;
  label: string;
  groupLabel: string;
  sortOrder: number;
  /** M38: false = ปิดใช้ (ไม่โผล่ใน dropdown · ลูกค้าเดิมคงค่าเดิม) */
  isActive: boolean;
  /** M38: คำอธิบาย (tooltip) ≤ 120 ตัวอักษร · null = ไม่มี */
  hint: string | null;
};
export type TypeGroup = { label: string; items: CustomerTypeRow[] };

/** จัดกลุ่มตามหมวด: ลำดับหมวด = sort_order ต่ำสุดของสมาชิก · ในหมวดเรียงตาม sort_order */
export function groupTypes(rows: readonly CustomerTypeRow[]): TypeGroup[] {
  const sorted = [...rows].sort((a, b) => a.sortOrder - b.sortOrder);
  const groups: TypeGroup[] = [];
  for (const r of sorted) {
    let g = groups.find((x) => x.label === r.groupLabel);
    if (!g) {
      g = { label: r.groupLabel, items: [] };
      groups.push(g);
    }
    g.items.push(r);
  }
  return groups;
}

/** รหัสทุกตัวตามลำดับที่หน้าจอแสดง (ส่ง RPC reorder_customer_types) */
export function flattenCodes(groups: readonly TypeGroup[]): string[] {
  return groups.flatMap((g) => g.items.map((i) => i.code));
}

/** ย้ายประเภท (gi, ii) ขึ้น/ลงในหมวดเดียวกัน — ชนขอบ = คืนค่าเดิม */
export function moveItem(groups: readonly TypeGroup[], gi: number, ii: number, delta: -1 | 1): TypeGroup[] {
  const next = groups.map((g) => ({ ...g, items: [...g.items] }));
  const items = next[gi]?.items;
  if (!items) return next;
  const j = ii + delta;
  if (j < 0 || j >= items.length) return next;
  [items[ii], items[j]] = [items[j]!, items[ii]!];
  return next;
}

export function moveGroup(groups: readonly TypeGroup[], gi: number, delta: -1 | 1): TypeGroup[] {
  const next = groups.map((g) => ({ ...g, items: [...g.items] }));
  const j = gi + delta;
  if (j < 0 || j >= next.length) return next;
  [next[gi], next[j]] = [next[j]!, next[gi]!];
  return next;
}

export const TYPE_LABEL_MAX = 60;
/** ตรง CHECK `customer_types_hint_check` (char_length ≤ 120 และต้องมีตัวอักษรที่ไม่ใช่ช่องว่าง) */
export const TYPE_HINT_MAX = 120;

/** นับเป็นจุดรหัส (code point) เหมือน char_length ของ Postgres */
export function hintLength(raw: string): number {
  return Array.from(raw).length;
}

/**
 * คำอธิบายประเภทที่จะส่ง DB: ตัดช่องว่างหัวท้าย · เว้นว่าง/ช่องว่างล้วน → null (DB ห้ามเก็บช่องว่างล้วน)
 * · ยาวเกิน 120 → "invalid" (หน้าจอแจ้งผู้ใช้ · server ปฏิเสธซ้ำ)
 */
export function normalizeHint(raw: string): { ok: true; value: string | null } | { ok: false } {
  const s = raw.trim();
  if (s === "") return { ok: true, value: null };
  return hintLength(s) > TYPE_HINT_MAX ? { ok: false } : { ok: true, value: s };
}

/**
 * ประเภทที่เลือกได้ในฟอร์มเปิดงาน/ลูกค้า: เฉพาะที่ใช้งาน + ประเภทที่เลือกอยู่ตอนนี้ (ลูกค้าเดิมที่ใช้ประเภทที่ปิดแล้วยังต้องแสดงชื่อ)
 */
export function selectableTypes<T extends { code: string; isActive: boolean }>(
  rows: readonly T[],
  currentCode: string | null | undefined,
): T[] {
  return rows.filter((r) => r.isActive || r.code === currentCode);
}

export type TypeErrors = Partial<Record<"label" | "group" | "hint", string>>;

export function validateType(
  d: { label: string; group: string; hint?: string },
  all: readonly CustomerTypeRow[],
  exceptCode?: string,
): TypeErrors {
  const errors: TypeErrors = {};
  const label = d.label.trim();
  if (label === "") errors.label = "กรอกชื่อประเภท";
  else if (label.length > TYPE_LABEL_MAX) errors.label = `ยาวได้ไม่เกิน ${TYPE_LABEL_MAX} ตัวอักษร`;
  else if (all.some((r) => r.code !== exceptCode && normName(r.label) === normName(label))) {
    errors.label = "มีประเภทชื่อนี้อยู่แล้ว (ไม่สนเว้นวรรค/ตัวพิมพ์)";
  }
  const group = d.group.trim();
  if (group === "") errors.group = "เลือกหรือกรอกชื่อหมวด";
  else if (group.length > TYPE_LABEL_MAX) errors.group = `ยาวได้ไม่เกิน ${TYPE_LABEL_MAX} ตัวอักษร`;
  if (d.hint !== undefined && !normalizeHint(d.hint).ok) errors.hint = `คำอธิบายยาวได้ไม่เกิน ${TYPE_HINT_MAX} ตัวอักษร`;
  return errors;
}

/**
 * รหัสประเภทใหม่ (PK ภาษาอังกฤษ) — ผู้ใช้ไม่เห็น/ไม่ต้องตั้ง: `ct_` + hex สุ่ม 8 ตัว
 * (ตรง `customer_types.code` text PK · ไม่ซ้ำกับของเดิม)
 */
export function newTypeCode(existing: readonly string[], random: () => number = Math.random): string {
  for (let i = 0; i < 20; i += 1) {
    const hex = Array.from({ length: 8 }, () => Math.floor(random() * 16).toString(16)).join("");
    const code = `ct_${hex}`;
    if (!existing.includes(code)) return code;
  }
  throw new Error("newTypeCode: สร้างรหัสไม่ซ้ำไม่ได้");
}

/** ใส่ประเภทใหม่ท้ายหมวดของมัน (หมวดใหม่ = ท้ายสุด) แล้วคืนรหัสทุกตัวตามลำดับ */
export function orderWithNewAtGroupEnd(
  groups: readonly TypeGroup[],
  newCode: string,
  groupLabel: string,
): string[] {
  const next = groups.map((g) => ({ label: g.label, codes: g.items.map((i) => i.code) }));
  const g = next.find((x) => x.label === groupLabel);
  if (g) g.codes.push(newCode);
  else next.push({ label: groupLabel, codes: [newCode] });
  return next.flatMap((x) => x.codes);
}
