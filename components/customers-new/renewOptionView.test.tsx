/**
 * เทสรายการเลือกสัญญาเก่า (Renew): collapseSpaces + renewOptionView + markup ของ RenewOptionButton
 * ใช้ชุดเกณฑ์ทดสอบ (fixtures) — ข้อมูลสมมติ ไม่ใช่เกณฑ์จริง
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TIER_RULES } from "@/lib/rules/__fixtures__/tierRules";

import { RenewOptionButton } from "./RenewOptionButton";
import { collapseSpaces, renewOptionView } from "./renewOptionView";
import type { RenewalLink } from "./types";

const NOW = new Date("2026-12-01T00:00:00Z");

const link = (over: Partial<RenewalLink> = {}): RenewalLink => ({
  contractId: "c1",
  contractNo: "AB-001",
  customerId: "u1",
  customerName: "คุณชาญชัย    จุฑาธีระภาพ",
  branchId: "b1",
  oldDates: { startDate: "2026-01-15", endDate: "2026-12-14", termMonths: 12 },
  address: "  99/1   หมู่ 3  ต.หนองมะโมง  ",
  valueTotal: 150000,
  ...over,
});

describe("collapseSpaces", () => {
  it("ยุบช่องว่างซ้ำ/แท็บ/NBSP และตัดหัวท้าย", () => {
    expect(collapseSpaces("คุณชาญชัย    จุฑาธีระภาพ")).toBe("คุณชาญชัย จุฑาธีระภาพ");
    expect(collapseSpaces("  a  b\t c ")).toBe("a b c");
  });
  it("null/undefined → ว่าง", () => {
    expect(collapseSpaces(null)).toBe("");
    expect(collapseSpaces(undefined)).toBe("");
  });
});

describe("renewOptionView", () => {
  it("รวมชื่อ/ที่อยู่ที่ยุบช่องว่าง + ช่วงวันที่ DD/MM/YYYY + มูลค่า + Tier ตามเกณฑ์", () => {
    const v = renewOptionView(link(), TIER_RULES, "ภูเก็ต", NOW);
    expect(v.customerName).toBe("คุณชาญชัย จุฑาธีระภาพ");
    expect(v.address).toBe("99/1 หมู่ 3 ต.หนองมะโมง");
    expect(v.period).toBe("15/01/2026 – 14/12/2026");
    expect(v.value).toBe("150,000.00");
    expect(v.tier?.key).toBe("xl1");
    expect(v.branchName).toBe("ภูเก็ต");
  });
  it("3 ปี: มูลค่าต่อปี = ÷3 → L3 (150,000 / 3 ปี)", () => {
    const v = renewOptionView(
      link({ oldDates: { startDate: "2026-01-01", endDate: "2028-12-31", termMonths: 36 } }),
      TIER_RULES,
      "",
      NOW,
    );
    expect(v.tier?.key).toBe("l3");
  });
  it("Custom 5 เดือน: ใช้มูลค่าจริง กลุ่มสี 1 ปี (50,000 → L1)", () => {
    const v = renewOptionView(
      link({ valueTotal: 50000, oldDates: { startDate: "2026-01-15", endDate: "2026-06-14", termMonths: 5 } }),
      TIER_RULES,
      "",
      NOW,
    );
    expect(v.tier?.key).toBe("l1");
  });
  it("ไม่มีที่อยู่/ว่าง → address = null", () => {
    expect(renewOptionView(link({ address: null }), TIER_RULES, "", NOW).address).toBeNull();
    expect(renewOptionView(link({ address: "   " }), TIER_RULES, "", NOW).address).toBeNull();
    expect(renewOptionView(link({ address: undefined }), TIER_RULES, "", NOW).address).toBeNull();
  });
  it("ข้อมูลไม่ครบ → ไม่มี Tier/มูลค่า (ไม่เดา) · ไม่มีวันสิ้นสุด = แสดงวันเริ่มอย่างเดียว", () => {
    const v = renewOptionView(
      link({ valueTotal: null, oldDates: { startDate: "2026-01-15", termMonths: 12 } }),
      TIER_RULES,
      "",
      NOW,
    );
    expect(v.tier).toBeNull();
    expect(v.value).toBe("");
    expect(v.period).toBe("15/01/2026");
  });
  it("ไม่แก้ค่าเดิมใน link (แสดงอย่างเดียว)", () => {
    const l = link();
    renewOptionView(l, TIER_RULES, "", NOW);
    expect(l.customerName).toBe("คุณชาญชัย    จุฑาธีระภาพ");
  });
});

describe("RenewOptionButton (markup)", () => {
  const html = (over: Partial<RenewalLink> = {}, blocked: string | null = null) =>
    renderToStaticMarkup(
      <RenewOptionButton link={link(over)} tierRules={TIER_RULES} branchName="ภูเก็ต" blocked={blocked} onClick={() => {}} />,
    );

  it("แสดงเลขที่ ชื่อ ป้าย Tier ช่วงวันที่ มูลค่า สาขา และที่อยู่แบบ truncate + title", () => {
    const h = html();
    expect(h).toContain("AB-001");
    expect(h).toContain("คุณชาญชัย จุฑาธีระภาพ");
    expect(h).toMatch(/class="tier xl1"/);
    expect(h).toContain("15/01/2026 – 14/12/2026");
    expect(h).toContain("150,000.00");
    expect(h).toContain("ภูเก็ต");
    expect(h).toContain("truncate");
    expect(h).toContain('title="99/1 หมู่ 3 ต.หนองมะโมง"');
    expect(h).toContain("min-h-11");
  });
  it("ไม่มีที่อยู่ → ไม่มีบรรทัดที่อยู่", () => {
    expect(html({ address: null })).not.toContain("truncate");
  });
  it("blocked → ปุ่ม disabled + แสดงเหตุผล", () => {
    const h = html({}, "เกินช่วง");
    expect(h).toContain("disabled");
    expect(h).toContain("เกินช่วง");
  });
});
