/**
 * ตัวกันบั๊กหน้า /todo กว้างเกินจอมือถือ (375px)
 * สาเหตุเดิม: grid ไม่มี grid-template-columns ก่อน md → track เป็น auto = min-content ของชื่อลูกค้ายาว
 * หมายเหตุ: jsdom วัด layout จริงไม่ได้ — เทสต์นี้ตรวจแค่ class ที่กันบั๊กไว้ (ภาพจริงต้องเช็กที่ 375px ในเบราว์เซอร์)
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {}, back: () => {} }),
  usePathname: () => "/todo",
  useSearchParams: () => new URLSearchParams(),
}));

import { MissedBox } from "./MissedBox";
import { ListCard } from "./SummaryCards";
import type { ClosedMissed, PendingMissed } from "./logic";

const LONG = "บริษัทชื่อยาวมากทดสอบการตัดบรรทัดของลูกค้าจำกัดมหาชน".repeat(3);
const pend: PendingMissed = {
  contractId: "c1",
  customerId: "u1",
  customerName: LONG,
  branchName: "สาขาทดสอบ",
  branchId: "b1",
  zoneId: "z1",
  contractNo: "T-1",
  missedMonth: "2026-09",
  lastServiceMonth: "2026-08",
  deadlineMonth: "2027-08",
  pastDeadline: false,
};
const closed = { contractId: "c2", customerId: "u2", customerName: LONG, branchName: "สาขาทดสอบ", contractNo: "C-2", missedMonth: "2026-08", kind: "waived", reason: "ทดสอบ", decidedOn: null } as unknown as ClosedMissed;

describe("หน้า /todo ไม่กว้างเกินจอมือถือ", () => {
  it("grid ที่ครอบ 2 กล่องมี grid-cols-[minmax(0,1fr)] ก่อน md และ md:grid-cols-2", () => {
    const src = readFileSync(new URL("./TodoClient.tsx", import.meta.url), "utf8");
    expect(src).toContain("grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2");
  });

  it("ListCard (section) มี min-w-0", () => {
    const h = renderToStaticMarkup(
      <ListCard title="t" count={1} tone="danger" empty="e" footerHref="/x" footerLabel="f">
        <li>x</li>
      </ListCard>,
    );
    expect(h).toMatch(/<section class="[^"]*\bmin-w-0\b/);
  });

  it("แถวในกล่องตกบริการ (รอตัดสิน + ปิดแล้ว) มี grid-cols-[minmax(0,1fr)] และคอลัมน์ชื่อมี min-w-0", () => {
    const h = renderToStaticMarkup(
      <MissedBox pending={[pend]} closed={[closed]} role="host" currentMonth="2026-11" onWaive={() => {}} onReopen={() => {}} />,
    );
    expect(h).toContain("grid-cols-[minmax(0,1fr)]");
    expect(h).toContain("min-w-0 break-words");
  });
});
