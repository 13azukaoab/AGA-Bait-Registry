/**
 * แผน + ชั้นเขียนของการนำเข้ารายชื่อผู้ขาย → ตาราง sellers (DECISIONS 2.143 · สัญญาตารางจากหมวด 2 migration 20261115420000)
 * ตัวแปลงไฟล์อยู่ที่ sellerList.ts · ฝั่งต่อ DB จริงอยู่ที่ sellerImportDb.ts · สคริปต์ scripts/import-sellers.ts
 *
 * Logic summary:
 *   1. planSellerImport (pure):
 *      - --exclude-seller: ตัดแถวที่เจ้าของสั่งตัด (ทั้งแถวปกติและแถวที่ map ไม่ได้)
 *      - --allow-null-branch: แถวที่ map สาขาไม่ได้ (เหตุผลเดียวคือ unknownBranch) → ลง branch_id = null ตามที่เจ้าของยอมรับ
 *        ห้ามใส่ null เอง: แถว unmatched ที่ไม่ได้ระบุ = blocked (dry-run แสดง · --apply หยุด)
 *      - ระบุชื่อด้วย "ชื่อ" หรือ "ชื่อ@แถว" (แถวแบบ Excel) · ชื่อที่ระบุแต่ไม่อยู่ในไฟล์ / ชื่อซ้ำหลายแถวแต่ไม่ระบุแถว /
 *        allow-null-branch กับแถวที่ map สาขาได้อยู่แล้ว หรือแถวที่ผิดเรื่องอื่นด้วย = flagErrors (หยุดทั้ง dry-run และ apply)
 *      - ชื่อสาขาไทย → branch_id จากตาราง branches ใน DB · ไม่เจอ = flagErrors
 *      - idempotent: คีย์ = ชื่อ normalize (trim/ยุบช่องว่าง/lowercase) + branch_id (null = "") — กฎเดียวกับ unique index
 *        ของ sellers · มีใน DB แล้ว = existing (ไม่เขียน) · รันซ้ำ = 0 แถวใหม่
 *   2. writeSellerPlan: insert ทีละแถว (PostgREST upsert ใช้กับ unique index แบบ expression ไม่ได้ → ไม่ใช้ upsert)
 *      · error 23505 (ชนตอนเขียน เช่น มีคนเพิ่มระหว่างรัน) = นับเป็น "มีอยู่แล้ว" ไม่ล้ม · error อื่น = หยุดทันที
 *   ⚠ ชื่อผู้ขายเป็นข้อมูลพนักงาน (ไม่ใช่ลูกค้า) · log ไฟล์เก็บแค่ตัวเลข/เลขแถว
 */
import {
  normalizeSellerName,
  sellerNameKey,
  type SellerListResult,
  type SellerPosition,
  type UnmatchedSellerRow,
} from "./sellerList";

/** แถวที่จะ insert ลง sellers (ชื่อคอลัมน์ตามสัญญาหมวด 2) */
export interface SellerInsertRow {
  name: string;
  position: SellerPosition;
  branch_id: string | null;
  source: "import";
}

export interface PlannedSeller {
  row: number;
  /** ชื่อสาขาไทย · null = ลง branch_id null ตาม --allow-null-branch */
  branch: string | null;
  insert: SellerInsertRow;
}

export interface ExistingSellerRow {
  name: string;
  branch_id: string | null;
}

export interface SellerPlanInput {
  parsed: SellerListResult;
  /** ชื่อสาขา (branches.name) → id */
  branchIds: ReadonlyMap<string, string>;
  /** sellers ที่มีอยู่ใน DB */
  existing: readonly ExistingSellerRow[];
  allowNullBranch?: readonly string[];
  excludeSeller?: readonly string[];
}

export interface SellerPlan {
  toInsert: PlannedSeller[];
  /** มีใน DB แล้ว (ไม่เขียน) */
  existing: PlannedSeller[];
  /** แถวที่ map ไม่ได้และยังไม่มีคำตัดสิน → --apply หยุด */
  blocked: UnmatchedSellerRow[];
  /** แถวที่ตัดตาม --exclude-seller */
  excluded: { row: number; name: string }[];
  /** flag/ข้อมูลผิด → หยุดทั้งหมด */
  flagErrors: string[];
}

/** แยก "ชื่อ" / "ชื่อ@แถว" */
export function parseSellerSpec(spec: string): { name: string; row: number | null } {
  const m = /^(.*)@(\d+)$/.exec(spec.trim());
  if (m) return { name: normalizeSellerName(m[1]!), row: Number(m[2]) };
  return { name: normalizeSellerName(spec), row: null };
}

/** "a,b , c" → ["a","b","c"] (ตัดค่าว่าง) */
export function splitSellerList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function existingKey(name: string, branchId: string | null): string {
  return `${sellerNameKey(name)}|${branchId ?? ""}`;
}

interface AnyRow {
  row: number;
  name: string;
}

/** หาแถวตาม spec · ผิด = ข้อความ error */
function resolveSpec(flag: string, spec: string, rows: readonly AnyRow[]): number[] | string {
  const { name, row } = parseSellerSpec(spec);
  if (name === "") return `${flag}: ค่าว่าง ("${spec}")`;
  const hits = rows.filter((r) => sellerNameKey(r.name) === sellerNameKey(name) && (row === null || r.row === row));
  if (hits.length === 0) return `${flag}: ไม่พบ "${spec}" ในไฟล์`;
  if (hits.length > 1 && row === null) {
    return `${flag}: "${name}" มี ${hits.length} แถว (${hits.map((h) => h.row).join(", ")}) — ระบุเป็น ชื่อ@แถว`;
  }
  return hits.map((h) => h.row);
}

export function planSellerImport(input: SellerPlanInput): SellerPlan {
  const { parsed } = input;
  const flagErrors: string[] = [];
  const all: AnyRow[] = [...parsed.sellers, ...parsed.unmatched];

  const excludedRows = new Set<number>();
  for (const spec of input.excludeSeller ?? []) {
    const r = resolveSpec("--exclude-seller", spec, all);
    if (typeof r === "string") flagErrors.push(r);
    else r.forEach((n) => excludedRows.add(n));
  }

  const nullBranchRows = new Set<number>();
  for (const spec of input.allowNullBranch ?? []) {
    const r = resolveSpec("--allow-null-branch", spec, all);
    if (typeof r === "string") {
      flagErrors.push(r);
      continue;
    }
    for (const n of r) {
      if (excludedRows.has(n)) {
        flagErrors.push(`--allow-null-branch: "${spec}" (แถว ${n}) อยู่ใน --exclude-seller ด้วย — เลือกอย่างใดอย่างหนึ่ง`);
        continue;
      }
      const um = parsed.unmatched.find((u) => u.row === n);
      if (!um) {
        flagErrors.push(`--allow-null-branch: "${spec}" (แถว ${n}) map สาขาได้อยู่แล้ว — เอาออกจาก flag`);
      } else if (um.reasons.some((x) => x !== "unknownBranch")) {
        flagErrors.push(`--allow-null-branch: "${spec}" (แถว ${n}) ผิดเรื่องอื่นด้วย (${um.reasons.join(", ")}) — แก้ไฟล์ก่อน`);
      } else {
        nullBranchRows.add(n);
      }
    }
  }

  const existingKeys = new Set(input.existing.map((e) => existingKey(e.name, e.branch_id)));
  const toInsert: PlannedSeller[] = [];
  const existing: PlannedSeller[] = [];
  const excluded: SellerPlan["excluded"] = [];
  const blocked: UnmatchedSellerRow[] = [];
  const planned = new Set<string>();

  const place = (p: PlannedSeller) => {
    const k = existingKey(p.insert.name, p.insert.branch_id);
    if (existingKeys.has(k)) existing.push(p);
    else if (planned.has(k)) flagErrors.push(`แถว ${p.row}: ชื่อ+สาขาซ้ำกับแถวอื่นในแผน`);
    else {
      planned.add(k);
      toInsert.push(p);
    }
  };

  for (const s of parsed.sellers) {
    if (excludedRows.has(s.row)) {
      excluded.push({ row: s.row, name: s.name });
      continue;
    }
    const id = input.branchIds.get(s.branch);
    if (!id) {
      flagErrors.push(`แถว ${s.row}: ไม่พบสาขา "${s.branch}" ในตาราง branches`);
      continue;
    }
    place({ row: s.row, branch: s.branch, insert: { name: s.name, position: s.position, branch_id: id, source: "import" } });
  }

  for (const u of parsed.unmatched) {
    if (excludedRows.has(u.row)) {
      excluded.push({ row: u.row, name: u.name });
      continue;
    }
    if (nullBranchRows.has(u.row)) {
      // เหตุผลเดียวคือ unknownBranch (ตรวจแล้วข้างบน) → ชื่อ/ตำแหน่งถูกต้อง
      const position = u.positionRaw.toLowerCase().replace(/\.$/, "") === "am" ? "AM" : "Sale";
      place({ row: u.row, branch: null, insert: { name: u.name, position, branch_id: null, source: "import" } });
      continue;
    }
    blocked.push(u);
  }

  return { toInsert, existing, blocked, excluded, flagErrors };
}

/** พร้อมเขียนหรือไม่ (ไม่มี flag ผิด และไม่มีแถวค้างตัดสิน) */
export function sellerPlanBlockers(plan: SellerPlan): string[] {
  const out = [...plan.flagErrors];
  if (plan.blocked.length > 0) {
    out.push(
      `มี ${plan.blocked.length} แถวที่ map ไม่ได้และยังไม่มีคำตัดสิน (แถว ${plan.blocked.map((b) => b.row).join(", ")}) — ใช้ --allow-null-branch หรือ --exclude-seller ตามที่เจ้าของตัดสิน`,
    );
  }
  return out;
}

// ---------------------------------------------------------------------
// ชั้นเขียน
// ---------------------------------------------------------------------

export interface DbErrorLike {
  code?: string;
  message: string;
}

/** สิ่งที่ชั้นเขียนต้องการ (ตัวจริง = sellerImportDb.ts · เทส = client ปลอม) */
export interface SellerWriter {
  insert(row: SellerInsertRow): Promise<{ error: DbErrorLike | null }>;
}

export interface SellerWriteResult {
  inserted: number;
  /** ชน unique ตอนเขียน (23505) = มีอยู่แล้ว */
  conflictExisting: number[];
}

export async function writeSellerPlan(writer: SellerWriter, plan: SellerPlan): Promise<SellerWriteResult> {
  const blockers = sellerPlanBlockers(plan);
  if (blockers.length > 0) throw new Error(`หยุด: ${blockers.join(" · ")}`);
  const res: SellerWriteResult = { inserted: 0, conflictExisting: [] };
  for (const p of plan.toInsert) {
    const { error } = await writer.insert(p.insert);
    if (!error) {
      res.inserted++;
      continue;
    }
    if (error.code === "23505") {
      res.conflictExisting.push(p.row);
      continue;
    }
    throw new Error(
      `เขียน sellers แถว ${p.row} ไม่สำเร็จ: ${error.code ? `[${error.code}] ` : ""}${error.message} (เขียนไปแล้ว ${res.inserted} แถว · รันซ้ำได้ แถวที่มีแล้วจะถูกข้าม)`,
    );
  }
  return res;
}

/** สรุปตัวเลข (ไม่มีชื่อ) สำหรับ log/คำยืนยัน */
export function summarizeSellerPlan(plan: SellerPlan) {
  return {
    toInsert: plan.toInsert.length,
    toInsertNullBranch: plan.toInsert.filter((p) => p.insert.branch_id === null).length,
    existing: plan.existing.length,
    blocked: plan.blocked.map((b) => ({ row: b.row, reasons: b.reasons })),
    excludedRows: plan.excluded.map((e) => e.row),
    flagErrors: plan.flagErrors.length,
  };
}
