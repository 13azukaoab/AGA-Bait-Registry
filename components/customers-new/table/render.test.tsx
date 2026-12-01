import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SaveBar } from "../SaveBar";
import { TableHeader } from "./TableHeader";

describe("TableHeader", () => {
  const html = renderToStaticMarkup(
    <table>
      <TableHeader />
    </table>,
  );
  it("มี 24 คอลัมน์ และคง data-tour ของบทเรียน", () => {
    expect(html.match(/<th /g)).toHaveLength(24);
    for (const tour of ["new-form", "new-tier", "cust-upload"]) {
      expect(html).toContain(`data-tour="${tour}"`);
    }
  });
});

describe("SaveBar", () => {
  const base = {
    readyCount: 1,
    draftCount: 2,
    saving: false,
    pendingFileCount: 0,
    onAddRow: () => {},
    onSaveAll: () => {},
  };
  it("แสดงแถบ + ปุ่มบันทึก (data-tour new-save) และไม่เตือนไฟล์เมื่อไม่มีไฟล์รอ", () => {
    const html = renderToStaticMarkup(<SaveBar {...base} />);
    expect(html).toContain('data-testid="save-bar"');
    expect(html).toContain('data-tour="new-save"');
    expect(html).not.toContain('role="status"');
  });
  it("เตือนจำนวนไฟล์ที่รอบันทึก", () => {
    const html = renderToStaticMarkup(<SaveBar {...base} pendingFileCount={3} />);
    expect(html).toContain("มีไฟล์รอบันทึก 3 ไฟล์");
  });
});

describe("FilterBar / SaveBar — ปุ่มเพิ่มแถวต้องเรียก onAddRow จริง (กันบั๊ก () => onAddRow)", () => {
  it("ไม่มีรูปแบบ () => onAddRow ที่คืนฟังก์ชันโดยไม่เรียก", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    for (const f of ["FilterBar.tsx", "SaveBar.tsx"]) {
      const src = readFileSync(join(__dirname, "..", f), "utf8");
      expect(src).not.toMatch(/=>\s*onAddRow\s*[}\)]/);
      expect(src).toMatch(/onClick=\{onAddRow\}|onAddRow\(\)/);
    }
  });
});
