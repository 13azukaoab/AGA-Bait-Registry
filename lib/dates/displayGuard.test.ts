/**
 * Guard: วันที่ที่ผู้ใช้อ่านต้องเป็น DD/MM/YYYY (ค.ศ.) เสมอ — สแกน source ของ app/ และ components/
 *
 * Logic summary:
 *   * สแกนไฟล์ .ts/.tsx (ไม่รวม *.test.*) หา "รูปแบบที่มักทำให้ ISO / พ.ศ. หลุดไปแสดงบนจอ"
 *       1) toLocaleDateString / toLocaleTimeString / Intl.DateTimeFormat("th…") / `new Date(…).toLocaleString`
 *          (locale th ใช้ปฏิทินพุทธ → ปี พ.ศ.)
 *       2) toISOString().slice(0, 10) ในไฟล์หน้าจอ (ใช้ bangkokDateIso / todayBangkok แทน)
 *       3) JSX เรนเดอร์ field วันที่ดิบ เช่น `{s.startDate}` `{r.changedAt}` หรือ `${x.startDate}` ในข้อความ
 *          (ต้องผ่าน formatDmy / formatDmyDateTime ใน lib/dates/dmy.ts)
 *       4) `{x.slice(0, 10)}` เรนเดอร์ตรงๆ
 *   * ไม่จับ attribute (`value={date}` `min={minDate}` ขึ้นต้นด้วย "=") เพราะส่งต่อเป็นค่า ไม่ใช่ข้อความแสดงผล
 *   * ข้อยกเว้นรายบรรทัด: ใส่คอมเมนต์ `date-display-ok` ท้ายบรรทัดพร้อมเหตุผล (เช่น ค่าไป URL)
 *   * ข้อยกเว้นรายไฟล์ชั่วคราว: PENDING_FILES — ไฟล์ที่ยังรอแก้ · มีเทสเช็กว่ายังมีข้อผิดจริง
 *     ถ้าแก้ครบแล้วเทสจะบอกให้ลบออกจากลิสต์ (กันลิสต์ค้าง)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const SCAN_DIRS = ["app", "components"];

/** ไฟล์ที่ยังมี ISO ดิบรอแก้ (งานชนกับ session อื่น) — ลบออกเมื่อแก้แล้ว */
const PENDING_FILES: readonly string[] = [
  "components/customers-new/NewContractsClient.tsx",
];

interface Rule {
  name: string;
  re: RegExp;
  /** true = ตรวจเฉพาะไฟล์หน้าจอ .tsx (ไฟล์ logic .ts คำนวณค่า ไม่ได้แสดงผล) */
  tsxOnly?: boolean;
}

const FIELD = "[\\w.?!]*(?:[dD]ate|At|On|_at|_on|_date)";

const RULES: Rule[] = [
  { name: "toLocaleDateString/toLocaleTimeString (ใช้ formatDmy / formatDmyDateTime)", re: /toLocale(?:Date|Time)String\(/ },
  { name: 'Intl.DateTimeFormat("th…") ได้ปี พ.ศ.', re: /Intl\.DateTimeFormat\(\s*["']th/ },
  { name: "new Date(…).toLocaleString (ได้ปี พ.ศ./รูปแบบตามเครื่อง)", re: /new Date\([^)]*\)\.toLocaleString\(/ },
  { name: "toISOString().slice(0, 10) (ใช้ bangkokDateIso / todayBangkok)", re: /toISOString\(\)\.slice\(0, ?10\)/, tsxOnly: true },
  { name: "JSX เรนเดอร์ field วันที่ดิบ {x.someDate}", re: new RegExp(`(?<![=\\w$])\\{${FIELD}\\}`) },
  { name: "template literal ฝัง field วันที่ดิบ ข้อความ ${x.someDate}", re: new RegExp(`(?<!\`)\\$\\{${FIELD}\\}`) },
  { name: "JSX เรนเดอร์ {x.slice(0, 10)} ตรงๆ", re: /(?<![=\w$])\{[\w.?!]+\.slice\(0, ?10\)\}/ },
];

const ALLOW_MARK = "date-display-ok";

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
}

function scan(file: string): string[] {
  const hits: string[] = [];
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    if (line.includes(ALLOW_MARK)) return;
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    for (const r of RULES) if ((!r.tsxOnly || file.endsWith(".tsx")) && r.re.test(line)) hits.push(`${i + 1}: [${r.name}] ${trimmed.slice(0, 120)}`);
  });
  return hits;
}

const files: string[] = [];
for (const d of SCAN_DIRS) walk(join(ROOT, d), files);
const rel = (f: string) => relative(ROOT, f).split(sep).join("/");

describe("วันที่แสดงผลต้องเป็น DD/MM/YYYY (guard)", () => {
  it("ไม่มีรูปแบบที่ปล่อย ISO / พ.ศ. ขึ้นจอ (นอกจากไฟล์ใน PENDING_FILES)", () => {
    const bad: string[] = [];
    for (const f of files) {
      if (PENDING_FILES.includes(rel(f))) continue;
      for (const h of scan(f)) bad.push(`${rel(f)}:${h}`);
    }
    expect(bad, `พบวันที่ที่ไม่ผ่าน formatDmy:\n${bad.join("\n")}`).toEqual([]);
  });

  it("PENDING_FILES ไม่มีรายการค้าง (ยังมีข้อผิดจริงทุกไฟล์ในลิสต์)", () => {
    for (const p of PENDING_FILES) {
      const f = files.find((x) => rel(x) === p);
      expect(f, `${p} ไม่พบไฟล์ — ลบออกจาก PENDING_FILES`).toBeDefined();
      expect(scan(f as string).length, `${p} แก้ครบแล้ว — ลบออกจาก PENDING_FILES`).toBeGreaterThan(0);
    }
  });

  it("ตัวตรวจจับทำงานจริง (ตัวอย่างที่ต้องจับ / ต้องไม่จับ)", () => {
    const hit = (s: string) => RULES.some((r) => r.re.test(s));
    expect(hit("<td>{s.startDate}</td>")).toBe(true);
    expect(hit("`บันทึกเมื่อ ${r.changedAt}`")).toBe(true);
    expect(hit("{d.toLocaleDateString()}")).toBe(true);
    expect(hit("{new Date(x).toLocaleString('th-TH')}")).toBe(true);
    expect(hit("<DateInput value={form.visitDate} min={minDate} />")).toBe(false);
    expect(hit("<td>{formatDmy(s.startDate)}</td>")).toBe(false);
    expect(hit("`/customers/new?month=${k.startDate.slice(0, 7)}`")).toBe(false);
  });
});
