/**
 * นำเข้า "งานเปิดใหม่" จากรายการให้แอดมินคีย์ (ไฟล์เปิดงาน 27 พ.ย. 2569 · DECISIONS 2.135 "นำเข้าเองเลย")
 * ส่วน pure (ไม่แตะ DB / ไฟล์) — อ่านแถว → ตรวจด้วยกฎเดียวกับหน้าเปิดงาน → แผนนำเข้า + รายงาน (ไม่มีข้อมูลลูกค้า)
 * ชั้นเขียน DB: jobOpeningDbImport.ts · อ่านไฟล์: jobOpeningFiles.ts · CLI: scripts/import-job-openings.ts
 *
 * Logic summary:
 *   1. แถวเข้า = ชีต "คีย์เข้าระบบ" (HQ · 135 แถว) + 5 แถวจากชีต "ต้องแก้" (ลำดับ 36 38 39 41 45 · วันที่อ่านไม่ออก)
 *      หัวตารางภาษาไทยตามไฟล์ (หาคอลัมน์ด้วยชื่อ · ขาดคอลัมน์ = หยุด) · คีย์ของแถว = เลขที่สัญญา (ซ้ำในชุด = ไม่ผ่าน)
 *   2. แปลงค่าแบบไม่เดา:
 *      - วันเริ่ม อ่านไม่ออก = ไม่ผ่าน · วันสิ้นสุด อ่านไม่ออก = คิดจากสูตร วันเริ่ม + ระยะ − 1 วัน (CLAUDE.md กฎ 5) + บันทึกไว้
 *      - วันที่รับ Mail / วันที่บริการ อ่านไม่ออก = เว้นว่าง (ช่องไม่บังคับ) + บันทึกไว้
 *      - เวลาบริการ: อ่านไม่ออก / ไม่มีวันที่บริการ (CHECK contracts_first_service_time_needs_date) / ไม่อยู่ในช่องเลือก
 *        08:00–17:30 ของหน้าเว็บ = เว้นว่าง + บันทึกไว้ (overrides.serviceTime ใส่ค่าเองได้)
 *      - ระยะ: มูลค่าช่อง 1 ปี = 12 · ช่อง 3 ปี = 36 · ช่อง Single/สองช่อง/ไม่มี = ไม่ผ่าน · คำสั่ง "คีย์เป็นสัญญา 3 ปี" = 36
 *      - สาขา: resolveBranch ของหน้าเว็บ · คำสั่ง HQ `เลือกสาขา "X"` แทนข้อความในไฟล์ (เช่น พัฒนการ → พัฒนาการ)
 *      - ผู้ขาย: sellerColumns (AM → am_name · อื่น/“ไม่พบชื่อ” → sale_name ตามที่เจ้าของตอบ 17 พ.ย.) · overrides.sellerRole เปลี่ยนได้
 *      - ประเภทลูกค้า: normalizeCustomerType · นอกรายการ → overrides.customerType ?? ค่าเสนอ (DEFAULT_TYPE_PROPOSALS) ?? ว่าง
 *      - ทีม: normalizeTeams · ทีมหัวหน้างาน (Sup) / ไม่รู้จัก = ว่าง + บันทึกไว้ (หน้าเว็บผูกทีมหัวหน้างานไม่ได้ · TM005)
 *   3. Renew (M28): หาเลขสัญญาเดิมจาก overrides.links > คำสั่ง HQ "ผูกกับสัญญาเดิม CT…" > หมายเหตุ "ผูกสัญญาเก่าได้ CT…"
 *      - 1 ตัวเลือก → ผูก: ต้องมีในระบบ · สาขาเดียวกัน · ผ่านช่วง 2 เดือน (renewalGapOk = AG010) ไม่ผ่าน = ไม่ผ่าน (ไม่ปลดเป็นไม่ผูกเอง)
 *      - หลายตัวเลือก → ไม่ผูก + เหตุผลระบุตัวเลือกทั้งหมด (HQ สั่ง 30 พ.ย. · ให้ host ผูกทีหลัง)
 *      - ไม่มี → ไม่ผูก + เหตุผล "ไม่พบสัญญาเดิมในระบบ" · ต้องอยู่ในช่วงเปิด (unlinked_renew_open = AG013)
 *      - Renew ไม่ผูกแต่ระบบมีสัญญาชื่อตรงในสาขาที่ผูกได้ → คำเตือน (ไม่ผูกเอง)
 *   4. ด่านหน้าเว็บ: checkDraft + checkContractNos (ตัวเดียวกับหน้าเปิดงาน) ต้องไม่มี error
 *   5. กันซ้ำ: เลขสัญญาที่มีในระบบแล้ว = ข้าม + รายงาน (ไม่เขียนทับ)
 *   6. ชื่อลูกค้าซ้ำในสาขา (แทนกล่อง AG001 ของหน้าเว็บ): ไม่ผูก = สร้างลูกค้าใหม่ทุกแถว (เหมือนนำเข้าทะเบียน 2.59)
 *      แต่รายงานแถวที่ชื่อตรงลูกค้าในระบบ / ตรงกันเองในชุด ให้ HQ ดู · Renew ผูก = ใช้ลูกค้าของสัญญาเดิม
 *
 * PDPA: ชื่อลูกค้า/ผู้ขายอยู่ในหน่วยความจำเท่านั้น — รายงาน (summarizeJobPlan) มีแค่ สาขา · ลำดับ · เลขสัญญา · จำนวน · ยอด
 */
import { checkDraft, SERVICE_TIME_SLOTS } from "@/components/customers-new/draftRow";
import { checkContractNos } from "@/components/customers-new/contractNo";
import { resolveBranch, type BranchOption } from "@/components/customers-new/branchMatch";
import type { DraftRow } from "@/components/customers-new/types";
import { BRANCHES } from "@/lib/dashboard/branches";
import { defaultEndDateForTerm, renewalGapOk } from "@/lib/rules";

import { BLANK_CUSTOMER_TYPE_FALLBACK, CUSTOMER_TYPES, normalizeCustomerType } from "./customerTypes";
import { normalizeContractNo, normalizeTeams, sellerColumns } from "./fields";
import { parseJobDate, parseJobTime } from "./jobOpeningServiceDates";
import { customerNameKey } from "./registryImportPlan";
import type { CellValue } from "./registrySheet";

// ---------------------------------------------------------------------
// ค่าคงที่
// ---------------------------------------------------------------------

/** batch ของรอบนี้ (ค่าเริ่มต้นของสคริปต์) */
export const JOB_IMPORT_BATCH_1DEC = "jobs-1dec-27nov";
/** รูป batch ของงานเปิดใหม่: jobs-<…> (และต้องผ่าน CHECK contracts_import_batch_format) */
const JOB_BATCH_RE = /^jobs-[A-Za-z0-9._-]{1,59}$/;
/** เหตุผล Renew ไม่ผูก (M28 · HQ กำหนด) */
export const UNLINKED_REASON = "ไม่พบสัญญาเดิมในระบบ";
/** ลำดับในชีต "ต้องแก้" ที่ HQ ให้นำเข้าโดยเว้นช่องวันที่ที่อ่านไม่ออก */
export const FIX_SHEET_SEQS: readonly string[] = ["36", "38", "39", "41", "45"];
/** จำนวนแถวที่คาดของรอบ 1 ธ.ค. (135 + 5) */
export const EXPECTED_ROWS_1DEC = 140;

/** ค่าเสนอสำหรับประเภทนอกรายการ (HQ เปลี่ยนได้ด้วย overrides.customerType) */
export const DEFAULT_TYPE_PROPOSALS: Readonly<Record<string, string>> = {
  "สนง.": "ออฟฟิต", // ย่อของ "สำนักงาน" ซึ่งตารางแปลงเดิมแปลงเป็น ออฟฟิต
  สนามแบต: BLANK_CUSTOMER_TYPE_FALLBACK,
};

/** สัญญาวันเริ่ม/สิ้นสุดอาจถึง 2029+ (ตัวอ่านค่าเริ่มต้น 2023–2027 ใช้กับวันที่รับ Mail/บริการ) */
const CONTRACT_YEARS = { minYear: 2020, maxYear: 2032 };
const TIME_SLOTS = new Set(SERVICE_TIME_SLOTS);
const CT_RE = /CT\d{2}-\d{4,7}/g;

/** --batch ของสคริปต์นี้: jobs-<…> เท่านั้น (กันใช้ batch ของทะเบียนโดยพลาด) */
export function assertJobBatch(batch: string | undefined): string {
  if (batch === undefined || !JOB_BATCH_RE.test(batch)) {
    throw new Error(`หยุด: --batch ต้องขึ้นต้นด้วย jobs- (A–Z a–z 0–9 . _ - · ไม่เกิน 64 ตัว) เช่น ${JOB_IMPORT_BATCH_1DEC}`);
  }
  return batch;
}

// ---------------------------------------------------------------------
// อ่านแถวจากชีต
// ---------------------------------------------------------------------

/** หัวคอลัมน์ที่ต้องมีในทั้ง 2 ชีต */
const COLS = {
  seq: "ลำดับ",
  sheet: "เดือน (ชีต)",
  excelRow: "แถวในไฟล์",
  branch: "สาขา (ตามไฟล์)",
  contractNo: "เลขที่สัญญา",
  name: "ชื่อลูกค้า",
  newRenew: "New/Renew",
  urgent: "เบิกด่วน",
  seller: "ผู้ขาย",
  position: "ตำแหน่ง",
  mail: "วันที่รับ Mail",
  service: "วันที่บริการ",
  time: "เวลาบริการ",
  team: "ทีม",
  type: "ประเภท",
  start: "วันเริ่ม",
  end: "วันสิ้นสุด",
  v1: "มูลค่า 1 ปี",
  v3: "มูลค่า 3 ปี",
  single: "มูลค่าช่อง Single",
  note: "หมายเหตุ (ในไฟล์)",
} as const;
type ColKey = keyof typeof COLS;

/** ระยะ + ราคาที่ HQ กรอกตามคำตอบเจ้าของ (ไฟล์แก้ระยะและราคา · DECISIONS 2.136) */
export interface TermPriceFix {
  months: number;
  /** ราคาทั้งสัญญา (valueTotal) */
  value: number;
  /** หมายเหตุเจ้าของ "ถูกแล้ว" = ใช้วันสิ้นสุดตามไฟล์ · อื่น = คิดจากสูตร */
  endFromFile: boolean;
}

export type JobRowSource = "hq" | "fix" | "term";

export interface JobInputRow {
  /** "hq" = ชีตคีย์เข้าระบบ · "fix" = ชีตต้องแก้ (วันที่อ่านไม่ออก) · "term" = แก้ระยะและราคา (2.136) */
  source: JobRowSource;
  /** source "term" เท่านั้น */
  term?: TermPriceFix;
  /** แถวในชีต (1-based รวมหัว) */
  sheetRow: number;
  cells: Record<ColKey, CellValue>;
  /** คำสั่งตอนคีย์ของ HQ (ชีต HQ) */
  instruction: string;
  /** หมายเหตุตอนคีย์ (ชีตต้องแก้: "หมายเหตุเพิ่ม (ไม่บล็อก)") */
  keyNote: string;
}

const txt = (v: CellValue | undefined): string => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());

function headerIndex(header: readonly CellValue[], sheetLabel: string, extra: readonly string[]): Map<string, number> {
  const names = header.map((h) => txt(h));
  const idx = new Map<string, number>();
  for (const name of [...Object.values(COLS), ...extra]) {
    const i = names.indexOf(name);
    if (i < 0) throw new Error(`${sheetLabel}: ไม่พบคอลัมน์ "${name}" — หัวตารางเปลี่ยน? หยุด`);
    idx.set(name, i);
  }
  return idx;
}

function rowCells(row: readonly CellValue[], idx: Map<string, number>): Record<ColKey, CellValue> {
  const out = {} as Record<ColKey, CellValue>;
  for (const [k, name] of Object.entries(COLS) as [ColKey, string][]) out[k] = row[idx.get(name)!] ?? null;
  return out;
}

/**
 * รวมแถวจากชีต HQ ("คีย์เข้าระบบ" · มีคอลัมน์ "ต้องทำอะไรตอนคีย์") + แถวที่เลือกจากชีต "ต้องแก้" (ตามลำดับ)
 * ลำดับที่ระบุแต่หาไม่เจอ = หยุด
 */
export function readJobInputRows(
  hqGrid: readonly (readonly CellValue[])[],
  fixGrid: readonly (readonly CellValue[])[] | null,
  fixSeqs: readonly string[] = FIX_SHEET_SEQS,
): JobInputRow[] {
  const out: JobInputRow[] = [];
  const INSTR = "ต้องทำอะไรตอนคีย์";
  const hqIdx = headerIndex(hqGrid[0] ?? [], "ชีตคีย์เข้าระบบ", [INSTR]);
  for (let r = 1; r < hqGrid.length; r++) {
    const row = hqGrid[r] ?? [];
    if (row.every((c) => txt(c) === "")) continue;
    out.push({ source: "hq", sheetRow: r + 1, cells: rowCells(row, hqIdx), instruction: String(row[hqIdx.get(INSTR)!] ?? ""), keyNote: "" });
  }
  // ไม่มีชีตต้องแก้ (โหมด --input · ไฟล์เดียว) → ห้ามขอลำดับจากชีตนั้น
  if (fixGrid === null) {
    if (fixSeqs.length) throw new Error("ไม่มีชีตต้องแก้ แต่ขอลำดับจากชีตนั้น — หยุด");
    return out;
  }
  const NOTE = "หมายเหตุเพิ่ม (ไม่บล็อก)";
  const fixIdx = headerIndex(fixGrid[0] ?? [], "ชีตต้องแก้", [NOTE]);
  const want = new Set(fixSeqs);
  const found = new Set<string>();
  for (let r = 1; r < fixGrid.length; r++) {
    const row = fixGrid[r] ?? [];
    const seq = txt(row[fixIdx.get(COLS.seq)!]);
    if (!want.has(seq)) continue;
    found.add(seq);
    out.push({ source: "fix", sheetRow: r + 1, cells: rowCells(row, fixIdx), instruction: "", keyNote: txt(row[fixIdx.get(NOTE)!]) });
  }
  const missing = fixSeqs.filter((s) => !found.has(s));
  if (missing.length) throw new Error(`ชีตต้องแก้: ไม่พบลำดับ ${missing.join(", ")} — หยุด`);
  return out;
}

/** ลำดับในไฟล์แก้ระยะและราคาที่ยังรอแอดมิน (ไม่นำเข้ารอบนี้ · 2.136) */
export const TERM_FIX_EXCLUDED_SEQS: readonly string[] = ["32+42", "47"];
export const EXPECTED_TERM_ROWS_1DEC = 14;

/**
 * แหล่งแถวเข้าของสคริปต์ (DECISIONS 2.139)
 * - "1dec" (ค่าเริ่มต้นเดิม · ไม่เปลี่ยน): ไฟล์ HQ + ชีตต้องแก้ 5 ลำดับ (= 140) + ไฟล์แก้ระยะ/ราคา (= 14 · เว้นถ้า --no-term)
 * - "input": ไฟล์เดียวชีต "คีย์เข้าระบบ" (เช่น 13 สัญญาที่แอดมินแก้ 30 พ.ย.) · ต้องระบุจำนวนแถวที่คาด
 *   และต้องปิดชุดอื่นชัดๆ (--no-fix --no-term) — กันลืม flag แล้วได้ชุด 1 ธ.ค. ปนมา
 */
export type JobInputMode =
  | { kind: "1dec"; withTerm: boolean }
  | { kind: "input"; path: string; expectedRows: number };

export interface JobInputFlags {
  input?: string;
  expectedRows?: string;
  noFix: boolean;
  noTerm: boolean;
  /** ระบุชื่อไฟล์ของชุด 1 ธ.ค. (--hq / --fix / --term) */
  hq?: string;
  fix?: string;
  term?: string;
}

/** แปลง flag → โหมด (ค่าผิด/ขัดกัน = หยุด · ไม่เดา) */
export function resolveJobInputMode(f: JobInputFlags): JobInputMode {
  if (f.input === undefined) {
    if (f.expectedRows !== undefined) throw new Error("--expected-rows ใช้คู่กับ --input เท่านั้น — หยุด");
    if (f.noFix) throw new Error("--no-fix ใช้คู่กับ --input เท่านั้น (ชุด 1 ธ.ค. ต้องมีชีตต้องแก้) — หยุด");
    return { kind: "1dec", withTerm: !f.noTerm };
  }
  if (f.input.trim() === "") throw new Error("--input ต้องระบุไฟล์ — หยุด");
  if (f.hq !== undefined || f.fix !== undefined || f.term !== undefined) throw new Error("--input ใช้ร่วมกับ --hq / --fix / --term ไม่ได้ — หยุด");
  if (!f.noFix || !f.noTerm) throw new Error("--input ต้องใส่ --no-fix และ --no-term (ยืนยันว่าไม่รวมชุด 1 ธ.ค.) — หยุด");
  if (f.expectedRows === undefined || !/^[1-9]\d{0,3}$/.test(f.expectedRows)) {
    throw new Error("--input ต้องระบุ --expected-rows <จำนวนแถว ≥ 1> — หยุด");
  }
  return { kind: "input", path: f.input, expectedRows: Number(f.expectedRows) };
}

/** ด่านจำนวนแถวตามโหมด (ไม่ตรง = ไฟล์เปลี่ยน → หยุด) */
export function checkJobRowCounts(rows: readonly JobInputRow[], mode: JobInputMode): void {
  const base = rows.filter((r) => r.source !== "term").length;
  const term = rows.length - base;
  if (mode.kind === "input") {
    if (term !== 0 || rows.some((r) => r.source !== "hq")) throw new Error("โหมด --input ต้องมีแต่แถวจากชีตคีย์เข้าระบบ — หยุด");
    if (rows.length !== mode.expectedRows) throw new Error(`ไฟล์ --input ได้ ${rows.length} แถว ≠ --expected-rows ${mode.expectedRows} — หยุด`);
    return;
  }
  if (base !== EXPECTED_ROWS_1DEC) throw new Error(`ชุดหลักได้ ${base} แถว ≠ ${EXPECTED_ROWS_1DEC} — ไฟล์เปลี่ยน? หยุด`);
  if (mode.withTerm && term !== EXPECTED_TERM_ROWS_1DEC) throw new Error(`ชุดแก้ระยะ/ราคาได้ ${term} แถว ≠ ${EXPECTED_TERM_ROWS_1DEC} — หยุด`);
  if (!mode.withTerm && term !== 0) throw new Error("--no-term แต่มีแถวแก้ระยะ/ราคา — หยุด");
}

/** "12" / "12 เดือน" → 12 · นอก 1–36 / อ่านไม่ออก = null (ไม่เดา) */
export function parseTermCell(v: CellValue | undefined): number | null {
  const m = /^(\d{1,2})\s*(?:เดือน)?$/.exec(txt(v));
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 36 ? n : null;
}

/** "194,205" / "20704.5 บาท" → ตัวเลข · ทศนิยมเกิน 2 / ≤ 0 / อ่านไม่ออก = null */
export function parsePriceCell(v: CellValue | undefined): number | null {
  if (typeof v === "number") return v > 0 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? Math.round(v * 100) / 100 : null;
  const s = txt(v).replace(/บาท/g, "").replace(/[,\s]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(s) && Number(s) > 0 ? Number(s) : null;
}

/**
 * แถวจากไฟล์แก้ระยะและราคา (ชีต "แก้ระยะและราคา") จับคู่กับข้อมูลเต็มในชีต "ต้องแก้" ด้วยลำดับ + เลขสัญญา
 * ช่องระยะ/ราคาอ่านไม่ได้ · ลำดับหาไม่เจอ · เลขสัญญาไม่ตรง = หยุด (ไม่เดา)
 */
export function readTermPriceRows(
  termGrid: readonly (readonly CellValue[])[],
  fixGrid: readonly (readonly CellValue[])[],
  excludeSeqs: readonly string[] = TERM_FIX_EXCLUDED_SEQS,
): JobInputRow[] {
  const TH = (termGrid[0] ?? []).map((h) => txt(h));
  const col = (name: string) => {
    const i = TH.indexOf(name);
    if (i < 0) throw new Error(`ชีตแก้ระยะและราคา: ไม่พบคอลัมน์ "${name}" — หยุด`);
    return i;
  };
  const cSeq = col("ลำดับ");
  const cNo = col("เลขสัญญา");
  const cTerm = col("ระยะสัญญา (เดือน) — กรอก");
  const cPrice = col("ราคาทั้งสัญญา (บาท) — กรอก");
  const cNote = col("หมายเหตุ");
  const NOTE = "หมายเหตุเพิ่ม (ไม่บล็อก)";
  const fixIdx = headerIndex(fixGrid[0] ?? [], "ชีตต้องแก้", [NOTE]);
  const fixBySeq = new Map<string, { row: readonly CellValue[]; sheetRow: number }>();
  for (let r = 1; r < fixGrid.length; r++) {
    const row = fixGrid[r] ?? [];
    fixBySeq.set(txt(row[fixIdx.get(COLS.seq)!]), { row, sheetRow: r + 1 });
  }
  const skip = new Set(excludeSeqs);
  const out: JobInputRow[] = [];
  const problems: string[] = [];
  for (let r = 1; r < termGrid.length; r++) {
    const row = termGrid[r] ?? [];
    const seq = txt(row[cSeq]);
    if (!seq || skip.has(seq)) continue;
    const no = normalizeContractNo(txt(row[cNo])).value;
    const months = parseTermCell(row[cTerm]);
    const value = parsePriceCell(row[cPrice]);
    const note = txt(row[cNote]);
    const base = fixBySeq.get(seq);
    if (months === null) problems.push(`ลำดับ ${seq} (${no}): ระยะอ่านไม่ได้ "${txt(row[cTerm])}"`);
    if (value === null) problems.push(`ลำดับ ${seq} (${no}): ราคาอ่านไม่ได้ "${txt(row[cPrice])}"`);
    if (!base) problems.push(`ลำดับ ${seq} (${no}): ไม่พบในชีตต้องแก้`);
    else if (normalizeContractNo(txt(base.row[fixIdx.get(COLS.contractNo)!])).value !== no) {
      problems.push(`ลำดับ ${seq}: เลขสัญญาไม่ตรงกับชีตต้องแก้`);
    }
    if (months === null || value === null || !base) continue;
    out.push({
      source: "term",
      sheetRow: base.sheetRow,
      cells: rowCells(base.row, fixIdx),
      instruction: "",
      keyNote: txt(base.row[fixIdx.get(NOTE)!]),
      term: { months, value, endFromFile: /ถูกแล้ว/.test(note) },
    });
  }
  if (problems.length) throw new Error(`ไฟล์แก้ระยะและราคา: ${problems.join(" · ")} — หยุด`);
  return out;
}

/**
 * ตัดแถวตามคำสั่ง HQ (--exclude · เช่น #9 ยังไม่มีชื่อผู้ขาย) — ไม่ใช่การเดาค่า
 * ทุกเลขต้องอยู่ในชุด (พิมพ์ผิด = หยุด) · คืนแถวที่เหลือ + เลขที่ตัด
 */
export function excludeRows(rows: readonly JobInputRow[], contractNos: readonly string[]): { kept: JobInputRow[]; excluded: string[] } {
  const want = new Set(contractNos.map((n) => normalizeContractNo(n).value));
  const noOf = (r: JobInputRow) => normalizeContractNo(txt(r.cells.contractNo)).value;
  const present = new Set(rows.map(noOf));
  const missing = [...want].filter((n) => !present.has(n));
  if (missing.length) throw new Error(`--exclude: ไม่มีเลข ${missing.join(", ")} ในชุดนำเข้า — หยุด`);
  return { kept: rows.filter((r) => !want.has(noOf(r))), excluded: [...want] };
}

// ---------------------------------------------------------------------
// บริบทของระบบ + overrides
// ---------------------------------------------------------------------

/** สัญญาที่มีในระบบ (อ่านจาก DB หรือจาก fixtures ตอน dry-run ไม่ต่อ DB) */
export interface SystemContract {
  contractNo: string;
  branch: string;
  startDate: string;
  endDate: string | null;
  termMonths: number;
  /** id ใน DB (โหมดไม่ต่อ DB = ไม่มี) */
  id?: string;
  customerId?: string;
  /** null = เปิดในแอป */
  importBatch?: string | null;
  /** customerNameKey ของลูกค้าเจ้าของสัญญา (ใช้ตรวจไขว้ Renew ไม่ผูก · อยู่ในหน่วยความจำเท่านั้น) */
  nameKey?: string;
}

/** การตัดสินของ HQ (ไฟล์ JSON · ไม่มีข้อมูลลูกค้า · key = เลขที่สัญญาใหม่) */
export interface JobImportOverrides {
  /** เลขสัญญาเดิมที่จะผูก · null = ไม่ผูก */
  links?: Record<string, string | null>;
  sellerRole?: Record<string, "sale" | "am">;
  /** ประเภทในไฟล์ (ข้อความดิบ) → ป้ายใน master */
  customerType?: Record<string, string>;
  /** เวลาบริการ HH:MM (ต้องอยู่ในช่องเลือกของหน้าเว็บ และต้องมีวันที่บริการ) */
  serviceTime?: Record<string, string>;
  /**
   * ใช้ลูกค้ารายเดิม (แทนปุ่ม "ใช้รายเดิม" ในกล่อง AG001 ของหน้าเว็บ): เลขสัญญาใหม่ → เลขสัญญาในระบบของลูกค้ารายนั้น
   * (สาขาเดียวกันเท่านั้น · ไม่ใช้กับ Renew ผูก ซึ่งใช้ลูกค้าของสัญญาเดิมอยู่แล้ว)
   */
  reuseCustomer?: Record<string, string>;
  /**
   * เลขสัญญาที่เจ้าของยอมรับให้ "ไม่มีผู้ขาย" (DECISIONS 2.140 · CLI --allow-no-seller)
   * ข้ามเฉพาะเงื่อนไข "ใส่ชื่อผู้ขาย" ของ checkDraft สำหรับเลขที่ระบุ · ด่านอื่นของหน้าเว็บยังบังคับครบ
   * (DB: sale_name / am_name ว่างได้ ไม่มี CHECK) · เลขที่ระบุแต่แถวมีผู้ขาย = ไม่ผ่าน (กันค่าค้าง)
   */
  allowNoSeller?: string[];
}

export interface JobPlanContext {
  /** เลขสัญญา → สัญญาในระบบ */
  system: ReadonlyMap<string, SystemContract>;
  /** สาขา → name key ของลูกค้าในระบบ (customerNameKey) → จำนวน */
  systemNameKeys: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** ผลของ unlinked_renew_open() (ไม่ต่อ DB = ค่าที่ผู้เรียกกำหนด) */
  unlinkedOpen: boolean;
  overrides?: JobImportOverrides;
  /** ตัวเลือกสาขา (ค่าเริ่มต้น = สาขาส่วนกลางจาก lib/dashboard/branches) */
  branches?: readonly BranchOption[];
}

export function centralBranchOptions(): BranchOption[] {
  return BRANCHES.filter((b) => b.division === "central").map((b) => ({ id: b.branch, name: b.branch, zoneId: b.area, zoneName: b.area }));
}

/** ตรวจ overrides ก่อนใช้ (ค่าแปลก = หยุด · กันพิมพ์ผิดแล้วเงียบ) */
export function validateOverrides(o: JobImportOverrides, rowNos: ReadonlySet<string>): string[] {
  const errs: string[] = [];
  const isNo = (v: string) => normalizeContractNo(v).isContractNo;
  for (const [k, v] of Object.entries(o.links ?? {})) {
    if (!rowNos.has(k)) errs.push(`links: ไม่มีเลข ${k} ในชุดนำเข้า`);
    if (v !== null && !isNo(v)) errs.push(`links: ${k} → "${v}" ไม่ใช่เลขสัญญา`);
  }
  for (const [k, v] of Object.entries(o.sellerRole ?? {})) {
    if (!rowNos.has(k)) errs.push(`sellerRole: ไม่มีเลข ${k} ในชุดนำเข้า`);
    if (v !== "sale" && v !== "am") errs.push(`sellerRole: ${k} ต้องเป็น sale หรือ am`);
  }
  for (const [k, v] of Object.entries(o.customerType ?? {})) {
    if (!CUSTOMER_TYPES.includes(v)) errs.push(`customerType: "${k}" → "${v}" ไม่อยู่ใน master`);
  }
  for (const [k, v] of Object.entries(o.reuseCustomer ?? {})) {
    if (!rowNos.has(k)) errs.push(`reuseCustomer: ไม่มีเลข ${k} ในชุดนำเข้า`);
    if (!isNo(v)) errs.push(`reuseCustomer: ${k} → "${v}" ไม่ใช่เลขสัญญา`);
    if (o.links?.[k]) errs.push(`reuseCustomer: ${k} เป็น Renew ผูกใน links อยู่แล้ว (ใช้ลูกค้าของสัญญาเดิม)`);
  }
  for (const k of o.allowNoSeller ?? []) {
    if (!isNo(k)) errs.push(`allowNoSeller: "${k}" ไม่ใช่เลขสัญญา`);
    else if (!rowNos.has(normalizeContractNo(k).value)) errs.push(`allowNoSeller: ไม่มีเลข ${k} ในชุดนำเข้า`);
  }
  for (const [k, v] of Object.entries(o.serviceTime ?? {})) {
    if (!rowNos.has(k)) errs.push(`serviceTime: ไม่มีเลข ${k} ในชุดนำเข้า`);
    if (!TIME_SLOTS.has(v)) errs.push(`serviceTime: ${k} "${v}" ไม่อยู่ในช่องเลือก 08:00–17:30`);
  }
  return errs;
}

// ---------------------------------------------------------------------
// แผน
// ---------------------------------------------------------------------

export interface PlannedJob {
  seq: string;
  source: JobRowSource;
  sheetRow: number;
  /** ชีตเดือนในไฟล์เปิดงาน + แถว (อ้างอิงกลับ) */
  jobSheet: string;
  jobRow: string;
  contractNo: string;
  branch: string;
  /** ⚠ ชื่อจริง — ห้ามพิมพ์ */
  customerName: string;
  customerNameKey: string;
  /** ป้ายใน master · null = ว่าง */
  customerTypeLabel: string | null;
  startDate: string;
  endDate: string;
  termMonths: number;
  valueTotal: number;
  saleType: "new" | "renew";
  /** ⚠ ชื่อจริง */
  saleName: string | null;
  amName: string | null;
  isUrgent: boolean;
  teamCodes: string[];
  mailReceivedDate: string | null;
  firstServiceDate: string | null;
  firstServiceTime: string | null;
  note: string | null;
  /** Renew ผูก: เลขสัญญาเดิม */
  renewedFromContractNo: string | null;
  /** Renew ไม่ผูก: เหตุผล */
  renewUnlinkedReason: string | null;
  /**
   * ใช้ลูกค้าของสัญญาเหล่านี้แทนสร้างใหม่ (ทุกเลขต้องเป็นลูกค้ารายเดียวกัน สาขาเดียวกัน — ชั้น DB ตรวจ · ไม่ตรง = สร้างใหม่ + รายงาน)
   * ที่มา: overrides.reuseCustomer · หรือ Renew ที่มีสัญญาเดิมหลายตัวเลือก (ให้ host ผูกทีหลังได้ —
   * trigger contracts_renewal_same_customer บังคับว่าสัญญาเดิมต้องเป็นลูกค้ารายเดียวกัน) · ว่าง = สร้างลูกค้าใหม่
   */
  reuseCustomerOf: string[];
  /** ค่าที่ใช้ค่าเสนอ/ค่ากลาง (ไม่มีชื่อ) */
  defaults: string[];
  /** ช่องที่เว้นว่าง/คิดจากสูตร เพราะอ่านไม่ออก */
  blanks: string[];
  warnings: string[];
}

export interface RejectedJob {
  seq: string;
  contractNo: string;
  branch: string;
  reasons: string[];
}

export interface SkippedJob {
  seq: string;
  contractNo: string;
  branch: string;
  existingBranch: string;
  importBatch: string | null | undefined;
}

export interface JobImportPlan {
  ready: PlannedJob[];
  rejected: RejectedJob[];
  skippedExisting: SkippedJob[];
  /** ชื่อตรงลูกค้าในระบบ (สาขาเดียวกัน) · เฉพาะแถวที่จะสร้างลูกค้าใหม่ */
  nameMatchesSystem: { seq: string; contractNo: string; branch: string }[];
  /** ชื่อตรงกันเองในชุด (สาขาเดียวกัน) · เลขสัญญาของแต่ละกลุ่ม */
  nameGroupsInBatch: { branch: string; contractNos: string[] }[];
}

function money(v: CellValue): { value: number | null; text: string; bad: boolean } {
  if (v === null || v === undefined || v === "") return { value: null, text: "", bad: false };
  const s = typeof v === "number" ? String(v) : txt(v).replace(/[,\s]/g, "");
  if (/^\d+(\.\d{1,2})?$/.test(s) && Number(s) > 0) return { value: Number(s), text: s, bad: false };
  return { value: null, text: s, bad: true };
}

function contractNosIn(text: string): string[] {
  return [...new Set((text.match(CT_RE) ?? []).map((m) => normalizeContractNo(m).value))];
}

/** เลขสัญญาเดิมที่ HQ/หมายเหตุระบุให้ผูก (คำสั่ง HQ ก่อน · ไม่มีค่อยดูหมายเหตุ) */
export function linkCandidates(row: Pick<JobInputRow, "instruction" | "keyNote">): string[] {
  for (const text of [row.instruction, row.keyNote]) {
    for (const line of text.split(/[\n•·]/)) {
      if (/ผูกกับสัญญาเดิม|ผูกสัญญาเก่าได้/.test(line)) return contractNosIn(line);
    }
  }
  return [];
}

/**
 * เลขสัญญาที่ต้องอ่านจาก DB ก่อนวางแผน: เลขของแถว + เลขเดิมที่จะผูก (คำสั่ง/หมายเหตุ + overrides.links)
 * + เลขของลูกค้ารายเดิมใน overrides.reuseCustomer (2.141 · ไม่อ่าน = แผนเห็นว่า "ไม่มีในระบบ" แล้วแถวไม่ผ่าน)
 */
export function dbLookupContractNos(rows: readonly JobInputRow[], overrides: JobImportOverrides): string[] {
  const nos = [
    ...rows.map((r) => txt(r.cells.contractNo)),
    ...rows.flatMap((r) => linkCandidates(r)),
    ...Object.values(overrides.links ?? {}).filter((v): v is string => typeof v === "string"),
    ...Object.values(overrides.reuseCustomer ?? {}),
  ];
  return [...new Set(nos.map((n) => normalizeContractNo(n).value).filter(Boolean))];
}

function instructedBranch(instruction: string): string | null {
  const m = /เลือกสาขา\s*"([^"]+)"/.exec(instruction);
  return m ? m[1]!.trim() : null;
}

const fmtTerm = (m: number) => (m === 36 ? "3 ปี" : m === 12 ? "1 ปี" : `${m} เดือน`);

/** แปลง + ตรวจทุกแถว (ดู Logic summary) */
export function planJobOpeningImport(rows: readonly JobInputRow[], ctx: JobPlanContext): JobImportPlan {
  const branches = ctx.branches ?? centralBranchOptions();
  const ov = ctx.overrides ?? {};
  const plan: JobImportPlan = { ready: [], rejected: [], skippedExisting: [], nameMatchesSystem: [], nameGroupsInBatch: [] };

  const nos = rows.map((r) => normalizeContractNo(txt(r.cells.contractNo)).value);
  const noErrors = checkContractNos(nos); // รูปแบบ + ซ้ำในชุด (ตัวเดียวกับหน้าเว็บ)

  rows.forEach((row, i) => {
    const c = row.cells;
    const seq = txt(c.seq);
    const contractNo = nos[i]!;
    const reasons: string[] = [];
    const defaults: string[] = [];
    const blanks: string[] = [];
    const warnings: string[] = [];

    // ---- สาขา ----
    const forcedBranch = instructedBranch(row.instruction);
    const branchText = forcedBranch ?? txt(c.branch);
    const branch = resolveBranch(branchText, branches);
    if (forcedBranch) defaults.push(`สาขาตามคำสั่ง HQ: "${txt(c.branch)}" → ${branch?.name ?? forcedBranch}`);
    const branchName = branch?.name ?? txt(c.branch);

    // ---- กันซ้ำกับระบบ ----
    const existing = ctx.system.get(contractNo);
    if (existing) {
      plan.skippedExisting.push({ seq, contractNo, branch: branchName, existingBranch: existing.branch, importBatch: existing.importBatch });
      return;
    }

    // ---- New/Renew ----
    const nr = txt(c.newRenew);
    let saleType: "new" | "renew" | null = nr === "New" ? "new" : nr === "Renew" ? "renew" : null;
    if (!saleType && row.term) {
      // 2.136: แถวแก้ระยะที่ไฟล์ไม่ระบุ New/Renew (#17) → New จนกว่าจะมีคำตอบ
      saleType = "new";
      defaults.push(`ไฟล์ไม่ระบุ New/Renew ("${nr}") → New (ค่ากลาง 2.136 · รอคำตอบ)`);
    }
    if (!saleType) reasons.push(`New/Renew อ่านไม่ออก ("${nr}")`);

    // ---- ระยะ + มูลค่า ----
    const m1 = money(c.v1);
    const m3 = money(c.v3);
    const ms = money(c.single);
    let termMonths: number | null = null;
    let valueTotal: number | null = null;
    if (row.term) {
      // 2.136: ระยะ + ราคาทั้งสัญญาตามที่ HQ กรอก (ไม่ใช้ช่องมูลค่าในไฟล์เปิดงาน)
      termMonths = row.term.months;
      valueTotal = row.term.value;
      defaults.push(`ระยะ ${fmtTerm(termMonths)} · ราคาทั้งสัญญา ${valueTotal.toFixed(2)} ตามไฟล์แก้ระยะและราคา (2.136)`);
    } else if (ms.text !== "") reasons.push("มูลค่าอยู่ช่อง Single (ระยะไม่ชัด)");
    else if ((m1.text !== "") === (m3.text !== "")) reasons.push(m1.text ? "มีมูลค่าทั้งช่อง 1 ปี และ 3 ปี" : "ไม่มีมูลค่า");
    else if (m1.bad || m3.bad) reasons.push("มูลค่าไม่ใช่ตัวเลข (หรือทศนิยมเกิน 2 ตำแหน่ง)");
    else {
      termMonths = m3.text ? 36 : 12;
      valueTotal = (m3.text ? m3.value : m1.value)!;
    }
    if (/คีย์เป็นสัญญา 3 ปี/.test(row.instruction) && termMonths !== null && termMonths !== 36) {
      defaults.push("ระยะตามคำสั่ง HQ: 1 ปี → 3 ปี");
      termMonths = 36;
    }

    // ---- วันที่ ----
    const start = parseJobDate(c.start, CONTRACT_YEARS);
    if (!start.iso) reasons.push("วันเริ่มอ่านไม่ออก/ไม่มี");
    let endDate: string | null = null;
    const end = parseJobDate(c.end, CONTRACT_YEARS);
    if (row.term && start.iso && termMonths) {
      // 2.136: เจ้าของว่า "ถูกแล้ว" = วันสิ้นสุดตามไฟล์ · อื่น = สูตร
      const formula = defaultEndDateForTerm(start.iso, termMonths);
      if (row.term.endFromFile && end.iso) endDate = end.iso;
      else {
        endDate = formula;
        if (end.iso !== formula) blanks.push(`วันสิ้นสุด → คิดจากสูตร ${fmtTerm(termMonths)} (${formula})`);
      }
    } else if (end.iso) endDate = end.iso;
    else if (start.iso && termMonths) {
      endDate = defaultEndDateForTerm(start.iso, termMonths);
      blanks.push(txt(c.end) ? `วันสิ้นสุดอ่านไม่ออก → คิดจากสูตร (${endDate})` : `ไม่มีวันสิ้นสุด → คิดจากสูตร (${endDate})`);
    }
    if (start.iso && endDate && termMonths && endDate !== defaultEndDateForTerm(start.iso, termMonths)) {
      warnings.push(`วันสิ้นสุดไม่ตรงสูตร ${fmtTerm(termMonths)} (ใช้ตามไฟล์ · หน้าเว็บแค่เตือน)`);
    }
    const mail = parseJobDate(c.mail);
    if (!mail.iso && txt(c.mail)) blanks.push("วันที่รับ Mail อ่านไม่ออก → ว่าง");
    const service = parseJobDate(c.service);
    if (!service.iso && txt(c.service)) blanks.push("วันที่บริการอ่านไม่ออก → ว่าง (รอนัดบริการ)");

    let serviceTime: string | null = null;
    const forcedTime = ov.serviceTime?.[contractNo];
    const t = parseJobTime(c.time);
    if (forcedTime) {
      serviceTime = forcedTime;
      defaults.push(`เวลาบริการตาม overrides (${forcedTime})`);
    } else if (txt(c.time)) {
      if (!t.value) blanks.push(`เวลาบริการอ่านไม่ออก ("${txt(c.time)}") → ว่าง`);
      else if (!TIME_SLOTS.has(t.value)) blanks.push(`เวลา ${t.value} ไม่อยู่ในช่องเลือก 08:00–17:30 → ว่าง`);
      else serviceTime = t.value;
    }
    if (serviceTime && !service.iso) {
      blanks.push("มีเวลาบริการแต่ไม่มีวันที่บริการ → เวลาว่าง");
      serviceTime = null;
    }

    // ---- ผู้ขาย ----
    const sellerName = txt(c.seller);
    const position = txt(c.position);
    const role = ov.sellerRole?.[contractNo];
    const seller = sellerColumns(sellerName, role ? (role === "am" ? "AM" : "Sale") : position);
    if (role) defaults.push(`ตำแหน่งผู้ขายตาม overrides (${role === "am" ? "AM" : "Sale"})`);
    else if (sellerName && !/^(AM|SALE)$/i.test(position)) defaults.push(`ตำแหน่งผู้ขาย "${position || "ว่าง"}" → ใส่ช่อง Sale (ค่ากลาง 17 พ.ย.)`);

    // ---- ประเภทลูกค้า ----
    const rawType = txt(c.type);
    let customerTypeLabel: string | null = null;
    if (rawType) {
      const nt = normalizeCustomerType(rawType);
      if (nt.value) customerTypeLabel = nt.value;
      else {
        const pick = ov.customerType?.[rawType] ?? DEFAULT_TYPE_PROPOSALS[rawType] ?? null;
        customerTypeLabel = pick;
        if (pick) defaults.push(`ประเภท "${rawType}" นอกรายการ → ${pick}${ov.customerType?.[rawType] ? " (overrides)" : " (ค่าเสนอ)"}`);
        else blanks.push(`ประเภท "${rawType}" นอกรายการ → ว่าง`);
      }
    } else blanks.push("ไม่มีประเภทลูกค้า → ว่าง");

    // ---- ทีม ----
    let teamCodes: string[] = [];
    const rawTeam = txt(c.team);
    if (rawTeam) {
      const tr = normalizeTeams(rawTeam);
      if (tr.error) blanks.push(`ทีม "${rawTeam}" ไม่รู้จัก → ว่าง`);
      else if (tr.teams.includes("Sup")) blanks.push(`ทีม "${rawTeam}" เป็นทีมหัวหน้างาน ผูกสัญญาไม่ได้ → ว่าง`);
      else teamCodes = tr.teams;
    }

    // ---- Renew ----
    let renewedFrom: SystemContract | null = null;
    let reuseCustomerOf: string[] = [];
    let renewUnlinkedReason: string | null = null;
    let renewalDraft: DraftRow["renewal"] = null;
    if (saleType === "renew") {
      const hasOverride = ov.links !== undefined && contractNo in ov.links;
      const cands = hasOverride ? (ov.links![contractNo] ? [normalizeContractNo(ov.links![contractNo]!).value] : []) : linkCandidates(row);
      if (hasOverride) defaults.push(cands.length ? `ผูกสัญญาเดิมตาม overrides (${cands[0]})` : "ไม่ผูกตาม overrides");
      if (cands.length === 1) {
        const old = ctx.system.get(cands[0]!);
        if (!old) reasons.push(`สัญญาเดิม ${cands[0]} ไม่มีในระบบ`);
        else if (branch && old.branch !== branch.name) reasons.push(`สัญญาเดิม ${cands[0]} อยู่สาขา ${old.branch} (คนละสาขา)`);
        else if (start.iso && !renewalGapOk({ startDate: old.startDate, endDate: old.endDate ?? undefined, termMonths: old.termMonths }, start.iso)) {
          reasons.push(`สัญญาเดิม ${cands[0]} อยู่นอกช่วง Renew 2 เดือน (AG010)`);
        } else {
          renewedFrom = old;
          renewalDraft = {
            contractId: old.id ?? old.contractNo,
            contractNo: old.contractNo,
            customerId: old.customerId ?? "",
            customerName: "",
            branchId: old.branch,
            oldDates: { startDate: old.startDate, endDate: old.endDate ?? undefined, termMonths: old.termMonths },
          };
        }
      } else {
        renewUnlinkedReason =
          cands.length > 1 ? `${UNLINKED_REASON} (มีสัญญาเดิมให้เลือก ${cands.length} ตัว: ${cands.join(" / ")} · รอ host ผูก)` : UNLINKED_REASON;
        if (cands.length > 1) {
          defaults.push(`Renew มีสัญญาเดิม ${cands.length} ตัวเลือก (${cands.join(" / ")}) → ไม่ผูกไปก่อน (HQ สั่ง 30 พ.ย.) · ใช้ลูกค้าของตัวเลือกถ้าเป็นรายเดียวกัน (ให้ host ผูกทีหลังได้)`);
          reuseCustomerOf = cands;
        }
        if (!ctx.unlinkedOpen) reasons.push("Renew ไม่ผูก: เลยช่วงเปิดแล้ว (AG013)");
        // ตรวจไขว้: ระบบมีสัญญาชื่อตรงในสาขาที่ผูกได้ไหม (คำเตือน · ไม่ผูกเอง)
        if (branch && start.iso && cands.length === 0) {
          const key = customerNameKey(txt(c.name));
          const hits = [...ctx.system.values()].filter(
            (s) =>
              s.branch === branch.name &&
              s.nameKey === key &&
              renewalGapOk({ startDate: s.startDate, endDate: s.endDate ?? undefined, termMonths: s.termMonths }, start.iso!),
          );
          if (hits.length) warnings.push(`Renew ไม่ผูก แต่ระบบมีสัญญาชื่อตรงที่ผูกได้: ${hits.map((h) => h.contractNo).join(", ")}`);
        }
      }
    }

    const forcedReuse = ov.reuseCustomer?.[contractNo];
    if (forcedReuse && !renewedFrom) {
      const target = ctx.system.get(normalizeContractNo(forcedReuse).value);
      if (!target) reasons.push(`reuseCustomer: สัญญา ${forcedReuse} ไม่มีในระบบ`);
      else if (branch && target.branch !== branch.name) reasons.push(`reuseCustomer: สัญญา ${forcedReuse} อยู่สาขา ${target.branch}`);
      else {
        reuseCustomerOf = [target.contractNo];
        defaults.push(`ใช้ลูกค้ารายเดิมของ ${target.contractNo} ตาม overrides`);
      }
    }

    // ---- ด่านหน้าเว็บ (checkDraft) ----
    const draft: DraftRow = {
      key: `import-${i}`,
      contractNo,
      customerName: txt(c.name),
      saleType: saleType ?? "new",
      sellerRole: seller.amName ? "am" : "sale",
      saleName: sellerName,
      isUrgent: txt(c.urgent) === "ใช่",
      renewal: renewalDraft,
      renewUnlinkedReason: renewUnlinkedReason ?? "",
      mailReceivedDate: mail.iso ?? "",
      firstServiceDate: service.iso ?? "",
      firstServiceTime: serviceTime ?? "",
      note: txt(c.note),
      branchText,
      customerTypeCode: customerTypeLabel ?? "",
      teamIds: teamCodes,
      startDate: start.iso ?? "",
      endDate: endDate ?? "",
      endTouched: true,
      // หน้าเว็บ: 12 = ช่อง 1 ปี · 36 = ช่อง 3 ปี · อื่น = Custom (มูลค่าช่อง 1 ปี + จำนวนเดือน)
      value1y: termMonths !== null && termMonths !== 36 && valueTotal !== null ? String(valueTotal) : "",
      value3y: termMonths === 36 && valueTotal !== null ? String(valueTotal) : "",
      customTermMonths: termMonths !== null && termMonths !== 12 && termMonths !== 36 ? termMonths : null,
      pendingPdf: null,
      saveError: null,
      // ข้อมูลติดต่อ (2.142): ไฟล์นำเข้า Excel ไม่มีคอลัมน์ที่อยู่/เบอร์ — ไม่ตรวจด่านนี้ที่ตัวนำเข้า (skipContact)
      address: "",
      contactName: "",
      phones: [],
    };
    const chk = checkDraft(draft, branches, noErrors.get(i), {
      policy: { unlinkedOpen: ctx.unlinkedOpen, unlinkedUntil: null },
      isEdit: false,
      skipContact: true,
    });
    const noSellerAllowed = (ov.allowNoSeller ?? []).some((n) => normalizeContractNo(n).value === contractNo);
    if (noSellerAllowed) {
      if (sellerName) reasons.push("allowNoSeller ระบุเลขนี้ แต่แถวมีชื่อผู้ขาย — เอาเลขออกจาก --allow-no-seller");
      else if (chk.errors.saleName) {
        delete chk.errors.saleName;
        defaults.push("ไม่มีผู้ขาย — เจ้าของยอมรับ (2.140 · --allow-no-seller) · ผู้ขายว่างในระบบ");
      }
    }
    for (const [field, msg] of Object.entries(chk.errors)) {
      const text = `หน้าเว็บไม่ให้บันทึก (${field}): ${msg}`;
      if (!reasons.some((r) => r.includes(msg))) reasons.push(text);
    }

    if (reasons.length || !saleType || !branch || !start.iso || !endDate || termMonths === null || valueTotal === null) {
      plan.rejected.push({ seq, contractNo, branch: branchName, reasons: reasons.length ? reasons : ["ข้อมูลไม่ครบ"] });
      return;
    }

    plan.ready.push({
      seq,
      source: row.source,
      sheetRow: row.sheetRow,
      jobSheet: txt(c.sheet),
      jobRow: txt(c.excelRow),
      contractNo,
      branch: branch.name,
      customerName: txt(c.name),
      customerNameKey: customerNameKey(txt(c.name)),
      customerTypeLabel,
      startDate: start.iso,
      endDate,
      termMonths,
      valueTotal,
      saleType,
      saleName: seller.saleName,
      amName: seller.amName,
      isUrgent: draft.isUrgent,
      teamCodes,
      mailReceivedDate: mail.iso,
      firstServiceDate: service.iso,
      firstServiceTime: serviceTime,
      note: txt(c.note) || null,
      renewedFromContractNo: renewedFrom?.contractNo ?? null,
      renewUnlinkedReason,
      reuseCustomerOf,
      defaults,
      blanks,
      warnings,
    });
  });

  // ---- ชื่อลูกค้าซ้ำ (เฉพาะแถวที่จะสร้างลูกค้าใหม่ = ไม่ใช่ Renew ผูก) ----
  const creating = plan.ready.filter((p) => !p.renewedFromContractNo && p.reuseCustomerOf.length === 0);
  const groups = new Map<string, PlannedJob[]>();
  for (const p of creating) {
    if ((ctx.systemNameKeys.get(p.branch)?.get(p.customerNameKey) ?? 0) > 0) {
      plan.nameMatchesSystem.push({ seq: p.seq, contractNo: p.contractNo, branch: p.branch });
    }
    const k = `${p.branch}|${p.customerNameKey}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  for (const g of groups.values()) if (g.length > 1) plan.nameGroupsInBatch.push({ branch: g[0]!.branch, contractNos: g.map((p) => p.contractNo) });
  return plan;
}

// ---------------------------------------------------------------------
// สรุป (ไม่มีข้อมูลลูกค้า)
// ---------------------------------------------------------------------

const toCents = (v: number) => Math.round(v * 100);

export interface JobPlanSummary {
  inputRows: number;
  ready: number;
  rejected: number;
  skippedExisting: number;
  newCount: number;
  renewLinked: number;
  renewUnlinked: number;
  totalValue: number;
  /** แยกตามแหล่ง: hq+fix = ชุด 140 · term = ชุดแก้ระยะ/ราคา 14 (2.136) */
  bySource: Record<string, { contracts: number; value: number }>;
  /** "สาขา" → { contracts, value } */
  byBranch: Record<string, { contracts: number; value: number }>;
  /** เดือนเริ่ม YYYY-MM → จำนวน */
  byStartMonth: Record<string, number>;
  /** แถวที่ใช้ค่ากลาง/ค่าเสนอ/คำสั่ง HQ */
  rowsWithDefaults: string[];
  /** แถวที่เว้นว่าง/คิดจากสูตร */
  rowsWithBlanks: string[];
  rowsWithWarnings: string[];
  rejectedRows: string[];
  skippedRows: string[];
  nameMatchesSystem: string[];
  nameGroupsInBatch: string[];
  /** Renew ไม่ผูก (ให้ host ตรวจ) */
  unlinkedRenewals: { contractNo: string; branch: string; startMonth: string; reason: string }[];
}

const label = (p: { seq: string; branch: string; contractNo: string }) => `ลำดับ ${p.seq} · ${p.branch} · ${p.contractNo}`;

export function summarizeJobPlan(plan: JobImportPlan, inputRows: number): JobPlanSummary {
  const byBranch: JobPlanSummary["byBranch"] = {};
  const byStartMonth: Record<string, number> = {};
  const bySource: JobPlanSummary["bySource"] = {};
  let cents = 0;
  for (const p of plan.ready) {
    const src = (bySource[p.source === "term" ? "term (แก้ระยะ/ราคา)" : "hq+fix (ชุด 140)"] ??= { contracts: 0, value: 0 });
    src.contracts++;
    src.value = (toCents(src.value) + toCents(p.valueTotal)) / 100;
    const b = (byBranch[p.branch] ??= { contracts: 0, value: 0 });
    b.contracts++;
    b.value = (toCents(b.value) + toCents(p.valueTotal)) / 100;
    const m = p.startDate.slice(0, 7);
    byStartMonth[m] = (byStartMonth[m] ?? 0) + 1;
    cents += toCents(p.valueTotal);
  }
  return {
    inputRows,
    ready: plan.ready.length,
    rejected: plan.rejected.length,
    skippedExisting: plan.skippedExisting.length,
    newCount: plan.ready.filter((p) => p.saleType === "new").length,
    renewLinked: plan.ready.filter((p) => p.renewedFromContractNo).length,
    renewUnlinked: plan.ready.filter((p) => p.saleType === "renew" && !p.renewedFromContractNo).length,
    totalValue: cents / 100,
    bySource,
    byBranch,
    byStartMonth: Object.fromEntries(Object.entries(byStartMonth).sort()),
    rowsWithDefaults: plan.ready.filter((p) => p.defaults.length).map((p) => `${label(p)}: ${p.defaults.join(" · ")}`),
    rowsWithBlanks: plan.ready.filter((p) => p.blanks.length).map((p) => `${label(p)}: ${p.blanks.join(" · ")}`),
    rowsWithWarnings: plan.ready.filter((p) => p.warnings.length).map((p) => `${label(p)}: ${p.warnings.join(" · ")}`),
    rejectedRows: plan.rejected.map((r) => `${label(r)}: ${r.reasons.join(" · ")}`),
    skippedRows: plan.skippedExisting.map(
      (s) => `${label(s)}: มีในระบบแล้ว (สาขา ${s.existingBranch}${s.importBatch === undefined ? "" : ` · ${s.importBatch ?? "เปิดในแอป"}`})`,
    ),
    nameMatchesSystem: plan.nameMatchesSystem.map((n) => `${label(n)}: ชื่อตรงลูกค้าเดิมในสาขา → สร้างลูกค้าใหม่ (ค่าเริ่มต้น)`),
    nameGroupsInBatch: plan.nameGroupsInBatch.map((g) => `${g.branch}: ${g.contractNos.join(", ")} ชื่อเดียวกันในชุด → แยกลูกค้าทุกเลข (ค่าเริ่มต้น)`),
    unlinkedRenewals: plan.ready
      .filter((p) => p.saleType === "renew" && !p.renewedFromContractNo)
      .map((p) => ({ contractNo: p.contractNo, branch: p.branch, startMonth: p.startDate.slice(0, 7), reason: p.renewUnlinkedReason ?? "" })),
  };
}

/** เอกสารให้ host ตรวจ Renew ไม่ผูกจากการนำเข้า (ไม่มีชื่อลูกค้า · HQ สั่ง 30 พ.ย.) */
export function unlinkedRenewalsMarkdown(summary: JobPlanSummary, batch: string, generatedOn: string): string {
  const rows = [...summary.unlinkedRenewals].sort((a, b) => a.branch.localeCompare(b.branch, "th") || a.startMonth.localeCompare(b.startMonth) || a.contractNo.localeCompare(b.contractNo));
  return [
    `# รายการ Renew ไม่ผูกสัญญาเดิม — นำเข้า batch \`${batch}\``,
    "",
    `สร้างจากแผนนำเข้า (dry-run) วันที่ ${generatedOn} · ${rows.length} สัญญา · ไม่มีชื่อลูกค้า (PDPA)`,
    "",
    "สัญญานำเข้า (import_batch มีค่า) **ไม่ขึ้นในหน้าตรวจ Renew ไม่ผูกของ host** (`list_unlinked_renewals` กรอง `import_batch IS NULL`) จึงใช้เอกสารนี้ตรวจแทน",
    "",
    "⚠ **ตอนนี้ผูกย้อนหลังในแอปยังไม่ได้** สำหรับสัญญาที่นำเข้าเป็นลูกค้าใหม่: `link_renewal_contract` ตั้งแค่ `renewed_from_contract_id` ไม่ย้ายลูกค้า",
    "และ trigger `contracts_renewal_same_customer` บังคับว่าสัญญาเดิมต้องเป็นลูกค้ารายเดียวกัน → ผูกแล้วจะ error (P0001)",
    "ยกเว้นแถวที่นำเข้าโดยใช้ลูกค้ารายเดิมอยู่แล้ว (เช่น สัญญาที่มีสัญญาเดิมให้เลือกหลายตัวและทุกตัวเป็นลูกค้ารายเดียวกัน)",
    "→ ระหว่างนี้ให้ host ตรวจและจดเลขสัญญาเดิมที่พบไว้ในเอกสารนี้ก่อน",
    "",
    "ข้อปรับหลัง go-live: (1) ให้ `list_unlinked_renewals` รวมสัญญานำเข้า (2) ให้ `link_renewal_contract` ย้ายสัญญาไปลูกค้าของสัญญาเดิม แล้วลบลูกค้าที่ไม่เหลือสัญญา",
    "",
    "| # | เลขสัญญา | สาขา | เดือนเริ่ม | เหตุผล |",
    "|---|---|---|---|---|",
    ...rows.map((r, i) => `| ${i + 1} | ${r.contractNo} | ${r.branch} | ${r.startMonth} | ${r.reason.replace(/\|/g, "/")} |`),
    "",
  ].join("\n");
}
