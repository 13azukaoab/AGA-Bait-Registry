/**
 * รายชื่อผู้ขายไฟล์จริง 1 ธ.ค. 2026 (fixtures · ไม่ commit) — ไม่มีไฟล์ = skip เอง · assert เฉพาะจำนวน/เลขแถว
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { planSellerImport } from "./sellerImport";
import { parseSellerList } from "./sellerList";
import { readXlsx } from "./xlsx/readXlsx";
import { BRANCHES } from "./branches";

const DIR = process.env.AGA_FIXTURES_DIR ?? resolve(process.cwd(), "fixtures");
const FILE = join(DIR, "sellers-2026-12-01.xlsx");

describe.skipIf(!existsSync(FILE))("รายชื่อผู้ขาย 1 ธ.ค. (ไฟล์จริง)", () => {
  it("116 แถว map ได้ทั้งหมด · 42 สาขา · AM 66 / Sale 50 · ชื่อซ้ำคนละสาขา 1 · ตำแหน่งขัดกับข้อความสาขา 1", () => {
    const res = parseSellerList(readXlsx(FILE)[0]!.rows);
    expect(res.rowsRead).toBe(116);
    expect(res.sellers).toHaveLength(116);
    expect(res.unmatched).toEqual([]);
    expect(res.duplicates).toEqual([]);
    expect(new Set(res.sellers.map((s) => s.branch)).size).toBe(42);
    expect(res.sellers.filter((s) => s.position === "AM")).toHaveLength(66);
    expect(res.sameNameOtherBranch).toHaveLength(1);
    expect(res.warnings.map((w) => w.row)).toEqual([115]);
    expect(res.cleaned.map((c) => c.row)).toEqual([92]);

    const plan = planSellerImport({ parsed: res, branchIds: new Map(BRANCHES.map((b) => [b.name, b.name])), existing: [] });
    expect(plan.toInsert).toHaveLength(116);
    expect(plan.blocked).toEqual([]);
  });
});
