import { describe, expect, it, vi } from "vitest";

import {
  calendarImageFileName,
  calendarImageTitle,
  deliverCalendarImage,
  describeCalendarFilters,
  writeImageToClipboard,
} from "./calendarImage";

const ALL = { sale: "all", tier: "all" } as const;

describe("calendarImageTitle", () => {
  it("ไม่มีตัวกรอง = ทั้งหมด", () => {
    expect(calendarImageTitle("2026-12", ALL)).toBe("ปฏิทินงาน ธันวาคม 2026 · ตัวกรอง: ทั้งหมด");
  });

  it("เรียง เขต → สาขา → ทีม → ประเภท → ขนาด และข้ามตัวที่เป็นทั้งหมด", () => {
    const f = { zoneName: "เขต 1", branchName: "นครปฐม", teamLabel: "T1 · ติดตั้ง", sale: "renew", tier: "xl" } as const;
    expect(describeCalendarFilters(f)).toEqual(["เขต 1", "สาขานครปฐม", "ทีม T1 · ติดตั้ง", "ประเภท Renew", "ขนาด XL"]);
    expect(calendarImageTitle("2026-12", f)).toContain("ตัวกรอง: เขต 1, สาขานครปฐม, ทีม T1 · ติดตั้ง, ประเภท Renew, ขนาด XL");
    expect(describeCalendarFilters({ zoneName: null, branchName: "", sale: "new", tier: "all" })).toEqual(["ประเภท New"]);
  });
});

describe("calendarImageFileName", () => {
  it("ตัวย่อเดือนไม่มีจุด + ปี ค.ศ.", () => {
    expect(calendarImageFileName("2026-12")).toBe("ปฏิทิน-ธค2026.png");
    expect(calendarImageFileName("2027-01")).toBe("ปฏิทิน-มค2027.png");
    expect(calendarImageFileName("2026-03")).toBe("ปฏิทิน-มีค2026.png");
  });
});

describe("deliverCalendarImage", () => {
  const png = new Blob(["x"], { type: "image/png" });

  it("คลิปบอร์ดสำเร็จ → copied · ไม่ดาวน์โหลด", async () => {
    const download = vi.fn();
    const writeClipboard = vi.fn(async (b: Promise<Blob>) => void (await b));
    await expect(deliverCalendarImage({ makeBlob: async () => png, writeClipboard, download })).resolves.toBe("copied");
    expect(download).not.toHaveBeenCalled();
    expect(writeClipboard).toHaveBeenCalledTimes(1);
  });

  it("คลิปบอร์ดล้มเหลว → ดาวน์โหลดรูปเดิม (สร้างรูปครั้งเดียว)", async () => {
    const download = vi.fn();
    const makeBlob = vi.fn(async () => png);
    const writeClipboard = vi.fn(async () => {
      throw new Error("NotAllowedError");
    });
    await expect(deliverCalendarImage({ makeBlob, writeClipboard, download })).resolves.toBe("downloaded");
    expect(makeBlob).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith(png);
  });

  it("สร้างรูปไม่สำเร็จ → throw ไม่ดาวน์โหลด", async () => {
    const download = vi.fn();
    const writeClipboard = vi.fn(async (b: Promise<Blob>) => void (await b));
    await expect(
      deliverCalendarImage({ makeBlob: async () => Promise.reject(new Error("boom")), writeClipboard, download }),
    ).rejects.toThrow("boom");
    expect(download).not.toHaveBeenCalled();
  });
});

describe("writeImageToClipboard", () => {
  it("เบราว์เซอร์ไม่มี ClipboardItem → throw (ให้ใช้ทางสำรอง)", async () => {
    await expect(writeImageToClipboard(Promise.resolve(new Blob()))).rejects.toThrow("clipboard-unsupported");
  });
});
