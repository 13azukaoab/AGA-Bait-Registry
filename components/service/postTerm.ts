/**
 * บริการหลังหมดสัญญา (M71 · ฟีเจอร์ 1) — ส่วน pure (ไม่มี I/O) ของหน้า /service และ /bait
 *
 * Logic summary:
 *   * แหล่งความจริง = supabase/migrations/20261216100000_post_term_grants.sql (ฐานข้อมูลบังคับสิทธิ์/เงื่อนไขจริงเสมอ)
 *     ที่นี่แค่ "เดา" ล่วงหน้าเพื่อซ่อนปุ่มที่กดแล้วไม่ผ่านแน่ๆ
 *   * ใครให้/ยกเลิกสิทธิ์ได้ (`canManagePostTerm`): host (เจ้าของ/OM/PM) ทุกสาขา · recorder (หัวหน้างาน) ในขอบเขต
 *     (ขอบเขตบังคับที่ RLS/RPC — หัวหน้างานเห็นแค่สัญญาในขอบเขตอยู่แล้ว) · admin / viewer = ไม่เห็นปุ่ม
 *   * ปุ่ม "ให้สิทธิ์" (`canGrantPostTerm`): การ์ดสถานะ "จบสัญญาแล้ว" เท่านั้น + สัญญาไม่ยกเลิก (status / cancelled_at)
 *     + ไม่ปิด + ยังไม่ถูกต่ออายุ — ตรงกับด่านของ grant_post_term_service (PT008/PT009/PT010)
 *   * เลือกแถวสิทธิ์ (`pickGrantRow`): แถว usable ที่ให้ก่อนสุด (granted_at เก่าสุด = แถวที่ RPC ใช้เองเมื่อไม่ระบุ)
 *     ไม่มีแถว usable = แถวล่าสุดตาม granted_at (ไว้บอกว่าหมด/ยกเลิก) · ป้าย "เหลือ N ครั้ง" มาจากแถวที่เลือก
 *     (ไม่รวมหลายสิทธิ์ — รายการสิทธิ์ทั้งหมดแสดงแยกใต้ป้าย)
 *   * ลิงก์โหมดบันทึก (`postTermHref`): /service?post_term=<uuid สัญญา> — ใช้คีย์แยกจาก ?contract=&makeup= (โหมดชดเชย)
 *     มีแต่ UUID (PDPA) · server เลือกสิทธิ์ที่จะใช้เอง (แถว usable เก่าสุด) และตรวจซ้ำทุกเงื่อนไขก่อนเปิดฟอร์ม
 *   * payload (`buildPostTermPayload`): payload เลขจุดเดิม + post_term_grant_id · visit_type = routine เสมอ ·
 *     **ตัดคีย์ makeup_for_month ทิ้ง** (RPC ตรวจ "มีคีย์" — แม้ค่า null ก็ PT003)
 *   * ฟอร์มให้สิทธิ์ (`validateGrantInput`): จำนวนครั้ง 1–60 · เหตุผล 1–500 (บังคับ) · วันหมดสิทธิ์ไม่บังคับ ไม่ใช่วันที่ผ่านมา ·
 *     หมายเหตุ ≤ 1,000 (ฐานข้อมูลตอบ PT012 เหมือนเหตุผล จึงตรวจก่อนให้ข้อความตรงเรื่อง)
 */
import type { PostTermGrantSummary } from "@/lib/rules";
import type { UserRole } from "@/lib/db/types";

/** แถวของ view post_term_grant_balances (คอลัมน์ตาม `POST_TERM_BALANCE_COLUMNS`) */
export interface PostTermBalanceRow {
  grant_id: string;
  contract_id: string;
  visits_granted: number;
  used: number;
  remaining: number;
  valid_until: string | null;
  revoked_at: string | null;
  granted_by: string | null;
  granted_at: string;
  reason: string;
  usable: boolean;
}

export const POST_TERM_BALANCE_COLUMNS =
  "grant_id, contract_id, visits_granted, used, remaining, valid_until, revoked_at, granted_by, granted_at, reason, usable";

/** ค่าคงที่ของด่านฐานข้อมูล */
export const GRANT_VISITS_MIN = 1;
export const GRANT_VISITS_MAX = 60;
export const GRANT_REASON_MAX = 500;
export const GRANT_NOTE_MAX = 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: string | null | undefined): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

// ───────────────────────── สิทธิ์ / การมองเห็น ─────────────────────────

/** ให้ / ยกเลิกสิทธิ์ได้ (host ทุกสาขา · recorder ในขอบเขต — ขอบเขตบังคับที่ฐานข้อมูล) */
export function canManagePostTerm(role: UserRole | null | undefined): boolean {
  return role === "host" || role === "recorder";
}

export interface GrantableContract {
  /** รหัสสถานะจาก contractServiceState */
  stateCode: string;
  /** contracts.status */
  status: string;
  /** contracts.cancelled_at มีค่า */
  cancelled: boolean;
  /** มีสัญญาต่ออายุที่ยังไม่ยกเลิก (ไม่รู้ = false → ฐานข้อมูลตัดสิน PT009) */
  renewed: boolean;
}

/** แสดงปุ่ม "ให้สิทธิ์บริการหลังหมดสัญญา" ไหม */
export function canGrantPostTerm(role: UserRole | null | undefined, c: GrantableContract): boolean {
  if (!canManagePostTerm(role)) return false;
  if (c.stateCode !== "ended") return false;
  if (c.status === "cancelled" || c.cancelled || c.status === "closed") return false;
  return !c.renewed;
}

/** แสดงปุ่ม "ยกเลิกสิทธิ์" ของแถวนี้ไหม (ยกเลิกแล้วไม่แสดง) */
export function canRevokeGrant(role: UserRole | null | undefined, row: Pick<PostTermBalanceRow, "revoked_at">): boolean {
  return canManagePostTerm(role) && row.revoked_at === null;
}

// ───────────────────────── เลือกแถวสิทธิ์ ─────────────────────────

const byGrantedAt = (a: PostTermBalanceRow, b: PostTermBalanceRow) =>
  a.granted_at < b.granted_at ? -1 : a.granted_at > b.granted_at ? 1 : a.grant_id.localeCompare(b.grant_id);

/** แถว usable ที่ให้ก่อนสุด (แถวที่ RPC ใช้เอง) · ไม่มี = แถวล่าสุด · ไม่มีแถว = null */
export function pickGrantRow(rows: readonly PostTermBalanceRow[] | null | undefined): PostTermBalanceRow | null {
  if (!rows || rows.length === 0) return null;
  const sorted = [...rows].sort(byGrantedAt);
  return sorted.find((r) => r.usable && r.remaining > 0) ?? (sorted[sorted.length - 1] as PostTermBalanceRow);
}

/** แถวที่เลือก → ข้อมูลเข้า contractServiceState */
export function toGrantSummary(row: PostTermBalanceRow | null): PostTermGrantSummary | null {
  if (!row) return null;
  return { remaining: row.remaining, validUntil: row.valid_until ?? undefined, revoked: row.revoked_at !== null };
}

/** ใช้บันทึกได้ไหม (ตามที่ view ตัดสิน + ยังเหลือ) */
export function isGrantUsable(row: PostTermBalanceRow | null | undefined): row is PostTermBalanceRow {
  return Boolean(row && row.usable && row.remaining > 0);
}

/** แถวของสัญญาเดียว เรียงเก่า→ใหม่ */
export function grantsOfContract(rows: readonly PostTermBalanceRow[], contractId: string): PostTermBalanceRow[] {
  return rows.filter((r) => r.contract_id === contractId).sort(byGrantedAt);
}

// ───────────────────────── ข้อความ ─────────────────────────

function dmy(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** ป้าย "เหลือ N ครั้ง (หมด dd/mm/yyyy)" · ไม่มีวันหมดสิทธิ์ = ไม่ต่อท้าย */
export function grantBadgeText(row: Pick<PostTermBalanceRow, "remaining" | "valid_until">): string {
  return `เหลือ ${row.remaining} ครั้ง${row.valid_until ? ` (หมด ${dmy(row.valid_until)})` : ""}`;
}

/** สถานะสั้นของสิทธิ์ 1 แถว (ในรายการสิทธิ์) */
export function grantStatusText(row: PostTermBalanceRow, today: string): string {
  if (row.revoked_at !== null) return "ยกเลิกแล้ว";
  if (row.remaining <= 0) return "ใช้ครบแล้ว";
  if (row.valid_until && row.valid_until < today) return "หมดอายุแล้ว";
  if (!row.usable) return "ใช้ไม่ได้ (สัญญาปิด/ยกเลิก/ต่ออายุแล้ว)";
  return grantBadgeText(row);
}

// ───────────────────────── ลิงก์โหมดบันทึก ─────────────────────────

export const POST_TERM_PARAM = "post_term";

export function postTermHref(contractId: string): string | null {
  if (!isUuid(contractId)) return null;
  return `/service?${new URLSearchParams({ [POST_TERM_PARAM]: contractId }).toString()}`;
}

/** ค่า ?post_term= → id สัญญา · ไม่ใช่ UUID = null */
export function parsePostTermParam(v: string | null | undefined): string | null {
  return isUuid(v) ? v : null;
}

export type PostTermBlockReason =
  | "not_found"
  | "forbidden"
  | "cancelled"
  | "closed"
  | "renewed"
  | "in_term"
  | "no_stations"
  | "no_grant"
  | "load_error";

export const POST_TERM_BLOCK_MESSAGE: Record<PostTermBlockReason, { title: string; body: string }> = {
  not_found: {
    title: "ไม่พบสัญญาที่ต้องการ",
    body: "ลิงก์ไม่ถูกต้อง หรือสัญญานี้อยู่นอกขอบเขตของบัญชี — ระบบจึงไม่เปิดรายอื่นแทน กลับไปค้นหาสัญญาในหน้าลงข้อมูลทำบริการ",
  },
  forbidden: { title: "บัญชีนี้บันทึกบริการไม่ได้", body: "บันทึกบริการหลังหมดสัญญาได้เฉพาะ Host และหัวหน้างาน" },
  cancelled: { title: "สัญญายกเลิกแล้ว", body: "สัญญาที่ยกเลิกแล้วใช้สิทธิ์บริการหลังหมดสัญญาไม่ได้" },
  closed: { title: "สัญญาปิดแล้ว", body: "ต้องเปิดสัญญาก่อนจึงใช้สิทธิ์บริการหลังหมดสัญญาได้" },
  renewed: { title: "สัญญาต่ออายุแล้ว", body: "สัญญาที่ต่ออายุแล้วใช้สิทธิ์บริการหลังหมดสัญญาไม่ได้ — บันทึกบริการที่สัญญาใหม่" },
  in_term: {
    title: "สัญญายังอยู่ในเดือนบริการ",
    body: "เดือนนี้ยังอยู่ในช่วงสัญญา ให้บันทึกเป็นบริการประจำเดือนตามปกติ",
  },
  no_stations: { title: "ต้องตั้งค่าสถานีก่อน", body: "สัญญานี้ยังไม่ได้ตั้งจำนวนสถานี — ตั้งสถานีก่อน แล้วค่อยบันทึกบริการหลังหมดสัญญา" },
  no_grant: {
    title: "ไม่มีสิทธิ์บริการหลังหมดสัญญาที่ใช้ได้",
    body: "สิทธิ์ของสัญญานี้ใช้ครบแล้ว หมดอายุ หรือถูกยกเลิก — ให้ Host หรือหัวหน้างานให้สิทธิ์ใหม่จากผลค้นหาสัญญา",
  },
  load_error: { title: "โหลดข้อมูลไม่สำเร็จ", body: "ลองรีเฟรชหน้า หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ" },
};

// ───────────────────────── payload ─────────────────────────

/**
 * payload ของ save_post_term_visit: payload เลขจุดเดิม + post_term_grant_id · visit_type = routine ·
 * ไม่มีคีย์ makeup_for_month เลย (RPC ตรวจการมีคีย์)
 */
export function buildPostTermPayload<P extends { visit_type: string }>(
  payload: P,
  grantId: string,
): Omit<P, "makeup_for_month"> & { visit_type: "routine"; post_term_grant_id: string } {
  const copy: Record<string, unknown> = { ...payload };
  delete copy.makeup_for_month;
  return { ...(copy as Omit<P, "makeup_for_month">), visit_type: "routine", post_term_grant_id: grantId };
}

// ───────────────────────── ฟอร์มให้สิทธิ์ ─────────────────────────

export interface GrantInput {
  visitsText: string;
  reason: string;
  /** 'YYYY-MM-DD' หรือ '' */
  validUntil: string;
  note: string;
}

export interface GrantArgs {
  p_contract_id: string;
  p_visits: number;
  p_reason: string;
  p_valid_until: string | null;
  p_note: string | null;
}

export type GrantValidation = { ok: true; args: GrantArgs } | { ok: false; errors: string[] };

export function validateGrantInput(contractId: string, input: GrantInput, today: string): GrantValidation {
  const errors: string[] = [];
  const visitsText = input.visitsText.trim();
  const visits = /^\d+$/.test(visitsText) ? Number(visitsText) : NaN;
  if (!Number.isInteger(visits) || visits < GRANT_VISITS_MIN || visits > GRANT_VISITS_MAX) {
    errors.push(`จำนวนครั้งต้องเป็นตัวเลข ${GRANT_VISITS_MIN}–${GRANT_VISITS_MAX}`);
  }
  const reason = input.reason.trim();
  if (reason === "") errors.push("กรุณาใส่เหตุผล");
  else if (reason.length > GRANT_REASON_MAX) errors.push(`เหตุผลยาวเกิน ${GRANT_REASON_MAX} ตัวอักษร`);
  const validUntil = input.validUntil.trim();
  if (validUntil !== "" && validUntil < today) errors.push("วันหมดสิทธิ์เป็นวันที่ผ่านมาแล้ว");
  const note = input.note.trim();
  if (note.length > GRANT_NOTE_MAX) errors.push(`หมายเหตุยาวเกิน ${GRANT_NOTE_MAX.toLocaleString("en-US")} ตัวอักษร`);
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    args: {
      p_contract_id: contractId,
      p_visits: visits,
      p_reason: reason,
      p_valid_until: validUntil === "" ? null : validUntil,
      p_note: note === "" ? null : note,
    },
  };
}

/** เหตุผลยกเลิกสิทธิ์ (บังคับ 1–500) · null = ผ่าน */
export function validateRevokeReason(reason: string): string | null {
  const t = reason.trim();
  if (t === "") return "กรุณาใส่เหตุผลที่ยกเลิกสิทธิ์";
  if (t.length > GRANT_REASON_MAX) return `เหตุผลยาวเกิน ${GRANT_REASON_MAX} ตัวอักษร`;
  return null;
}
