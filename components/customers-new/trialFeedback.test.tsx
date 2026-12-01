/**
 * ข้อที่เจ้าของเจอจากตัวทดลอง v0.12.0 (2 ธ.ค. 2026)
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { branchChoices, BranchInput } from "./BranchInput";
import { checkContractNos, CONTRACT_NO_DUPLICATE_ERROR, CONTRACT_NO_FORMAT_ERROR } from "./contractNo";
import { checkDraft, createDraft, missingLabel } from "./draftRow";
import { TableHeader } from "./table/TableHeader";

const branches = [
  { id: "b1", name: "นครปฐม", zoneId: "z1", zoneName: "1" },
  { id: "b2", name: "พิษณุโลก", zoneId: "z7", zoneName: "7" },
  { id: "b3", name: "พระราม 2", zoneId: "z2", zoneName: "2" },
];

describe("ข้อ 2: เลขที่สัญญาผิดรูปแบบต้องไม่บอกว่า 'ขาด'", () => {
  const label = (contractNo: string, error: string | undefined) =>
    missingLabel(checkDraft({ ...createDraft(), contractNo }, branches, error));

  it("พิมพ์ C26-… (ขาดตัว T) → บอกว่ารูปแบบไม่ถูก", () => {
    const error = checkContractNos(["C26-9900017"]).get(0);
    expect(error).toBe(CONTRACT_NO_FORMAT_ERROR);
    const t = label("C26-9900017", error);
    expect(t).toContain("รูปแบบเลขที่สัญญาไม่ถูก (ต้องเป็น CT26-0000000)");
    expect(t).not.toMatch(/ขาด[^·]*เลขที่สัญญา/);
  });

  it("เลขซ้ำ → บอกว่าซ้ำ", () => {
    const t = label("CT26-0000001", CONTRACT_NO_DUPLICATE_ERROR);
    expect(t).toContain(CONTRACT_NO_DUPLICATE_ERROR);
    expect(t).not.toMatch(/ขาด[^·]*เลขที่สัญญา/);
  });

  it("ยังไม่ใส่เลข → ยังเป็น 'ขาด เลขที่สัญญา'", () => {
    expect(label("", undefined)).toContain("ขาด เลขที่สัญญา");
  });
});

describe("ข้อ 1: ช่องสาขาใช้รายการของระบบเอง", () => {
  it("เปิดช่องที่มีชื่อสาขาครบอยู่แล้ว (ยังไม่พิมพ์) → เห็นทุกสาขา", () => {
    expect(branchChoices("นครปฐม", false, branches)).toHaveLength(3);
  });
  it("พิมพ์ → กรองตามคำที่พิมพ์", () => {
    expect(branchChoices("พิษ", true, branches).map((b) => b.name)).toEqual(["พิษณุโลก"]);
    expect(branchChoices("พระราม2", true, branches).map((b) => b.name)).toEqual(["พระราม 2"]);
  });
  it("เป็น combobox ไม่ใช้ datalist · ช่องอ่านอย่างเดียวไม่เป็น combobox", () => {
    const base = { value: "", onChange: vi.fn(), branches, "aria-label": "สาขา" };
    const html = renderToStaticMarkup(<BranchInput {...base} />);
    expect(html).toContain('role="combobox"');
    expect(html).not.toContain("list=");
    expect(renderToStaticMarkup(<BranchInput {...base} readOnly />)).not.toContain('role="combobox"');
  });
});

describe("ข้อ 5: คอลัมน์ในตารางไม่ถูกบีบจนตัวเลขล้น", () => {
  it("หัวคอลัมน์มูลค่าและสาขามีความกว้างขั้นต่ำ", () => {
    const html = renderToStaticMarkup(
      <table>
        <TableHeader />
      </table>,
    );
    for (const name of ["สาขา", "มูลค่า 1 ปี", "มูลค่า 3 ปี"]) {
      const th = html.split("<th").find((t) => t.includes(`>${name}</th>`));
      expect(th, name).toContain("min-w-[130px]");
    }
  });
});
