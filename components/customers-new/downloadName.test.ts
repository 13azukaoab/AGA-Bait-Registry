/** เทส downloadFileName — ข้อมูลสมมติ */
import { describe, expect, it } from "vitest";

import { cleanNamePart, downloadFileName, DOWNLOAD_NAME_MAX, extensionOf } from "./downloadName";

const base = { contractNo: "CT26-0030935", customerName: "คุณอนันต์ น้อยวัฒน์" } as const;

describe("downloadFileName", () => {
  it("PDF สัญญา · ชื่อไทย", () => {
    expect(downloadFileName({ ...base, kind: "contract_pdf", ext: "pdf" })).toBe(
      "CT26-0030935_คุณอนันต์ น้อยวัฒน์.pdf",
    );
  });

  it("Site plan + เวอร์ชัน + คงนามสกุลเดิม (.png/.jpg/.pdf)", () => {
    expect(downloadFileName({ ...base, kind: "site_plan", version: 2, ext: "pdf" })).toBe(
      "CT26-0030935_คุณอนันต์ น้อยวัฒน์_SitePlan_2.pdf",
    );
    expect(downloadFileName({ ...base, kind: "site_plan", version: 3, ext: ".PNG" })).toBe(
      "CT26-0030935_คุณอนันต์ น้อยวัฒน์_SitePlan_3.png",
    );
    expect(downloadFileName({ ...base, kind: "site_plan", version: 1, ext: "jpg" })).toMatch(/_SitePlan_1\.jpg$/);
  });

  it("Site plan ไม่ระบุเวอร์ชัน → _SitePlan เฉยๆ", () => {
    expect(downloadFileName({ ...base, kind: "site_plan", ext: "pdf" })).toBe(
      "CT26-0030935_คุณอนันต์ น้อยวัฒน์_SitePlan.pdf",
    );
  });

  it("ล้างอักขระที่ Windows ไม่รับ + control char", () => {
    const name = downloadFileName({
      contractNo: "CT26/0030935",
      customerName: 'คุณ "เอ" <บี>: ซี|ดี?*\\\u0007เอฟ',
      kind: "contract_pdf",
      ext: "pdf",
    });
    expect(name).not.toMatch(/[\\/:*?"<>|\u0000-\u001f]/);
    expect(name.endsWith(".pdf")).toBe(true);
    expect(name.startsWith("CT26 0030935_คุณ")).toBe(true);
  });

  it("ชื่อยาวมาก → ตัดชื่อลูกค้า แต่คงเลขที่สัญญา + ท้ายชื่อ + นามสกุล", () => {
    const name = downloadFileName({
      ...base,
      customerName: "ก".repeat(400),
      kind: "site_plan",
      version: 12,
      ext: "pdf",
    });
    expect(Array.from(name).length).toBeLessThanOrEqual(DOWNLOAD_NAME_MAX);
    expect(name.startsWith("CT26-0030935_ก")).toBe(true);
    expect(name.endsWith("_SitePlan_12.pdf")).toBe(true);
  });

  it("ตัดแล้วไม่ทิ้งจุด/ช่องว่างท้ายชื่อลูกค้า", () => {
    const name = downloadFileName({
      contractNo: "A".repeat(100),
      customerName: `${"ข".repeat(35)} . . . ${"ค".repeat(50)}`,
      kind: "contract_pdf",
      ext: "pdf",
    });
    expect(name).not.toMatch(/[. ]\.pdf$/);
    expect(Array.from(name).length).toBeLessThanOrEqual(DOWNLOAD_NAME_MAX);
  });

  it("ไม่มีนามสกุล → ไม่ต่อจุด", () => {
    expect(downloadFileName({ ...base, kind: "contract_pdf", ext: "" })).toBe("CT26-0030935_คุณอนันต์ น้อยวัฒน์");
    expect(downloadFileName({ ...base, kind: "contract_pdf" })).toBe("CT26-0030935_คุณอนันต์ น้อยวัฒน์");
  });

  it("ช่องว่างซ้ำ/แท็บ/NBSP → เหลือช่องเดียว", () => {
    expect(
      downloadFileName({ ...base, customerName: "  คุณอนันต์   \t น้อยวัฒน์  ", kind: "contract_pdf", ext: "pdf" }),
    ).toBe("CT26-0030935_คุณอนันต์ น้อยวัฒน์.pdf");
  });

  it("ชื่อลูกค้าว่าง → เลขที่สัญญาอย่างเดียว", () => {
    expect(downloadFileName({ ...base, customerName: "", kind: "contract_pdf", ext: "pdf" })).toBe("CT26-0030935.pdf");
    expect(downloadFileName({ ...base, customerName: null, kind: "site_plan", version: 2, ext: "pdf" })).toBe(
      "CT26-0030935_SitePlan_2.pdf",
    );
  });

  it("ตัดจุดท้ายชื่อลูกค้า (Windows ไม่รับชื่อลงท้ายด้วยจุด)", () => {
    expect(downloadFileName({ ...base, customerName: "บริษัท เอ จำกัด...", kind: "contract_pdf", ext: "pdf" })).toBe(
      "CT26-0030935_บริษัท เอ จำกัด.pdf",
    );
  });
});

describe("helpers", () => {
  it("cleanNamePart", () => {
    expect(cleanNamePart(null)).toBe("");
    expect(cleanNamePart(" . a  b . ")).toBe("a b");
  });
  it("extensionOf", () => {
    expect(extensionOf("mx3457561pwcq6-copy.PDF")).toBe("pdf");
    expect(extensionOf("noext")).toBe("");
    expect(extensionOf(null)).toBe("");
  });
});
