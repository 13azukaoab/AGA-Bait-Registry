// เรนเดอร์คู่มือทีมบริการ (HTML → PNG) ด้วย Playwright (headless Chrome)
//
// วิธีใช้ (รันจากโฟลเดอร์ไหนก็ได้):
//   node render.mjs <playwright-core-path> [chrome-path]
//   หรือ  PLAYWRIGHT_CORE=<path> CHROME_PATH=<path> node render.mjs
//
// - <playwright-core-path> = โฟลเดอร์ node_modules/playwright-core ของโปรเจกต์ไหนก็ได้ที่ติดตั้งไว้แล้ว
// - [chrome-path] ไม่ใส่ = C:/Program Files/Google/Chrome/Application/chrome.exe
//
// สิ่งที่สคริปต์ทำ: เปิด pin-checkin-central.html / pin-checkin-hub.html → รอฟอนต์ Noto Sans Thai โหลดจริง
// → ตรวจ (ทุกหน้าขนาด 1080×1920 เท่ากัน · เนื้อหาไม่ล้นหน้า · ข้อความใต้ขั้นตอนไม่เกิน 1 บรรทัด · ไม่เกิน 6 หน้าต่อชุด) → ถ่าย .page แต่ละหน้าเป็น <ชื่อ>-1.png, -2.png, ...
// ตรวจไม่ผ่าน = หยุดและแจ้ง error (ไม่เขียนรูปที่ผิด)

import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const libPath = process.argv[2] || process.env.PLAYWRIGHT_CORE;
const chromePath = process.argv[3] || process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
if (!libPath) {
  console.error("ต้องระบุ path ของ playwright-core: node render.mjs <playwright-core-path> [chrome-path]");
  process.exit(1);
}
// playwright-core เป็น CommonJS · ใช้ require เพื่อเลี่ยงปัญหา path แบบ C:/ ของ ESM import บน Windows
const { chromium } = createRequire(import.meta.url)(libPath);

const SETS = ["pin-checkin-central", "pin-checkin-hub"];
const WIDTH = 1080;
const HEIGHT = 1920; // ทุกหน้าขนาดเดียวกัน 1080×1920 (9:16 แนวตั้งเต็มจอมือถือ)
const MAX_PAGES = 6;
// ภาพในแอป (ปุ่ม "คู่มือ"): <section class="shot" data-file="..."> → app/<ชื่อ>.png (ต้นฉบับ) + app/<ชื่อ>.webp (ใช้ในแอป)
const SHOT_W = 1080;
const SHOT_H = 1350; // 4:5
const SHOT_MAX_KB = 150; // ต่อภาพ
const SHOT_TOTAL_KB = 1024; // ทั้งชุด ~1 MB
const SHOT_MIN_FONT = 48; // px ข้อความอธิบายบนภาพ
const SHOT_MARGIN = 64; // ระยะขอบปลอดภัย
const appDir = join(here, "app");
let shotTotalKb = 0;
const shotNames = [];

/** อ่านขนาดจริงจากหัวไฟล์ PNG (IHDR) */
function pngSize(file) {
  const b = readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), kb: Math.round(statSync(file).size / 1024) };
}

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: 1200 }, deviceScaleFactor: 1 });
  for (const name of SETS) {
    const html = join(here, `${name}.html`);
    if (!existsSync(html)) {
      console.warn(`! ข้าม ${name}.html (ไม่พบไฟล์)`);
      continue;
    }
    await page.goto(pathToFileURL(html).href, { waitUntil: "networkidle" });

    // ฟอนต์: document.fonts.check() ตอบ true แม้ไม่มีฟอนต์ → สั่งโหลดแล้วดูสถานะ face จริง
    const font = await page.evaluate(async () => {
      await document.fonts.load('700 36px "Noto Sans Thai"', "กขค");
      await document.fonts.load('400 20px "Noto Sans Thai"', "กขค");
      await document.fonts.ready;
      const faces = [...document.fonts].filter((f) => f.family.replace(/"/g, "") === "Noto Sans Thai");
      return { loaded: faces.filter((f) => f.status === "loaded").length, total: faces.length };
    });
    if (font.loaded === 0) throw new Error(`${name}: ฟอนต์ Noto Sans Thai ไม่ได้โหลด (${JSON.stringify(font)})`);

    const report = await page.evaluate(
      ({ WIDTH }) => {
        const pages = [...document.querySelectorAll(".page")].map((el) => {
          const r = el.getBoundingClientRect();
          // เนื้อหาล้นหน้า (scrollHeight > clientHeight) = วางไม่พอดี ต้องจัดใหม่/เพิ่มหน้า
          return { w: Math.round(r.width), h: Math.round(r.height), overflow: el.scrollHeight - el.clientHeight };
        });
        const wraps = [...document.querySelectorAll(".cap")]
          .map((el) => {
            const lh = parseFloat(getComputedStyle(el).lineHeight);
            const h = el.getBoundingClientRect().height;
            return { text: el.textContent.trim(), h, lh };
          })
          .filter((c) => c.h > c.lh * 1.4);
        const badWidth = pages.filter((p) => p.w !== WIDTH);
        const imgs = [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src);
        return { pages, wraps, badWidth, imgs };
      },
      { WIDTH },
    );
    if (report.pages.length === 0 || report.pages.length > MAX_PAGES) throw new Error(`${name}: จำนวนหน้า ${report.pages.length} (ต้อง 1–${MAX_PAGES})`);
    const badSize = report.pages.filter((p) => p.w !== WIDTH || p.h !== HEIGHT);
    if (badSize.length) throw new Error(`${name}: ขนาดหน้าไม่ใช่ ${WIDTH}×${HEIGHT}: ${JSON.stringify(badSize)}`);
    const overflow = report.pages.map((p, i) => ({ page: i + 1, over: p.overflow })).filter((p) => p.over > 0);
    if (overflow.length) throw new Error(`${name}: เนื้อหาล้นหน้า: ${JSON.stringify(overflow)}`);
    if (report.badWidth.length) throw new Error(`${name}: หน้ากว้างไม่ใช่ ${WIDTH}: ${JSON.stringify(report.badWidth)}`);
    if (report.wraps.length) throw new Error(`${name}: ข้อความเกิน 1 บรรทัด: ${JSON.stringify(report.wraps)}`);
    if (report.imgs.length) throw new Error(`${name}: รูปโหลดไม่ได้: ${report.imgs.join(", ")}`);

    const els = await page.$$(".page");
    for (let i = 0; i < els.length; i++) {
      const out = join(here, `${name}-${i + 1}.png`);
      await els[i].screenshot({ path: out, type: "png" });
      const s = pngSize(out);
      console.log(`${name}-${i + 1}.png  ${s.w}×${s.h}  ${s.kb} KB  (font faces loaded: ${font.loaded}/${font.total})`);
      if (s.w !== WIDTH || s.h !== HEIGHT) throw new Error(`${name}-${i + 1}.png ขนาด ${s.w}×${s.h} ไม่ใช่ ${WIDTH}×${HEIGHT}`);
      if (s.kb > 3072) console.warn(`! ${name}-${i + 1}.png ใหญ่เกิน 3 MB`);
    }

    // ---- ภาพในแอป 1080×1350 ----
    const shots = await page.$$(".shot");
    if (shots.length) mkdirSync(appDir, { recursive: true });
    for (const el of shots) {
      const info = await el.evaluate((node, { SHOT_MARGIN }) => {
        const r = node.getBoundingClientRect();
        const txt = node.querySelector(".stxt");
        const cs = getComputedStyle(txt);
        const lines = Math.round(txt.getBoundingClientRect().height / parseFloat(cs.lineHeight));
        const num = node.querySelector(".snum").getBoundingClientRect();
        const numBg = getComputedStyle(node.querySelector(".snum")).backgroundColor;
        // เนื้อหาใน SVG ต้องไม่ล้ำขอบปลอดภัย (ดู bbox ของทุกองค์ประกอบ)
        let out = 0;
        node.querySelectorAll("svg.art *").forEach((n) => {
          if (!n.getBoundingClientRect || n.closest("defs")) return;
          const b = n.getBoundingClientRect();
          if (b.width === 0 && b.height === 0) return;
          if (b.left < r.left + SHOT_MARGIN - 1 || b.right > r.right - SHOT_MARGIN + 1 || b.top < r.top + SHOT_MARGIN - 1 || b.bottom > r.bottom - SHOT_MARGIN + 1) out++;
        });
        return {
          file: node.dataset.file, w: Math.round(r.width), h: Math.round(r.height), overflow: node.scrollHeight - node.clientHeight,
          fontPx: parseFloat(cs.fontSize), lines, numLeft: Math.round(num.left - r.left), numTop: Math.round(num.top - r.top), numBg, outside: out,
        };
      }, { SHOT_MARGIN });
      const tag = `${name}.html · ${info.file}`;
      if (!info.file) throw new Error(`${name}: .shot ไม่มี data-file`);
      if (info.w !== SHOT_W || info.h !== SHOT_H) throw new Error(`${tag}: ขนาด ${info.w}×${info.h} ไม่ใช่ ${SHOT_W}×${SHOT_H}`);
      if (info.overflow > 0) throw new Error(`${tag}: เนื้อหาล้นภาพ ${info.overflow}px`);
      if (info.fontPx < SHOT_MIN_FONT) throw new Error(`${tag}: ตัวอักษร ${info.fontPx}px < ${SHOT_MIN_FONT}px`);
      if (info.lines > 2) throw new Error(`${tag}: ข้อความ ${info.lines} บรรทัด (ต้องไม่เกิน 2)`);
      if (info.numLeft < SHOT_MARGIN || info.numTop < SHOT_MARGIN) throw new Error(`${tag}: เลขขั้นล้ำขอบปลอดภัย ${SHOT_MARGIN}px`);
      if (info.numBg !== "rgb(255, 255, 255)") throw new Error(`${tag}: วงกลมเลขขั้นต้องพื้นขาว (ได้ ${info.numBg})`);
      if (info.outside > 0) throw new Error(`${tag}: มี ${info.outside} องค์ประกอบในภาพล้ำขอบปลอดภัย ${SHOT_MARGIN}px`);
      const pngPath = join(appDir, `${info.file}.png`);
      await el.screenshot({ path: pngPath, type: "png" });
      // WebP: แปลงด้วย canvas ของ Chrome (คุณภาพเริ่ม 0.80 · ลดทีละ 0.05 ถ้าเกินน้ำหนัก)
      const b64png = readFileSync(pngPath).toString("base64");
      let webp = null;
      for (const q of [0.8, 0.75, 0.7, 0.65, 0.6]) {
        const data = await page.evaluate(async ({ b64png, q }) => {
          const img = new Image();
          img.src = "data:image/png;base64," + b64png;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.naturalWidth; c.height = img.naturalHeight;
          c.getContext("2d").drawImage(img, 0, 0);
          return c.toDataURL("image/webp", q).split(",")[1];
        }, { b64png, q });
        webp = { q, buf: Buffer.from(data, "base64") };
        if (webp.buf.length / 1024 <= SHOT_MAX_KB) break;
      }
      const webpPath = join(appDir, `${info.file}.webp`);
      writeFileSync(webpPath, webp.buf);
      const kb = Math.round(webp.buf.length / 1024);
      const riff = webp.buf.subarray(0, 4).toString() === "RIFF" && webp.buf.subarray(8, 12).toString() === "WEBP";
      if (!riff) throw new Error(`${tag}: ไฟล์ไม่ใช่ WebP`);
      if (kb > SHOT_MAX_KB) throw new Error(`${tag}: ${kb} KB เกิน ${SHOT_MAX_KB} KB (ลองลดความซับซ้อนของภาพ)`);
      shotTotalKb += kb;
      shotNames.push(info.file);
      console.log(`app/${info.file}.webp  ${SHOT_W}×${SHOT_H}  ${kb} KB (q=${webp.q})  PNG ${pngSize(pngPath).kb} KB  ข้อความ ${info.lines} บรรทัด ${info.fontPx}px`);
    }
  }
if (shotNames.length) {
    console.log(`ภาพในแอป ${shotNames.length} ภาพ รวม ${shotTotalKb} KB`);
    if (shotTotalKb > SHOT_TOTAL_KB) throw new Error(`ภาพในแอปรวม ${shotTotalKb} KB เกิน ~${SHOT_TOTAL_KB} KB`);
  }
} catch (e) {
  failed = true;
  console.error("เรนเดอร์ไม่ผ่าน:", e.message);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
