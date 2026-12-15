import { describe, expect, it } from "vitest";

import { LAST_ACTIVE_MAX_AGE_SECONDS, buildCookieValue, shouldTouch } from "./lastActive";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = Date.UTC(2026, 11, 15, 3, 0, 0);
const WINDOW = LAST_ACTIVE_MAX_AGE_SECONDS * 1000;

describe("shouldTouch", () => {
  it("ไม่มีคุกกี้ → บันทึก", () => {
    expect(shouldTouch(undefined, USER, NOW)).toBe(true);
    expect(shouldTouch("", USER, NOW)).toBe(true);
  });

  it("คุกกี้อ่านไม่ออก → บันทึก", () => {
    for (const value of ["garbage", `${USER}:`, `${USER}:abc`, `${USER}:-5`, `${USER}:1e99`, ":123"]) {
      expect(shouldTouch(value, USER, NOW)).toBe(true);
    }
  });

  it("คุกกี้ของบัญชีอื่น → บันทึก", () => {
    expect(shouldTouch(buildCookieValue(OTHER, NOW), USER, NOW)).toBe(true);
  });

  it("ยังไม่ครบ 12 ชม. → ไม่บันทึก", () => {
    expect(shouldTouch(buildCookieValue(USER, NOW), USER, NOW)).toBe(false);
    expect(shouldTouch(buildCookieValue(USER, NOW - WINDOW + 1), USER, NOW)).toBe(false);
  });

  it("ครบหรือเกิน 12 ชม. → บันทึก", () => {
    expect(shouldTouch(buildCookieValue(USER, NOW - WINDOW), USER, NOW)).toBe(true);
    expect(shouldTouch(buildCookieValue(USER, NOW - 3 * WINDOW), USER, NOW)).toBe(true);
  });

  it("เวลาในคุกกี้อยู่ในอนาคต → บันทึก", () => {
    expect(shouldTouch(buildCookieValue(USER, NOW + 1), USER, NOW)).toBe(true);
  });
});
