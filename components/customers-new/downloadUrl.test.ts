/**
 * ชื่อไฟล์ดาวน์โหลดต้องถูกเข้ารหัสใน URL "ครั้งเดียว"
 * (supabase storage-js เข้ารหัสซ้ำ 2 ครั้ง → ชื่อภาษาไทยออกมาเป็น %E0%B8...)
 */
import { describe, expect, it } from "vitest";

import { withDownloadName } from "./files";

const BASE = "http://127.0.0.1:54321/storage/v1/object/sign/contract-files/a/b.pdf?token=abc.def";

describe("withDownloadName", () => {
  it("เติม download= แบบเข้ารหัสครั้งเดียว ชื่อภาษาไทยถอดกลับได้เป๊ะ", () => {
    const name = "CT26-0030935_คุณสมมติ ใจดี.pdf";
    const url = new URL(withDownloadName(BASE, name));
    expect(url.searchParams.get("download")).toBe(name);
    expect(url.searchParams.get("token")).toBe("abc.def");
    expect(url.toString()).not.toContain("%25");
  });

  it("อักขระพิเศษ & # + % ไม่ทำให้ query พัง", () => {
    const name = "A&B #1 + 100%.pdf";
    expect(new URL(withDownloadName(BASE, name)).searchParams.get("download")).toBe(name);
  });

  it("URL ที่ยังไม่มี query ใช้ ?", () => {
    expect(withDownloadName("https://x.test/f.pdf", "ก.pdf")).toBe(
      `https://x.test/f.pdf?download=${encodeURIComponent("ก.pdf")}`,
    );
  });
});
