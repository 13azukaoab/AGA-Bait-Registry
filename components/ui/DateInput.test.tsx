/**
 * เทส DateInput
 * หมายเหตุ: repo ยังไม่มี jsdom / @testing-library (และห้ามลงแพ็กเกจใหม่ในงานนี้) จึงทดสอบ 2 ส่วน
 *  1) markup ที่ render จริงด้วย renderToStaticMarkup — ค่าที่แสดงต้องเป็น DD/MM/YYYY
 *  2) พฤติกรรมการพิมพ์ผ่านฟังก์ชันตัดสินที่คอมโพเนนต์เรียกใช้จริง (autoSlashDmy → evaluateDmyText)
 *     "17112026" ต้องออก 2026-11-17 · "31022026" ต้องมี error และ iso ว่าง (คอมโพเนนต์ส่ง "" ให้ผู้เรียก)
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { autoSlashDmy, evaluateDmyText } from "@/lib/dates/dmy";

import { DateInput } from "./DateInput";

const noop = () => {};

describe("DateInput (markup)", () => {
  it("value 2026-12-01 แสดง 01/12/2026 ในช่องที่ผู้ใช้อ่าน", () => {
    const html = renderToStaticMarkup(<DateInput value="2026-12-01" onChange={noop} aria-label="วันเริ่มสัญญา" />);
    expect(html).toContain('type="text"');
    expect(html).toContain('value="01/12/2026"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('placeholder="วว/ดด/ปปปป"');
  });
  it("value ว่าง → ช่องว่าง ไม่มี error", () => {
    const html = renderToStaticMarkup(<DateInput value="" onChange={noop} />);
    expect(html).toContain('value=""');
    expect(html).not.toContain('role="alert"');
  });
  it("มีปุ่มปฏิทิน และ input type=date ที่ซ่อนไว้ (aria-hidden) ถือ ISO", () => {
    const html = renderToStaticMarkup(<DateInput value="2026-12-01" onChange={noop} min="2026-01-01" max="2026-12-31" />);
    expect(html).toContain('aria-label="เลือกจากปฏิทิน"');
    expect(html).toMatch(/<input[^>]*type="date"[^>]*aria-hidden="true"/);
    expect(html).toContain('value="2026-12-01"');
    expect(html).toContain('min="2026-01-01"');
  });
  it("ส่ง aria-invalid ต่อให้ช่องข้อความ", () => {
    const html = renderToStaticMarkup(<DateInput value="" onChange={noop} aria-invalid />);
    expect(html).toContain('aria-invalid="true"');
  });
});

describe("DateInput (ตรรกะพิมพ์ที่คอมโพเนนต์ใช้)", () => {
  it('พิมพ์ "17112026" → 2026-11-17', () => {
    const r = evaluateDmyText(autoSlashDmy("17112026"), { final: false });
    expect(autoSlashDmy("17112026")).toBe("17/11/2026");
    expect(r.iso).toBe("2026-11-17");
    expect(r.error).toBeNull();
  });
  it('พิมพ์ "31022026" → error และส่ง "" (ไม่ส่งค่าผิด)', () => {
    const r = evaluateDmyText(autoSlashDmy("31022026"));
    expect(r.iso).toBe("");
    expect(r.error).toContain("วันที่ไม่ถูกต้อง");
    expect(r.complete).toBe(true);
  });
});
