import { afterEach, describe, expect, it, vi } from "vitest";

import { guardedLoad, isPermissionError } from "./historyLoad";

afterEach(() => vi.useRealTimers());

describe("guardedLoad", () => {
  it("ผลปกติผ่านตามเดิม", async () => {
    await expect(guardedLoad(async () => 42)).resolves.toBe(42);
    await expect(guardedLoad(async () => "denied" as const)).resolves.toBe("denied");
  });

  it("fetch ล้ม (throw / reject) → error ไม่ค้าง", async () => {
    await expect(guardedLoad(async () => Promise.reject(new TypeError("Failed to fetch")))).resolves.toBe("error");
  });

  it("ค้างไม่ตอบ → หมดเวลาแล้วเป็น error", async () => {
    vi.useFakeTimers();
    const p = guardedLoad(() => new Promise<number>(() => undefined), 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toBe("error");
  });

  it("เรียกฟังก์ชันโหลดครั้งเดียว (ไม่ยิงซ้ำเอง)", async () => {
    const load = vi.fn(async () => "error" as const);
    await guardedLoad(load);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("isPermissionError", () => {
  it("แยกไม่มีสิทธิ์ ออกจากเครือข่ายล้ม", () => {
    expect(isPermissionError({ code: "42501" })).toBe(true);
    expect(isPermissionError({ status: 403 })).toBe(true);
    expect(isPermissionError({ code: "", status: 0 })).toBe(false);
    expect(isPermissionError(null)).toBe(false);
  });
});
