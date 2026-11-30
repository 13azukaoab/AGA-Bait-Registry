/**
 * e2e (รันมือ) — หน้า /customers/new ต้องแสดงวันที่ DD/MM/YYYY ทุกภาษาเครื่อง + ปุ่มบันทึก/หัวตารางไม่หาย
 *
 * ตรวจ (วนทั้ง locale en-US และ th-TH):
 *   (a) ช่อง "วันเริ่มสัญญา" พิมพ์ 17112026 แล้วต้องแสดง 17/11/2026 · พิมพ์ 01122026 ต้องเป็น 01/12/2026 (ไม่สลับเป็น 12 ม.ค.)
 *       และตั้งค่าผ่านตัวเลือกปฏิทิน (input type=date ที่ซ่อน) แล้วช่องข้อความต้องเป็น DD/MM/YYYY
 *   (b) เลื่อนกล่องตารางไปขวาสุด → ปุ่ม "บันทึกเข้าทะเบียน" ยังอยู่ในจอ
 *   (c) เพิ่มแถวหลายแถว เลื่อนกล่องตารางลงสุด → หัวตาราง (th "ลำดับ") ยังอยู่บนสุดของกล่อง
 *
 * วิธีรัน (ต้องเปิดเซิร์ฟเวอร์ + ฐานข้อมูลทดสอบในเครื่องก่อน และใช้ผู้ใช้ทดสอบที่เปิดหน้า /customers/new ได้):
 *   E2E_USERNAME=<ผู้ใช้ทดสอบ> E2E_PASSWORD=<รหัสผ่าน> [E2E_BASE_URL=http://localhost:3000] \
 *     node scripts/e2e/date-locale.mjs
 * ต้องมีแพ็กเกจ `playwright` ที่ resolve ได้จากโฟลเดอร์โปรเจกต์ (repo นี้ยังไม่ได้ติดตั้ง — ไม่ลงให้อัตโนมัติ)
 * และมี Chromium ติดตั้งแล้ว (`npx playwright install chromium`) · รหัสผ่านอ่านจาก env เท่านั้น ห้ามใส่ในไฟล์
 * ออกจากโปรแกรมด้วยรหัส 1 ถ้ามีข้อใดไม่ผ่าน
 */

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const USER = process.env.E2E_USERNAME;
const PASS = process.env.E2E_PASSWORD;
if (!USER || !PASS) {
  console.error("ต้องตั้ง E2E_USERNAME และ E2E_PASSWORD (ผู้ใช้ทดสอบในฐานข้อมูล local)");
  process.exit(2);
}

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("ไม่พบแพ็กเกจ playwright — ติดตั้งก่อน (npm i -D playwright && npx playwright install chromium) แล้วรันใหม่");
  process.exit(2);
}

let failed = 0;
function check(label, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : ` — ${detail}`}`);
  if (!ok) failed += 1;
}

const browser = await chromium.launch();
try {
  for (const locale of ["en-US", "th-TH"]) {
    console.log(`\n=== locale ${locale} ===`);
    const ctx = await browser.newContext({ locale, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    // ----- เข้าสู่ระบบ -----
    await page.goto(`${BASE}/login`);
    await page.fill("#username", USER);
    await page.fill("#password", PASS);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });

    // ----- เปิดหน้า + มีแถวร่างอย่างน้อย 1 แถว -----
    await page.goto(`${BASE}/customers/new`);
    const addRow = page.getByRole("button", { name: /เพิ่มแถว/ }).last();
    await addRow.waitFor({ timeout: 20000 });
    await addRow.click();

    // (a) ช่องวันเริ่มสัญญา
    const start = page.getByLabel("วันเริ่มสัญญา").first();
    await start.click();
    await start.fill("");
    await start.pressSequentially("17112026");
    check("(a) พิมพ์ 17112026 → 17/11/2026", (await start.inputValue()) === "17/11/2026", await start.inputValue());
    await start.fill("");
    await start.pressSequentially("01122026");
    check("(a) พิมพ์ 01122026 → 01/12/2026 (ไม่สลับเป็น 12 ม.ค.)", (await start.inputValue()) === "01/12/2026", await start.inputValue());

    // ตัวเลือกปฏิทิน: ตั้งค่า input type=date ที่ซ่อน (อยู่ในกล่องเดียวกับช่องข้อความ) แล้วให้ React รับ event
    const picker = start.locator("xpath=ancestor::div[contains(@class,'relative')][1]").locator("input[type=date]");
    await picker.evaluate((el) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(el, "2026-12-05");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    check("(a) เลือกจากปฏิทิน 2026-12-05 → 05/12/2026", (await start.inputValue()) === "05/12/2026", await start.inputValue());

    // (b) เลื่อนตารางไปขวาสุด → ปุ่มบันทึกยังเห็น
    const box = page.locator('[data-clarity-mask="True"]').first();
    await box.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    const save = page.getByRole("button", { name: "บันทึกเข้าทะเบียน" });
    const sb = await save.boundingBox();
    const vp = page.viewportSize();
    check(
      "(b) เลื่อนตารางขวาสุดแล้ว ปุ่ม บันทึกเข้าทะเบียน อยู่ในจอ",
      Boolean(sb) && sb.x >= 0 && sb.x + sb.width <= vp.width && (await save.isVisible()),
      JSON.stringify(sb),
    );

    // (c) หัวตารางค้าง: เพิ่มแถวจนเกินกล่อง แล้วเลื่อนลงสุด
    for (let i = 0; i < 14; i += 1) await addRow.click();
    await box.evaluate((el) => {
      el.scrollLeft = 0;
      el.scrollTop = el.scrollHeight;
    });
    const th = page.getByRole("columnheader", { name: "ลำดับ" });
    const [tb, bb] = [await th.boundingBox(), await box.boundingBox()];
    check(
      "(c) เลื่อนลงสุดแล้ว หัวตารางยังอยู่บนสุดของกล่อง",
      Boolean(tb && bb) && Math.abs(tb.y - bb.y) <= 3,
      `th.y=${tb?.y} box.y=${bb?.y}`,
    );

    await ctx.close();
  }
} finally {
  await browser.close();
}

console.log(failed === 0 ? "\nผ่านทั้งหมด" : `\nไม่ผ่าน ${failed} ข้อ`);
process.exit(failed === 0 ? 0 : 1);
