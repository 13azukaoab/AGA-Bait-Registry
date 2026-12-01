/**
 * Seller-name matching (DECISIONS 2.143) — pure functions, no UI, no DB.
 *
 * Used by the "ผู้ขาย" combobox on /customers/new. The master list (table `sellers`,
 * ~116 names) can hold the SAME name in several branches (e.g. เจนจิรา), so
 * lookups are branch-aware.
 *
 * TWO kinds of normalization — do not mix them up:
 *  1) normalizeLikeDb  = EXACTLY what the database does to decide "is this name new?":
 *       trim + collapse all whitespace + lowercase. Nothing else (no title stripping).
 *       Used by findExactSeller / isNewSellerName so the "ชื่อใหม่" label always agrees
 *       with the DB auto-add on save (it checks ALL branches).
 *  2) normalizeThaiName = looser, for SUGGESTIONS ONLY: also NFC, removes zero-width
 *       chars, strips title prefixes (คุณ/นาย/นาง/นางสาว/น.ส./K./Khun) and is compared
 *       with spaces removed too. Display always keeps the original text.
 *
 * matchSellers: needs >= minChars (default 2). Match = prefix of full name (rank 0),
 *   prefix of any word (1), substring (2). Sort: same branch first -> rank -> Thai
 *   collation -> branch/id (stable). Retired (`active === false`) names are hidden.
 *
 * findExactSeller: exact (DB-normalized) match across all branches; prefers the row's
 *   branch; if the name exists only in several OTHER branches it returns
 *   `ambiguous: true` so the UI does not guess the position.
 *
 * Contract (หมวด 2, early version): table `sellers` (id, name, position 'AM'|'Sale',
 * branch_id uuid|null, is_active). `branch` below is the branch_id (compare by id, never
 * by name); `branchName` is only for display. Use toSellerOption() to map a DB row.
 */

export type SellerOption = {
  id: string;
  name: string;
  /** 'AM' | 'Sale' per contract; kept open in case the list grows */
  position: "AM" | "Sale" | string;
  /** branch_id (uuid) or null = not tied to a branch. Compared by id. */
  branch: string | null;
  /** branch display name for the label (optional) */
  branchName?: string | null;
  /** false = retired name, hidden from suggestions */
  active?: boolean;
};

export type SellerMatch = SellerOption & {
  /** true when the seller belongs to the row's branch (for the UI badge) */
  isSameBranch: boolean;
  /** 0 = prefix of full name, 1 = prefix of a word, 2 = substring */
  matchRank: 0 | 1 | 2;
};

export type MatchOptions = {
  /** the row's branch_id */
  branch?: string | null;
  limit?: number;
  minChars?: number;
};

export type ExactSellerResult = {
  /** the picked seller; null when none found or when ambiguous */
  seller: SellerOption | null;
  /** same name in several other branches and none in the row's branch */
  ambiguous: boolean;
  /** all exact matches considered (for a UI chooser when ambiguous) */
  matches: SellerOption[];
};

/** Row shape returned by `from('sellers').select('id,name,position,branch_id,is_active')` */
export type SellerRow = {
  id: string;
  name: string;
  position: string;
  branch_id: string | null;
  is_active: boolean | null;
};

const ZERO_WIDTH = /[​-‍⁠﻿]/g;
// Order matters: longer prefixes first (นางสาว before นาง).
const TITLE_PREFIXES = ["นางสาว", "นาง", "นาย", "คุณ", "น.ส.", "k.", "khun"];

const collator = new Intl.Collator("th");

/** Map a DB row (+ branch name lookup) to a SellerOption. */
export function toSellerOption(
  row: SellerRow,
  branchNameById?: ReadonlyMap<string, string>,
): SellerOption {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    branch: row.branch_id,
    branchName: row.branch_id ? (branchNameById?.get(row.branch_id) ?? null) : null,
    active: row.is_active !== false,
  };
}

/** Position from DB ('AM' | 'Sale') to the draft row's role value. */
export function positionToRole(position: string): "am" | "sale" {
  return position.trim().toLowerCase() === "am" ? "am" : "sale";
}

/**
 * The DB's normalization (trim + collapse whitespace + lowercase) — nothing more.
 * `\s` also covers NBSP (U+00A0) and U+FEFF; zero-width spaces are NOT touched
 * because the DB does not touch them either.
 */
export function normalizeLikeDb(input: string): string {
  return (input ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Loose normalization for suggestions only (see header). */
export function normalizeThaiName(input: string): string {
  let s = (input ?? "")
    .normalize("NFC")
    .replace(ZERO_WIDTH, "")
    // decomposed sara am (nikhahit + sara aa) -> sara am
    .replace(/ํา/g, "ำ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  for (const prefix of TITLE_PREFIXES) {
    if (!s.startsWith(prefix)) continue;
    const rest = s.slice(prefix.length);
    // "khun" must end at a word boundary ("khun somchai", not "khunanan"); "k." is
    // self-delimiting, Thai titles are usually written attached to the name.
    if (prefix === "khun" && rest !== "" && !rest.startsWith(" ")) continue;
    const stripped = rest.trim();
    // Never strip a name down to nothing ("นาย" typed alone stays "นาย").
    if (stripped === "") break;
    s = stripped;
    break;
  }
  return s;
}

function sameBranch(a: string | null | undefined, b: string | null | undefined): boolean {
  return a != null && b != null && a === b;
}

function compact(s: string): string {
  return s.replace(/ /g, "");
}

function rankOf(q: string, qc: string, name: string, nameC: string): 0 | 1 | 2 | null {
  if (name.startsWith(q) || nameC.startsWith(qc)) return 0;
  if (name.split(" ").some((w) => w.startsWith(q))) return 1;
  if (name.includes(q) || nameC.includes(qc)) return 2;
  return null;
}

export function matchSellers(
  query: string,
  options: readonly SellerOption[],
  { branch = null, limit = 8, minChars = 2 }: MatchOptions = {},
): SellerMatch[] {
  const q = normalizeThaiName(query);
  if (q.length < minChars) return [];
  const qc = compact(q);

  const found: SellerMatch[] = [];
  for (const o of options) {
    if (o.active === false) continue;
    const name = normalizeThaiName(o.name);
    const rank = rankOf(q, qc, name, compact(name));
    if (rank === null) continue;
    found.push({ ...o, isSameBranch: sameBranch(o.branch, branch), matchRank: rank });
  }

  found.sort(
    (a, b) =>
      Number(b.isSameBranch) - Number(a.isSameBranch) ||
      a.matchRank - b.matchRank ||
      collator.compare(a.name, b.name) ||
      collator.compare(a.branchName ?? a.branch ?? "", b.branchName ?? b.branch ?? "") ||
      a.id.localeCompare(b.id),
  );
  return found.slice(0, Math.max(0, limit));
}

export function findExactSeller(
  name: string,
  options: readonly SellerOption[],
  branch: string | null = null,
): ExactSellerResult {
  const target = normalizeLikeDb(name);
  if (target === "") return { seller: null, ambiguous: false, matches: [] };

  const all = options.filter((o) => normalizeLikeDb(o.name) === target);
  // Prefer active names; a retired name is only used when nothing active matches.
  const active = all.filter((o) => o.active !== false);
  const matches = active.length > 0 ? active : all;
  if (matches.length === 0) return { seller: null, ambiguous: false, matches: [] };

  const local = matches.filter((o) => sameBranch(o.branch, branch));
  if (local.length > 0) return { seller: local[0] ?? null, ambiguous: false, matches };
  if (matches.length === 1) return { seller: matches[0] ?? null, ambiguous: false, matches };
  return { seller: null, ambiguous: true, matches };
}

/** True when the DB would add this name (non-empty, no match in ANY branch). */
export function isNewSellerName(name: string, options: readonly SellerOption[]): boolean {
  if (normalizeLikeDb(name) === "") return false;
  return findExactSeller(name, options).matches.length === 0;
}

/**
 * ตอนออกจากช่องผู้ขาย (blur) ควรเติมตำแหน่งอัตโนมัติไหม — เติมเฉพาะเมื่อ "ชื่อถูกพิมพ์เปลี่ยนใน session โฟกัสนี้"
 * และไม่ได้เลือกจากรายการ (เลือกจากรายการเติมตำแหน่งของรายการนั้นไปแล้ว ห้ามทับด้วยผู้ขายสาขาอื่นชื่อซ้ำ)
 * ผลคือ: แค่ Tab ผ่านช่อง / แก้ตำแหน่งเองแล้วโฟกัสช่องชื่อเฉยๆ / เปิดแถวที่บันทึกแล้วแก้ ไม่แตะตำแหน่งเดิม
 */
export function shouldAutofillOnBlur(args: {
  valueAtFocus: string;
  value: string;
  pickedFromList: boolean;
}): boolean {
  if (args.pickedFromList) return false;
  return normalizeLikeDb(args.value) !== normalizeLikeDb(args.valueAtFocus);
}

/**
 * ผู้ขายที่ต้องเติมตำแหน่งให้ตอน blur (null = ไม่เติมอะไร)
 * ต้องผ่าน shouldAutofillOnBlur + ชื่อตรงเป๊ะ (กฎ DB) + ไม่กำกวม + ไม่ใช่ชื่อที่ปิดใช้งาน (inactive ไม่เติม)
 */
export function sellerToAutofillOnBlur(args: {
  valueAtFocus: string;
  value: string;
  pickedFromList: boolean;
  options: readonly SellerOption[];
  branchId: string | null;
}): SellerOption | null {
  if (!shouldAutofillOnBlur(args)) return null;
  const exact = findExactSeller(args.value, args.options, args.branchId);
  if (!exact.seller || exact.ambiguous || exact.seller.active === false) return null;
  return exact.seller;
}

export function formatSellerLabel(
  o: Pick<SellerOption, "name" | "position" | "branchName">,
): string {
  const parts = [o.name, o.position];
  if (o.branchName) parts.push(o.branchName);
  return parts.join(" · ");
}
