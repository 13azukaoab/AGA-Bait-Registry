/**
 * ตัวแปลงไฟล์ "รายชื่อผู้ขาย" (AM / Sale) → แถวพร้อมนำเข้าตาราง sellers (DECISIONS 2.143)
 * pure function — รับ grid ของชีท (อ่านไฟล์ด้วย lib/import/xlsx/readXlsx.ts ฝั่งผู้เรียก)
 *
 * รูปแบบไฟล์ (sellers-2026-12-01.xlsx · Sheet1): ไม่มีหัวตาราง · คอลัมน์ B = ชื่อ · C = ตำแหน่ง · D = ชื่อสาขาอังกฤษ
 *   เช่น "AM. Pattanakarn Branch" · "Sale Consultant Rayong Branch" · "Sale. Satorn Branch"
 *
 * Logic summary:
 *   1. ชื่อ: trim + ยุบช่องว่างซ้อนเหลือ 1 (normalizeSellerName) · ว่าง / ยาวเกิน 80 ตัวอักษร (กติกา SL001) = unmatched
 *   2. ตำแหน่ง (คอลัมน์ C เป็นหลัก): "AM" / "Sale" (ไม่สนตัวพิมพ์เล็กใหญ่) · ค่าอื่น/ว่าง = unmatched
 *      คำนำหน้าในคอลัมน์ D (AM. / Sale) ไม่ตรงกับ C → ใช้ C แต่จดไว้ใน warnings ให้ HQ ถามเจ้าของ
 *   3. สาขา: ตัดคำนำหน้า (AM / AM. / Sale / Sale. / Sale Consultant) และคำว่า Branch · ตัดจุด/ช่องว่างทั้งหมด ·
 *      ตัวพิมพ์เล็ก → ค้นในตาราง BRANCH_EN_TO_TH (เขียนตายตัว รวมคำสะกดผิดที่รู้ เช่น Samutprakran · Puket ·
 *      Nakornratsrima) · ไม่เจอ = unmatched (ห้ามเดา ห้ามใส่ null เอง)
 *   4. แถวว่างทั้งแถว = ข้าม (ไม่นับ) · แถวที่มีบางช่อง = ประมวลผล
 *   5. ซ้ำ: คีย์ = ชื่อ normalize (lowercase) + สาขา (ตรงกับ unique index ของตาราง sellers หมวด 2)
 *      → แถวหลังที่ชนแถวก่อน = duplicates (ไม่ส่งเข้า sellers) · ชื่อเดียวกันคนละสาขา = คนละคน (sameNameOtherBranch)
 */
import type { CellValue } from "./registrySheet";
import { BRANCHES } from "./branches";

export type SellerPosition = "AM" | "Sale";

/** ความยาวชื่อสูงสุด (ตรงกับ check SL001 ของตาราง sellers) */
export const SELLER_NAME_MAX = 80;

/** คอลัมน์ในไฟล์ (0-based) */
export const SELLER_COLS = { name: 1, position: 2, branch: 3 } as const;

/**
 * ชื่อสาขาอังกฤษ (ตัดคำนำหน้า/Branch/จุด/ช่องว่าง แล้วตัวพิมพ์เล็ก) → ชื่อสาขาไทยตาม lib/import/branches.ts
 * ใส่คำสะกดที่เจอจริงในไฟล์ + คำสะกดมาตรฐาน · เพิ่มคำใหม่ได้ที่นี่เท่านั้น (ห้ามจับคู่แบบคล้าย)
 */
export const BRANCH_EN_TO_TH: Readonly<Record<string, string>> = {
  // เขต 1
  phutthamonthon: "พุทธมณฑล",
  buddhamonthon: "พุทธมณฑล",
  nakornpatom: "นครปฐม",
  nakhonpathom: "นครปฐม",
  huahin: "หัวหิน",
  // เขต 2
  satorn: "สาทร",
  sathorn: "สาทร",
  patumwan: "ปทุมวัน",
  pathumwan: "ปทุมวัน",
  rama4: "พระราม 4",
  nonthaburi: "นนทบุรี",
  // เขต 3
  patumthani: "ปทุมธานี",
  pathumthani: "ปทุมธานี",
  ramintra: "รามอินทรา",
  ayuthaya: "อยุธยา",
  ayutthaya: "อยุธยา",
  // เขต 4
  ladprao: "ลาดพร้าว",
  latphrao: "ลาดพร้าว",
  pattanakarn: "พัฒนาการ",
  phatthanakan: "พัฒนาการ",
  suwintawong: "สุวินทวงศ์",
  suwinthawong: "สุวินทวงศ์",
  prachachuen: "ประชาชื่น",
  // เขต 5
  samutprakran: "สมุทรปราการ", // สะกดผิดในไฟล์
  samutprakarn: "สมุทรปราการ",
  samutprakan: "สมุทรปราการ",
  pattaya: "พัทยา",
  rayong: "ระยอง",
  // เขต 6
  sukhumwit: "สุขุมวิท",
  paknum: "ปากน้ำ",
  paknam: "ปากน้ำ",
  chonburi: "ชลบุรี",
  // เขต 7
  chiangrai: "เชียงราย",
  chiangmai: "เชียงใหม่",
  tak: "ตาก",
  pissanulok: "พิษณุโลก",
  phitsanulok: "พิษณุโลก",
  // เขต 8
  nakornratsrima: "โคราช", // สะกดผิดในไฟล์ (นครราชสีมา)
  nakhonratchasima: "โคราช",
  korat: "โคราช",
  khonkaen: "ขอนแก่น",
  udonthani: "อุดรธานี",
  ubonratchathani: "อุบลราชธานี",
  // เขต 9
  pakchong: "ปากช่อง",
  saraburi: "สระบุรี",
  lopburi: "ลพบุรี",
  // เขต 10
  suratthani: "สุราษฎร์ธานี",
  kohsamui: "เกาะสมุย",
  pangnga: "พังงา",
  phangnga: "พังงา",
  // เขต 11
  krabi: "กระบี่",
  puket: "ภูเก็ต", // สะกดผิดในไฟล์
  phuket: "ภูเก็ต",
  hatyai: "หาดใหญ่",
  // เขต 12
  ranong: "ระนอง",
  nakornsritammarat: "นครศรีธรรมราช",
  nakhonsithammarat: "นครศรีธรรมราช",
  trang: "ตรัง",
  chumporn: "ชุมพร",
  chumphon: "ชุมพร",
  // เขต 13
  rama2: "พระราม 2",
  prachinburi: "ปราจีนบุรี",
};

export interface ParsedSeller {
  /** แถวในไฟล์ (1-based แบบ Excel) */
  row: number;
  name: string;
  position: SellerPosition;
  /** ชื่อสาขาไทย (ตรงกับ branches.name) */
  branch: string;
  /** ข้อความสาขาตามไฟล์ (หลัง trim) */
  branchRaw: string;
}

export type UnmatchedReason = "emptyName" | "nameTooLong" | "unknownPosition" | "unknownBranch";

export interface UnmatchedSellerRow {
  row: number;
  name: string;
  positionRaw: string;
  branchRaw: string;
  reasons: UnmatchedReason[];
}

export interface SellerWarning {
  row: number;
  kind: "positionLabelMismatch";
  detail: string;
}

export interface CleanedName {
  row: number;
  raw: string;
  name: string;
}

export interface DuplicateSellerRow {
  row: number;
  /** แถวแรกที่ใช้คีย์เดียวกัน */
  firstRow: number;
  name: string;
  branch: string;
}

export interface SellerListResult {
  /** แถวที่ไม่ว่าง (มีช่องใดช่องหนึ่ง) */
  rowsRead: number;
  sellers: ParsedSeller[];
  unmatched: UnmatchedSellerRow[];
  duplicates: DuplicateSellerRow[];
  cleaned: CleanedName[];
  warnings: SellerWarning[];
  /** ชื่อเดียวกัน (normalize) ที่อยู่หลายสาขา → นับเป็นคนละคน */
  sameNameOtherBranch: { name: string; rows: { row: number; branch: string; position: SellerPosition }[] }[];
}

function text(v: CellValue | undefined): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

/** trim + ยุบช่องว่างซ้อนเหลือ 1 — ชุดช่องว่าง = JS \s ตรงกับ seller_name_normalize() ใน DB (M48) */
export function normalizeSellerName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

/** คีย์เทียบชื่อ — กฎเดียวกับ unique index ของ sellers (trim / ยุบช่องว่าง / lowercase) */
export function sellerNameKey(name: string): string {
  return normalizeSellerName(name).toLowerCase();
}

/** "AM" / "Sale" (ไม่สนตัวพิมพ์ · ตัดจุดท้าย) · อื่น = null */
export function parseSellerPosition(raw: string): SellerPosition | null {
  const v = normalizeSellerName(raw).replace(/\.$/, "").toLowerCase();
  if (v === "am") return "AM";
  if (v === "sale") return "Sale";
  return null;
}

const PREFIX_RE = /^(am\.?|sale\s*consultant\.?|sale\.?)(?=\s|$)/i;

/** ตำแหน่งที่บอกในคำนำหน้าคอลัมน์สาขา (ไม่มี = null) */
export function branchLabelPosition(raw: string): SellerPosition | null {
  const m = PREFIX_RE.exec(normalizeSellerName(raw));
  if (!m) return null;
  return m[1]!.toLowerCase().startsWith("am") ? "AM" : "Sale";
}

/** คีย์ของข้อความสาขาอังกฤษ (ตัดคำนำหน้า/Branch/จุด/ช่องว่าง · ตัวพิมพ์เล็ก) */
export function branchKey(raw: string): string {
  return normalizeSellerName(raw)
    .replace(PREFIX_RE, "")
    .replace(/\bbranch\b/gi, "")
    .replace(/[\s.]+/g, "")
    .toLowerCase();
}

/** ชื่อสาขาอังกฤษ → ชื่อสาขาไทย · ไม่รู้จัก = null (ห้ามเดา) */
export function mapBranchName(raw: string): string | null {
  const key = branchKey(raw);
  if (key === "") return null;
  return Object.prototype.hasOwnProperty.call(BRANCH_EN_TO_TH, key) ? BRANCH_EN_TO_TH[key]! : null;
}

// ตรวจตอนโหลดโมดูล: ทุกค่าในตารางต้องเป็นชื่อสาขาจริง (กันพิมพ์ชื่อไทยผิด)
const KNOWN_BRANCHES = new Set(BRANCHES.map((b) => b.name));
for (const [en, th] of Object.entries(BRANCH_EN_TO_TH)) {
  if (!KNOWN_BRANCHES.has(th)) throw new Error(`BRANCH_EN_TO_TH: ${en} → ${th} ไม่ใช่ชื่อสาขาใน branches.ts`);
}

/** แปลงทั้งชีท (ดู Logic summary) */
export function parseSellerList(rows: readonly (readonly CellValue[] | undefined)[]): SellerListResult {
  const sellers: ParsedSeller[] = [];
  const unmatched: UnmatchedSellerRow[] = [];
  const duplicates: DuplicateSellerRow[] = [];
  const cleaned: CleanedName[] = [];
  const warnings: SellerWarning[] = [];
  const byKey = new Map<string, ParsedSeller>();
  let rowsRead = 0;

  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i] ?? [];
    const rawName = text(cells[SELLER_COLS.name]);
    const positionRaw = normalizeSellerName(text(cells[SELLER_COLS.position]));
    const branchRaw = normalizeSellerName(text(cells[SELLER_COLS.branch]));
    const name = normalizeSellerName(rawName);
    if (name === "" && positionRaw === "" && branchRaw === "") continue;
    rowsRead++;
    const row = i + 1;

    if (name !== "" && name !== rawName) cleaned.push({ row, raw: rawName, name });

    const reasons: UnmatchedReason[] = [];
    if (name === "") reasons.push("emptyName");
    else if (name.length > SELLER_NAME_MAX) reasons.push("nameTooLong");
    const position = parseSellerPosition(positionRaw);
    if (!position) reasons.push("unknownPosition");
    const branch = mapBranchName(branchRaw);
    if (!branch) reasons.push("unknownBranch");

    if (reasons.length > 0 || !position || !branch) {
      unmatched.push({ row, name, positionRaw, branchRaw, reasons });
      continue;
    }

    const labelPos = branchLabelPosition(branchRaw);
    if (labelPos && labelPos !== position) {
      warnings.push({
        row,
        kind: "positionLabelMismatch",
        detail: `ตำแหน่ง (C) = ${position} แต่ข้อความสาขา (D) ขึ้นต้นด้วย ${labelPos} — ใช้ค่าจาก C`,
      });
    }

    const seller: ParsedSeller = { row, name, position, branch, branchRaw };
    const key = `${sellerNameKey(name)}|${branch}`;
    const first = byKey.get(key);
    if (first) {
      duplicates.push({ row, firstRow: first.row, name, branch });
      continue;
    }
    byKey.set(key, seller);
    sellers.push(seller);
  }

  const byName = new Map<string, ParsedSeller[]>();
  for (const s of sellers) {
    const k = sellerNameKey(s.name);
    const list = byName.get(k) ?? [];
    list.push(s);
    byName.set(k, list);
  }
  const sameNameOtherBranch = [...byName.values()]
    .filter((list) => list.length > 1)
    .map((list) => ({
      name: list[0]!.name,
      rows: list.map((s) => ({ row: s.row, branch: s.branch, position: s.position })),
    }));

  return { rowsRead, sellers, unmatched, duplicates, cleaned, warnings, sameNameOtherBranch };
}
