"use client";

/**
 * NewContractsClient — หน้า "เปิดงานเข้าทะเบียนบริการ" (ตารางกรอกแบบ Excel + ตัวกรอง + แนบไฟล์)
 * ตาม mockup FINAL `docs/mockup/admin-add-customer.html`
 *
 * Logic summary:
 *   * แถวมี 3 แบบ: "บันทึกแล้ว" (มาจากฐานข้อมูล ตามเดือนที่เลือก · อ่านอย่างเดียว + แนบไฟล์/แก้/ลบ/ดูประวัติ)
 *     · "กำลังแก้" (กดปุ่ม แก้ ที่แถวบันทึกแล้ว → แถวเดิมกลายเป็นช่องกรอก ดู `editRow.ts`) · และ "ร่าง"
 *     (แถวที่กำลังกรอก ยังไม่บันทึก) — ร่างแสดงเสมอ ไม่ถูกตัวกรองซ่อน กันงานที่พิมพ์ค้างหาย
 *   * แก้แถว (รอบ 1.3): บันทึก = RPC `save_job_opening` โหมดแก้ (ส่ง `p_contract_id`) ทีละแถว · ล็อกสาขา/ชื่อลูกค้า/
 *     ประเภทลูกค้า · สัญญา closed/cancelled ปิดปุ่มแก้ยกเว้น host · แก้แล้ว trigger ลง audit_log เอง → refresh() ให้ตัวนับ
 *     "ประวัติ (n)" อัปเดต · ยกเลิก = ทิ้งแถวที่แก้ ค่ากลับเป็นของเดิมในฐานข้อมูล
 *   * ช่องคำนวณ (เขต/Tier/วันสิ้นสุด) เรียก `rowCalc.ts` → `lib/rules` · เกณฑ์ Tier มาจาก `tier_rules` ที่ server ส่งมา
 *   * ตัวกรอง เดือน = เปลี่ยน `?month=` (server โหลดใหม่) · เขต/สาขา/สถานะ/ค้นหา = กรองฝั่ง client
 *     เฉพาะแถวที่บันทึกแล้วของเดือนที่เลือก
 *   * 2 แท็บ (ตารางเปิดงาน | ปฏิทิน) จำใน URL `?tab=calendar` (ดู `tabRoute.ts`) · แท็บที่ไม่ได้เลือกแค่ซ่อน
 *     ระหว่างบทสอนใช้งานบังคับแสดงแท็บตาราง · refresh/เปลี่ยนเดือนที่ค้างตอนสลับแท็บถูกสั่งซ้ำ
 *   * บันทึก = ทีละแถวด้วย RPC `save_job_opening` (1 แถว = 1 transaction · RLS ตัดสินสิทธิ์) แถวที่ผ่านถูกเอาออกจากร่าง
 *     แถวที่ไม่ผ่านค้างไว้พร้อมข้อความผิดพลาด · ชื่อลูกค้าซ้ำในสาขา (AG001) → กล่อง "ใช้รายเดิม / คนละราย"
 *     แล้วส่งซ้ำตามที่เลือก (ดู `save.ts`, `DuplicateCustomerDialog.tsx`)
 *   * ลบ = RPC `delete_job_opening` · ไฟล์ใน Storage DB ลงคิวให้ cron ลบ (ไม่ลบจากหน้านี้)
 *   * ช่องที่ schema ยังไม่มี 6 ช่อง ซ่อนด้วย `SHOW_PENDING_SCHEMA_COLUMNS` (config.ts)
 */
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { useUnsavedWork } from "@/components/shell/unsaved-work";
import { useTutorial } from "@/components/tutorial";

import { Alert, Toast } from "@/components/ui";
import type { UserRole } from "@/lib/db/types";
import { createClient } from "@/lib/supabase/client";

import {
  canMoveFromBranch,
  isOwnerOrOm,
  jobOpeningBranches,
  moveTargetBranches,
  movedButSaveFailedText,
  resolveMoveIntent,
  MOVE_FORCE_WARNING,
  type MoveFailure,
  type MoveProfile,
} from "./branchGuard";
import { resolveBranch, type BranchOption } from "./branchMatch";
import { moveCustomerBranch } from "./moveBranch";
import { MoveBranchDialog } from "./MoveBranchDialog";
import { applyPickedCustomer, describeMissingAfterSave } from "./contactRules";
import { fetchExistingContact } from "./existingContact";
import { checkContractNos } from "./contractNo";
import {
  applyDraftPatch,
  canSave,
  checkDraft,
  createDraft,
  missingLabel,
} from "./draftRow";
import { buildDeleteConfirmText, contractDeleteBlockReason } from "./deleteRules";
import { loadContractById } from "./data";
import { mergeReloadedRows, reloadSavedRow } from "./rowRefresh";
import {
  contractFileBlockReason,
  draftFromSaved,
  isEditUnchanged,
  isEditUnchangedExceptBranch,
  monthOfDate,
} from "./editRow";
import { applyFilters, type FilterableRow, type StatusFilter } from "./filters";
import { CalendarSection } from "./CalendarSection";
import { sortByOpenOrder } from "./openOrder";
import type { CalendarJob } from "./calendar";
import { DuplicateCustomerDialog } from "./DuplicateCustomerDialog";
import type { DuplicateChoice, DuplicateCustomerMatch } from "./duplicateCustomer";
import { FileDialog } from "./FileDialog";
import { uploadAfterSave } from "./uploadAfterSave";
import { HistoryDialog } from "./HistoryDialog";
import { monthLabel } from "@/lib/service/months";
import { describeTeamsByKind, isTeamAssignableToContract } from "@/lib/service/teamKind";
import { RenewalDialog } from "./RenewalDialog";
import { UnlinkedReviewDialog } from "./UnlinkedReviewDialog";
import { useLeaveGuard } from "./leaveGuard";
import { countUnsavedCustomers } from "./unsavedWork";
import { buildRenameDuplicateText, canRenameCustomer, isRenamed, renameCustomerForRenewal } from "./rename";
import { deleteContract, findLinkedRenewals, saveDraft, type SaveResult } from "./save";
import { describeTypeMismatch } from "./saveRules";
import { countPendingFiles } from "./pendingFiles";
import { endDateWarning, tierFor } from "./rowCalc";
import { FilterBar } from "./FilterBar";
import { PageTabs, TabPanel } from "./PageTabs";
import { LOCATION_PARAM, type LocationFilter } from "./calendarFilters";
import { newJobsHref, parseTab, redoAfterTabSwitch, type NewJobsTab, shouldSwitchTab } from "./tabRoute";
import { SaveBar } from "./SaveBar";
import { SummaryChips } from "./SummaryChips";
import { useSellers } from "./hooks/useSellers";
import { DraftTableRow } from "./table/DraftTableRow";
import { SavedRow } from "./table/SavedRow";
import {
  buildQuickAppointmentDraft,
  type QuickAppointmentInput,
  type QuickAppointmentResult,
} from "./quickAppointment";
import { TableHeader } from "./table/TableHeader";
import { TABLE_BOX } from "./table/columns";
import type { EditState, FileTarget, RenewalTarget } from "./table/tableTypes";
import type {
  DraftRow,
  MasterData,
  RenewalLink,
  SavedContract,
} from "./types";

type MovedInfo = { target: BranchOption; text: string; forced: boolean };

type Props = {
  role: UserRole;
  /** M70: ตำแหน่งของบัญชี (owner/om = ย้ายสาขาลูกค้าได้ทุกสาขา) — DB ตรวจสิทธิ์จริง ที่นี่แค่ซ่อน/แสดงช่อง */
  positionCode?: string | null;
  /** M70: division_scope ของบัญชี (admin ย้ายได้เฉพาะสาขาเดิม+ใหม่ที่อยู่ในขอบเขต) */
  divisionScope?: readonly string[];
  month: string;
  monthChoices: string[];
  master: MasterData;
  saved: SavedContract[];
  truncated: boolean;
};


/** เวลา a ใหม่กว่า b ไหม (สตริงจาก DB — อ่านไม่ออก = ถือว่าเก่ากว่า) */


export function NewContractsClient({
  role,
  positionCode = null,
  divisionScope = [],
  month,
  monthChoices,
  master,
  saved: savedFromServer,
  truncated,
}: Props) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  /** host/admin แก้ชื่อลูกค้าของ Renew ที่ผูกสัญญาเก่าได้ (rename.ts · DB บังคับสิทธิ์อีกชั้น) */
  const canRename = canRenameCustomer(role);
  /** M70: โปรไฟล์สำหรับตัดสินสิทธิ์ย้ายสาขาลูกค้า (ฝั่งหน้าจอ · DB ตัดสินจริง) */
  const moveProfile = useMemo<MoveProfile>(
    () => ({ role, positionCode, divisionScope }),
    [role, positionCode, divisionScope],
  );
  /** M70: สาขาที่เปิดงานใหม่ได้ (ส่วนกลาง + HUB) */
  const openBranches = useMemo(() => jobOpeningBranches(master.branches), [master.branches]);
  const moveTargets = useMemo(() => moveTargetBranches(moveProfile, master.branches), [moveProfile, master.branches]);

  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [filters, setFilters] = useState({
    zoneId: "",
    branchId: "",
    status: "" as StatusFilter,
    search: "",
  });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const [banner, setBanner] = useState<{ variant: "ok" | "warn" | "danger"; text: string } | null>(
    null,
  );
  const [fileTarget, setFileTarget] = useState<FileTarget>(null);
  const [historyFor, setHistoryFor] = useState<SavedContract | null>(null);
  /** แถว (ร่าง หรือแถวที่กำลังแก้) ที่กำลังเลือกลูกค้าเดิม (Renew) */
  const [renewalFor, setRenewalFor] = useState<RenewalTarget | null>(null);
  /** M28b: กล่องตรวจ Renew ที่ยังไม่ผูกสัญญาเก่าของแถวที่บันทึกแล้ว (host/admin) */
  const [reviewFor, setReviewFor] = useState<SavedContract | null>(null);
  /** แถวที่บันทึกแล้วซึ่งกำลังแก้ — key = contractId */
  const [edits, setEdits] = useState<Record<string, EditState>>({});
  /** M70: กล่องยืนยันย้ายสาขาลูกค้า (เปิดตอนกดบันทึกแถวที่แก้ช่องสาขา) */
  /** กล่องย้ายสาขายังเปิดอยู่ไหม (ผู้ใช้อาจกด Esc ระหว่างรอ RPC) */
  const moveOpenRef = useRef(false);
  const [movePrompt, setMovePrompt] = useState<{
    contractId: string;
    target: BranchOption;
    busy: boolean;
    failure: MoveFailure | null;
  } | null>(null);
  /** contractId ของแถวที่กำลังส่งบันทึก (กันกดซ้ำ) */
  const [savingEditId, setSavingEditId] = useState<string | null>(null);
  /** แถวที่โหลดใหม่จากฐานข้อมูล (หลังบันทึก/หลังเจอ AG008) ใช้แทนแถวจาก server จนกว่า router.refresh จะมาทับ (ดู rowRefresh.ts) */
  const [reloaded, setReloaded] = useState<Record<string, SavedContract>>({});
  const [reloadingId, setReloadingId] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  // M34: บอกแถบแจ้งเวอร์ชันใหม่ว่ามีข้อมูลที่ยังไม่บันทึก (ไม่กระทบ logic บันทึก)
  const unsavedCount = countUnsavedCustomers(drafts, edits);
  useUnsavedWork(unsavedCount > 0);
  // เตือนก่อนปิดหน้า/คลิกลิงก์ในแอป/เปลี่ยนเดือน เมื่อมีแถวค้าง (ถอดเองเมื่อบันทึกจนไม่เหลือแถวค้าง)
  const confirmLeave = useLeaveGuard(unsavedCount);

  // ---------- แท็บ + การโหลดจาก server ----------
  const searchParams = useSearchParams();
  const { snapshot: tutorial } = useTutorial();
  // บทสอนชี้จุดในแท็บตาราง (จุดในแท็บที่ซ่อนจะถูกข้าม) → บังคับแสดงตารางระหว่างสอน ไม่แก้ URL: จบแล้วกลับแท็บเดิม
  const tab: NewJobsTab = tutorial.running ? "table" : parseTab(searchParams.get("tab"));
  // refresh/เปลี่ยนเดือนทั้งหมดผ่าน transition เดียว เพื่อรู้ว่ายังมีงานค้างตอนสลับแท็บ
  const [routePending, startRoute] = useTransition();
  const pendingMonth = useRef<string | null>(null);
  useEffect(() => {
    pendingMonth.current = null;
  }, [month]);
  const refresh = useCallback(() => startRoute(() => router.refresh()), [router]);
  const pushMonth = (next: string) =>
    startRoute(() => router.push(newJobsHref(window.location.search, { month: next })));

  function changeMonth(next: string) {
    if (!confirmLeave()) return;
    pendingMonth.current = next;
    pushMonth(next);
  }

  function changeTab(next: NewJobsTab) {
    if (!shouldSwitchTab(next, window.location.search, tutorial.running)) return;
    // replaceState: Next อัปเดต useSearchParams ให้เอง ไม่โหลดจาก server และ component ไม่ถูกสร้างใหม่
    window.history.replaceState(null, "", newJobsHref(window.location.search, { tab: next }));
    // แต่ Next ทิ้งงาน router ที่ยังค้างอยู่ → สั่งซ้ำ (ไม่งั้นแถวที่เพิ่งบันทึกไม่ขึ้น / เดือนไม่เปลี่ยน)
    const redo = redoAfterTabSwitch(routePending, pendingMonth.current, month);
    if (redo.kind === "month") pushMonth(redo.month);
    else if (redo.kind === "refresh") refresh();
  }

  /** ตัวกรองเขต/สาขา/ทีมของปฏิทินเก็บใน URL (replaceState แบบเดียวกับ changeTab · ดู tabRoute.ts) */
  function changeCalendarFilter(next: LocationFilter) {
    window.history.replaceState(null, "", newJobsHref(window.location.search, { location: next }));
    const redo = redoAfterTabSwitch(routePending, pendingMonth.current, month);
    if (redo.kind === "month") pushMonth(redo.month);
    else if (redo.kind === "refresh") refresh();
  }

  // ข้อมูลจาก server ชุดใหม่ (หลัง router.refresh) ถูกต้องที่สุด → ล้างค่าชั่วคราวทิ้ง
  useEffect(() => {
    setReloaded({});
  }, [savedFromServer]);

  const saved = useMemo(
    () => mergeReloadedRows(sortByOpenOrder(savedFromServer), reloaded),
    [savedFromServer, reloaded],
  );
  /** กล่องถามชื่อลูกค้าซ้ำ (AG001) — `resolve` ส่งคำตอบกลับให้ลูปบันทึกที่รออยู่ */
  const [dupPrompt, setDupPrompt] = useState<{
    contractNo: string;
    customerName: string;
    matches: DuplicateCustomerMatch[];
    resolve: (choice: DuplicateChoice) => void;
  } | null>(null);

  const branchById = useMemo(() => new Map(master.branches.map((b) => [b.id, b])), [master]);

  const sellers = useSellers(supabase, master);
  /** งานบนปฏิทิน: สัญญาของเดือนที่โหลดมา (รวมสัญญานำเข้า · ตัดที่ยกเลิก) ตามวันนัดบริการครั้งแรก */
  const calendarJobs = useMemo<CalendarJob[]>(
    () =>
      saved
        .filter((s) => s.status !== "cancelled")
        .map((s) => ({
          id: s.contractId,
          contractNo: s.contractNo,
          customerName: s.customerName,
          branchName: branchById.get(s.branchId)?.name ?? "",
          branchId: s.branchId,
          zoneId: branchById.get(s.branchId)?.zoneId ?? "",
          teamIds: s.teamIds,
          saleType: s.saleType,
          date: s.firstServiceDate,
          time: s.firstServiceTime,
          tier: tierFor(s.valueTotal, s.termMonths, master.tierRules)?.tier ?? null,
          termMonths: s.termMonths,
          imported: !!s.importBatch,
        })),
    [saved, branchById, master.tierRules],
  );
  const typeLabel = useMemo(
    () => new Map(master.customerTypes.map((t) => [t.code, t.label])),
    [master],
  );
  const teamCode = useMemo(() => new Map(master.teams.map((t) => [t.id, t.code])), [master]);

  // ---------- ตรวจร่าง + แถวที่กำลังแก้ ทั้งตาราง ----------
  // เลขที่สัญญาซ้ำ = เทียบกับแถวที่บันทึกแล้วในเดือนด้วย · แถวที่กำลังแก้ใช้เลขที่ "ที่กำลังพิมพ์" แทนเลขเดิม
  // (ไม่งั้นแก้เลขที่แล้วชนกับเลขเดิมของตัวเอง)
  const editedSaved = useMemo(() => saved.filter((s) => edits[s.contractId]), [saved, edits]);
  const { draftChecks, editChecks } = useMemo(() => {
    const fixedNos = saved.filter((s) => !edits[s.contractId]).map((s) => s.contractNo);
    const editNos = editedSaved.map((s) => edits[s.contractId]!.draft.contractNo);
    const all = [...fixedNos, ...editNos, ...drafts.map((d) => d.contractNo)];
    const noErrors = checkContractNos(all);
    const editMap = new Map(
      editedSaved.map((s, i) => [
        s.contractId,
        checkDraft(edits[s.contractId]!.draft, master.branches, noErrors.get(fixedNos.length + i), {
          policy: master.renewPolicy,
          isEdit: true,
        }),
      ]),
    );
    return {
      draftChecks: drafts.map((d, i) =>
        // M70: แถวใหม่เลือกได้เฉพาะสาขาส่วนกลาง/HUB · Renew ที่ผูกสัญญาเก่าใช้สาขาของลูกค้าเดิม (DB ตอบ BR001 ถ้าลูกค้ายังอยู่สาขานอก HUB)
        checkDraft(d, d.renewal ? master.branches : openBranches, noErrors.get(fixedNos.length + editNos.length + i), {
          policy: master.renewPolicy,
        }),
      ),
      editChecks: editMap,
    };
  }, [drafts, saved, edits, editedSaved, master.branches, openBranches, master.renewPolicy]);

  // ---------- แถวที่บันทึกแล้ว: คำนวณเพื่อกรอง/แสดง ----------
  const savedView = useMemo(
    () =>
      saved.map((s) => {
        const branch = branchById.get(s.branchId) ?? null;
        const warn = endDateWarning(s.startDate, s.endDate, s.termMonths);
        const hasPdf = s.files.some((f) => f.kind === "contract_pdf");
        const filterable: FilterableRow = {
          customerName: s.customerName,
          contractNo: s.contractNo,
          startDate: s.startDate,
          branchId: s.branchId,
          zoneId: branch?.zoneId ?? null,
          hasPdf,
          missing: s.sellerName.trim() === "",
          pendingService: s.firstServiceDate === "",
          warned: warn !== null,
        };
        return { s, branch, warn, hasPdf, filterable };
      }),
    [saved, branchById],
  );

  const visibleSaved = useMemo(() => {
    const keep = new Set(
      applyFilters(
        savedView.map((v) => v.filterable),
        { month: "", ...filters },
      ),
    );
    return savedView.filter((v) => keep.has(v.filterable));
  }, [savedView, filters]);

  const totals = useMemo(() => {
    let value = 0;
    let isNew = 0;
    let renew = 0;
    let noFile = 0;
    let urgent = 0;
    let pending = 0;
    for (const v of savedView) {
      if (v.s.isUrgent) urgent += 1;
      if (v.filterable.pendingService) pending += 1;
      value += v.s.valueTotal;
      if (v.s.saleType === "renew") renew += 1;
      else isNew += 1;
      if (!v.hasPdf) noFile += 1;
    }
    return { count: savedView.length, value, isNew, renew, noFile, urgent, pending };
  }, [savedView]);

  const filtersActive =
    filters.zoneId !== "" || filters.branchId !== "" || filters.status !== "" || filters.search !== "";
  const branchChoices = filters.zoneId
    ? master.branches.filter((b) => b.zoneId === filters.zoneId)
    : master.branches;

  // ---------- แก้ร่าง ----------
  const patchDraft = useCallback((key: string, patch: Partial<DraftRow>) => {
    // วันสิ้นสุดอัตโนมัติ (ตามวันเริ่ม + ระยะ จนกว่าผู้ใช้แก้เอง) คำนวณใน applyDraftPatch
    // แก้ชื่อ/สาขา = ไม่ใช่ลูกค้ารายที่เลือกจากกล่องชื่อซ้ำอีกต่อไป
    const full =
      ("customerName" in patch || "branchText" in patch) && !("pickedCustomerId" in patch)
        ? { ...patch, pickedCustomerId: undefined }
        : patch;
    setDrafts((rows) => rows.map((r) => (r.key === key ? applyDraftPatch(r, full) : r)));
  }, []);

  // ---------- แก้แถวที่บันทึกแล้ว ----------
  const startEdit = (s: SavedContract) => {
    // แก้ได้ทีละแถว (ปุ่ม แก้ ของแถวอื่นถูกปิดอยู่แล้ว — กันซ้ำที่นี่เผื่อถูกเรียกทางอื่น)
    if (Object.keys(edits).length > 0) return;
    setBanner(null);
    setEdits((all) => {
      if (all[s.contractId]) return all;
      const draft = draftFromSaved(s, master);
      return {
        ...all,
        [s.contractId]: { draft, original: draft, expectedUpdatedAt: s.updatedAt, conflict: false },
      };
    });
  };

  /** ยกเลิก = ทิ้งค่าที่แก้ ตารางกลับไปแสดงค่าเดิมจากฐานข้อมูล */
  const cancelEdit = (contractId: string) =>
    setEdits((all) => {
      const rest = { ...all };
      delete rest[contractId];
      return rest;
    });

  const patchEdit = useCallback((contractId: string, patch: Partial<DraftRow>) => {
    setEdits((all) => {
      const cur = all[contractId];
      return cur ? { ...all, [contractId]: { ...cur, draft: applyDraftPatch(cur.draft, patch) } } : all;
    });
  }, []);

  const setEditError = (contractId: string, message: string, conflict = false) =>
    setEdits((all) => {
      const cur = all[contractId];
      return cur
        ? { ...all, [contractId]: { ...cur, conflict, draft: { ...cur.draft, saveError: message } } }
        : all;
    });

  /** หลังบันทึกสำเร็จ: โหลดสัญญาใบนี้ใหม่ทั้งแถว ก่อนปลดล็อกปุ่ม (กันบันทึกต่อจากค่าเก่า) */
  async function refreshRow(contractId: string) {
    await reloadSavedRow(
      () => loadContractById(supabase, contractId),
      (fresh) => setReloaded((all) => ({ ...all, [contractId]: fresh })),
    );
  }

  /**
   * "โหลดแถวใหม่" หลัง AG008: อ่านสัญญาใบนี้จากฐานข้อมูลใหม่ → ทิ้งค่าที่แก้ค้างไว้ → แสดงค่าล่าสุด
   * (ผู้ใช้กด แก้ ใหม่ได้จากค่าล่าสุด) · อ่านไม่ได้ = แจ้งบนแถว ไม่ทิ้งงานที่พิมพ์ไว้
   */
  async function reloadEdit(s: SavedContract) {
    if (reloadingId) return;
    setReloadingId(s.contractId);
    const res = await loadContractById(supabase, s.contractId);
    setReloadingId(null);
    if (res.error) {
      setEditError(s.contractId, `โหลดแถวใหม่ไม่สำเร็จ ลองอีกครั้ง (${res.error})`, true);
      return;
    }
    cancelEdit(s.contractId);
    if (!res.row) {
      setBanner({ variant: "warn", text: `ไม่พบสัญญา ${s.contractNo} แล้ว (อาจถูกลบไป) รีเฟรชหน้า` });
      refresh();
      return;
    }
    const fresh = res.row;
    setReloaded((all) => ({ ...all, [s.contractId]: fresh }));
    setToast(`โหลดสัญญา ${fresh.contractNo} ล่าสุดแล้ว — กด แก้ เพื่อแก้ต่อจากค่าล่าสุด`);
    refresh();
  }

  /** M28b: เชื่อมสัญญาเก่า/ปิดรายการสำเร็จ → โหลดแถวใหม่ให้ชิปเปลี่ยนสถานะทันที (รายการที่ปิด/ผูกแล้วไม่ขึ้นเป็น "ยังไม่ผูก" อีก) */
  async function afterReview(s: SavedContract, message: string) {
    setReviewFor(null);
    const res = await loadContractById(supabase, s.contractId);
    if (res.row) {
      const fresh = res.row;
      setReloaded((all) => ({ ...all, [s.contractId]: fresh }));
    }
    setToast(message);
    refresh();
  }

  /**
   * นัดบริการด่วนจากชิป "รอนัด": ใช้ทางเดียวกับ saveEdit (saveDraft + p_contract_id + p_expected_updated_at)
   * โดยสร้างแถวร่างจากสัญญาเดิมแล้วเปลี่ยนแค่ วัน/เวลา/ทีม (`buildQuickAppointmentDraft`) → RLS · audit_log · AG008 ครบ
   */
  async function quickAppoint(s: SavedContract, input: QuickAppointmentInput): Promise<QuickAppointmentResult> {
    if (savingEditId) return { ok: false, error: "กำลังบันทึกอีกรายการ รอสักครู่แล้วลองใหม่" };
    setBanner(null);
    const draft = buildQuickAppointmentDraft(s, master, input);
    const check = checkDraft(draft, master.branches, undefined, { policy: master.renewPolicy, isEdit: true });
    if (!canSave(check)) {
      return {
        ok: false,
        error: `ข้อมูลสัญญาไม่ครบ นัดด่วนไม่ได้ — กด แก้ ที่แถวนี้เพื่อเติมให้ครบ (${missingLabel(check)})`,
      };
    }
    setSavingEditId(s.contractId);
    const res = await saveDraft(supabase, draft, check, {
      contractId: s.contractId,
      expectedUpdatedAt: s.updatedAt,
      // M23 / AG009: ส่งสัญญาเก่าที่ผูกไว้เดิมกลับเสมอ
      renewedFromContractId: s.renewedFrom?.contractId ?? null,
    });
    if (!res.ok) {
      setSavingEditId(null);
      return { ok: false, error: res.error, conflict: res.conflict === true };
    }
    await refreshRow(s.contractId);
    setSavingEditId(null);
    setToast("นัดบริการแล้ว");
    refresh();
    return { ok: true };
  }

  /** "โหลดแถวใหม่" หลัง AG008 ของการนัดด่วน — คืนข้อความ error (null = สำเร็จ) */
  async function quickReload(s: SavedContract): Promise<string | null> {
    const res = await loadContractById(supabase, s.contractId);
    if (res.error) return `โหลดแถวใหม่ไม่สำเร็จ ลองอีกครั้ง (${res.error})`;
    if (!res.row) {
      setBanner({ variant: "warn", text: `ไม่พบสัญญา ${s.contractNo} แล้ว (อาจถูกลบไป) รีเฟรชหน้า` });
      refresh();
      return null;
    }
    const fresh = res.row;
    setReloaded((all) => ({ ...all, [s.contractId]: fresh }));
    setToast(`โหลดสัญญา ${fresh.contractNo} ล่าสุดแล้ว`);
    refresh();
    return null;
  }

  /**
   * กดบันทึกแถวที่แก้ · ถ้าเปลี่ยนช่องสาขา (เจ้าของ/OM/แอดมินในขอบเขต) = ย้ายสาขาลูกค้าก่อน (เปิดกล่องถามเหตุผล) แล้วค่อยบันทึกส่วนอื่น
   * (save_job_opening ไม่ยอมให้เปลี่ยนสาขา = AG006 จึงไม่ส่งสาขาใหม่ไปกับมัน)
   */
  async function saveEdit(s: SavedContract, moved: MovedInfo | null = null) {
    const edit = edits[s.contractId];
    const check = editChecks.get(s.contractId);
    if (!edit || !check || savingEditId || (!moved && movePrompt)) return;
    setBanner(null);
    if (!moved) {
      const intent = resolveMoveIntent(
        moveProfile,
        { branchId: s.branchId, division: branchById.get(s.branchId)?.division },
        edit.draft.branchText,
        master.branches,
        resolveBranch,
      );
      if (intent.kind === "invalid") {
        setEditError(s.contractId, intent.message);
        return;
      }
      if (!canSave(check)) {
        setEditError(s.contractId, `ข้อมูลไม่ครบ ตรวจช่องที่ขึ้นขอบแดง (${missingLabel(check)})`);
        return;
      }
      if (intent.kind === "move") {
        moveOpenRef.current = true;
        setMovePrompt({ contractId: s.contractId, target: intent.target, busy: false, failure: null });
        return;
      }
    } else if (!canSave(check)) {
      setEditError(s.contractId, movedButSaveFailedText(moved.target.name, `ข้อมูลไม่ครบ ตรวจช่องที่ขึ้นขอบแดง (${missingLabel(check)})`));
      return;
    }
    // host/admin แก้ชื่อลูกค้า (ทุกสัญญา · v0.14.7) → ส่งชื่อเดิมให้ save_job_opening แล้วแก้ชื่อด้วย rename (หลังบันทึกสำเร็จ)
    const renameTo = canRename && isRenamed(s.customerName, edit.draft.customerName) ? edit.draft.customerName.trim() : null;
    setSavingEditId(s.contractId);
    const res = await saveDraft(supabase, edit.draft, check, {
      ...(renameTo === null ? {} : { customerName: s.customerName }),
      contractId: s.contractId,
      expectedUpdatedAt: edit.expectedUpdatedAt,
      // M23 / AG009: ช่อง "ต่อมาจากสัญญาไหน" ล็อกหลังสร้าง — ส่งค่าเดิมจากฐานข้อมูลกลับเสมอ
      renewedFromContractId: s.renewedFrom?.contractId ?? null,
    });
    if (!res.ok) {
      setSavingEditId(null);
      // ย้ายสาขาไปแล้วแต่บันทึกส่วนอื่นไม่ผ่าน → บอกชัดว่าส่วนไหนสำเร็จ/ไม่สำเร็จ
      setEditError(
        s.contractId,
        moved ? movedButSaveFailedText(moved.target.name, res.error) : res.error,
        res.conflict === true,
      );
      return;
    }
    const renameWarn = renameTo === null ? null : await renameAfterSave(s.contractId, edit.draft.contractNo.trim(), renameTo);
    await refreshRow(s.contractId);
    setSavingEditId(null);
    cancelEdit(s.contractId);
    if (renameWarn) setBanner({ variant: "warn", text: renameWarn });
    else if (moved?.forced) setBanner({ variant: "warn", text: moved.text });
    const no = edit.draft.contractNo.trim();
    const movedTo = monthOfDate(edit.draft.startDate);
    const base =
      movedTo === month
        ? `แก้สัญญา ${no} แล้ว`
        : `แก้สัญญา ${no} แล้ว — วันเริ่มย้ายไปเดือน ${monthLabel(movedTo)} (ดูได้ที่เดือนนั้น)`;
    setToast(moved ? `${base} · ${moved.text}` : base);
    refresh();
  }

  /** ย้ายสาขาลูกค้า (RPC) จากกล่องยืนยัน — สำเร็จแล้วบันทึกส่วนอื่นต่อ (ถ้ามี) */
  async function confirmMove(s: SavedContract, target: BranchOption, reason: string, force: boolean) {
    const edit = edits[s.contractId];
    if (!edit || savingEditId) return;
    setMovePrompt({ contractId: s.contractId, target, busy: true, failure: null });
    const res = await moveCustomerBranch(supabase, moveProfile, {
      customerId: s.customerId,
      newBranchId: target.id,
      reason,
      force,
    });
    if (!res.ok) {
      // ผู้ใช้ปิดกล่อง (Esc) ระหว่างรอ → แจ้งที่แถวแทน ไม่ให้ error หาย
      if (moveOpenRef.current) setMovePrompt({ contractId: s.contractId, target, busy: false, failure: res.failure });
      else setEditError(s.contractId, res.failure.message);
      return;
    }
    moveOpenRef.current = false;
    setMovePrompt(null);
    // โหลดแถวใหม่ → s.branchId เป็นสาขาใหม่ (ลองบันทึกซ้ำจะไม่ย้ายซ้ำ) · แถวอื่นของลูกค้าเดียวกันตามด้วย refresh()
    await refreshRow(s.contractId);
    refresh();
    const forced =
      res.forcedClosedMonths.length > 0
        ? ` — ข้ามเดือนที่ปิดแล้ว (${res.forcedClosedMonths.map(monthLabel).join(", ")}): ${MOVE_FORCE_WARNING}`
        : "";
    const movedText = `ย้ายลูกค้า ${s.customerName} ไปสาขา ${target.name} แล้ว (ทุกสัญญาของลูกค้า)${forced}`;
    setEdits((all) => {
      const cur = all[s.contractId];
      return cur ? { ...all, [s.contractId]: { ...cur, original: { ...cur.original, branchText: target.name } } } : all;
    });
    if (isEditUnchangedExceptBranch(edit.original, edit.draft)) {
      cancelEdit(s.contractId);
      if (forced) setBanner({ variant: "warn", text: movedText });
      else setToast(movedText);
      return;
    }
    await saveEdit(s, { target, text: movedText, forced: forced !== "" });
  }

  const removeDraft = (key: string) => setDrafts((rows) => rows.filter((r) => r.key !== key));

  // ---------- บันทึก ----------
  /** ถามผู้ใช้ว่าลูกค้าชื่อซ้ำเป็นรายเดิมหรือคนละราย (รอจนกว่าจะเลือก) */
  const askDuplicate = (d: DraftRow, matches: DuplicateCustomerMatch[]) =>
    new Promise<DuplicateChoice>((resolve) =>
      setDupPrompt({
        contractNo: d.contractNo.trim(),
        customerName: d.customerName.trim(),
        matches,
        resolve: (choice) => {
          setDupPrompt(null);
          resolve(choice);
        },
      }),
    );

  /**
   * แก้ชื่อลูกค้าหลังบันทึกสัญญา Renew สำเร็จ (rename.ts) · ชื่อชนลูกค้าอื่น (CN002) → ถามยืนยันแล้วเรียกซ้ำ
   * คืนข้อความเตือน (null = สำเร็จ) — สัญญาบันทึกแล้วแน่นอน ไม่ว่าขั้นนี้จะผ่านหรือไม่
   */
  async function renameAfterSave(contractId: string, contractNo: string, newName: string): Promise<string | null> {
    let res = await renameCustomerForRenewal(supabase, contractId, newName);
    if (!res.ok && res.duplicates) {
      if (!window.confirm(buildRenameDuplicateText(newName, res.duplicates))) {
        return `${contractNo}: บันทึกสัญญาแล้วด้วยชื่อเดิม — ยังไม่ได้เปลี่ยนชื่อ (ชื่อซ้ำกับลูกค้าอื่น) แก้ชื่อได้ที่ปุ่ม แก้ ของแถวนี้`;
      }
      res = await renameCustomerForRenewal(supabase, contractId, newName, true);
    }
    return res.ok ? null : `${contractNo}: บันทึกสัญญาแล้ว แต่เปลี่ยนชื่อลูกค้าไม่สำเร็จ — ${res.error} (แก้ได้ที่ปุ่ม แก้ ของแถวนี้)`;
  }

  /** บันทึก 1 แถว · ชื่อซ้ำ (AG001) → ถามผู้ใช้ แล้วส่งซ้ำตามที่เลือก · Renew ที่แก้ชื่อ: บันทึกสัญญาด้วยชื่อเดิมก่อน แล้วแก้ชื่อ */
  async function saveRow(d: DraftRow, c: (typeof draftChecks)[number], notes: string[]): Promise<SaveResult> {
    const rename = d.renewal && canRename && isRenamed(d.renewal.customerName, d.customerName) ? d.renewal.customerName : null;
    const res = await saveRowCore(d, c, notes, rename);
    if (res.ok && rename !== null) {
      const warn = await renameAfterSave(res.contractId, d.contractNo.trim(), d.customerName.trim());
      if (warn) notes.push(warn);
    }
    return res;
  }

  async function saveRowCore(
    d: DraftRow,
    c: (typeof draftChecks)[number],
    notes: string[],
    nameOverride: string | null,
  ): Promise<SaveResult> {
    const first = await saveDraft(supabase, d, c, nameOverride === null ? {} : { customerName: nameOverride });
    if (first.ok || !first.duplicates) return first;
    const choice = await askDuplicate(d, first.duplicates);
    if (choice.kind === "cancel") {
      return {
        ok: false,
        error: "ยกเลิกแล้ว — พบลูกค้าชื่อซ้ำในสาขา ยังไม่ได้เลือกว่าเป็นรายเดิมหรือคนละราย กดบันทึกใหม่เพื่อเลือก",
      };
    }
    if (choice.kind !== "existing") return saveDraft(supabase, d, c, { confirmNewCustomer: true });
    // ใช้ลูกค้ารายเดิม: อ่านข้อมูลติดต่อของเขา แล้วใช้กฎเติมช่องว่างก่อนส่งซ้ำ (กัน 22023 ที่อยู่ต่างจากเดิม)
    const existing = await fetchExistingContact(supabase, choice.customerId);
    const merged = applyPickedCustomer(d, choice.customerId, existing);
    if (merged.note) notes.push(`${d.contractNo.trim()}: ${merged.note}`);
    const res = await saveDraft(supabase, merged.draft, c, { customerId: choice.customerId });
    if (!res.ok) {
      // แถวยังอยู่ → จำว่าผูกลูกค้ารายนี้แล้ว (แสดงข้อมูลเดิม + หมายเหตุ) เมื่อบันทึกซ้ำไม่สำเร็จ
      const picked = { pickedCustomerId: choice.customerId, existingContact: existing ?? undefined };
      setDrafts((rows) => rows.map((r) => (r.key === d.key ? { ...r, ...picked } : r)));
    }
    return res;
  }

  async function saveAll() {
    setShowErrors(true);
    setBanner(null);
    const jobs = drafts.map((d, i) => ({ d, c: draftChecks[i]! }));
    const ready = jobs.filter((j) => canSave(j.c));
    if (jobs.length === 0) {
      setBanner({ variant: "warn", text: "ยังไม่มีแถวให้บันทึก — กดปุ่ม “เพิ่มแถว” ใต้ตาราง แล้วกรอกข้อมูล" });
      return;
    }
    // แถวที่ข้อมูลติดต่อไม่ครบ/ผิด: กางแถวย่อยให้เองเมื่อกดบันทึก (ผู้ใช้ไม่ต้องไล่หา)
    // ต้องทำก่อนเช็ก ready.length === 0 — ถ้าทุกแถวยังไม่ครบ ก็ต้องกางให้เห็นว่าขาดอะไร
    const contactBadKeys = new Set(
      jobs.filter((j) => j.c.errors.contact || j.c.errors.contactFormat).map((j) => j.d.key),
    );
    if (contactBadKeys.size > 0) {
      setDrafts((rows) => rows.map((r) => (contactBadKeys.has(r.key) ? { ...r, contactOpen: true } : r)));
    }

    if (ready.length === 0) {
      setBanner({ variant: "danger", text: "ไม่มีแถวที่ข้อมูลครบ ตรวจช่องที่ขึ้นขอบแดง" });
      return;
    }

    setSaving(true);
    let okCount = 0;
    const contactFailKeys = new Set<string>();
    const contactWarnings: string[] = [];
    const failedMessages = new Map<string, string>();
    const doneKeys = new Set<string>();
    let fileWarn = 0;
    const typeWarnings: string[] = [];

    for (const { d, c } of ready) {
      const res = await saveRow(d, c, contactWarnings);
      if (!res.ok) {
        failedMessages.set(d.key, res.error);
        if (res.contactError) contactFailKeys.add(d.key);
        continue;
      }
      okCount += 1;
      // Renew ลูกค้าเดิมที่ยังไม่มีที่อยู่/เบอร์หลังบันทึก (RPC คืน missing_*) — เตือนสีเหลือง ไม่ใช่ error
      const missingText = describeMissingAfterSave(res.missingAddress, res.missingPhone);
      if (missingText) contactWarnings.push(`${d.contractNo.trim()}: ${missingText} — เติมได้ที่หน้ารายละเอียดลูกค้า`);
      doneKeys.add(d.key);
      if (res.customerTypeMismatch) {
        typeWarnings.push(
          describeTypeMismatch(d.contractNo.trim(), d.customerName.trim(), res.customerTypeMismatch, (code) =>
            typeLabel.get(code) ?? code,
          ),
        );
      }
      if (d.pendingPdf) {
        const up = await uploadAfterSave(supabase, res.contractId, d.pendingPdf);
        if (!up.ok) fileWarn += 1;
      }
    }
    setSaving(false);

    setDrafts((rows) =>
      rows
        .filter((r) => !doneKeys.has(r.key))
        .map((r) =>
          failedMessages.has(r.key)
            ? {
                ...r,
                saveError: failedMessages.get(r.key)!,
                contactOpen: contactFailKeys.has(r.key) ? true : r.contactOpen,
              }
            : r,
        ),
    );

    const skipped = jobs.length - ready.length;
    const failed = failedMessages.size;
    if (okCount > 0) {
      setToast(`บันทึกเข้าทะเบียนแล้ว ${okCount} แถว`);
      refresh();
    }
    if (failed > 0 || skipped > 0 || fileWarn > 0 || typeWarnings.length > 0 || contactWarnings.length > 0) {
      const parts = [
        okCount > 0 ? `บันทึกสำเร็จ ${okCount} แถว` : null,
        failed > 0 ? `ไม่สำเร็จ ${failed} แถว (ดูข้อความใต้แถว)` : null,
        skipped > 0 ? `ข้าม ${skipped} แถวที่ข้อมูลไม่ครบ` : null,
        fileWarn > 0 ? `แนบไฟล์ไม่สำเร็จ ${fileWarn} แถว — แนบใหม่ได้จากปุ่มไฟล์แนบ` : null,
        ...typeWarnings,
        ...contactWarnings,
      ].filter(Boolean);
      setBanner({ variant: okCount > 0 ? "warn" : "danger", text: parts.join(" · ") });
    } else {
      setBanner({ variant: "ok", text: `บันทึกเข้าทะเบียนครบ ${okCount} แถว` });
      setShowErrors(false);
    }
  }

  async function removeSaved(s: SavedContract) {
    setBanner(null);
    const blocked = contractDeleteBlockReason(s.status);
    if (blocked) {
      setBanner({ variant: "warn", text: `สัญญา ${s.contractNo}: ${blocked}` });
      return;
    }
    // สัญญา Renew ที่ผูกสัญญานี้อยู่ (อาจอยู่คนละเดือน) — ลบแล้วการผูกจะหาย ต้องเตือนก่อน
    const linked = await findLinkedRenewals(supabase, s.contractId);
    if (linked.error) {
      setBanner({
        variant: "danger",
        text: `ตรวจสัญญา Renew ที่ผูกอยู่ไม่ได้ จึงยังไม่ลบ: ${linked.error}`,
      });
      return;
    }
    if (!window.confirm(buildDeleteConfirmText(s.contractNo, s.customerName, linked.contractNos))) {
      return;
    }
    const res = await deleteContract(supabase, s.contractId);
    if (!res.ok) {
      setBanner({ variant: "danger", text: res.error });
      return;
    }
    setToast(`ลบสัญญา ${s.contractNo} แล้ว`);
    refresh();
  }

  const openFileDialog = fileTarget;
  const draftForDialog =
    openFileDialog?.kind === "draft" ? drafts.find((d) => d.key === openFileDialog.key) : null;
  const savedForDialog =
    openFileDialog?.kind === "saved"
      ? saved.find((s) => s.contractId === openFileDialog.contractId)
      : null;

  const fileBlock = savedForDialog ? contractFileBlockReason(savedForDialog.status, role) : null;

  const readyCount = draftChecks.filter(canSave).length;
  const pendingFileCount = countPendingFiles(drafts);

  return (
    // md ขึ้นไป: กล่องสูงเต็มพื้นที่หน้า (page.tsx กำหนดความสูง) → ตาราง/ปฏิทินกินที่ที่เหลือและเลื่อนเอง
    <div className="flex flex-col gap-3 md:h-full">
      <div>
        <h1 className="m-0 text-xl font-bold">เปิดงาน · เพิ่มลูกค้าเข้าระบบ</h1>
        {/* จอเตี้ย (สูง ≤ 700px): ซ่อนบรรทัดอธิบาย ให้พื้นที่ตารางมากขึ้น */}
        <p className="m-0 mt-1 text-[13px] text-fg-muted [@media(max-height:700px)]:hidden">
          บันทึกงานที่เปิดใหม่ → ไหลเข้าทะเบียนบริการให้หัวหน้างานใช้ต่อ
          {role === "admin" ? " · คุณบันทึกได้เฉพาะสาขาในขอบเขตของบัญชี" : ""}
        </p>
      </div>

      {/* ---------- ตัวกรอง ---------- */}
      <FilterBar
        month={month}
        onMonthChange={changeMonth}
        monthChoices={monthChoices}
        master={master}
        filters={filters}
        setFilters={setFilters}
        filtersActive={filtersActive}
        branchChoices={branchChoices}
      />

      {/* ---------- ชิปสรุป (จากข้อมูลจริงของเดือนที่เลือก) ---------- */}
      <SummaryChips
        totals={totals}
        filters={filters}
        setFilters={setFilters}
        visibleCount={visibleSaved.length}
      />


      {truncated ? (
        <Alert variant="warn">
          เดือนนี้มีสัญญามากกว่าที่แสดงได้ในหน้าเดียว — ใช้ตัวกรองสาขา/เขตเพื่อดูส่วนที่เหลือ
        </Alert>
      ) : null}
      {banner ? <Alert variant={banner.variant}>{banner.text}</Alert> : null}

      <PageTabs tab={tab} onChange={changeTab} />

      <TabPanel tab="table" active={tab}>
        {/* ---------- ตาราง ---------- */}
        {/* relative: ให้ sr-only (absolute) ในตารางถูกกักในกล่องเลื่อน ไม่ดันหน้าให้เลื่อนแนวนอน */}
        <div data-clarity-mask="True" className={TABLE_BOX}>
          <table className="w-full min-w-[2620px] border-collapse text-[13px]">
            <caption className="sr-only">ตารางเปิดงานของ {monthLabel(month)}</caption>
            <TableHeader />
            <tbody>
              {/* ===== แถวที่บันทึกแล้ว ===== */}
              {visibleSaved.map((v, idx) => {
                const s = v.s;
                const hasPdf = v.hasPdf;
                const spCount = s.files.filter((f) => f.kind === "site_plan").length;

                // ----- แถวที่กำลังแก้: ใช้ช่องกรอก/ตัวตรวจ/Tier ชุดเดียวกับแถวร่าง (ล็อกสาขา/ชื่อ/ประเภทลูกค้า) -----
                const edit = edits[s.contractId];
                const editCheck = editChecks.get(s.contractId);
                if (edit && editCheck) {
                  const ed = edit.draft;
                  const editWarn = editCheck.termMonths
                    ? endDateWarning(ed.startDate, ed.endDate, editCheck.termMonths)
                    : null;
                  return (
                    <DraftTableRow
                    canRename={canRename}
                      key={s.contractId}
                      mode="edit"
                      originalName={s.customerName}
                      originalBranch={v.branch?.name ?? ""}
                      branchTargets={canMoveFromBranch(moveProfile, v.branch) ? moveTargets : undefined}
                      rowNo={idx + 1}
                      d={ed}
                      c={editCheck}
                      branchName={v.branch?.zoneName.replace("เขต ", "") ?? ""}
                      branchBad={false}
                      err={(f) => Boolean(editCheck.errors[f])}
                      tier={tierFor(editCheck.valueTotal, editCheck.termMonths, master.tierRules)}
                      warn={editWarn}
                      showErrors
                      master={master}
                      sellers={sellers}
                      fileAttached={hasPdf}
                      fileExtra={spCount}
                      editing={{
                        saving: savingEditId === s.contractId,
                        unchanged: isEditUnchanged(edit.original, ed),
                        onSave: () => void saveEdit(s),
                        onCancel: () => cancelEdit(s.contractId),
                        conflict: edit.conflict,
                        reloading: reloadingId === s.contractId,
                        onReload: () => void reloadEdit(s),
                      }}
                      onPatch={(patch) => patchEdit(s.contractId, patch)}
                      onFile={() => setFileTarget({ kind: "saved", contractId: s.contractId })}
                      onRenewal={() => undefined}
                      onRemove={() => cancelEdit(s.contractId)}
                    />
                  );
                }
                return (
                  <SavedRow
                    key={s.contractId}
                    v={v}
                    rowNo={idx + 1}
                    role={role}
                    tierRules={master.tierRules}
                    typeLabel={typeLabel}
                    teamCode={teamCode}
                    onReview={setReviewFor}
                    onFile={() => setFileTarget({ kind: "saved", contractId: s.contractId })}
                    onHistory={setHistoryFor}
                    onEdit={startEdit}
                    onRemove={removeSaved}
                    teams={master.teams}
                    anotherRowEditing={Object.keys(edits).length > 0}
                    onQuickAppoint={quickAppoint}
                    onQuickReload={quickReload}
                  />
                );
              })}

              {/* ===== แถวร่าง (กำลังกรอก) ===== */}
              {drafts.map((d, i) => {
                const c = draftChecks[i]!;
                const branch = resolveBranch(d.branchText, d.renewal ? master.branches : openBranches);
                const tier = tierFor(c.valueTotal, c.termMonths, master.tierRules);
                const warn = c.termMonths ? endDateWarning(d.startDate, d.endDate, c.termMonths) : null;
                const err = (f: keyof typeof c.errors) => showErrors && Boolean(c.errors[f]);
                const branchBad =
                  d.branchText.trim() !== "" && !branch ? true : showErrors && !!c.errors.branch;
                const rowNo = visibleSaved.length + i + 1;
                return (
                  <DraftTableRow
                    canRename={canRename}
                    key={d.key}
                    rowNo={rowNo}
                    d={d}
                    c={c}
                    branchName={branch?.zoneName.replace("เขต ", "") ?? ""}
                    branchBad={branchBad}
                    err={err}
                    tier={tier}
                    warn={warn}
                    showErrors={showErrors}
                    master={master}
                    sellers={sellers}
                    onPatch={(patch) => patchDraft(d.key, patch)}
                    onFile={() => setFileTarget({ kind: "draft", key: d.key })}
                    onRenewal={() => setRenewalFor({ kind: "draft", key: d.key })}
                    onRemove={() => removeDraft(d.key)}
                  />
                );
              })}

              {visibleSaved.length === 0 && drafts.length === 0 ? (
                <tr>
                  <td colSpan={24} className="px-4 py-10 text-center text-[13px] text-fg-muted">
                    {saved.length === 0 ? (
                      <>
                        ยังไม่มีงานที่เปิดใน <b>{monthLabel(month)}</b> — กดปุ่ม <b>เพิ่มแถว</b>{" "}
                        ใต้ตาราง เพื่อเริ่มบันทึกงานใหม่
                      </>
                    ) : (
                      <>ไม่พบแถวที่ตรงกับตัวกรอง — ลองกด ✕ ล้างตัวกรอง</>
                    )}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <SaveBar
          readyCount={readyCount}
          draftCount={drafts.length}
          saving={saving}
          pendingFileCount={pendingFileCount}
          onAddRow={() => setDrafts((r) => [...r, createDraft()])}
          onSaveAll={() => void saveAll()}
        />

        <p className="m-0 shrink-0 text-[11.5px] text-fg-muted">
          ทีม: <b>{describeTeamsByKind(master.teams.filter(isTeamAssignableToContract))}</b> · ช่อง เขต / Tier / วันสิ้นสุด
          ระบบคำนวณให้ (ไม่ต้องกรอก)
        </p>
      </TabPanel>

      <TabPanel tab="calendar" active={tab} scroll>
        <CalendarSection
          month={month}
          jobs={calendarJobs}
          master={master}
          urlFilter={{
            zoneId: searchParams.get(LOCATION_PARAM.zoneId) ?? "",
            branchId: searchParams.get(LOCATION_PARAM.branchId) ?? "",
            teamId: searchParams.get(LOCATION_PARAM.teamId) ?? "",
          }}
          onFilterChange={changeCalendarFilter}
        />
      </TabPanel>

      {/* ---------- กล่องโต้ตอบ ---------- */}
      {draftForDialog ? (
        <FileDialog
          mode="draft"
          supabase={supabase}
          title="ไฟล์แนบ · แถวที่กำลังกรอก"
          subtitle={draftForDialog.contractNo || "ยังไม่ใส่เลขที่สัญญา"}
          pending={draftForDialog.pendingPdf}
          onPick={(file) => patchDraft(draftForDialog.key, { pendingPdf: file })}
          onClose={() => setFileTarget(null)}
        />
      ) : null}
      {savedForDialog ? (
        <FileDialog
          mode="saved"
          supabase={supabase}
          title={`ไฟล์แนบ · ${savedForDialog.contractNo}`}
          subtitle={savedForDialog.customerName}
          contractId={savedForDialog.contractId}
          files={savedForDialog.files}
          locked={fileBlock !== null}
          lockedReason={fileBlock ?? undefined}
          onChanged={refresh}
          onClose={() => setFileTarget(null)}
        />
      ) : null}
      {movePrompt
        ? (() => {
            const s = saved.find((x) => x.contractId === movePrompt.contractId);
            const edit = s ? edits[s.contractId] : undefined;
            if (!s || !edit) return null;
            return (
              <MoveBranchDialog
                contractNo={s.contractNo}
                customerName={s.customerName}
                fromName={branchById.get(s.branchId)?.name ?? ""}
                toName={movePrompt.target.name}
                busy={movePrompt.busy}
                failure={movePrompt.failure}
                willSaveOtherChanges={!isEditUnchangedExceptBranch(edit.original, edit.draft)}
                onConfirm={(reason, force) => void confirmMove(s, movePrompt.target, reason, force && isOwnerOrOm(moveProfile))}
                onClose={() => {
                  moveOpenRef.current = false;
                  setMovePrompt(null);
                }}
              />
            );
          })()
        : null}
      {dupPrompt ? (
        <DuplicateCustomerDialog
          customerName={dupPrompt.customerName}
          contractNo={dupPrompt.contractNo}
          matches={dupPrompt.matches}
          typeLabel={(code) => typeLabel.get(code) ?? code}
          onChoose={dupPrompt.resolve}
        />
      ) : null}
      {renewalFor ? (
        <RenewalDialog
          supabase={supabase}
          tierRules={master.tierRules}
          branchNameOf={(id) => branchById.get(id)?.name ?? ""}
          startDate={drafts.find((d) => d.key === renewalFor.key)?.startDate ?? ""}
          onClose={() => setRenewalFor(null)}
          onPick={(link: RenewalLink) => {
            const target = renewalFor;
            setRenewalFor(null);
            // ลูกค้าเดิม: ใช้ชื่อ/สาขาของลูกค้านั้น (ไม่สร้างลูกค้าใหม่ตอนบันทึก)
            // (แถวที่บันทึกแล้วผูก/เปลี่ยนสัญญาเก่าไม่ได้ — M23 / AG009 จึงมีแต่แถวใหม่ที่เปิดกล่องนี้)
            patchDraft(target.key, {
              renewal: link,
              customerName: link.customerName,
              branchText: branchById.get(link.branchId)?.name ?? "",
              existingContact: undefined,
            });
            // อ่านที่อยู่/เบอร์/ผู้ติดต่อของลูกค้าเดิม (2.144: แสดงอ่านอย่างเดียว · ช่องว่างกรอกเติมได้) — อ่านไม่ได้ = ไม่รู้ ไม่บังคับ
            void fetchExistingContact(supabase, link.customerId).then((existing) => {
              if (existing) patchDraft(target.key, { existingContact: existing });
            });
          }}
        />
      ) : null}
      {reviewFor ? (
        <UnlinkedReviewDialog
          supabase={supabase}
          tierRules={master.tierRules}
          contract={reviewFor}
          branchNameOf={(id) => branchById.get(id)?.name ?? ""}
          onClose={() => setReviewFor(null)}
          onDone={(message) => void afterReview(reviewFor, message)}
        />
      ) : null}
      {historyFor ? (
        <HistoryDialog
          supabase={supabase}
          contractId={historyFor.contractId}
          contractNo={historyFor.contractNo}
          customerId={historyFor.customerId}
          master={master}
          onClose={() => setHistoryFor(null)}
        />
      ) : null}

      <Toast message={toast} onClose={() => setToast("")} />
    </div>
  );
}
