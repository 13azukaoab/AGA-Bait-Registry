/**
 * ผลค้นหาสัญญา "ทุกสถานะ" — ส่วน pure (ไม่มี I/O) ของช่องค้นหาหน้า /service และ /bait (ค้นหาสัญญาจบแล้ว · HQ#3 15 ธ.ค. 2026)
 *
 * Logic summary:
 *   * แถวสัญญาจากฐานข้อมูล → สถานะด้วย `contractServiceState` (lib/rules · ตัวตัดสินเดียว ไม่เขียนกฎซ้ำที่นี่)
 *     - เดือนบริการ = เดือนเริ่ม + term_months (`termMonthsOf` ตรวจค่า) · ช่วงพักจาก contract_pauses (paused_from / resumed_at)
 *     - cancelled_at เป็น timestamptz → แปลงเป็นวันที่เวลาไทยก่อน (`bangkokDateIso`) ไม่ให้วันเพี้ยนจาก UTC
 *     - สิทธิ์บริการหลังหมดสัญญา (M71): แถวจาก view post_term_grant_balances (HitExtras.postTermGrants) →
 *       `pickGrantRow` (usable เก่าสุด = แถวที่ RPC ใช้ · ไม่มี = ล่าสุด) → postTermGrant · อ่านไม่ได้ = null (ไม่มีป้าย/ปุ่มบันทึก)
 *       ยังไม่ตั้งสถานี → lib/rules ไม่ให้ record_post_term (ปุ่มเดียว = setup_stations · กัน SV003)
 *   * เรียงผล: กดทำต่อได้ก่อน (อยู่ในเดือนบริการ → จบสัญญาแล้ว) แล้วค่อยรายที่ดูอย่างเดียว · ภายในกลุ่มเรียงเลขที่สัญญา
 *   * ปุ่ม → ลิงก์ (`hitLinks`): ทุกลิงก์มี zone + branch ของสัญญานั้นเสมอ (รายชื่อปลายทางต้องมีรายนี้ ไม่โดนตัดที่ 1,000 แถว)
 *     และมีแต่ UUID / 'YYYY-MM' (ไม่มีคำค้น/ชื่อลูกค้า — PDPA)
 *       - open_month       → /service เดือนที่เลือก + open
 *       - open_last_month  → /service เดือนบริการสุดท้าย + open (กรอกย้อนหลัง · ด่านกำหนดเวลาอยู่ที่ฐานข้อมูล)
 *       - setup_stations   → /service เปิดรายนั้น (ฟอร์มแสดง StationSetup เองเมื่อยังไม่ตั้งสถานี) ·
 *                            อยู่ในเดือนบริการ = เดือนที่เลือก · จบแล้ว = เดือนบริการสุดท้าย
 *       - ag_follow_up     → /bait **เดือนปัจจุบัน** + open (งานนอกรอบทำวันนี้ → วันที่ตั้งต้นของฟอร์ม = วันนี้ ·
 *                            หน้า /bait ดึงรายนั้นมาใส่รายชื่อให้ถ้าไม่อยู่ในรายชื่อเดือนนั้น)
 *       - record_post_term → /service?post_term=<สัญญา> (postTerm.ts · โหมดบันทึกบริการหลังหมดสัญญา · server เลือกสิทธิ์+ตรวจซ้ำ)
 *     เดือนบริการสุดท้ายเก่ากว่าที่ช่องเดือนเลือกได้ (`monthChoices` = ย้อนหลัง 24 เดือน) → ไม่สร้างปุ่ม + บอกเหตุผล
 *     (กันลิงก์ถูกปัดเป็นเดือนปัจจุบันแล้วเปิดไม่เจอ) · สาขาที่ไม่อยู่ในรายการสาขาที่ใช้งาน → ไม่สร้างปุ่ม
 *     M72 หน้าต่างแก้ไขของหัวหน้างาน (`ctx.restrictToWindow` · ส่งเมื่อผู้ใช้เป็น recorder): ปุ่มที่พาไป /service เดือนนอก
 *     "เดือนนี้ + 2 เดือนก่อน" (กรอกเดือนสุดท้าย / ตั้งสถานีของสัญญาจบแล้ว) → ไม่สร้างปุ่ม + `windowBlocked` (การ์ดบอก RW001)
 *     · กล่อง AG นอกรอบ (เดือนปัจจุบัน) / ลงผลบริการหลังหมดสัญญา (การเข้าลงวันนี้) ไม่ติดหน้าต่าง · ไม่ส่ง = ผลเหมือนเดิมทุกอย่าง
 *   * `?open=` ที่ไม่อยู่ในรายชื่อ (`resolveInitialOpen`) = แจ้งว่าไม่พบ **ไม่เปิดรายอื่นแทน** (กันกรอกผิดลูกค้า)
 */
import { contractServiceState, type ContractStatus, type ServiceState, type ServiceStateAction, type ServiceStateCode } from "@/lib/rules";
import { bangkokDateIso } from "@/lib/dates/dmy";
import { monthChoices } from "@/lib/service/months";
import { isInRecorderWindow } from "@/lib/service/recorderWindow";
import { termMonthsOf } from "@/lib/service/termMonths";

import { pickGrantRow, postTermHref, toGrantSummary, type PostTermBalanceRow } from "./postTerm";

/** แถวสัญญาที่ช่องค้นหาอ่าน (คอลัมน์ตาม `SEARCH_COLUMNS` ใน zoneSearch.ts) */
export interface SearchRow {
  id: string;
  contract_no: string;
  start_date: string;
  end_date: string | null;
  term_months: number;
  value_total: number | string;
  status: ContractStatus;
  cancelled_at: string | null;
  stations_initialized_at: string | null;
  customers: { name: string; branch_id: string } | null;
  contract_pauses: { paused_from: string; resumed_at: string | null }[] | null;
}

/** 1 รายการผลค้นหา */
export interface ZoneSearchHit {
  contractId: string;
  contractNo: string;
  customerName: string;
  branchId: string;
  state: ServiceState;
  /** contracts.status */
  status: ContractStatus;
  /** contracts.cancelled_at มีค่า */
  cancelled: boolean;
  /** มีสัญญาต่ออายุแล้ว (ไม่รู้ = false) */
  renewed: boolean;
  /** สิทธิ์บริการหลังหมดสัญญาทุกแถวของสัญญานี้ (เรียงเก่า→ใหม่) · null = อ่านไม่ได้/ยังไม่อ่าน */
  postTermGrants: PostTermBalanceRow[] | null;
}

/** ข้อมูลเสริมที่โหลดทีหลังเฉพาะผลที่แสดง (ไม่ส่ง = ไม่รู้ → ไม่แสดงหมายเหตุนั้น) */
export interface HitExtras {
  liveAgCount?: number;
  renewedByContractNo?: string;
  /** แถวสิทธิ์บริการหลังหมดสัญญาของสัญญานี้ · ไม่ส่ง = อ่านไม่ได้ (ไม่แสดงป้าย/ปุ่มบันทึก) */
  postTermGrants?: PostTermBalanceRow[];
}

export function hitStateOf(row: SearchRow, month: string, today: string, extras: HitExtras = {}): ServiceState {
  return contractServiceState({
    contract: {
      id: row.id,
      startDate: row.start_date,
      termMonths: termMonthsOf(row.term_months),
      valueTotal: Number(row.value_total),
      status: row.status,
      cancelledAt: row.cancelled_at ? bangkokDateIso(row.cancelled_at) || undefined : undefined,
      endDate: row.end_date ?? undefined,
      pauses: (row.contract_pauses ?? []).map((p) => ({ from: p.paused_from, resumedAt: p.resumed_at ?? undefined })),
    },
    month,
    today,
    stationsInitialized: row.stations_initialized_at !== null,
    liveAgCount: extras.liveAgCount,
    renewedByContractNo: extras.renewedByContractNo,
    postTermGrant: toGrantSummary(pickGrantRow(extras.postTermGrants)),
  });
}

export function toHit(row: SearchRow, month: string, today: string, extras: HitExtras = {}): ZoneSearchHit {
  return {
    contractId: row.id,
    contractNo: row.contract_no,
    customerName: row.customers?.name ?? "",
    branchId: row.customers?.branch_id ?? "",
    state: hitStateOf(row, month, today, extras),
    status: row.status,
    cancelled: row.cancelled_at !== null,
    renewed: Boolean(extras.renewedByContractNo),
    postTermGrants: extras.postTermGrants ?? null,
  };
}

/** 0 = อยู่ในเดือนบริการและทำต่อได้ · 1 = จบสัญญาแล้วแต่ทำต่อได้ · 2 = ดูอย่างเดียว */
function rankOf(state: ServiceState): number {
  if (state.actions.length === 0) return 2;
  return state.code === "in_term" ? 0 : 1;
}

/** เรียงผลค้นหา: ทำต่อได้ก่อน แล้วตามเลขที่สัญญา (ไม่แก้ array เดิม) */
export function orderHits<T extends { contractNo: string; state: ServiceState }>(hits: readonly T[]): T[] {
  return [...hits].sort((a, b) => rankOf(a.state) - rankOf(b.state) || a.contractNo.localeCompare(b.contractNo));
}

// ───────────────────────── ปุ่ม → ลิงก์ ─────────────────────────

export interface HitLinkContext {
  /** 'YYYY-MM' เดือนที่เลือกในหน้า */
  month: string;
  /** 'YYYY-MM' เดือนปัจจุบัน (เวลาไทย) — ใช้ตรวจช่วงที่ช่องเดือนเลือกได้ */
  currentMonth: string;
  /** สาขา → เขต (เฉพาะสาขาที่ใช้งาน) · ไม่พบ = undefined */
  zoneOfBranch: (branchId: string) => string | undefined;
  /** M72: ผู้ใช้เป็นหัวหน้างาน → ปุ่ม /service ต้องอยู่ในหน้าต่างแก้ไข (เดือนนี้ + 2 เดือนก่อน) · ไม่ส่ง/false = ไม่จำกัด */
  restrictToWindow?: boolean;
}

export interface HitAction {
  action: ServiceStateAction;
  href: string;
  label: string;
}

export interface HitLinks {
  /** ตัวแรก = ปุ่มหลัก · ว่าง = ดูอย่างเดียว */
  actions: HitAction[];
  /** มีปุ่มที่ทำไม่ได้เพราะเดือนบริการสุดท้ายเก่าเกินช่วงที่เลือกได้ */
  monthOutOfRange: boolean;
  /** M72: มีปุ่มที่หัวหน้างานทำไม่ได้เพราะเดือนอยู่นอกหน้าต่างแก้ไข (เดือนนี้ + 2 เดือนก่อน) */
  windowBlocked: boolean;
}

function serviceHref(zone: string, branch: string, month: string, contractId: string): string {
  return `/service?${new URLSearchParams({ zone, branch, month, open: contractId }).toString()}`;
}

function baitHref(zone: string, branch: string, month: string, contractId: string): string {
  return `/bait?${new URLSearchParams({ zone, branch, month, open: contractId }).toString()}`;
}

/** เดือนนี้เลือกได้ในช่องเดือนของ /service และ /bait ไหม (ตรงกับ resolveMonth — นอกช่วงจะถูกปัดเป็นเดือนปัจจุบัน) */
export function isSelectableMonth(month: string, currentMonth: string): boolean {
  return monthChoices(currentMonth).includes(month);
}

/** เดือนปลายทางของปุ่มที่ไป /service แบบเลือกเดือน (open_month / open_last_month / setup_stations) · อื่น = null */
function serviceTargetMonth(action: ServiceStateAction, hit: ZoneSearchHit, ctx: HitLinkContext): string | null {
  switch (action) {
    case "open_month":
      return ctx.month;
    case "open_last_month":
      return hit.state.lastServiceMonth;
    case "setup_stations":
      return hit.state.code === "in_term" ? ctx.month : hit.state.lastServiceMonth;
    default:
      return null;
  }
}

/** M72: ปุ่มนี้พาหัวหน้างานไปเดือนนอกหน้าต่างแก้ไขไหม */
function outsideWindow(action: ServiceStateAction, hit: ZoneSearchHit, ctx: HitLinkContext): boolean {
  if (!ctx.restrictToWindow) return false;
  const target = serviceTargetMonth(action, hit, ctx);
  return target !== null && !isInRecorderWindow(target, ctx.currentMonth);
}

/** ลิงก์ของปุ่มหนึ่งปุ่ม · null = ไม่ต้องสร้างปุ่ม */
export function actionHref(action: ServiceStateAction, hit: ZoneSearchHit, ctx: HitLinkContext): string | null {
  const zone = ctx.zoneOfBranch(hit.branchId);
  if (!zone || !hit.branchId) return null;
  if (outsideWindow(action, hit, ctx)) return null;
  const last = hit.state.lastServiceMonth;
  switch (action) {
    case "open_month":
      return serviceHref(zone, hit.branchId, ctx.month, hit.contractId);
    case "open_last_month":
      return isSelectableMonth(last, ctx.currentMonth) ? serviceHref(zone, hit.branchId, last, hit.contractId) : null;
    case "setup_stations": {
      const target = hit.state.code === "in_term" ? ctx.month : last;
      return isSelectableMonth(target, ctx.currentMonth) ? serviceHref(zone, hit.branchId, target, hit.contractId) : null;
    }
    case "ag_follow_up":
      return baitHref(zone, hit.branchId, ctx.currentMonth, hit.contractId);
    case "record_post_term":
      // lib/rules ให้ปุ่มนี้เฉพาะเมื่อตั้งสถานีแล้ว · กันซ้ำ: no_stations = ไม่สร้างปุ่ม (บันทึกไม่ผ่าน SV003)
      return hit.state.notes.includes("no_stations") ? null : postTermHref(hit.contractId);
  }
}

export function actionLabel(action: ServiceStateAction, hit: ZoneSearchHit, monthLabelOf: (m: string) => string): string {
  switch (action) {
    case "open_month":
      return "กรอกผลเดือนนี้";
    case "open_last_month":
      return `กรอกเดือนสุดท้าย (${monthLabelOf(hit.state.lastServiceMonth)})`;
    case "setup_stations":
      return hit.state.code === "in_term" ? "ตั้งสถานีแล้วกรอกผล" : `ตั้งสถานี (${monthLabelOf(hit.state.lastServiceMonth)})`;
    case "ag_follow_up":
      return "กล่อง AG นอกรอบ";
    case "record_post_term":
      return "ลงผลบริการหลังหมดสัญญา";
  }
}

export function hitLinks(hit: ZoneSearchHit, ctx: HitLinkContext, monthLabelOf: (m: string) => string): HitLinks {
  const actions: HitAction[] = [];
  let monthOutOfRange = false;
  let windowBlocked = false;
  for (const action of hit.state.actions) {
    const href = actionHref(action, hit, ctx);
    if (href) {
      actions.push({ action, href, label: actionLabel(action, hit, monthLabelOf) });
      continue;
    }
    if (ctx.zoneOfBranch(hit.branchId) && outsideWindow(action, hit, ctx)) {
      windowBlocked = true;
      continue;
    }
    const dated = action === "open_last_month" || (action === "setup_stations" && hit.state.code !== "in_term");
    if (dated && ctx.zoneOfBranch(hit.branchId) && !isSelectableMonth(hit.state.lastServiceMonth, ctx.currentMonth)) {
      monthOutOfRange = true;
    }
  }
  return { actions, monthOutOfRange, windowBlocked };
}

// ───────────────────────── ป้ายสถานะ ─────────────────────────

export type PillTone = "ok" | "miss" | "pend" | "na" | "info";

export const STATE_PILL: Record<ServiceStateCode, { text: string; tone: PillTone }> = {
  in_term: { text: "อยู่ในเดือนบริการ", tone: "ok" },
  ended: { text: "จบสัญญาแล้ว", tone: "pend" },
  not_started: { text: "ยังไม่เริ่มสัญญา", tone: "info" },
  paused: { text: "พักสัญญา", tone: "na" },
  closed: { text: "ปิดสัญญาแล้ว", tone: "na" },
  cancelled: { text: "ยกเลิกแล้ว", tone: "miss" },
};

// ───────────────────────── เปิดรายจากลิงก์ (?open=) ─────────────────────────

export interface InitialOpen {
  /** id ที่จะเปิด · null = ไม่เปิดรายไหน */
  id: string | null;
  /** ลิงก์ระบุรายมา แต่ไม่อยู่ในรายชื่อนี้ → แจ้งผู้ใช้ (ห้ามเปิดรายอื่นแทน) */
  missing: boolean;
}

/**
 * ตัดสินว่าเปิดรายไหนตอนเข้าหน้า
 * · มี openId และอยู่ในรายชื่อ → เปิดรายนั้น · มี openId แต่ไม่อยู่ → ไม่เปิดอะไร + missing
 * · ไม่มี openId → รายตั้งต้นของหน้า (`pickDefault`)
 */
export function resolveInitialOpen<T extends { contractId: string }>(
  items: readonly T[],
  openId: string,
  pickDefault: (items: readonly T[]) => T | undefined,
): InitialOpen {
  if (openId) {
    const wanted = items.find((c) => c.contractId === openId);
    return wanted ? { id: wanted.contractId, missing: false } : { id: null, missing: true };
  }
  return { id: pickDefault(items)?.contractId ?? null, missing: false };
}

/** ข้อความเมื่อลิงก์ระบุรายที่ไม่อยู่ในรายชื่อ */
export const OPEN_MISSING_TITLE = "ไม่พบสัญญาที่ต้องการในรายชื่อนี้";
export const OPEN_MISSING_BODY =
  "สัญญาที่ลิงก์มาไม่อยู่ในรายชื่อของเขต/สาขา/เดือนนี้ (อาจจบสัญญา ปิด ยกเลิก หรืออยู่นอกขอบเขตของบัญชี) ระบบจึงไม่เปิดรายอื่นแทน — พิมพ์ชื่อหรือเลขที่สัญญาในช่องค้นหาเพื่อดูสถานะและทางไปต่อ";
