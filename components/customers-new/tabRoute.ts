/**
 * แท็บของหน้าเปิดงาน (/customers/new): "ตารางเปิดงาน" | "ปฏิทิน" — ตรรกะล้วน
 *
 * Logic summary:
 *   * แท็บจำไว้ใน URL: `?tab=calendar` · แท็บตาราง = ไม่มีพารามิเตอร์ (ค่าที่ไม่รู้จัก = ตาราง)
 *   * สลับแท็บ/เปลี่ยนเดือน คงพารามิเตอร์อื่นไว้ (`newJobsHref`) รวมตัวกรองปฏิทิน `zone`/`branch`/`team`
 *   * ตัวกรองปฏิทินเปลี่ยนด้วย replaceState เหมือนสลับแท็บ → ใช้ `redoAfterTabSwitch` สั่งงาน router ที่ค้างซ้ำเหมือนกัน
 *   * สลับแท็บใช้ history.replaceState → Next 15 ยกเลิกงาน router ที่ยังค้าง (refresh หลังบันทึก / เปลี่ยนเดือน)
 *     จึงต้องสั่งซ้ำเฉพาะตอนมีงานค้าง (`redoAfterTabSwitch`) · ปกติสลับแท็บไม่โหลดจาก server
 */
import { LOCATION_PARAM, type LocationFilter } from "./calendarFilters";

export const NEW_JOBS_PATH = "/customers/new";

export type NewJobsTab = "table" | "calendar";

export const NEW_JOBS_TABS: readonly { key: NewJobsTab; label: string }[] = [
  { key: "table", label: "ตารางเปิดงาน" },
  { key: "calendar", label: "ปฏิทิน" },
];

export const tabId = (tab: NewJobsTab) => `newjobs-tab-${tab}`;
export const panelId = (tab: NewJobsTab) => `newjobs-panel-${tab}`;

export function parseTab(raw: string | null | undefined): NewJobsTab {
  return raw === "calendar" ? "calendar" : "table";
}

/** URL ของหน้าเปิดงาน = พารามิเตอร์เดิม (`search`) ทับด้วยเดือน/แท็บที่ระบุ */
export function newJobsHref(
  search: string,
  change: { month?: string; tab?: NewJobsTab; location?: LocationFilter },
): string {
  const params = new URLSearchParams(search);
  if (change.month !== undefined) params.set("month", change.month);
  if (change.tab === "table") params.delete("tab");
  else if (change.tab !== undefined) params.set("tab", change.tab);
  if (change.location) {
    // ตัวกรองเขต/สาขา/ทีมของปฏิทิน: ค่าว่าง (= ทั้งหมด) ลบออกจาก URL
    for (const key of Object.keys(LOCATION_PARAM) as (keyof LocationFilter)[]) {
      const value = change.location[key];
      if (value) params.set(LOCATION_PARAM[key], value);
      else params.delete(LOCATION_PARAM[key]);
    }
  }
  const qs = params.toString();
  return qs ? `${NEW_JOBS_PATH}?${qs}` : NEW_JOBS_PATH;
}

/** ปุ่มลูกศร/Home/End บนแถบแท็บ → แท็บปลายทาง (ปุ่มอื่น = null) */
export function tabForKey(current: NewJobsTab, key: string): NewJobsTab | null {
  const keys = NEW_JOBS_TABS.map((t) => t.key);
  const i = keys.indexOf(current);
  const n = keys.length;
  if (key === "ArrowRight") return keys[(i + 1) % n]!;
  if (key === "ArrowLeft") return keys[(i + n - 1) % n]!;
  if (key === "Home") return keys[0]!;
  if (key === "End") return keys[n - 1]!;
  return null;
}

/**
 * ต้องสลับแท็บไหม — เทียบกับ URL "ตอนนี้" ไม่ใช่แท็บที่หน้าจอแสดงอยู่
 * (ระหว่างโหลดเดือนใหม่ หน้าจออาจยังแสดงแท็บเก่า ถ้าเทียบกับหน้าจอ การกดแท็บรัวๆ จะถูกทิ้ง)
 * บทสอนกำลังเดิน = บังคับแท็บตาราง ไม่ให้สลับ
 */
export function shouldSwitchTab(next: NewJobsTab, search: string, tutorialRunning: boolean): boolean {
  return !tutorialRunning && parseTab(new URLSearchParams(search).get("tab")) !== next;
}

export type TabSwitchRedo = { kind: "none" } | { kind: "refresh" } | { kind: "month"; month: string };

/** งาน router ที่ต้องสั่งซ้ำหลังสลับแท็บ (ดูหัวไฟล์) */
export function redoAfterTabSwitch(
  routePending: boolean,
  pendingMonth: string | null,
  month: string,
): TabSwitchRedo {
  if (!routePending) return { kind: "none" };
  if (pendingMonth !== null && pendingMonth !== month) return { kind: "month", month: pendingMonth };
  return { kind: "refresh" };
}
