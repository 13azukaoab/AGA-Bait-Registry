/**
 * build-app-icons — สร้างไอคอนแอป (PWA) ทั้งชุดจากไฟล์ต้นฉบับไฟล์เดียว
 *
 * วิธีใช้ (เปลี่ยนไอคอน): แทนไฟล์ `assets/app-icon/source.png` (PNG สี่เหลี่ยมจัตุรัส ≥ 512px แนะนำ 1024)
 * แล้วรัน `npm run icons` จากนั้น commit ไฟล์ที่เปลี่ยน (public/icons/*, public/favicon.ico,
 * public/manifest.webmanifest, lib/pwa/appIcons.ts)
 *
 * Logic summary:
 *   * ต้นฉบับ = พื้นสีเต็มกรอบ + โลโก้/ข้อความอยู่กลางภาพ (สีพื้นอ่านจากมุมซ้ายบน)
 *   * icon-192 / icon-512 (purpose any) และ apple-touch-icon 180 = ย่อต้นฉบับตรง ๆ
 *   * icon-maskable-512 = หาขอบเนื้อหา (พิกเซลที่ต่างจากสีพื้น) แล้วย่อให้ "เนื้อหาทั้งก้อน" อยู่ในวงกลม safe zone
 *     เส้นผ่านศูนย์กลาง 80% ของภาพ (ระบบ Android ตัดเป็นวงกลม/สี่เหลี่ยมมนได้โดยไม่กินโลโก้) บนพื้นสีเดิมเต็มกรอบ
 *   * favicon-32.png + favicon.ico (ฝัง PNG 32 และ 16)
 *   * ชื่อไฟล์ไอคอนมี hash ของต้นฉบับ (เช่น icon-192.ab12cd34.png) → เปลี่ยนต้นฉบับแล้ว URL เปลี่ยน
 *     service worker/เบราว์เซอร์จึงไม่ค้างไอคอนเก่าจาก cache · ไฟล์ icon-*.png เก่าถูกลบทิ้งอัตโนมัติ
 *   * เขียน public/manifest.webmanifest ใหม่ (theme/background = สีพื้นของต้นฉบับ) และ lib/pwa/appIcons.ts ให้ layout ใช้
 *
 * ต้องการ: sharp (ติดมากับ next อยู่แล้ว ไม่ต้องติดตั้งเพิ่ม)
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, "assets/app-icon/source.png");
const OUT_DIR = join(ROOT, "public/icons");
/** วงกลม safe zone ของ maskable icon = 80% ของด้าน → รัศมี 40% (เผื่อขอบอีกนิดกันเส้นเกย) */
const SAFE_RADIUS = 0.39;

const toHex = ({ r, g, b }) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** หาสี่เหลี่ยมที่ล้อมเนื้อหา + จุดกึ่งกลาง + ระยะไกลสุดของเนื้อหาจากจุดกึ่งกลาง (พิกเซลต่างจากสีพื้น) */
export function measureContent(data, width, height, channels, bg) {
  const tol = 24;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  const differs = (i) =>
    Math.abs(data[i] - bg.r) + Math.abs(data[i + 1] - bg.g) + Math.abs(data[i + 2] - bg.b) > tol;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (differs((y * width + x) * channels)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) throw new Error("ไม่พบเนื้อหาในไอคอนต้นฉบับ (ภาพเป็นสีพื้นล้วน)");
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let radius = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (differs((y * width + x) * channels)) radius = Math.max(radius, Math.hypot(x - cx, y - cy));
    }
  }
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1, radius };
}

/** ไฟล์ .ico ที่ฝัง PNG หลายขนาด (รองรับเบราว์เซอร์ทุกตัวที่ใช้งานอยู่) */
export function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, buf }, i) => {
    dir.writeUInt8(size >= 256 ? 0 : size, i * 16);
    dir.writeUInt8(size >= 256 ? 0 : size, i * 16 + 1);
    dir.writeUInt16LE(1, i * 16 + 4);
    dir.writeUInt16LE(32, i * 16 + 6);
    dir.writeUInt32LE(buf.length, i * 16 + 8);
    dir.writeUInt32LE(offset, i * 16 + 12);
    offset += buf.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.buf)]);
}

async function main() {
  const srcBuf = await readFile(SOURCE);
  const hash = createHash("sha256").update(srcBuf).digest("hex").slice(0, 8);
  const meta = await sharp(srcBuf).metadata();
  if (!meta.width || !meta.height || meta.width !== meta.height || meta.width < 512) {
    throw new Error(`ต้นฉบับต้องเป็นภาพสี่เหลี่ยมจัตุรัส ≥ 512px (ตอนนี้ ${meta.width}×${meta.height})`);
  }

  const { data, info } = await sharp(srcBuf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const bg = { r: data[0], g: data[1], b: data[2] };
  const bgHex = toHex(bg);

  const resize = (size) => sharp(srcBuf).removeAlpha().resize(size, size, { fit: "cover" }).png({ compressionLevel: 9 }).toBuffer();

  // maskable: ย่อเนื้อหาทั้งก้อนให้อยู่ในวงกลมรัศมี SAFE_RADIUS × 512 บนพื้นสีเดิม
  const box = measureContent(data, info.width, info.height, info.channels, bg);
  const MASK = 512;
  const scale = (SAFE_RADIUS * MASK) / box.radius;
  const w = Math.round(box.width * scale);
  const h = Math.round(box.height * scale);
  const content = await sharp(srcBuf).removeAlpha().extract(box).resize(w, h).png().toBuffer();
  const maskable = await sharp({ create: { width: MASK, height: MASK, channels: 3, background: bg } })
    .composite([{ input: content, left: Math.round(MASK / 2 - w / 2), top: Math.round(MASK / 2 - h / 2) }])
    .png({ compressionLevel: 9 })
    .toBuffer();

  const files = {
    [`icon-192.${hash}.png`]: await resize(192),
    [`icon-512.${hash}.png`]: await resize(512),
    [`icon-maskable-512.${hash}.png`]: maskable,
    [`apple-touch-icon.${hash}.png`]: await resize(180),
    [`favicon-32.${hash}.png`]: await resize(32),
  };

  await mkdir(OUT_DIR, { recursive: true });
  for (const f of await readdir(OUT_DIR)) {
    if (/^(icon-192|icon-512|icon-maskable-512|apple-touch-icon|favicon-32)\.[0-9a-f]{8}\.png$/.test(f)) {
      await unlink(join(OUT_DIR, f));
    }
  }
  for (const [name, buf] of Object.entries(files)) await writeFile(join(OUT_DIR, name), buf);
  await writeFile(
    join(ROOT, "public/favicon.ico"),
    buildIco([
      { size: 32, buf: files[`favicon-32.${hash}.png`] },
      { size: 16, buf: await resize(16) },
    ]),
  );

  const manifest = {
    name: "AGA Bait Registry",
    short_name: "AGA Bait",
    description: "ระบบทะเบียนบริการ Bait — Advance Group Asia (AGA)",
    start_url: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: bgHex,
    theme_color: bgHex,
    lang: "th",
    dir: "ltr",
    icons: [
      { src: `/icons/icon-192.${hash}.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/icons/icon-512.${hash}.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/icons/icon-maskable-512.${hash}.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  await writeFile(join(ROOT, "public/manifest.webmanifest"), `${JSON.stringify(manifest, null, 2)}\n`);

  await mkdir(join(ROOT, "lib/pwa"), { recursive: true });
  await writeFile(
    join(ROOT, "lib/pwa/appIcons.ts"),
    `// ไฟล์นี้สร้างโดย scripts/build-app-icons.mjs (npm run icons) — ห้ามแก้มือ\n` +
      `export const APP_THEME_COLOR = "${bgHex}";\n` +
      `export const APP_ICONS = {\n` +
      `  favicon32: "/icons/favicon-32.${hash}.png",\n` +
      `  appleTouch: "/icons/apple-touch-icon.${hash}.png",\n` +
      `} as const;\n`,
  );

  console.log(`สร้างไอคอนแล้ว (hash ${hash} · สีพื้น ${bgHex} · maskable scale ${scale.toFixed(2)})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
