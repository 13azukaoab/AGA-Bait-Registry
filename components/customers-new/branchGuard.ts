/**
 * ด่านสาขาของหน้าเปิดงาน (M70) — ตัวช่วยแบบ pure function (เทสได้ ไม่แตะ DB)
 *
 * Logic summary:
 *   * เปิดงานได้เฉพาะสาขา "ส่วนกลาง" (division = central) หรือสาขาที่อยู่ใน HUB (branches.hub ไม่ว่าง)
 *     ตัวเลือกสาขาตอนเปิดงานใหม่กรองด้วย `jobOpeningBranches` และจัดกลุ่ม ส่วนกลาง / HUB.ขอนแก่น / HUB.ภูเก็ต
 *     (ด่านจริงอยู่ที่ DB: BR001 · ที่นี่แค่ช่วยไม่ให้เลือกผิด)
 *   * ย้ายสาขาลูกค้า = RPC `move_customer_branch` (ย้ายทั้งลูกค้า → ทุกสัญญาของลูกค้าเปลี่ยนสาขาตาม)
 *     - ใครเห็นปุ่ม/ช่อง: เจ้าของ/OM (host ตำแหน่ง owner/om) ทุกสาขา · admin เมื่อสาขาเดิมอยู่ในขอบเขต
 *       (และเลือกได้เฉพาะสาขาปลายทางที่อยู่ในขอบเขตด้วย) · role อื่น = ไม่เห็น (DB ตอบ 42501)
 *     - เหตุผลบังคับ 1–500 ตัวอักษร · `p_force` ส่งเฉพาะเจ้าของ/OM ตอนยืนยันข้ามเดือนที่ปิดแล้ว (admin ส่งไปก็ไม่มีผล)
 *     - บันทึกแถวที่แก้: ย้ายสาขาก่อน แล้วค่อยบันทึกส่วนอื่น (save_job_opening ปฏิเสธการเปลี่ยนสาขา = AG006)
 *   * `describeMoveError` แปลง error ของ RPC เป็นไทย + บอกว่าต้องทำอะไรต่อ (ยืนยันข้ามเดือนปิด / ดูชื่อซ้ำ)
 */
import { isOwnerOrOmProfile } from "@/lib/auth/ownerOm";
import { monthLabel } from "@/lib/service/months";

import type { BranchOption } from "./branchMatch";

// ---------- สาขาที่เปิดงานได้ + จัดกลุ่ม ----------

/** สาขานี้เปิดงานในระบบทะเบียนได้ไหม (ตรง `branch_opens_jobs` ฝั่ง DB — ไม่รวมเรื่อง is_active เพราะโหลดเฉพาะสาขาที่ใช้งานอยู่แล้ว) */
export function branchOpensJobs(b: Pick<BranchOption, "division" | "hub">): boolean {
  return b.division === "central" || (b.hub !== undefined && b.hub !== null && b.hub !== "");
}

/** ตัวเลือกสาขาสำหรับเปิดงานใหม่ */
export function jobOpeningBranches<T extends Pick<BranchOption, "division" | "hub">>(branches: readonly T[]): T[] {
  return branches.filter(branchOpensJobs);
}

export const CENTRAL_GROUP_LABEL = "ส่วนกลาง";
/** ลำดับกลุ่มในรายการ */
export const BRANCH_GROUP_ORDER: readonly string[] = [CENTRAL_GROUP_LABEL, "HUB.ขอนแก่น", "HUB.ภูเก็ต"];

/** ป้ายกลุ่มของสาขา: ส่วนกลาง · ชื่อ HUB · null = ไม่เปิดงาน (ไม่อยู่ในกลุ่มไหน) */
export function branchGroupLabel(b: Pick<BranchOption, "division" | "hub">): string | null {
  if (b.division === "central") return CENTRAL_GROUP_LABEL;
  return b.hub ? b.hub : null;
}

export interface BranchGroup<T> {
  label: string;
  branches: T[];
}

/** จัดกลุ่มตามลำดับ ส่วนกลาง → HUB.ขอนแก่น → HUB.ภูเก็ต (กลุ่มว่างไม่แสดง · สาขาที่ไม่เปิดงานไม่ถูกใส่) · ลำดับในกลุ่มคงเดิม */
export function groupBranches<T extends Pick<BranchOption, "division" | "hub">>(branches: readonly T[]): BranchGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const b of branches) {
    const label = branchGroupLabel(b);
    if (label === null) continue;
    map.set(label, [...(map.get(label) ?? []), b]);
  }
  const known = BRANCH_GROUP_ORDER.filter((l) => map.has(l));
  // HUB ใหม่ที่ยังไม่อยู่ในลำดับ — ต่อท้ายตามชื่อ (ไม่ทำให้สาขาหาย)
  const extra = [...map.keys()].filter((l) => !BRANCH_GROUP_ORDER.includes(l)).sort();
  return [...known, ...extra].map((label) => ({ label, branches: map.get(label)! }));
}

/** เรียงรายการให้ติดกลุ่มกัน (ใช้กับรายการที่กรอง/เดาคำแล้ว) — ลำดับในกลุ่มคงเดิม */
export function sortByBranchGroup<T extends Pick<BranchOption, "division" | "hub">>(branches: readonly T[]): T[] {
  return groupBranches(branches).flatMap((g) => g.branches);
}

// ---------- สิทธิ์ย้ายสาขา ----------

export interface MoveProfile {
  role: string;
  positionCode: string | null | undefined;
  /** division_scope ของบัญชี (ใช้กับ admin) */
  divisionScope: readonly string[];
}

export function isOwnerOrOm(p: Pick<MoveProfile, "role" | "positionCode">): boolean {
  return isOwnerOrOmProfile({ role: p.role, positionCode: p.positionCode });
}

/** หน่วยงานของสาขาอยู่ในขอบเขตของบัญชีไหน (ตรง `branch_in_scope`) */
function inScope(p: MoveProfile, b: Pick<BranchOption, "division"> | null | undefined): boolean {
  return !!b?.division && p.divisionScope.includes(b.division);
}

/** เห็น/แก้ช่องสาขาตอนแก้แถวได้ไหม — เจ้าของ/OM ทุกสาขา · admin เมื่อสาขาเดิมอยู่ในขอบเขต · อื่นๆ ไม่ */
export function canMoveFromBranch(p: MoveProfile, from: Pick<BranchOption, "division"> | null | undefined): boolean {
  if (isOwnerOrOm(p)) return true;
  return p.role === "admin" && inScope(p, from);
}

/** สาขาปลายทางที่เลือกได้: เปิดงานได้ + (admin) อยู่ในขอบเขต */
export function moveTargetBranches<T extends Pick<BranchOption, "division" | "hub">>(p: MoveProfile, branches: readonly T[]): T[] {
  const open = jobOpeningBranches(branches);
  return isOwnerOrOm(p) ? open : open.filter((b) => inScope(p, b));
}

// ---------- ตรวจ/สร้างคำขอย้าย ----------

export const MOVE_REASON_MAX = 500;

/** ข้อความเตือนว่าย้ายลูกค้าทั้งราย (ใช้ใต้ช่องสาขา + ในกล่องยืนยัน) */
export const MOVE_SCOPE_NOTICE = "ย้ายสาขาของลูกค้า — ทุกสัญญาของลูกค้ารายนี้จะเปลี่ยนสาขาตามทั้งหมด (ไม่ใช่แค่ใบนี้)";
export const MOVE_FORCE_WARNING = "ต้องสั่งคำนวณ snapshot ใหม่ของเดือนที่ปิดแล้ว";

/** เหตุผลต้องมี 1–500 ตัวอักษร (หลังตัดช่องว่างหัวท้าย) · null = ใช้ได้ */
export function validateMoveReason(reason: string): string | null {
  const t = reason.trim();
  if (t === "") return "ใส่เหตุผลที่ย้ายสาขา";
  if (t.length > MOVE_REASON_MAX) return `เหตุผลยาวเกิน ${MOVE_REASON_MAX} ตัวอักษร`;
  return null;
}

/**
 * ตัดสินว่าแถวที่แก้ต้องย้ายสาขาไหม จากชื่อสาขาที่พิมพ์/เลือก
 *   none = ไม่ได้เปลี่ยน · invalid = ชื่อไม่ตรงสาขาที่เลือกย้ายไปได้ · move = ย้ายไป `target`
 */
export type MoveIntent =
  | { kind: "none" }
  | { kind: "invalid"; message: string }
  | { kind: "move"; target: BranchOption };

export function resolveMoveIntent(
  p: MoveProfile,
  current: { branchId: string; division?: string },
  typedBranch: string,
  allBranches: readonly BranchOption[],
  resolve: (input: string, branches: readonly BranchOption[]) => BranchOption | null,
): MoveIntent {
  if (!canMoveFromBranch(p, current)) return { kind: "none" };
  const typed = typedBranch.trim();
  if (typed === "") return { kind: "invalid", message: "เลือกสาขาปลายทางจากรายการ" };
  const hit = resolve(typed, allBranches);
  if (hit && hit.id === current.branchId) return { kind: "none" };
  const target = hit ? moveTargetBranches(p, [hit])[0] : undefined;
  if (!target) {
    return {
      kind: "invalid",
      message: hit
        ? "ย้ายไปสาขานี้ไม่ได้ — เลือกได้เฉพาะสาขาส่วนกลาง/HUB" + (isOwnerOrOm(p) ? "" : " ที่อยู่ในขอบเขตของบัญชี")
        : "ไม่พบสาขานี้ในรายการ — เลือกสาขาปลายทางจากรายการ",
    };
  }
  return { kind: "move", target };
}

export interface MoveParams {
  p_customer_id: string;
  p_new_branch_id: string;
  p_reason: string;
  p_force?: true;
}

/** พารามิเตอร์ RPC · `p_force` ส่งเฉพาะเมื่อผู้ใช้เป็นเจ้าของ/OM และยืนยันข้ามเดือนที่ปิดแล้ว */
export function buildMoveParams(
  p: Pick<MoveProfile, "role" | "positionCode">,
  input: { customerId: string; newBranchId: string; reason: string; force?: boolean },
): MoveParams {
  return {
    p_customer_id: input.customerId,
    p_new_branch_id: input.newBranchId,
    p_reason: input.reason.trim(),
    ...(input.force && isOwnerOrOm(p) ? { p_force: true as const } : {}),
  };
}

// ---------- แปล error ----------

export interface DbErrorShape {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

export type MoveFailureKind =
  | "reason"
  | "not_found"
  | "branch_not_allowed"
  | "duplicate"
  | "closed_months"
  | "direct_update"
  | "forbidden"
  | "unknown";

export interface MoveFailure {
  kind: MoveFailureKind;
  message: string;
  /** MV003: ลูกค้าชื่อเดียวกันที่อยู่ในสาขาปลายทางแล้ว */
  duplicates?: { id: string; name: string }[];
  /** MV002: เดือน 'YYYY-MM' ที่ปิดแล้ว */
  closedMonths?: string[];
  /** MV002 + เจ้าของ/OM = ยืนยันแล้วส่ง p_force ได้ */
  canForce?: boolean;
}

/** DETAIL ของ MV002 "2026-03,2026-04" → ['2026-03','2026-04'] (ข้ามรูปแบบที่ไม่ใช่เดือน) */
export function parseClosedMonths(details: string | null | undefined): string[] {
  return (details ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s));
}

/** DETAIL ของ MV003: JSON [{id,name}] · ผิดรูปแบบ = [] */
export function parseMoveDuplicates(details: string | null | undefined): { id: string; name: string }[] {
  if (!details) return [];
  try {
    const parsed: unknown = JSON.parse(details);
    if (!Array.isArray(parsed)) return [];
    const out: { id: string; name: string }[] = [];
    for (const item of parsed) {
      const r = item as { id?: unknown; name?: unknown } | null;
      if (r && typeof r.id === "string" && typeof r.name === "string" && r.name.trim() !== "") {
        out.push({ id: r.id, name: r.name });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function describeMoveError(error: DbErrorShape, p: Pick<MoveProfile, "role" | "positionCode">): MoveFailure {
  switch (error.code) {
    case "MV005":
      return { kind: "reason", message: `ต้องใส่เหตุผลที่ย้ายสาขา (1–${MOVE_REASON_MAX} ตัวอักษร)` };
    case "MV004":
      return { kind: "not_found", message: "ไม่พบลูกค้ารายนี้ (อาจถูกลบไปแล้ว) รีเฟรชหน้า" };
    case "BR001":
      return {
        kind: "branch_not_allowed",
        message: "สาขานี้ไม่ได้เปิดงานในระบบทะเบียน (เฉพาะส่วนกลางและ HUB) — เลือกสาขาอื่น",
      };
    case "MV003": {
      const duplicates = parseMoveDuplicates(error.details);
      const names = duplicates.map((d) => `“${d.name}”`).join(", ");
      return {
        kind: "duplicate",
        message: names
          ? `ย้ายไม่ได้ — สาขาปลายทางมีลูกค้าชื่อเดียวกันอยู่แล้ว: ${names} (ต้องรวม/เปลี่ยนชื่อก่อน)`
          : "ย้ายไม่ได้ — สาขาปลายทางมีลูกค้าชื่อเดียวกันอยู่แล้ว (ต้องรวม/เปลี่ยนชื่อก่อน)",
        duplicates,
      };
    }
    case "MV002": {
      const closedMonths = parseClosedMonths(error.details);
      const months = closedMonths.map(monthLabel).join(", ");
      const where = months ? `เดือนที่ปิดแล้ว: ${months}` : "เดือนที่ปิดแล้ว";
      if (isOwnerOrOm(p)) {
        return {
          kind: "closed_months",
          message: `ลูกค้ารายนี้มีข้อมูลใน${where} — ถ้ายืนยันย้าย ${MOVE_FORCE_WARNING}`,
          closedMonths,
          canForce: true,
        };
      }
      return {
        kind: "closed_months",
        message: `ลูกค้ารายนี้มีข้อมูลใน${where} — แอดมินย้ายเองไม่ได้ ให้แจ้งเจ้าของ/OM เป็นคนย้ายให้`,
        closedMonths,
        canForce: false,
      };
    }
    case "MV001":
      return {
        kind: "direct_update",
        message: "แก้สาขาของลูกค้าตรงๆ ไม่ได้ — ต้องย้ายผ่านปุ่มย้ายสาขา (ข้อผิดพลาดของหน้าจอ แจ้งผู้ดูแลระบบ)",
      };
    case "42501":
      return { kind: "forbidden", message: "ไม่มีสิทธิ์ย้ายสาขาลูกค้ารายนี้ — ย้ายได้เฉพาะเจ้าของ/OM หรือแอดมินที่สาขาทั้งสองอยู่ในขอบเขต" };
    default:
      return { kind: "unknown", message: "ย้ายสาขาไม่สำเร็จ ลองอีกครั้ง หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ" };
  }
}

/** ข้อความบอกผลเมื่อย้ายสำเร็จแล้วแต่บันทึกส่วนอื่นไม่สำเร็จ (บอกชัดว่าอะไรเกิดแล้ว/ยังไม่เกิด) */
export function movedButSaveFailedText(targetName: string, saveError: string): string {
  return `ย้ายลูกค้าไปสาขา ${targetName} สำเร็จแล้ว แต่บันทึกการแก้ไขส่วนอื่นของสัญญาไม่สำเร็จ — ${saveError} (แก้ส่วนอื่นแล้วกดบันทึกอีกครั้ง ไม่ต้องย้ายซ้ำ)`;
}
