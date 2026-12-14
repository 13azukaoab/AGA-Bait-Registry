import { describe, expect, it } from "vitest";

import { csvCell, registryCsv, registryFileName, tierText } from "./registryExport";
import type { RegistryRow } from "./registryTypes";

const row: RegistryRow = {
  contractId: "c1",
  customerId: "u1",
  customerName: 'บริษัท "เอ" จำกัด, สาขา 1',
  customerAddress: "99/1 หมู่ 2, ต.ศาลายา",
  customerTypeLabel: "โรงงาน",
  contractNo: "CT26-0000001",
  startDate: "2026-01-15",
  endDate: "2027-01-14",
  termMonths: 12,
  valueTotal: 150000,
  annualValue: 150000,
  tier: "XL",
  branchId: "b1",
  branchName: "พุทธมณฑล",
  zoneName: "เขต 1",
  stationCount: 24,
  dbStatus: "active",
  status: "near_end",
  cursor: { value: "2026-01-15", id: "c1" },
};

describe("registryExport", () => {
  it("ครอบเครื่องหมายคำพูด/คอมมา · กัน formula injection · ตัวเลขไม่แตะ", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+66")).toBe("'+66");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(null)).toBe("");
    expect(csvCell(NaN)).toBe("");
  });

  it("tierText: กลุ่มสีตามระยะ (36 = 3 · อื่น = 1) · ไม่มี Tier = ว่าง", () => {
    expect(tierText({ tier: "L", termMonths: 36 })).toBe("L3");
    expect(tierText({ tier: "S", termMonths: 5 })).toBe("S1");
    expect(tierText({ tier: null, termMonths: 12 })).toBe("");
  });

  it("CSV มี BOM + หัวตาราง + 1 แถว/สัญญา วันที่ DD/MM/YYYY", () => {
    const csv = registryCsv([row]);
    expect(csv.startsWith("﻿#,ชื่อลูกค้า,ที่อยู่,เลขที่สัญญา")).toBe(true);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe('1,"บริษัท ""เอ"" จำกัด, สาขา 1","99/1 หมู่ 2, ต.ศาลายา",CT26-0000001,พุทธมณฑล,เขต 1,โรงงาน,15/01/2026,14/01/2027,12,150000,150000,XL1,24,ใกล้หมด');
  });

  it("ที่อยู่อยู่ถัดจากชื่อลูกค้าทันที", () => {
    const header = registryCsv([]).replace("\uFEFF", "").split("\r\n")[0]?.split(",") ?? [];
    expect(header[1]).toBe("ชื่อลูกค้า");
    expect(header[2]).toBe("ที่อยู่");
    expect(header[3]).toBe("เลขที่สัญญา");
    expect(header).toHaveLength(15);
  });

  it("ที่อยู่มีคอมมา/เครื่องหมายคำพูด/ขึ้นบรรทัด (\\r \\n) อยู่ในช่องเดียว ไม่เลื่อนคอลัมน์", () => {
    const tail = ",CT26-0000001,พุทธมณฑล,เขต 1,โรงงาน,15/01/2026,14/01/2027,12,150000,150000,XL1,24,ใกล้หมด\r\n";
    const cases: [string, string][] = [
      ['อาคาร "A", ชั้น 2', '"อาคาร ""A"", ชั้น 2"'],
      ["บรรทัด1\nบรรทัด2", '"บรรทัด1\nบรรทัด2"'],
      ["บรรทัด1\r\nบรรทัด2", '"บรรทัด1\r\nบรรทัด2"'],
      ["บรรทัด1\rบรรทัด2", '"บรรทัด1\rบรรทัด2"'],
    ];
    for (const [address, cell] of cases) {
      const csv = registryCsv([{ ...row, customerName: "ก", customerAddress: address }]);
      expect(csv.slice(csv.indexOf("\r\n") + 2)).toBe(`1,ก,${cell}${tail}`);
    }
  });

  it("ที่อยู่ว่าง/null = ช่องว่าง", () => {
    for (const address of [null, ""]) {
      const csv = registryCsv([{ ...row, customerName: "ก", customerAddress: address }]);
      expect(csv).toContain("\r\n1,ก,,CT26-0000001,");
    }
  });

  it("ที่อยู่ที่ขึ้นต้นแบบสูตร ใส่ ' นำหน้า", () => {
    for (const address of ["=1+1", "+66", "-5 หมู่ 1", "@x"]) {
      const csv = registryCsv([{ ...row, customerName: "ก", customerAddress: address }]);
      expect(csv).toContain(`\r\n1,ก,'${address},CT26-0000001,`);
    }
  });

  it("ชื่อไฟล์มีวันที่", () => {
    expect(registryFileName("2026-11-20")).toBe("AGA-ทะเบียนลูกค้า-สัญญา-2026-11-20.csv");
  });
});
