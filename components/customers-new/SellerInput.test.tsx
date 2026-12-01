/**
 * เทส SellerInput — repo ยังไม่มี jsdom จึงทดสอบ markup ตอน render ครั้งแรก (renderToStaticMarkup)
 * + ฟังก์ชันเลื่อนไฮไลต์ + ข้อความ error SL001/SL002
 * (dropdown เปิดเมื่อโฟกัส จึงไม่อยู่ใน markup แรก · พฤติกรรมเมาส์/คีย์บอร์ดเทสด้วยเบราว์เซอร์)
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { SellerOption } from "@/lib/sellers/match";

import { describeDbError } from "./errors";
import { moveActive, SELLER_NAME_MAX, SellerInput } from "./SellerInput";

const noop = () => {};
const options: SellerOption[] = [{ id: "1", name: "เจนจิรา", position: "AM", branch: "b1", branchName: "ภูเก็ต" }];

function render(value: string, opts: SellerOption[] = options) {
  return renderToStaticMarkup(
    <SellerInput aria-label="ผู้ขาย" value={value} onChange={noop} onPick={noop} options={opts} branchId="b1" />,
  );
}

describe("SellerInput (markup)", () => {
  it("เป็น combobox ARIA 1.2 และจำกัด 80 ตัวอักษร", () => {
    const html = render("");
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain(`maxLength="${SELLER_NAME_MAX}"`);
    expect(html).toContain('aria-label="ผู้ขาย"');
  });
  it("ชื่อใหม่ (ไม่มีในรายชื่อ) → ขึ้นป้าย 'ใหม่' + ข้อความเต็มสำหรับ screen reader", () => {
    const html = render("วิชัย");
    expect(html).toContain("ใหม่");
    expect(html).toContain("ชื่อใหม่ — จะเพิ่มเข้ารายชื่อ");
    expect(html).toContain("aria-describedby");
  });
  it("ชื่อที่มีอยู่แล้ว / ช่องว่าง → ไม่ขึ้นป้าย", () => {
    expect(render("เจนจิรา")).not.toContain("ชื่อใหม่");
    expect(render("  ")).not.toContain("ชื่อใหม่");
    expect(render("")).not.toContain("ชื่อใหม่");
  });
  it("โหลดรายชื่อไม่ได้ (options ว่าง) → ช่องข้อความธรรมดา ไม่ขึ้นป้าย", () => {
    expect(render("วิชัย", [])).not.toContain("ชื่อใหม่");
  });
});

describe("moveActive", () => {
  it("↓ เริ่มที่รายการแรก แล้ววนกลับต้น", () => {
    expect(moveActive(-1, "ArrowDown", 3)).toBe(0);
    expect(moveActive(0, "ArrowDown", 3)).toBe(1);
    expect(moveActive(2, "ArrowDown", 3)).toBe(0);
  });
  it("↑ เริ่มที่รายการสุดท้าย แล้ววนไปท้าย", () => {
    expect(moveActive(-1, "ArrowUp", 3)).toBe(2);
    expect(moveActive(2, "ArrowUp", 3)).toBe(1);
    expect(moveActive(0, "ArrowUp", 3)).toBe(2);
  });
  it("ไม่มีรายการ → -1", () => {
    expect(moveActive(0, "ArrowDown", 0)).toBe(-1);
  });
});

describe("error SL001 / SL002", () => {
  it("แปลเป็นข้อความไทย ไม่โชว์ข้อความดิบ", () => {
    for (const code of ["SL001", "SL002"]) {
      const msg = describeDbError({ code, message: "raw db text" });
      expect(msg).toMatch(/[฀-๿]/);
      expect(msg).not.toContain("raw db text");
    }
  });
});
