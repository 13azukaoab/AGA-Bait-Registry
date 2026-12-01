import { describe, expect, it } from "vitest";

import {
  dedupePhones,
  digitsOf,
  duplicatePhoneIndexes,
  formatThaiPhone,
  isValidPhone,
  withoutBlankPhones,
} from "./phone";

describe("formatThaiPhone", () => {
  it("มือถือ 10 หลัก", () => {
    expect(formatThaiPhone("0812345678")).toBe("081-234-5678");
    expect(formatThaiPhone("091 234 5678")).toBe("091-234-5678");
    expect(formatThaiPhone("062-2345678")).toBe("062-234-5678");
  });
  it("กรุงเทพฯ 02", () => {
    expect(formatThaiPhone("021234567")).toBe("02-123-4567");
  });
  it("ต่างจังหวัด 9 หลัก", () => {
    expect(formatThaiPhone("034123456")).toBe("034-123-456");
    expect(formatThaiPhone("077123456")).toBe("077-123-456");
  });
  it("ไม่เข้ารูปแบบ = คงตามที่พิมพ์ (ตัดช่องว่างหัวท้าย)", () => {
    expect(formatThaiPhone("  +66 81 234 5678 ")).toBe("+66 81 234 5678");
    expect(formatThaiPhone("081-234-5678, 02-123-4567")).toBe("081-234-5678, 02-123-4567");
    expect(formatThaiPhone("12345")).toBe("12345");
    expect(formatThaiPhone("")).toBe("");
  });
  it("จัดรูปซ้ำได้ผลเดิม", () => {
    expect(formatThaiPhone(formatThaiPhone("0812345678"))).toBe("081-234-5678");
  });
});

describe("isValidPhone", () => {
  it("ตรงกับ regex ของ DB", () => {
    expect(isValidPhone("081-234-5678")).toBe(true);
    expect(isValidPhone("+66 (0) 2 123 4567")).toBe(true);
    expect(isValidPhone(" 02-123-4567 ")).toBe(true);
    expect(isValidPhone("1234567")).toBe(false); // สั้นกว่า 8
    expect(isValidPhone("081-234-567x")).toBe(false);
    expect(isValidPhone("--------")).toBe(false); // ไม่มีตัวเลข
    expect(isValidPhone("")).toBe(false);
    expect(isValidPhone("1".repeat(41))).toBe(false);
    expect(isValidPhone("1".repeat(40))).toBe(true);
  });
});

describe("dedupe", () => {
  it("เทียบเฉพาะตัวเลข เก็บตัวแรก", () => {
    const list = [{ phone: "081-234-5678" }, { phone: "0812345678" }, { phone: "02-123-4567" }];
    expect(dedupePhones(list)).toEqual([{ phone: "081-234-5678" }, { phone: "02-123-4567" }]);
    expect(duplicatePhoneIndexes(list)).toEqual([1]);
  });
  it("แถวว่างไม่ถือว่าซ้ำกัน", () => {
    expect(duplicatePhoneIndexes([{ phone: "" }, { phone: "" }])).toEqual([]);
    expect(dedupePhones([{ phone: "" }, { phone: "" }])).toHaveLength(2);
  });
  it("digitsOf / withoutBlankPhones", () => {
    expect(digitsOf("081-234 5678")).toBe("0812345678");
    expect(
      withoutBlankPhones([
        { phone: "", label: "" },
        { phone: " ", label: "ฝ่ายบัญชี" },
        { phone: "0812345678", label: "" },
      ]),
    ).toHaveLength(2);
  });
});
