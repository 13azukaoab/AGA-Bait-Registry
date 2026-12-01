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
