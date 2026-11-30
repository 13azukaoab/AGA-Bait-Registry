import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { countPendingFiles } from "./pendingFiles";

describe("countPendingFiles", () => {
  it("นับเฉพาะแถวที่มีไฟล์รอบันทึก", () => {
    expect(countPendingFiles([])).toBe(0);
    expect(countPendingFiles([{ pendingPdf: null }, { pendingPdf: undefined }, {}])).toBe(0);
    expect(countPendingFiles([{ pendingPdf: { file: 1 } }, { pendingPdf: null }, { pendingPdf: { file: 2 } }])).toBe(2);
  });
});

describe("แถบบันทึกต้องไม่อยู่ในกล่องเลื่อนแนวนอน (บั๊กปุ่มบันทึกหายเมื่อเลื่อนตารางไปขวา)", () => {
  const src = readFileSync(new URL("./NewContractsClient.tsx", import.meta.url), "utf8");
  it("แถบบันทึกมาหลังปิดกล่อง overflow-x-auto ของตาราง", () => {
    const scrollOpen = src.indexOf("relative overflow-x-auto rounded-[var(--radius-card)]");
    const tableEnd = src.indexOf("</table>", scrollOpen);
    const barStart = src.indexOf('data-testid="save-bar"');
    expect(scrollOpen).toBeGreaterThan(-1);
    expect(barStart).toBeGreaterThan(tableEnd);
    // ระหว่าง </table> กับแถบ ต้องมี </div> ปิดกล่องเลื่อนแล้ว
    expect(src.slice(tableEnd, barStart)).toMatch(/<\/div>/);
    // และปุ่มบันทึกอยู่ในแถบนั้น ไม่ใช่ก่อนหน้า
    expect(src.indexOf('data-tour="new-save"')).toBeGreaterThan(barStart);
  });
});
