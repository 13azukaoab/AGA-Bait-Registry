"use client";

/**
 * ServiceClient — หน้า "ลงข้อมูลทำบริการประจำเดือน" (split ซ้ายรายชื่อ / ขวาฟอร์มทีละราย)
 *
 * Logic summary:
 *   * รายชื่อ + ตัวกรอง เขต/สาขา/เดือน มาจากเซิร์ฟเวอร์ (เปลี่ยนตัวกรอง = เปลี่ยน URL แล้วโหลดใหม่)
 *   * เลือกรายชื่อ → โหลดรายละเอียด (สถานี · การเข้าในเดือน · ทีมล่าสุด · ประวัติ F · สถานีสัญญาเก่า) ด้วย Supabase
 *     client ของผู้ใช้ (RLS ทำงาน) แล้วเปิดฟอร์ม
 *   * เดือนนั้นมีการเข้าแล้ว: เปิดแก้ "การเข้าครั้งแรกประเภทบริการประจำเดือน (routine) ของเดือน" ถ้าไม่มี routine ใช้ครั้งแรกของเดือน
 *     · เลือกครั้งอื่น หรือ "+ การเข้าใหม่" ได้จากแถบเลือกการเข้าในฟอร์ม (ไม่รวมการเข้า "ติดตามผล" นอกรอบ — อยู่หน้า /bait)
 *   * "กรอกแล้ว" นับเฉพาะ routine (2.23) · หลังบันทึก/ลบ อ่านตัวเลข "AG n"/กรอกแล้ว ของรายนั้นจากฐานข้อมูลใหม่ทันที
 *   * แท็บ "กรอกแล้ว": เรียงบันทึกล่าสุดก่อน + ผู้บันทึก + "เฉพาะที่ฉันกรอก" (savedEntries.ts · ชื่อคนอื่นอ่านเมื่อเปิดแท็บ)
 *   * บันทึกสำเร็จ → ข้อความ "บันทึกแล้ว · ลูกค้า เลขสัญญา · เวลา" (ขึ้นทันที ก่อนรีเฟรชรายชื่อ) · เริ่มกดบันทึกใหม่ = ปิดข้อความเก่า
 *     กันเข้าใจผิดว่ารายที่กำลังบันทึกสำเร็จแล้ว · โหมดชดเชย/หลังหมดสัญญาใช้ข้อความเดิม
 *     · M72: ต่อท้าย "· ปกติ N จุด · พบปลวก X" (สรุปจาก ServiceForm · นิยามที่ igIcNormal.ts) — โหมดปกติ + หลังหมดสัญญา ·
 *       ติดตามผล AG อย่างเดียวไม่มีส่วนท้าย · ชดเชยใช้ข้อความเดิม (ย้ายไปหน้า /todo ทันที)
 *   * เตือนก่อนออกจากรายที่ยังไม่บันทึก (ค่าเริ่มต้น = "กลับไปกรอกต่อ")
 *   * บันทึกสำเร็จ → ไปรายถัดไปที่ยังไม่กรอก (วนรอบรายชื่อ) · ไม่มีรายถัดไป = ข้อความ "กรอกครบทุกรายแล้ว"
 *   * ไม่มีข้อมูล = หน้าว่างที่บอกชัด (ไม่มีตัวเลขสมมติ)
 *   * ค้นทุกเขตทุกสถานะ (v0.13.3 · ค้นหาสัญญาจบแล้ว HQ#3): พิมพ์ในช่องค้นหา → ค้นที่ฐานข้อมูลด้วย (useRemoteSearch หน่วง 300 มิลลิวินาที)
 *     ผลนอกรายชื่อแสดงสถานะ + ปุ่มทางไปต่อ (searchHits.hitLinks) · กดปุ่ม = ไป URL ที่มี zone + branch + month + open ของรายนั้น
 *     (มีกล่องยืนยันก่อนถ้ายังไม่บันทึก) · ตัวการ์ดผลค้นหากดเปิดฟอร์มไม่ได้
 *   * `?open=` (initialOpenId): อยู่ในรายชื่อ = เปิดรายนั้น · **ไม่อยู่ = แจ้ง "ไม่พบสัญญาที่ต้องการ" และไม่เปิดรายอื่นแทน**
 *     (เดิมตกไปเปิดรายแรกที่ยังไม่กรอก = เสี่ยงกรอกผิดลูกค้า) · ไม่ส่ง open = เปิดรายแรกที่ยังไม่กรอกเหมือนเดิม
 *   * โหมดชดเชย (`makeup` · DECISIONS 2.96 · มาจาก /service?contract=&makeup=): มีรายเดียว (สัญญานั้น) · เปิดฟอร์มการเข้าใหม่เสมอ (ไม่โหลดการเข้าเดิม)
 *     มีแถบบอก "บันทึกบริการชดเชยของเดือน … (ลูกค้า …)" · ซ่อนรายชื่อ/ตัวกรอง · บันทึกด้วย RPC ชดเชย · สำเร็จแล้วกลับหน้า /todo
 *     ไม่ส่ง `makeup` = ทำงานเหมือนเดิมทุกอย่าง
 *   * โหมดบริการหลังหมดสัญญา (`postTerm` · M71 · มาจาก /service?post_term=<สัญญา> ที่ server ตรวจครบแล้ว): รายเดียว (สัญญานั้น ·
 *     ไม่ผ่านรายชื่อของเดือน เพราะวันที่เข้าอยู่หลังเดือนบริการสุดท้าย) · เดือนบริบท = เดือนปัจจุบัน · วันที่ตั้งต้น = วันนี้ ·
 *     เปิดการเข้าใหม่เสมอ (ไม่หยิบการเข้าเดิมของเดือน) · แถบบนบอกลูกค้า/จบสัญญา/สิทธิ์ที่เหลือ · บันทึกผ่าน save_post_term_visit
 *     (ServiceForm) · **บันทึกแล้วไม่ไปรายถัดไป** (รายถัดไป = ลูกค้าคนอื่น): อ่านยอดคงเหลือใหม่ → ยังเหลือ = เปิดฟอร์มการเข้าใหม่ของรายเดิม ·
 *     (โหลดรายละเอียดใหม่ก่อนเสมอ — สถานี/กล่อง AG เปลี่ยนตามที่เพิ่งบันทึก) · ใช้ครบ/ใช้ไม่ได้แล้ว หรือเป็นการแก้ครั้งเดิม =
 *     เปิดการเข้าที่เพิ่งบันทึกจากฐานข้อมูล (บันทึกซ้ำ = แก้ครั้งเดิม ไม่ใช้สิทธิ์เพิ่ม) + แถบแจ้ง
 *     การเข้าหลังหมดสัญญาที่บันทึกแล้วเลือกเปิดแก้ได้ (บันทึกผ่าน save_post_term_visit เหมือนกัน)
 *   * การ์ดผลค้นหา "จบสัญญาแล้ว": ป้าย/ปุ่มให้-ยกเลิกสิทธิ์บริการหลังหมดสัญญา (PostTermGrants · ตาม `role`) · สำเร็จ = ค้นคำเดิมใหม่
 *   * M72 หน้าต่างแก้ไขของหัวหน้างาน (role recorder · lib/service/recorderWindow.ts): ช่องเดือน = `monthOptions` จาก server
 *     (เดือนนี้ + 2 เดือนก่อน) · `clampedFrom` (ลิงก์ขอเดือนนอกหน้าต่าง → server ใช้เดือนปัจจุบัน) = แถบแจ้งเหตุผลบนหน้า ·
 *     ปุ่มผลค้นหาที่พาไปเดือนนอกหน้าต่างไม่สร้าง (searchHits `restrictToWindow`) · ฟอร์มได้ `recorderWindow` (ดูอย่างเดียว /
 *     ตรวจวันที่ — ServiceForm) · host ไม่ส่งค่าเหล่านี้ = เหมือนเดิมทุกอย่าง
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useUnsavedWork } from "@/components/shell/unsaved-work";
import { Alert, Toast } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";

import { ConfirmDialog } from "./ConfirmDialog";
import { ContractList, type ListView } from "./ContractList";
import {
  loadContractCounts,
  loadContractDetail,
  loadContractSaves,
  loadSaverNames,
  loadPostTermGrant,
  loadPostTermVisits,
  loadVisit,
  type ServiceMaster,
} from "./data";
import { formFromVisit, newVisitForm } from "./formState";
import { monthLabel, todayBangkok } from "@/lib/service/months";
import { assignableTeamIds, isTeamAssignableToVisit } from "@/lib/service/teamKind";
import { summaryText } from "./igIcNormal";
import { isSavedToast, savedToast, unnamedSaverIds } from "./savedEntries";
import { searchContracts } from "./search";
import { OPEN_MISSING_BODY, OPEN_MISSING_TITLE, hitLinks, resolveInitialOpen, type ZoneSearchHit } from "./searchHits";
import { ServiceForm, type SavedInfo } from "./ServiceForm";
import { grantBadgeText, isGrantUsable, type PostTermBalanceRow } from "./postTerm";
import type { ContractDetail, ContractListItem, FormState, LoadedVisit, VisitSummary } from "./types";
import type { UserRole } from "@/lib/db/types";
import { formatDmy } from "@/lib/dates/dmy";
import { clampNotice, isWindowRestricted } from "@/lib/service/recorderWindow";
import { useRemoteSearch } from "./useRemoteSearch";

interface OpenState {
  itemId: string;
  detail: ContractDetail;
  loadedVisit: LoadedVisit | null;
  form: FormState;
  chosenVisitId: string;
}

/** โหมดบันทึกบริการชดเชย (จาก query ของหน้า · ตรวจสิทธิ์/ความค้างที่ server แล้ว) */
export interface MakeupMode {
  /** 'YYYY-MM' เดือนที่ตกบริการ */
  missedMonth: string;
  /** 'YYYY-MM' เพดานชดเชยของหัวหน้างาน */
  deadlineMonth: string;
  pastDeadline: boolean;
}

/** โหมดบันทึกบริการหลังหมดสัญญา (server ตรวจครบแล้ว · loadPostTermTarget) */
export interface PostTermMode {
  /** สิทธิ์ที่จะใช้ (usable เก่าสุด) */
  grant: PostTermBalanceRow;
  /** 'YYYY-MM' เดือนบริการสุดท้าย */
  lastServiceMonth: string;
}

export function ServiceClient({
  master,
  zoneId,
  branchId,
  month,
  currentMonth,
  monthOptions,
  clampedFrom = null,
  initialItems,
  truncated,
  makeup,
  postTerm,
  role,
  initialOpenId = "",
  userId,
  userName,
}: {
  master: ServiceMaster;
  /** บทบาทผู้ใช้ — ซ่อน/แสดงปุ่มให้-ยกเลิกสิทธิ์บริการหลังหมดสัญญา */
  role: UserRole;
  postTerm?: PostTermMode;
  zoneId: string;
  branchId: string;
  month: string;
  currentMonth: string;
  /** ตัวเลือกช่องเดือน (M72: หัวหน้างาน = เดือนนี้ + 2 เดือนก่อน) · ไม่ส่ง = ชุดเดิม */
  monthOptions?: readonly string[];
  /** M72: ลิงก์ขอเดือนนี้มาแต่อยู่นอกหน้าต่างของหัวหน้างาน → แสดงเดือนปัจจุบันแทน + แจ้ง */
  clampedFrom?: string | null;
  initialItems: ContractListItem[];
  truncated: boolean;
  makeup?: MakeupMode;
  /** id สัญญาที่ให้เปิดทันที (`?open=`) */
  initialOpenId?: string;
  /** ผู้ใช้ปัจจุบัน — ส่งมาเฉพาะโหมดปกติ (แท็บ "กรอกแล้ว") */
  userId?: string;
  userName?: string | null;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  /** M72: หน้าต่างแก้ไขของหัวหน้างาน (เดือนปัจจุบัน) · null = ไม่จำกัด */
  const recorderWindow = isWindowRestricted(role) ? currentMonth : null;
  const clamp = clampedFrom ? clampNotice(clampedFrom, currentMonth) : null;

  const [items, setItems] = useState<ContractListItem[]>(initialItems);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<ListView>(() =>
    initialItems.some((c) => c.contractId === initialOpenId && c.routineCountInMonth > 0) ? "done" : "todo",
  );
  /** ผลค้นทุกเขตของคำค้นปัจจุบัน (null = กำลังค้น/ไม่ได้ค้น) · โหมดชดเชยไม่ค้น */
  const single = Boolean(makeup || postTerm);
  /** เพิ่มทีละ 1 = ค้นคำเดิมใหม่ (หลังให้/ยกเลิกสิทธิ์) */
  const [searchVersion, setSearchVersion] = useState(0);
  const remoteResult = useRemoteSearch(supabase, query, month, !single, searchVersion);
  /** โหมดหลังหมดสัญญา: สิทธิ์ล่าสุด (อ่านใหม่หลังบันทึก) + การเข้าหลังหมดสัญญาที่บันทึกแล้ว */
  const [grant, setGrant] = useState<PostTermBalanceRow | null>(postTerm?.grant ?? null);
  const [ptVisits, setPtVisits] = useState<VisitSummary[]>([]);
  const grantExpiry = grant?.valid_until ?? null;
  /** ลิงก์ ?open= ระบุรายที่ไม่อยู่ในรายชื่อนี้ */
  const [openMissing, setOpenMissing] = useState(false);
  const [open, setOpen] = useState<OpenState | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  // M34: บอกแถบแจ้งเวอร์ชันใหม่ว่ามีข้อมูลที่ยังไม่บันทึก (ไม่กระทบ logic บันทึก)
  useUnsavedWork(dirty);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [toast, setToast] = useState("");
  const [allDone, setAllDone] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);
  const [saverNames, setSaverNames] = useState<Record<string, string>>(() =>
    userId && userName ? { [userId]: userName } : {},
  );
  /** id ที่ถามชื่อไปแล้ว (ไม่ถามซ้ำ · อ่านพลาดค่อยถามใหม่) */
  const askedNames = useRef(new Set<string>());
  const req = useRef(0);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    if (view !== "done" || !userId) return;
    const ids = unnamedSaverIds(items, saverNames).filter((id) => !askedNames.current.has(id));
    if (ids.length === 0) return;
    for (const id of ids) askedNames.current.add(id);
    void loadSaverNames(supabase, role, ids).then((found) => {
      if (found) setSaverNames((n) => ({ ...n, ...found }));
      else for (const id of ids) askedNames.current.delete(id);
    });
  }, [view, userId, items, saverNames, supabase, role]);

  const openVisit = useCallback(
    async (item: ContractListItem, detail: ContractDetail, choice: string, myReq: number): Promise<boolean> => {
      if (choice === "new") {
        if (myReq !== req.current) return false;
        // ทีมครั้งก่อนที่ปิด/ไม่ใช่บริการ-ติดตั้ง เติมให้การเข้าใหม่ไม่ได้ (TM004) — กรองออกก่อนเป็นค่าตั้งต้น
        const fresh = {
          ...detail,
          lastTeamIds: assignableTeamIds(detail.lastTeamIds, master.teams, isTeamAssignableToVisit),
        };
        setOpen({
          itemId: item.contractId,
          detail: fresh,
          loadedVisit: null,
          form: newVisitForm(fresh, month, todayBangkok()),
          chosenVisitId: "new",
        });
        return true;
      }
      const { visit, error } = await loadVisit(supabase, choice);
      if (myReq !== req.current) return false;
      if (!visit) {
        setLoadError(error ?? "โหลดการเข้าบริการไม่ได้");
        // ปิดฟอร์มเดิม — ไม่ให้ฟอร์มของรายก่อนค้างอยู่ใต้ข้อความผิดพลาด (เสี่ยงกรอกผิดลูกค้า)
        setOpen(null);
        setDirty(false);
        return false;
      }
      setOpen({
        itemId: item.contractId,
        detail,
        loadedVisit: visit,
        form: formFromVisit(detail, visit),
        chosenVisitId: visit.id,
      });
      return true;
    },
    [supabase, month, master.teams],
  );

  const select = useCallback(
    async (id: string | null) => {
      const myReq = ++req.current;
      setLoadError(null);
      setAllDone(false);
      if (id === null) {
        setOpen(null);
        setDirty(false);
        return;
      }
      const item = itemsRef.current.find((c) => c.contractId === id);
      if (!item) return;
      setLoading(true);
      const { detail, error } = await loadContractDetail(supabase, item, month);
      if (myReq !== req.current) return;
      if (!detail) {
        setLoadError(error ?? "โหลดข้อมูลสัญญาไม่ได้");
        setOpen(null);
        setLoading(false);
        return;
      }
      if (postTerm) {
        const pv = await loadPostTermVisits(supabase, item.contractId);
        if (myReq !== req.current) return;
        if (pv.error) setLoadError(`โหลดการเข้าหลังหมดสัญญาที่บันทึกแล้วไม่ได้: ${pv.error}`);
        setPtVisits(pv.visits);
      }
      // โหมดชดเชย/หลังหมดสัญญา: เปิดการเข้าใหม่เสมอ (ไม่แก้การเข้าเดิมของเดือนนี้) · โหมดปกติ: ข้ามการเข้าชดเชย (ไม่ใช่รอบประจำเดือนของเดือนนี้) — มีแต่การเข้าชดเชย = เปิดการเข้าใหม่
      const preferred = single ? undefined : (detail.visitsInMonth.find((v) => v.visitType === "routine" && !v.makeupForMonth) ?? detail.visitsInMonth.find((v) => !v.makeupForMonth));
      const ok = await openVisit(item, detail, preferred ? preferred.id : "new", myReq);
      if (myReq === req.current) {
        setLoading(false);
        if (ok) setDirty(false);
      }
    },
    [supabase, month, openVisit, single, postTerm],
  );

  // เปิดรายที่ระบุมา (?open=) · ไม่อยู่ในรายชื่อ = แจ้ง ไม่เปิดรายอื่นแทน · ไม่ระบุ = รายแรกที่ยังไม่กรอก
  useEffect(() => {
    const initial = resolveInitialOpen(
      initialItems,
      initialOpenId,
      (list) => list.find((c) => c.routineCountInMonth === 0) ?? list[0],
    );
    setOpenMissing(initial.missing);
    if (initial.id) void select(initial.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const guard = (go: () => void) => {
    if (dirty) setPending(() => go);
    else go();
  };

  const visibleOrder = useMemo(() => {
    const s = searchContracts(items, query);
    // ค้นแล้วไม่มีในรายชื่อนี้ (พบแค่เขตอื่น) = ใช้รายชื่อเต็ม ไม่ให้ขึ้น "จาก 0"
    return s.searching && s.items.length > 0 ? s.items : items;
  }, [items, query]);

  const nextUndone = (fromId: string, list: readonly ContractListItem[]): ContractListItem | null => {
    const i = list.findIndex((c) => c.contractId === fromId);
    for (let step = 1; step < list.length; step += 1) {
      const c = list[(i + step) % list.length];
      if (c && c.routineCountInMonth === 0) return c;
    }
    return null;
  };

  /** อ่านตัวเลขสดของรายเดียวจากฐานข้อมูลแล้วอัปเดตรายชื่อ (AG n · กรอกแล้ว · ตั้งสถานีแล้ว) */
  const refreshItem = async (contractId: string, initializedHint = false) => {
    const [fresh, saves] = await Promise.all([
      loadContractCounts(supabase, contractId, month),
      loadContractSaves(supabase, contractId, month),
    ]);
    const updated = itemsRef.current.map((c) => {
      if (c.contractId !== contractId) return c;
      const counted = fresh
        ? {
            ...c,
            agCount: fresh.agCount,
            routineCountInMonth: fresh.routineCount,
            stationsInitialized: fresh.stationsInitialized,
          }
        : { ...c, stationsInitialized: c.stationsInitialized || initializedHint };
      return saves ? { ...counted, saves } : counted;
    });
    setItems(updated);
    itemsRef.current = updated;
    return updated;
  };

  const handleSaved = async (info: SavedInfo) => {
    if (!open) return;
    const current = open.itemId;
    // กันชนตอนรอรีเฟรช: ถ้าผู้ใช้ไปเลือกรายอื่นระหว่างรอ ให้ยกเลิกการเปลี่ยนหน้าของครั้งนี้
    const myReq = ++req.current;
    if (!info.stay) setDirty(false);
    if (!info.stay && !postTerm && !makeup) {
      const item = itemsRef.current.find((c) => c.contractId === current);
      setToast(savedToast(item?.customerName ?? "", item?.contractNo ?? "", new Date(), info.summary));
    }
    const updated = await refreshItem(current, info.initialized);
    if (myReq !== req.current) return;

    if (info.stay) {
      // บันทึกหลักสำเร็จแต่ยังมีขั้นค้าง — อยู่หน้าเดิม ฟอร์มเป็นโหมดแก้การเข้านี้ (visit_id เดิม)
      // ใช้ state ล่าสุด (ไม่ใช่สำเนาตอนเริ่มบันทึก) เพื่อไม่ทับรายการสถานีที่เพิ่งตั้ง
      setOpen((o) => (o ? { ...o, form: { ...o.form, isExisting: o.form.isExisting || info.created } } : o));
      return;
    }
    const name = updated.find((c) => c.contractId === current)?.customerName ?? "";
    if (postTerm) {
      // อยู่รายเดิมเสมอ (ห้ามไปรายถัดไป = ลูกค้าคนอื่น) · อ่านยอดคงเหลือ + รายการการเข้าใหม่จากฐานข้อมูล
      const item = updated.find((c) => c.contractId === current);
      const [g, pv] = await Promise.all([loadPostTermGrant(supabase, current), loadPostTermVisits(supabase, current)]);
      if (myReq !== req.current) return;
      if (!pv.error) setPtVisits(pv.visits);
      const nextGrant = g.error ? null : g.grant;
      setGrant(nextGrant);
      const left = isGrantUsable(nextGrant) ? nextGrant.remaining : (info.postTermRemaining ?? 0);
      setToast(`บันทึกบริการหลังหมดสัญญาของ “${name}” แล้ว · สิทธิ์เหลือ ${left} ครั้ง${info.summary ? summaryText(info.summary) : ""}`);
      setDirty(false);
      if (!item) return;
      if (isGrantUsable(nextGrant) && info.created) {
        // ยังเหลือสิทธิ์ → โหลดรายละเอียดใหม่ (สถานี/กล่อง AG เปลี่ยนตามที่เพิ่งบันทึก) แล้วเปิดฟอร์มการเข้าใหม่ของรายเดิม
        void select(current);
        return;
      }
      // ใช้ครบแล้ว / แก้การเข้าเดิม → เปิดการเข้าที่เพิ่งบันทึกจากฐานข้อมูล (บันทึกซ้ำ = แก้ครั้งเดิม ไม่ใช้สิทธิ์เพิ่ม)
      const savedVisitId = open.form.visitId;
      const myReq2 = ++req.current;
      setLoading(true);
      const fresh = await loadContractDetail(supabase, item, month);
      if (myReq2 !== req.current) return;
      if (!fresh.detail) {
        setLoadError(fresh.error ?? "โหลดข้อมูลสัญญาไม่ได้");
        setOpen(null);
        setLoading(false);
        return;
      }
      const ok = await openVisit(item, fresh.detail, savedVisitId, myReq2);
      if (myReq2 === req.current) {
        setLoading(false);
        if (ok) setDirty(false);
      }
      return;
    }
    if (makeup) {
      // บันทึกชดเชยสำเร็จ → กลับหน้า "สถานะทะเบียนบริการ" (เดือนที่ตกหายจากรายการค้างแล้ว)
      setToast(`บันทึกบริการชดเชยของเดือน ${monthLabel(makeup.missedMonth)} แล้ว`);
      setDirty(false);
      router.push("/todo");
      return;
    }
    const next = nextUndone(current, updated);
    setDirty(false);
    if (next) void select(next.contractId);
    else {
      void select(null);
      setAllDone(true);
    }
  };

  const handleDeleted = async () => {
    if (!open) return;
    const current = open.itemId;
    const myReq = ++req.current;
    setDirty(false);
    await refreshItem(current);
    if (myReq !== req.current) return;
    setToast("ลบการเข้าบริการแล้ว");
    void select(current);
  };

  const navigate = (next: { zoneId?: string; branchId?: string; month?: string }) => {
    const z = next.zoneId ?? zoneId;
    const b = next.branchId ?? branchId;
    const m = next.month ?? month;
    const params = new URLSearchParams({ zone: z, month: m });
    if (b) params.set("branch", b);
    guard(() => router.replace(`/service?${params.toString()}`));
  };

  const zoneOfBranch = (id: string) => master.branches.find((b) => b.id === id)?.zoneId;
  const remote = {
    result: remoteResult,
    linksFor: (hit: ZoneSearchHit) =>
      hitLinks(hit, { month, currentMonth, zoneOfBranch, restrictToWindow: recorderWindow !== null }, monthLabel),
    onGo: (href: string) => guard(() => router.push(href)),
    postTerm: {
      role,
      supabase,
      today: todayBangkok(),
      onChanged: (message: string) => {
        setToast(message);
        setSearchVersion((v) => v + 1);
      },
    },
  };

  const openItem = open ? items.find((c) => c.contractId === open.itemId) : undefined;
  const position = openItem
    ? { index: Math.max(1, visibleOrder.findIndex((c) => c.contractId === openItem.contractId) + 1), total: visibleOrder.length }
    : { index: 0, total: items.length };

  const goPrev = () => {
    if (!openItem) return;
    const i = visibleOrder.findIndex((c) => c.contractId === openItem.contractId);
    const prev = visibleOrder[i - 1];
    if (!prev) {
      setToast("เป็นรายแรกแล้ว");
      return;
    }
    guard(() => void select(prev.contractId));
  };
  const goSkip = () => {
    if (!openItem) return;
    const next = nextUndone(openItem.contractId, items);
    if (!next) {
      setToast("ไม่มีรายอื่นที่ยังไม่กรอก");
      return;
    }
    guard(() => void select(next.contractId));
  };

  const done = items.filter((c) => c.routineCountInMonth > 0).length;

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-3">
      <header>
        <h1 className="m-0 text-[20px] font-semibold">ลงข้อมูลทำบริการประจำเดือน</h1>
        {single ? null : (
          <p className="m-0 mt-1 text-[13px] text-fg-muted">
            เลือกลูกค้าทางซ้าย แล้วกรอกทีละราย — ตั้งต้นว่าทุกจุดปกติ กรอกเฉพาะที่พบปลวก เปลี่ยนไม้ งานซ่อม/ฝังเพิ่ม ·
            งานกล่องเหยื่อ AG กรอกในฟอร์มเดียวกัน · เดือน {monthLabel(month)}
          </p>
        )}
      </header>

      {clamp ? (
        <div data-testid="month-clamped">
          <Alert variant="warn" title={clamp.title}>
            {clamp.body}
          </Alert>
        </div>
      ) : null}

      {makeup ? (
        <div role="status" data-testid="makeup-banner" className="rounded-xl border-2 border-accent bg-accent-soft px-4 py-3 text-[13.5px]">
          <b className="block text-[15px] text-accent-strong">
            บันทึกบริการชดเชยของเดือน {monthLabel(makeup.missedMonth)} (ลูกค้า {items[0]?.customerName ?? "-"})
          </b>
          <span className="text-fg-muted">
            ลงวันที่ที่ไปทำบริการจริง (ต้องอยู่หลังเดือนที่ตก และไม่ใช่วันล่วงหน้า) · ชดเชยได้ถึง {monthLabel(makeup.deadlineMonth)}
            {makeup.pastDeadline ? " · เลยเพดานแล้ว — Host บันทึกเป็นกรณีพิเศษ" : ""}
          </span>
          <div className="mt-2">
            <button
              type="button"
              onClick={() => guard(() => router.push("/todo"))}
              className="min-h-11 cursor-pointer rounded-md border border-border-strong bg-surface px-3 text-[13px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
            >
              ยกเลิก กลับไปสถานะทะเบียนบริการ
            </button>
          </div>
        </div>
      ) : null}

      {postTerm ? (
        <div role="status" data-testid="post-term-banner" className="rounded-xl border-2 border-accent bg-accent-soft px-4 py-3 text-[13.5px]">
          <b className="block text-[15px] text-accent-strong" data-clarity-mask="True">
            บันทึกบริการหลังหมดสัญญา (ลูกค้า {items[0]?.customerName ?? "-"} · สัญญา {items[0]?.contractNo ?? "-"})
          </b>
          <span className="text-fg-muted">
            เดือนบริการสุดท้าย {monthLabel(postTerm.lastServiceMonth)} · ลงวันที่ที่ไปทำบริการจริง (หลังเดือนบริการสุดท้าย และไม่ใช่วันล่วงหน้า) ·
            เป็นบริการประจำเท่านั้น · ไม่นับ Dashboard / F / ตกบริการ ·{" "}
            {isGrantUsable(grant) ? (
              <b className="text-fg">สิทธิ์{grantBadgeText(grant)}</b>
            ) : (
              <b className="text-danger">ใช้สิทธิ์ครบแล้ว / สิทธิ์ใช้ไม่ได้ — แก้การเข้าที่บันทึกแล้วได้ แต่บันทึกครั้งใหม่ไม่ได้</b>
            )}
            {grantExpiry && !isGrantUsable(grant) ? ` (วันหมดสิทธิ์ ${formatDmy(grantExpiry)})` : ""}
          </span>
          <div className="mt-2">
            <button
              type="button"
              onClick={() => guard(() => router.push("/service"))}
              className="min-h-11 cursor-pointer rounded-md border border-border-strong bg-surface px-3 text-[13px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
            >
              กลับไปหน้าลงข้อมูลทำบริการ
            </button>
          </div>
        </div>
      ) : null}

      <div data-clarity-mask="True" className={single ? "grid grid-cols-1 gap-4" : "grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]"}>
        {single ? null : (
        <ContractList
          zones={master.zones}
          branches={master.branches}
          zoneId={zoneId}
          branchId={branchId}
          month={month}
          currentMonth={currentMonth}
          monthOptions={monthOptions}
          items={items}
          truncated={truncated}
          selectedId={open?.itemId ?? null}
          query={query}
          view={view}
          allZonesOption
          remote={remote}
          saved={userId ? { userId, names: saverNames, mineOnly, onMineOnly: setMineOnly } : undefined}
          onFilter={navigate}
          onQuery={setQuery}
          onView={setView}
          onSelect={(id) => guard(() => {
            setOpenMissing(false);
            void select(id);
          })}
        />
        )}

        <div className="min-w-0">
          {openMissing && !open && !loading ? (
            <div className="mb-3">
              <Alert variant="warn" title={OPEN_MISSING_TITLE}>
                {OPEN_MISSING_BODY}
              </Alert>
            </div>
          ) : null}
          {loadError ? (
            <Alert variant="danger" title="เปิดรายนี้ไม่ได้">
              {loadError} — ลองเลือกรายนี้อีกครั้ง หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ
            </Alert>
          ) : null}

          {loading ? (
            <div role="status" className="rounded-xl border border-border bg-surface px-5 py-14 text-center text-[13px] text-fg-muted">
              กำลังโหลดข้อมูลสัญญา…
            </div>
          ) : open && openItem ? (
            <ServiceForm
              key={`${open.itemId}:${open.chosenVisitId}:${open.form.visitId}`}
              supabase={supabase}
              item={openItem}
              detail={open.detail}
              loadedVisit={open.loadedVisit}
              form={open.form}
              teams={master.teams}
              month={month}
              linkFrom={single ? undefined : { zoneId, month }}
              position={position}
              visitChoices={postTerm ? ptVisits : makeup ? [] : open.detail.visitsInMonth}
              allowNewVisit={!postTerm || isGrantUsable(grant)}
              chosenVisitId={open.chosenVisitId}
              onChange={(patch) => {
                setDirty(true);
                setOpen((o) => (o ? { ...o, form: { ...o.form, ...patch } } : o));
              }}
              onChooseVisit={(id) =>
                guard(() => {
                  const myReq = ++req.current;
                  setLoading(true);
                  void openVisit(openItem, open.detail, id, myReq).then((ok) => {
                    if (myReq === req.current) {
                      setLoading(false);
                      if (ok) setDirty(false);
                    }
                  });
                })
              }
              onDetail={(detail) => setOpen((o) => (o ? { ...o, detail } : o))}
              onSaveStart={() => setToast("")}
              onSaved={(info) => void handleSaved(info)}
              onDeleted={() => void handleDeleted()}
              onPrev={goPrev}
              onSkip={goSkip}
              makeupMonth={makeup?.missedMonth ?? null}
              postTermGrantId={postTerm ? (grant?.grant_id ?? postTerm.grant.grant_id) : null}
              recorderWindow={recorderWindow}
            />
          ) : (
            <div className="rounded-xl border border-border bg-surface px-5 py-14 text-center">
              {allDone || (items.length > 0 && done === items.length) ? (
                <>
                  <b className="mb-1.5 block text-[16px] text-ok">✓ กรอกครบทุกรายแล้ว</b>
                  <span className="text-[13px] text-fg-muted">
                    กรอกแล้ว {done} / {items.length} ราย ตามตัวกรองนี้ · กดสลับ “กรอกแล้ว” ทางซ้ายเพื่อแก้ไขรายที่กรอกไปแล้ว
                  </span>
                </>
              ) : items.length === 0 ? (
                <span className="text-[13px] text-fg-muted">
                  ไม่มีสัญญาที่อยู่ในช่วงบริการของเดือน {monthLabel(month)} ตามตัวกรองนี้ — ลองเปลี่ยนสาขา/เดือน
                </span>
              ) : (
                <span className="text-[13px] text-fg-muted">เลือกลูกค้าทางซ้ายเพื่อเริ่มกรอก</span>
              )}
            </div>
          )}
        </div>
      </div>

      {pending ? (
        <ConfirmDialog
          title="ออกจากรายนี้โดยไม่บันทึก?"
          message="รายนี้มีข้อมูลที่กรอกไว้แต่ยังไม่ได้บันทึก ถ้าออกตอนนี้ข้อมูลที่กรอกไว้จะหายไป"
          confirmLabel="ออกโดยไม่บันทึก"
          cancelLabel="กลับไปกรอกต่อ"
          onConfirm={() => {
            const go = pending;
            setPending(null);
            setDirty(false);
            go();
          }}
          onCancel={() => setPending(null)}
        />
      ) : null}

      <Toast
        raised
        message={toast}
        onClose={() => setToast("")}
        icon={isSavedToast(toast) ? <span aria-hidden="true">✓</span> : undefined}
        durationMs={isSavedToast(toast) ? 8000 : undefined}
      />
    </div>
  );
}
