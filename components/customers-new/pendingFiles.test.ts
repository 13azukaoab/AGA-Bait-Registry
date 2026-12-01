import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { countPendingFiles } from "./pendingFiles";

describe("หัวตารางค้าง (sticky header)", () => {
  // ค่าคงที่ TH / TABLE_BOX ย้ายไป table/columns.ts (refactor แยกไฟล์)
  const src = readFileSync(new URL("./table/columns.ts", import.meta.url), "utf8");
  it("th ใช้ sticky top-0 พื้นทึบ และกล่องตารางจำกัดความสูง + เลื่อนแนวตั้ง", () => {
    expect(src).toMatch(/const TH =\s*"sticky top-0 z-10[^"]*bg-surface-2/);
    expect(src).toMatch(/const TABLE_BOX =\s*"[^"]*min-height:800px\)\]:max-h-\[calc\(100dvh-var\(--topbar-h\)[^"]*min-height:800px\)\]:overflow-y-auto/);
  });
});

describe("countPendingFiles", () => {
  it("นับเฉพาะแถวที่มีไฟล์รอบันทึก", () => {
    expect(countPendingFiles([])).toBe(0);
    expect(countPendingFiles([{ pendingPdf: null }, { pendingPdf: undefined }, {}])).toBe(0);
    expect(countPendingFiles([{ pendingPdf: { file: 1 } }, { pendingPdf: null }, { pendingPdf: { file: 2 } }])).toBe(2);
  });
});

describe("แถบบันทึกต้องไม่อยู่ในกล่องเลื่อนแนวนอน (บั๊กปุ่มบันทึกหายเมื่อเลื่อนตารางไปขวา)", () => {
  const src = readFileSync(new URL("./NewContractsClient.tsx", import.meta.url), "utf8");
  // เนื้อแถบบันทึกย้ายไป SaveBar.tsx — ใน client ใช้ <SaveBar /> เป็นตัวแทนตำแหน่ง
  const barSrc = readFileSync(new URL("./SaveBar.tsx", import.meta.url), "utf8");
  it("แถบบันทึกมาหลังปิดกล่อง overflow-x-auto ของตาราง", () => {
    const scrollOpen = src.indexOf("className={TABLE_BOX}");
    const tableEnd = src.indexOf("</table>", scrollOpen);
    const barStart = src.indexOf("<SaveBar");
    expect(scrollOpen).toBeGreaterThan(-1);
    expect(barStart).toBeGreaterThan(tableEnd);
    // ระหว่าง </table> กับแถบ ต้องมี </div> ปิดกล่องเลื่อนแล้ว
    expect(src.slice(tableEnd, barStart)).toMatch(/<\/div>/);
    // และปุ่มบันทึกอยู่ในแถบนั้น ไม่ใช่ก่อนหน้า
    expect(barSrc.indexOf('data-testid="save-bar"')).toBeGreaterThan(-1);
    expect(barSrc.indexOf('data-tour="new-save"')).toBeGreaterThan(barSrc.indexOf('data-testid="save-bar"'));
  });
});
