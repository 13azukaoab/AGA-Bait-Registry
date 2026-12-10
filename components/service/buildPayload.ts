/**
 * ฟอร์ม → ข้อมูลส่ง RPC `save_service_visit(p jsonb)` — pure function
 * (ฟิลด์ครบตามหัวไฟล์ migration 20261112150000_service_works_rpc.sql)
 *
 * ใครใช้: หน้า /bait (กล่อง AG ล้วน) เรียกตรง · หน้า /service เรียกผ่าน `pointPayload.ts` (เลขจุดตามการ์ดงาน
 * → `save_service_visit_points`) ซึ่งตัด IG/IC ออกก่อนแล้วใช้ไฟล์นี้ทำส่วนกล่อง AG/หัวฟอร์ม
 *
 * Logic summary:
 *   * 1 สถานี = 1 แถวผลตรวจต่อการเข้า — "พบปลวก" กับ "เปลี่ยนไม้" ของสถานีเดียวกันรวมเป็นแถวเดียว
 *     (ส่ง 2 แถวสถานีเดียว = ON CONFLICT ซ้ำในคำสั่งเดียว → Postgres 21000)
 *   * เลขสถานีที่พิมพ์ → station id ผ่านสถานีที่ "ใช้งานอยู่" ที่โหลดมา (หาไม่เจอ = ข้อผิดพลาดของหน้าจอ ไม่ส่ง)
 *   * ปลวกสวน: `powder_points` ≥ 1 และ `bait_added_g` = null · ปลวกใต้ดิน: `powder_points` = null
 *   * "ไม่ได้ตรวจจุดนี้" = `{ station_id, checked: false }` ล้วน (ฐานข้อมูล CHECK ห้ามมีผลอื่น)
 *   * "ไม่พบปลวก" (AG) = `termite_caste: null`
 *   * งานซ่อม: แถวที่โหลดจากฐานข้อมูลส่ง id/kind/type/nos เดิมเป๊ะ (เปลี่ยนแม้นิดเดียว ฐานข้อมูลย้อนผลแล้วทำใหม่ →
 *     อาจได้ SV005) · แถวใหม่ id = uuid ที่ฟอร์มสร้างไว้ · เรียง "ไม่ใช่ฝังใหม่" ก่อน "ฝังใหม่" (กรณีหาย IG-5 แล้วฝัง IG-5 ใหม่)
 *   * สถานะจุด AG ส่งเฉพาะจุดที่เปลี่ยน (active / pending_removal / removed)
 *   * ป้ายจุดส่งเฉพาะจุดที่เปลี่ยน
 *   * เวลาส่ง HH:MM
 *   * ถอดกล่อง AG + ผลตรวจส่งครั้งเดียวได้ (M13 แก้ SV001) · กล่อง AG ใหม่ (S) ส่ง `installs` ใน works (M13)
 *   * `internal_inspection` (ตัวเลือก "ตรวจภายใน" 2 ปุ่ม · DECISIONS 2.93 + M62): ส่งทุกครั้ง · เฉพาะ routine — visit_type อื่นส่ง false เสมอ
 *     + `internal_inspection_skip_reason` ส่งทุกครั้ง (เฉพาะ routine + ไม่ได้เข้าตรวจ มีค่า · อื่น null)
 *   * (เดิม) `internal_inspection`: 
 *     (ไม่ส่งค่าค้างจากตอนเป็น routine) · ชื่อ key อยู่ที่ค่าคงที่ INTERNAL_INSPECTION_KEY จุดเดียว (เผื่อ BE M43 เปลี่ยน)
 *   * `visit_type` มาจาก `form.visitType` — ผู้เรียกกำหนดเอง (/service = routine · /bait = follow_up · แก้การเข้าเดิมคงชนิดเดิม)
 */
import { parseStationNumbers } from "@/lib/service/stationNumbers";

import { resolveBait, resolveEaten, resolvePowder } from "./bait";
import { unchangedSavedNos } from "./savedWork";
import { parseSingleNumber } from "./validate";
import type { AgPointState, FindingRow, FormState, StationRow, StationType, WorkRow } from "./types";
import { isInUse } from "./types";

/** ชื่อ key ใน payload ของ save_service_visit — แก้ที่นี่ที่เดียวถ้า BE เปลี่ยน */
export const INTERNAL_INSPECTION_KEY = "internal_inspection" as const;

/** ช่อง "ตรวจภายใน" แสดงเฉพาะการเข้าแบบบริการประจำเดือน */
export function showsInternalInspection(visitType: string): boolean {
  return visitType === "routine";
}

/** ค่าที่ส่ง: routine = ตามที่ติ๊ก · อื่นๆ = false เสมอ */
export function internalInspectionToSend(form: Pick<FormState, "visitType" | "internalInspection">): boolean | null {
  if (!showsInternalInspection(form.visitType)) return false;
  // routine: true/false ตามที่เลือก · ยังไม่เลือก (เฉพาะการเข้าเก่าที่ไม่เคยระบุ) = null — การเข้าใหม่ validate บังคับให้เลือกก่อนถึงตรงนี้
  return form.internalInspection === true ? true : form.internalInspection === false ? false : null;
}

/** สาเหตุที่ไม่ได้เข้าตรวจภายใน ที่จะส่ง: เฉพาะ routine + ไม่ได้เข้าตรวจ (ตัดช่องว่าง · ว่าง = null) */
export function internalInspectionReasonToSend(
  form: Pick<FormState, "visitType" | "internalInspection" | "internalInspectionReason">,
): string | null {
  if (!showsInternalInspection(form.visitType) || form.internalInspection !== false) return null;
  const t = (form.internalInspectionReason ?? "").trim();
  return t === "" ? null : t;
}

export interface CheckPayload {
  station_id: string;
  checked: boolean;
  termite_group: "subterranean" | "garden" | null;
  termite_caste: string | null;
  bait_added_g: number | null;
  bait_eaten_pct: number | null;
  powder_points: number | null;
  timber_replaced: boolean;
}

export interface SavePayload {
  visit_id: string;
  contract_id: string;
  visit_date: string;
  visit_type: string;
  [INTERNAL_INSPECTION_KEY]: boolean | null;
  /** กล่อง AG เดิม (ติดตั้งก่อนเข้าระบบ) — ส่งเมื่อมี หรือแก้การเข้าเดิม (มีคีย์ = ชุดทั้งหมดของการเข้านี้ · ไม่มีคีย์ = ไม่แตะ) */
  pre_existing_ag?: { id: string }[];
  /** M62: สาเหตุที่ไม่ได้เข้าตรวจภายใน (ส่งทุกครั้ง · null = ไม่มี/ไม่ใช่ routine/เข้าตรวจ) */
  internal_inspection_skip_reason: string | null;
  start_time: string;
  end_time: string;
  team_ids: string[];
  works: {
    id: string;
    kind: string;
    station_type: StationType;
    station_nos: number[];
    detail: string | null;
    /** เฉพาะ "ฝังใหม่ AG": ข้อมูลติดตั้งรายกล่อง (เหยื่อที่ใส่ + ป้ายจุด · ไม่ใช่ผลตรวจ ไม่นับ F) */
    installs?: { station_no: number; bait_added_g: number | null; point_label: string | null }[];
  }[];
  checks: (CheckPayload | { station_id: string; checked: false })[];
  station_labels: { station_id: string; point_label: string }[];
  station_statuses: { station_id: string; status: "active" | "pending_removal" | "removed" }[];
  skip_all_ag: boolean;
}

export type BuildResult = { ok: true; payload: SavePayload } | { ok: false; error: string };

const AG_STATUS_MAP = { active: "active", pending_removal: "pending_removal", removed: "removed" } as const;

function stationKey(type: StationType, no: number): string {
  return `${type}-${no}`;
}

export function buildPayload(
  form: FormState,
  contractId: string,
  stations: readonly StationRow[],
): BuildResult {
  const idByKey = new Map<string, string>();
  for (const s of stations) {
    if (s.no !== null && isInUse(s.status)) idByKey.set(stationKey(s.type, s.no), s.id);
  }
  const lookup = (type: StationType, no: number): string | null => idByKey.get(stationKey(type, no)) ?? null;

  const merged = new Map<string, CheckPayload>();
  const ensure = (id: string): CheckPayload => {
    let c = merged.get(id);
    if (!c) {
      c = {
        station_id: id,
        checked: true,
        termite_group: null,
        termite_caste: null,
        bait_added_g: null,
        bait_eaten_pct: null,
        powder_points: null,
        timber_replaced: false,
      };
      merged.set(id, c);
    }
    return c;
  };

  // ---------- พบปลวก ----------
  for (const f of form.findings) {
    const no = parseSingleNumber(f.noText);
    if (no === null) return { ok: false, error: `เลขสถานี "${f.noText}" ไม่ถูกต้อง` };
    const id = lookup(f.type, no);
    if (!id) return { ok: false, error: `ไม่พบสถานี ${f.type}-${no} ที่ใช้งานอยู่` };
    const err = fillFindingResult(ensure(id), f, `สถานี ${f.type}-${no}`);
    if (err) return { ok: false, error: err };
  }

  // ---------- เปลี่ยนไม้ (รวมเข้าแถวเดียวกับสถานีเดียวกัน) ----------
  for (const t of form.timbers) {
    const parsed = parseStationNumbers(t.noText);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    for (const no of parsed.numbers) {
      const id = lookup(t.type, no);
      if (!id) return { ok: false, error: `ไม่พบสถานี ${t.type}-${no} ที่ใช้งานอยู่` };
      ensure(id).timber_replaced = true;
    }
  }

  // ---------- กล่อง AG ----------
  const checks: SavePayload["checks"] = [...merged.values()];
  const labels: SavePayload["station_labels"] = [];
  const statuses: SavePayload["station_statuses"] = [];

  for (const p of form.ag) {
    const trimmed = p.label.trim();
    if (trimmed !== p.labelDb.trim()) labels.push({ station_id: p.stationId, point_label: trimmed });

    const status = agStatusToSend(p);
    if (status) statuses.push({ station_id: p.stationId, status });

    if (form.skipAllAg) continue; // ฐานข้อมูลใส่แถว "ไม่ได้ตรวจ" ให้ทุกจุดเอง
    // ถอดไว้ในการเข้านี้โดยไม่มีผลตรวจ และยังเป็น "ถอดแล้ว": ไม่ส่งแถวผลตรวจ (ฐานข้อมูลไม่รับผลตรวจของกล่องที่ถอดแล้ว SV001)
    if (p.removedNoCheck && p.statusChoice === "removed") continue;
    if (p.skip) {
      checks.push({ station_id: p.stationId, checked: false });
      continue;
    }
    const bait = resolveBait(p.baitSelect, p.baitCustom);
    if (bait.status !== "ok") return { ok: false, error: `กล่อง AG จุดที่ ${p.no ?? "?"} ยังไม่ได้ระบุปริมาณเหยื่อ` };
    if (p.caste === "") return { ok: false, error: `กล่อง AG จุดที่ ${p.no ?? "?"} ยังไม่ได้เลือกสัดส่วนปลวก` };
    checks.push({
      station_id: p.stationId,
      checked: true,
      termite_group: null,
      termite_caste: p.caste === "none" ? null : p.caste,
      bait_added_g: bait.grams,
      bait_eaten_pct: resolveEaten(p.eaten),
      powder_points: null,
      timber_replaced: false,
    });
  }

  // ---------- งานซ่อม / ฝังเพิ่ม ----------
  const works: SavePayload["works"] = [];
  for (const w of form.works) {
    const savedNos = unchangedSavedNos(w);
    const parsed = savedNos ? { ok: true as const, numbers: savedNos } : parseStationNumbers(w.noText);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (parsed.numbers.length === 0) return { ok: false, error: "งานซ่อมมีแถวที่ยังไม่ได้พิมพ์เลขสถานี" };
    const detail = w.detail.trim();
    const item: SavePayload["works"][number] = {
      id: w.id,
      kind: w.kind,
      station_type: w.type,
      station_nos: parsed.numbers,
      detail: detail === "" ? null : detail,
    };
    if (w.kind === "added" && w.type === "AG") item.installs = installsOf(w, parsed.numbers);
    works.push(item);
  }
  // ไม่ใช่ฝังใหม่ ก่อน ฝังใหม่ (sort เสถียร — คงลำดับเดิมในกลุ่ม)
  works.sort((a, b) => Number(a.kind === "added") - Number(b.kind === "added"));

  return {
    ok: true,
    payload: {
      visit_id: form.visitId,
      contract_id: contractId,
      visit_date: form.visitDate,
      visit_type: form.visitType,
      [INTERNAL_INSPECTION_KEY]: internalInspectionToSend(form),
      internal_inspection_skip_reason: internalInspectionReasonToSend(form),
      start_time: form.timeIn,
      end_time: form.timeOut,
      team_ids: [...new Set(form.teamIds)],
      works,
      checks,
      station_labels: labels,
      station_statuses: statuses,
      skip_all_ag: form.skipAllAg,
      ...preExistingKey(form),
    },
  };
}

/** `pre_existing_ag` ของฟอร์ม: ส่งเมื่อมีกล่องเดิม หรือเป็นการแก้การเข้าเดิม (ส่ง [] = เอากล่องเดิมของการเข้านี้ออก) */
function preExistingKey(form: Pick<FormState, "ag" | "isExisting">): { pre_existing_ag?: { id: string }[] } {
  const ids = form.ag.filter((p) => p.preExisting).map((p) => ({ id: p.stationId }));
  return ids.length > 0 || form.isExisting ? { pre_existing_ag: ids } : {};
}

/** ช่องผลตรวจที่ "พบปลวก" เติม (ใช้ร่วมกับ point_checks ของ pointPayload.ts) */
export interface FindingResultFields {
  termite_group: "subterranean" | "garden" | null;
  bait_added_g: number | null;
  bait_eaten_pct: number | null;
  powder_points: number | null;
}

/**
 * เติมผล "พบปลวก" 1 แถวลงผลตรวจ · ปลวกใต้ดิน = เหยื่อ + % กิน (powder = null) · ปลวกสวน = เคมีผง (เหยื่อ = null)
 * คืนข้อความ error (ขึ้นต้นด้วย `label`) หรือ null ถ้าครบ
 */
export function fillFindingResult(target: FindingResultFields, f: FindingRow, label: string): string | null {
  if (f.group === "") return `${label} ยังไม่ได้เลือกชนิดปลวก`;
  target.termite_group = f.group;
  if (f.group === "subterranean") {
    const bait = resolveBait(f.baitSelect, f.baitCustom);
    if (bait.status !== "ok") return `${label} ยังไม่ได้ระบุปริมาณเหยื่อ`;
    target.bait_added_g = bait.grams;
    target.bait_eaten_pct = resolveEaten(f.eaten);
    target.powder_points = null;
  } else {
    const powder = resolvePowder(f.powderText);
    if (powder.status !== "ok") return `${label} ยังไม่ได้ระบุจำนวนจุดเคมีผง`;
    target.powder_points = powder.points;
    target.bait_added_g = null;
    target.bait_eaten_pct = null;
  }
  return null;
}

/** ข้อมูลติดตั้งของกล่อง AG ที่ติดใหม่ (ทุกเลขในแถวใช้เหยื่อ/ป้ายเดียวกัน) — ไม่มี % กิน */
function installsOf(w: WorkRow, numbers: readonly number[]) {
  const bait = resolveBait(w.baitSelect ?? "", w.baitCustom ?? "");
  const label = (w.label ?? "").trim();
  return numbers.map((n) => ({
    station_no: n,
    bait_added_g: bait.status === "ok" ? bait.grams : null,
    point_label: label === "" ? null : label,
  }));
}

/** สถานะที่ต้องส่ง (null = ไม่เปลี่ยน/ไม่ส่ง) */
function agStatusToSend(p: AgPointState): "active" | "pending_removal" | "removed" | null {
  if (p.statusChoice === "locked") return null;
  const next = AG_STATUS_MAP[p.statusChoice];
  if (next === p.statusDb) return null;
  return next;
}
