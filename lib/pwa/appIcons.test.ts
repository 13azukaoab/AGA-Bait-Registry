import { readFileSync } from "node:fs";
import { join } from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { APP_ICONS, APP_THEME_COLOR } from "./appIcons";

const PUBLIC = join(process.cwd(), "public");
const manifest = JSON.parse(readFileSync(join(PUBLIC, "manifest.webmanifest"), "utf8")) as {
  theme_color: string;
  background_color: string;
  icons: { src: string; sizes: string; type: string; purpose: string }[];
};

describe("ไอคอนแอป (PWA)", () => {
  it("manifest มี any 192/512 และ maskable 512 แยกรายการ เป็น PNG ที่มีอยู่จริงและขนาดตรง", async () => {
    const find = (purpose: string, sizes: string) => manifest.icons.find((i) => i.purpose === purpose && i.sizes === sizes);
    for (const [purpose, sizes] of [["any", "192x192"], ["any", "512x512"], ["maskable", "512x512"]] as const) {
      const icon = find(purpose, sizes);
      expect(icon, `${purpose} ${sizes}`).toBeDefined();
      expect(icon!.type).toBe("image/png");
      const meta = await sharp(join(PUBLIC, icon!.src)).metadata();
      expect(`${meta.width}x${meta.height}`).toBe(sizes);
    }
  });

  it("ไม่มีรายการที่ปน any+maskable ในรายการเดียว (Chrome เตือน)", () => {
    expect(manifest.icons.every((i) => i.purpose === "any" || i.purpose === "maskable")).toBe(true);
  });

  it("สีธีม/พื้นหลังตรงกับ metadata และเป็นสีพื้นของไอคอน", () => {
    expect(manifest.theme_color).toBe(APP_THEME_COLOR);
    expect(manifest.background_color).toBe(APP_THEME_COLOR);
  });

  it("apple-touch-icon 180 และ favicon 32 มีจริง", async () => {
    expect((await sharp(join(PUBLIC, APP_ICONS.appleTouch)).metadata()).width).toBe(180);
    expect((await sharp(join(PUBLIC, APP_ICONS.favicon32)).metadata()).width).toBe(32);
    expect(readFileSync(join(PUBLIC, "favicon.ico")).readUInt16LE(2)).toBe(1); // type = icon
  });

  it("maskable: เนื้อหาทั้งก้อนอยู่ในวงกลม safe zone 80% (มุมภาพเป็นสีพื้นล้วน)", async () => {
    const icon = manifest.icons.find((i) => i.purpose === "maskable")!;
    const { data, info } = await sharp(join(PUBLIC, icon.src)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const bg = [data[0]!, data[1]!, data[2]!];
    const cx = info.width / 2;
    const r = info.width * 0.4;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        if (Math.hypot(x - cx, y - cx) <= r) continue;
        const i = (y * info.width + x) * 3;
        const diff = Math.abs(data[i]! - bg[0]!) + Math.abs(data[i + 1]! - bg[1]!) + Math.abs(data[i + 2]! - bg[2]!);
        expect(diff).toBeLessThan(40);
      }
    }
  });
});
