/**
 * เทสป้าย Tier: ครบ 10 แบบ (S/M/L/XL/XXL × 1/3 ปี) และ XXL ใช้ class `tier xxl1` / `tier xxl3`
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SIZE_ORDER } from "@/components/customers/registryFilters";

import { TierBadge } from "./TierBadge";

describe("TierBadge", () => {
  it("ป้าย XXL 1 ปี / 3 ปี ใช้ class xxl1 / xxl3", () => {
    expect(renderToStaticMarkup(<TierBadge tier="XXL" years={1} />)).toContain('class="tier xxl1"');
    expect(renderToStaticMarkup(<TierBadge tier="XXL" years={3} />)).toContain('class="tier xxl3"');
  });
  it("ระยะเป็นเดือน: 36 = กลุ่ม 3 ปี · อื่นๆ (รวม Custom) = กลุ่ม 1 ปี", () => {
    expect(renderToStaticMarkup(<TierBadge tier="XXL" termMonths={36} />)).toContain("tier xxl3");
    expect(renderToStaticMarkup(<TierBadge tier="XXL" termMonths={5} />)).toContain("tier xxl1");
  });
  it("สัญญา Custom: ป้ายเล็กบอกจำนวนเดือนตรงๆ (ไม่ต้องชี้เมาส์) · 12/36 เดือนไม่มีป้ายเพิ่ม", () => {
    const custom = renderToStaticMarkup(<TierBadge tier="L" termMonths={18} />);
    expect(custom).toContain(">18 เดือน<"); // ข้อความที่เห็นบนจอ ไม่ใช่แค่ title
    expect(custom).toContain("Custom 18 เดือน"); // title เดิมยังอยู่
    expect(renderToStaticMarkup(<TierBadge tier="L" termMonths={12} />)).not.toContain("เดือน");
    expect(renderToStaticMarkup(<TierBadge tier="L" termMonths={36} />)).not.toContain("เดือน");
  });
  it("8 แบบเดิมไม่เปลี่ยน", () => {
    expect(renderToStaticMarkup(<TierBadge tier="XL" years={3} />)).toContain('class="tier xl3"');
    expect(renderToStaticMarkup(<TierBadge tier="S" years={1} />)).toContain('class="tier s1"');
  });
  it("ตัวกรองขนาด (Tier) รู้จัก XXL เรียงสูงสุดท้ายสุด", () => {
    expect(SIZE_ORDER).toEqual(["S", "M", "L", "XL", "XXL"]);
  });
});
