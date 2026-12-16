"use client";

/**
 * ServiceForm — ฟอร์มกรอกข้อมูลทำบริการของสัญญา 1 ใบ (ฝั่งขวา · SPEC v1.8 §8.1)
 *
 * Logic summary:
 *   * ลำดับบันทึก: (1) ถ้าสัญญายังไม่ตั้งสถานี → `initialize_contract_stations` (ครั้งเดียว · SV007 = ตั้งแล้ว ผ่าน)
 *     แล้วโหลดสถานีใหม่ (2) `save_service_visit_points` ครั้งเดียว (ผลตรวจ · ทีม · งานซ่อม · ป้าย/สถานะ AG)
 *     — IG/IC ใช้เลขจุดตามการ์ดงาน (pointPayload.ts · ⏳ รูปแบบ payload รอ contract ใหม่ของ BE)
 *     — 2 ขั้นไม่ atomic: ถ้าขั้น 2 ล้ม สัญญาถือว่าตั้งสถานีแล้ว ฟอร์มที่กรอกไว้ยังอยู่ กดบันทึกซ้ำได้
 *   * `visit_id` สร้างตอนเปิดฟอร์ม (formState.ts) → กดบันทึกซ้ำ/เน็ตสะดุดแล้วกดใหม่ = แก้ครั้งเดิม ไม่เกิดรายการซ้ำ
 *   * ข้อผิดพลาดที่ไม่คาดระหว่างบันทึก = ขึ้นข้อความ "บันทึกไม่สำเร็จ" · ข้อมูลที่กรอกยังอยู่ กดบันทึกซ้ำได้
 *   * ถอดกล่อง AG พร้อมผลตรวจ และกล่อง AG ใหม่ (S) พร้อมเหยื่อ/ป้าย ส่งใน `save_service_visit` ครั้งเดียว (M13)
 *   * ตรวจฟอร์มก่อนบันทึก (validate.ts) · หลังกด "บันทึก" ครั้งแรกช่องที่ขาด/ผิดขึ้นกรอบแดง อัปเดตสดตามที่แก้ ·
 *     รายการ "บันทึกไม่ได้ — ยังขาด" กดแล้วเลื่อนไปที่ช่อง
 *   * โหมดชดเชย (`makeupMonth` ไม่ว่าง · DECISIONS 2.96): บันทึกด้วย `save_makeup_service_visit` ผูกกับเดือนที่ตก · ปุ่มเป็น "บันทึกบริการชดเชย" ·
 *     ไม่มีปุ่มรายก่อนหน้า/ข้าม/ลบ (หน้าเป็นรายเดียว) · โหมดปกติ (ไม่ส่ง makeupMonth) ทำงานเหมือนเดิมทุกอย่าง
 *   * โหมดบริการหลังหมดสัญญา (`postTermGrantId` ไม่ว่าง · M71): บันทึก/แก้ด้วย `save_post_term_visit` **เท่านั้น** (payload เลขจุดเดิม
 *     + post_term_grant_id · ไม่มี makeup_for_month) · ประเภทล็อกเป็นบริการประจำ (ไม่มีปุ่มสลับติดตามผล) · ไม่มีปุ่มรายก่อนหน้า/ข้าม/ลบ ·
 *     ยังไม่ตั้งสถานี = ไม่บันทึก (กัน SV003 · server ไม่เปิดโหมดนี้ให้อยู่แล้ว) · เตือน "วันที่ไม่อยู่ในเดือนที่เลือก" ไม่ใช้ในโหมดนี้
 *     · โหมดปกติ/ชดเชย ไม่เรียก save_post_term_visit เลย
 *   * ปุ่มสลับ "การเข้าครั้งนี้" (visitSwitch.ts · v0.14.2): การเข้าใหม่เลือก บริการประจำเดือน (ค่าตั้งต้น) / ติดตามผล AG อย่างเดียว —
 *     ติดตามผล = ซ่อนส่วน IG/IC ทั้งหมด เหลือกล่อง AG · ตรวจ+บันทึกแบบเดียวกับหน้า /bait (validateBait · buildBaitPayload · save_service_visit
 *     visit_type = follow_up) · มีข้อมูล IG/IC อยู่แล้วกดสลับ → กล่องยืนยันก่อนทิ้ง · เดือนนี้ยังไม่มีบริการประจำเดือน → แถบเตือนส้ม
 *   * F1–F10 ไม่ให้กรอก (แสดงจากฐานข้อมูล) · ข้อมูลทุกอย่างมาจากฐานข้อมูล ไม่มีตัวเลขสมมติ
 *   * "IG / IC ปกติทั้งหมด" (M72 · แบบ ค · igIcNormal.ts): ค่าเก็บในฐานข้อมูล (`ig_ic_all_normal`) · เปิดรายเดิม = ค่าที่เก็บ (true เท่านั้นที่ขึ้น "กดแล้ว ✓")
 *     — กด "บันทึก" รายที่ไม่มีพบปลวก/เปลี่ยนไม้ (รวมไม่ทราบจุด)/งานซ่อม IG-IC และยังไม่กดปกติ → กล่องถาม "ทุกจุดปกติใช่ไหม"
 *       (ลูกค้า · สัญญา · "ระบบจะบันทึกว่า N จุดปกติ" · N = จุด IG/IC ที่ใช้งาน) · [ใช่ ปกติทั้งหมด] = ติ๊ก + บันทึกต่อทันที
 *       โดยส่งค่า true เข้า save() ตรง (ไม่รอ state ใหม่) · [กลับไปกรอก] = ปิด ไม่บันทึก · กดแล้ว หรือมีรายการ = บันทึกเลยไม่ถาม
 *     — ใช้กับบริการประจำ / ชดเชย / หลังหมดสัญญา · ติดตามผล AG อย่างเดียวไม่ถาม และส่ง null
 *     — ปุ่มปกติกดไม่ได้เมื่อมีรายการ (เงื่อนไขเดียวกับด่าน IG001 · hasIgIcActivity) · บันทึกสำเร็จส่งสรุป N/X (`SavedInfo.summary`)
 *   * M72 หน้าต่างแก้ไขของหัวหน้างาน (`recorderWindow` = เดือนปัจจุบัน · ส่งเฉพาะ recorder · lib/service/recorderWindow.ts):
 *     — การเข้าเดิมที่ "วันที่ที่บันทึกไว้" อยู่นอกเดือนนี้ + 2 เดือนก่อน = ดูอย่างเดียว (ฐานข้อมูลตรวจวันที่เดิม): แถบแจ้ง ·
 *       ช่องทั้งหมดอยู่ใน <fieldset disabled> · ไม่มีปุ่มบันทึก/ลบ (รายก่อนหน้า/ข้าม/เลือกการเข้าอื่นยังใช้ได้)
 *     — วันที่ที่กรอกนอกหน้าต่าง = รายการ "ยังขาด" (validate.ts) → ไม่เรียก RPC ใดเลย (รวมตั้งสถานีครั้งแรก) · ใช้ทุกโหมด
 *       (ปกติ / ติดตามผล AG / ชดเชย / หลังหมดสัญญา) · ไม่ส่ง recorderWindow (host) = ทำงานเหมือนเดิมทุกอย่าง
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useMemo, useState } from "react";

import { CustomerLink } from "@/components/links/CustomerLink";
import { READ_ONLY_VISIT_TITLE, isInRecorderWindow, readOnlyVisitBody } from "@/lib/service/recorderWindow";
import { Alert, Button, Chip, TierBadge } from "@/components/ui";
import { formatDmy } from "@/lib/dates/dmy";
import { cx } from "@/components/ui/cx";
import { customerLinkContexts } from "@/lib/links/customerLink";

import { validateBait, buildBaitPayload } from "@/components/bait/baitLogic";

import { AgSection } from "./AgSection";
import { ConfirmDialog } from "./ConfirmDialog";
import { loadStations } from "./data";
import { newId, newPreExistingPoint } from "./formState";
import { FindingsSection } from "./FindingsSection";
import { baselineStations, buildPointModel, plannedStations } from "./pointIndex";
import { confirmNormalMessage, hasIgIcActivity, igIcSaveSummary, needsNormalConfirm, type IgIcSaveSummary } from "./igIcNormal";
import { buildServicePayload, followUpPointPayload } from "./pointPayload";
import { deleteServiceVisit, initializeStations, saveMakeupServiceVisit, savePostTermVisit, saveServiceVisitPoints } from "./rpc";
import { describeServiceError } from "./errors";
import { buildInitPlan } from "./setup";
import { baselineIndex, inUseIndex } from "./stationIndex";
import { StationSetup } from "./StationSetup";
import { SECTION, STATION_TYPE_TAG } from "./styles";
import type {
  ContractDetail,
  ContractListItem,
  FormState,
  LoadedVisit,
  TeamOption,
  VisitSummary,
} from "./types";
import { isInUse } from "./types";
import { validateForm } from "./validate";
import { VisitHeader } from "./VisitHeader";
import {
  hasIgIcData,
  isFollowUpMode,
  showsEntrySwitch,
  showsNoRoutineWarning,
  toFollowUpPatch,
} from "./visitSwitch";
import { VisitTypeSwitch } from "./VisitTypeSwitch";
import { WorksSection } from "./WorksSection";


export interface SavedInfo {
  /** true = การเข้านี้เป็นรายการใหม่ (นับ "กรอกแล้ว" เพิ่ม) */
  created: boolean;
  /** การตั้งสถานีครั้งแรกเสร็จแล้ว */
  initialized: boolean;
  /** true = บันทึกหลักสำเร็จแต่ขั้นเปลี่ยนสถานะ "ถอดแล้ว" ยังไม่สำเร็จ → อยู่หน้าเดิม ไม่ไปรายถัดไป */
  stay?: boolean;
  /** โหมดบริการหลังหมดสัญญา: จำนวนครั้งที่เหลือหลังบันทึก (จาก RPC · null = ไม่รู้) */
  postTermRemaining?: number | null;
  /** M72 สรุปหลังบันทึก "ปกติ N จุด · พบปลวก X" (ติดตามผล AG อย่างเดียว = ไม่มี) */
  summary?: IgIcSaveSummary | null;
}

export function ServiceForm({
  supabase,
  item,
  detail,
  loadedVisit,
  form,
  teams,
  month,
  linkFrom,
  position,
  visitChoices,
  chosenVisitId,
  onChange,
  onChooseVisit,
  onDetail,
  onSaved,
  onSaveStart,
  onDeleted,
  onPrev,
  onSkip,
  makeupMonth = null,
  postTermGrantId = null,
  allowNewVisit = true,
  recorderWindow = null,
}: {
  supabase: SupabaseClient;
  item: ContractListItem;
  detail: ContractDetail;
  loadedVisit: LoadedVisit | null;
  form: FormState;
  teams: readonly TeamOption[];
  month: string;
  /** ค่าสำหรับปุ่ม "กลับไปกรอกรายนี้" ในหน้าลูกค้า (โหมดชดเชยไม่ส่ง) */
  linkFrom?: { zoneId: string; month: string };
  position: { index: number; total: number };
  visitChoices: readonly VisitSummary[];
  /** "new" = การเข้าใหม่ */
  chosenVisitId: string;
  onChange: (patch: Partial<FormState>) => void;
  onChooseVisit: (id: string) => void;
  onDetail: (d: ContractDetail) => void;
  onSaved: (info: SavedInfo) => void;
  /** เริ่มส่งบันทึกจริง (ผ่านการตรวจฟอร์มแล้ว) */
  onSaveStart?: () => void;
  onDeleted: () => void;
  onPrev: () => void;
  onSkip: () => void;
  /** 'YYYY-MM' เดือนที่ตกบริการ = โหมดบันทึกบริการชดเชย · ไม่ส่ง/null = โหมดปกติ */
  makeupMonth?: string | null;
  /** id สิทธิ์บริการหลังหมดสัญญา = โหมดบันทึกบริการหลังหมดสัญญา · ไม่ส่ง/null = โหมดปกติ */
  postTermGrantId?: string | null;
  /** แสดงตัวเลือก "+ การเข้าใหม่" ไหม (โหลดหลังหมดสัญญาที่ใช้สิทธิ์ครบแล้ว = ไม่แสดง) */
  allowNewVisit?: boolean;
  /** M72: เดือนปัจจุบัน 'YYYY-MM' เมื่อผู้ใช้เป็นหัวหน้างาน (หน้าต่างแก้ไข) · null/ไม่ส่ง = ไม่จำกัด */
  recorderWindow?: string | null;
}) {
  const [showIssues, setShowIssues] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  /** M72: กล่องถาม "ทุกจุดปกติใช่ไหม" */
  const [confirmNormal, setConfirmNormal] = useState(false);

  const makeup = Boolean(makeupMonth);
  const postTerm = Boolean(postTermGrantId);
  /** รายเดียว + ประเภทล็อกเป็นบริการประจำ (ชดเชย / หลังหมดสัญญา) */
  const single = makeup || postTerm;
  /** โหมดติดตามผล AG อย่างเดียว (เฉพาะการเข้าใหม่ · ดู visitSwitch.ts) */
  const followUp = isFollowUpMode(form, single);
  /** M72: การเข้าเดิมที่วันที่ที่บันทึกไว้อยู่นอกหน้าต่างของหัวหน้างาน → ดูอย่างเดียว */
  const readOnly = Boolean(recorderWindow && form.isExisting && loadedVisit && !isInRecorderWindow(loadedVisit.visitDate, recorderWindow));

  const needsSetup = !item.stationsInitialized;
  const isRenew = item.renewedFromContractId !== null;
  const canEditContract = item.status === "active" || item.status === "expired_pending_collection";

  const excluded = useMemo(() => new Set(form.setup.excludedOldIds), [form.setup.excludedOldIds]);
  // กล่อง AG ของสัญญาเก่าที่ผู้ใช้ติ๊กไม่ย้าย ไม่ต้องกรอกผลในครั้งนี้
  const effForm: FormState = useMemo(
    () => (needsSetup ? { ...form, ag: form.ag.filter((p) => !excluded.has(p.stationId)) } : form),
    [form, needsSetup, excluded],
  );

  // ลูกค้ารับงานต่อที่มีแต่กล่อง AG เดิม (ติดตามผลอย่างเดียว): ยอมให้ IG/IC = 0 ได้ถ้าเพิ่มกล่อง AG เดิมแล้ว
  const allowNoStations = followUp && form.ag.some((p) => p.preExisting);
  const plan = useMemo(
    () => buildInitPlan(form.setup, isRenew, detail.oldStations, allowNoStations),
    [form.setup, isRenew, detail.oldStations, allowNoStations],
  );

  const savedWorks = useMemo(() => loadedVisit?.works ?? [], [loadedVisit]);
  const savedCheckIds = useMemo(() => new Set((loadedVisit?.checks ?? []).map((c) => c.stationId)), [loadedVisit]);
  // เลขจุดของสถานีที่มีผลตรวจในการเข้านี้อยู่แล้ว (แก้ผลเดิมได้แม้สถานีหาย/ถอนออกแล้ว)
  const savedCheckPoints = useMemo(() => {
    const pts = new Set<number>();
    for (const s of detail.stations) if (savedCheckIds.has(s.id) && s.pointNo != null) pts.add(s.pointNo);
    return pts;
  }, [detail.stations, savedCheckIds]);

  // ดัชนีเลขจุดตามการ์ดงาน: N จากสถานีปัจจุบัน · จุดที่ใช้งาน "ก่อนการเข้านี้" — ตั้งสถานีครั้งแรกใช้สถานีที่จะสร้าง
  const points = useMemo(() => {
    if (needsSetup) return buildPointModel(plannedStations(plan, detail.oldStations));
    return buildPointModel(detail.stations, baselineStations(detail.stations, savedWorks));
  }, [needsSetup, plan, detail.oldStations, detail.stations, savedWorks]);

  const issues = useMemo(
    () =>
      followUp
        ? // ติดตามผล AG อย่างเดียว = กติกาเดียวกับหน้า /bait (ไม่มีผลตรวจเดิมให้ปะติด เพราะเป็นการเข้าใหม่เสมอ)
          // ลูกค้าใหม่ที่ยังไม่ตั้งสถานี (v0.14.5): ต้องระบุจำนวน IG/IC ก่อนบันทึก เหมือนบริการประจำเดือน
          withSetupErrors(
            validateBait(effForm, { stations: detail.stations, savedWorks, savedCheckKeys: new Set<string>(), recorderWindow }),
            needsSetup ? plan.errors : [],
          )
        : validateForm(effForm, {
            stations: detail.stations,
            savedWorks,
            needsSetup,
            plan: needsSetup ? plan : null,
            // หลังหมดสัญญา: วันที่ไม่ต้องอยู่ในเดือนที่เลือก (ไม่มีรายชื่อประจำเดือน) → ไม่ขึ้นคำเตือนนั้น
            month: postTerm ? form.visitDate.slice(0, 7) || month : month,
            points,
            savedCheckPoints,
            recorderWindow,
          }),
    [followUp, effForm, detail.stations, savedWorks, needsSetup, plan, month, points, savedCheckPoints, postTerm, form.visitDate, recorderWindow],
  );

  // จำนวนสถานี "ก่อนการเข้านี้" (ไว้แสดงสรุป) · IG/IC ย้อนงานซ่อมแบบรู้เลขจุด (by_point) · AG ใช้เลขกล่องเดิม
  const baseline = useMemo(() => {
    if (needsSetup) return plan.index;
    const ag = baselineIndex(detail.stations, savedWorks).AG;
    const pts = inUseIndex(baselineStations(detail.stations, savedWorks));
    return { IG: pts.IG, IC: pts.IC, AG: ag };
  }, [needsSetup, plan.index, detail.stations, savedWorks]);

  // เมื่อแก้ AG ผ่านหมวดกล่อง AG: รวมกับจุดที่ถูกติ๊กไม่ย้าย (ที่ซ่อนอยู่) เพื่อไม่ให้หาย
  const handleChange = (patch: Partial<FormState>) => {
    if (patch.ag && needsSetup) {
      const hidden = form.ag.filter((p) => excluded.has(p.stationId));
      onChange({ ...patch, ag: [...patch.ag, ...hidden] });
    } else onChange(patch);
  };

  const scrollTo = (field: string) => {
    const el = document.querySelector<HTMLElement>(`[data-field="${field}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusable = el.matches("input,select,button") ? el : el.querySelector<HTMLElement>("input,select,button");
    window.setTimeout(() => focusable?.focus({ preventScroll: true }), 350);
  };

  /**
   * @param confirmedNormal true = มาจากปุ่ม "ใช่ ปกติทั้งหมด" ของกล่องถาม → บันทึกด้วย normal = true ทันที
   *   (ไม่อ่าน form.normal ที่ยังเป็นค่าเก่าใน closure นี้) · ปุ่มบันทึกต้องเรียก `save()` เปล่า (ห้ามส่ง event เข้ามา)
   */
  async function save(confirmedNormal = false) {
    if (readOnly) return;
    setShowIssues(true);
    setErrorMsg(null);
    if (issues.missing.length > 0 || saving) return;
    if (postTerm && needsSetup) {
      // ต้องตั้งค่าสถานีก่อน — โหมดนี้ไม่ตั้งสถานีเอง (บันทึกจะไม่ผ่าน SV003)
      setErrorMsg(describeServiceError({ code: "SV003" }).message);
      return;
    }
    // M72: ไม่มีรายการ IG/IC และยังไม่กดปกติ → ถามก่อน (ยังไม่เริ่มบันทึก · ไม่เรียก onSaveStart)
    if (!confirmedNormal && needsNormalConfirm(form, followUp)) {
      setConfirmNormal(true);
      return;
    }
    const saveForm: FormState = confirmedNormal ? { ...effForm, normal: true } : effForm;
    setSaving(true);
    onSaveStart?.();
    try {
      if (followUp) {
        // ติดตามผล AG อย่างเดียว: บันทึกแบบเดียวกับหน้า /bait (follow_up)
        let followStations = detail.stations;
        let followInitialized = false;
        if (needsSetup) {
          // ลูกค้าใหม่ยังไม่ตั้งสถานี: ตั้งจำนวน IG/IC ก่อน (ฟอร์มเดียวกับบริการประจำเดือน) แล้วค่อยบันทึกงานกล่อง
          const init = await initializeStations(supabase, item.contractId, plan);
          if (!init.ok) {
            setErrorMsg(init.error.message);
            return;
          }
          const reloaded = await loadStations(supabase, item.contractId);
          if (reloaded.error) {
            setErrorMsg("ตั้งสถานีแล้ว แต่โหลดรายการสถานีไม่ได้ — รีเฟรชหน้าแล้วกดบันทึกอีกครั้ง");
            return;
          }
          followStations = reloaded.stations;
          followInitialized = true;
          onDetail({ ...detail, stations: followStations, oldStations: [] });
        }
        const inUse = followStations.filter((s) => isInUse(s.status));
        const builtBait = buildBaitPayload(effForm, item.contractId, inUse);
        if (!builtBait.ok) {
          setErrorMsg(builtBait.error);
          if (followInitialized) onSaved({ created: false, initialized: true, stay: true });
          return;
        }
        // ใช้ RPC เดียวกับบริการประจำเดือน (รู้จักคีย์ pre_existing_ag) · follow_up ไม่มีผลตรวจ IG/IC / นอกสถานี
        const savedBait = await saveServiceVisitPoints(supabase, followUpPointPayload(builtBait.payload));
        if (!savedBait.ok) {
          setErrorMsg(savedBait.error.message);
          if (followInitialized) onSaved({ created: false, initialized: true, stay: true });
          return;
        }
        onSaved({ created: true, initialized: followInitialized });
        return;
      }

      let stations = detail.stations;
      let initialized = false;

      if (needsSetup) {
        const init = await initializeStations(supabase, item.contractId, plan);
        if (!init.ok) {
          setErrorMsg(init.error.message);
          return;
        }
        const reloaded = await loadStations(supabase, item.contractId);
        if (reloaded.error) {
          setErrorMsg("ตั้งสถานีแล้ว แต่โหลดรายการสถานีไม่ได้ — รีเฟรชหน้าแล้วกดบันทึกอีกครั้ง");
          return;
        }
        stations = reloaded.stations;
        initialized = true;
        onDetail({ ...detail, stations, oldStations: [] });
      }

      // สถานีที่ใช้ได้ตอนจับคู่เลข = ที่ใช้งานอยู่ + ที่มีผลตรวจในการเข้านี้อยู่แล้ว
      const lookup = stations.filter((s) => isInUse(s.status) || savedCheckIds.has(s.id));
      const built = buildServicePayload(saveForm, item.contractId, stations, lookup, savedWorks);
      if (!built.ok) {
        setErrorMsg(built.error);
        if (initialized) onSaved({ created: false, initialized: true, stay: true });
        return;
      }
      // สรุป "ปกติ N จุด · พบปลวก X" จากสิ่งที่ส่งจริง (จุดที่ใช้งานก่อนการเข้านี้)
      const summary = igIcSaveSummary(built.payload, points.inUse);
      if (postTermGrantId) {
        // หลังหมดสัญญา: save_post_term_visit เท่านั้น (แก้การเข้าที่ผูกแล้ว = เรียกซ้ำ ไม่ใช้สิทธิ์เพิ่ม)
        const savedPt = await savePostTermVisit(supabase, built.payload, postTermGrantId);
        if (!savedPt.ok) {
          setErrorMsg(savedPt.error.message);
          return;
        }
        onSaved({ created: !form.isExisting, initialized: false, postTermRemaining: savedPt.remaining, summary });
        return;
      }
      // RPC ตัวเดียวทั้งปกติและชดเชย (ชดเชย = payload + makeup_for_month · RPC ส่งต่อให้ save_makeup_service_visit)
      const saved = makeupMonth
        ? await saveMakeupServiceVisit(supabase, built.payload, makeupMonth)
        : await saveServiceVisitPoints(supabase, built.payload);
      if (!saved.ok) {
        setErrorMsg(saved.error.message);
        if (initialized) onSaved({ created: false, initialized: true, stay: true });
        return;
      }
      onSaved({ created: !form.isExisting, initialized, summary });
    } catch {
      // ข้อผิดพลาดที่ไม่คาด (เช่น เน็ตหลุดกลางทาง) ต้องไม่เงียบ · ฟอร์มยังอยู่ กดบันทึกซ้ำได้ (visit_id เดิม ไม่เกิดรายการซ้ำ)
      setErrorMsg("ระบบขัดข้องหรือการเชื่อมต่อหลุด ยังยืนยันไม่ได้ว่าบันทึกแล้ว — ข้อมูลที่กรอกยังอยู่ ตรวจอินเทอร์เน็ตแล้วกดบันทึกอีกครั้ง");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setConfirmDelete(false);
    if (readOnly) return;
    setSaving(true);
    setErrorMsg(null);
    const r = await deleteServiceVisit(supabase, form.visitId);
    setSaving(false);
    if (!r.ok) {
      setErrorMsg(r.error.message);
      return;
    }
    onDeleted();
  }

  const teamHint = loadedVisit ? "จากการบันทึกครั้งนี้" : detail.lastTeamIds.length ? "เติมจากครั้งก่อน" : "ยังไม่เคยเข้า — เลือกทีมเอง";
  const agCount = effForm.ag.filter((p) => p.statusChoice !== "removed").length;

  /** สลับประเภทการเข้า (มีข้อมูล IG/IC อยู่แล้ว → ถามก่อนทิ้ง) */
  const selectEntry = (target: "routine" | "follow_up") => {
    setErrorMsg(null);
    if (target === "routine") {
      if (form.visitType !== "routine") onChange({ visitType: "routine" });
      return;
    }
    if (form.visitType === "follow_up") return;
    if (hasIgIcData(form)) setConfirmSwitch(true);
    else onChange(toFollowUpPatch(form));
  };

  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface">
      {/* หัวฟอร์ม */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        {single ? null : (
          <span className="text-[12px] text-fg-muted num">
            รายที่ {position.index} จาก {position.total}
          </span>
        )}
        {postTerm ? (
          <Chip tone="info">บริการหลังหมดสัญญา</Chip>
        ) : item.routineCountInMonth > 0 ? (
          <Chip tone="ok">กรอกแล้ว · บันทึกซ้ำเพื่อแก้ไข</Chip>
        ) : null}
        <b className="text-[16px]">
          <CustomerLink
            customerId={item.customerId}
            context={{ ...customerLinkContexts.contract(item.contractId), fromService: linkFrom }}
            newTab
          >
            {item.customerName}
          </CustomerLink>
        </b>
        <TierBadge tier={item.tier} termMonths={item.termMonths} />
        <Chip tone="na">สัญญา {item.contractNo}</Chip>
        {needsSetup ? (
          <Chip tone="pend">ยังไม่ระบุจำนวนสถานี</Chip>
        ) : (
          <>
            <Chip tone="na">
              <span className={STATION_TYPE_TAG}>IG</span> {inUseIndex(detail.stations).IG.size}
            </Chip>
            <Chip tone="na">
              <span className={STATION_TYPE_TAG}>IC</span> {inUseIndex(detail.stations).IC.size}
            </Chip>
          </>
        )}
        <Chip tone={agCount ? "pend" : "na"}>
          <span className={STATION_TYPE_TAG}>AG</span> {agCount}
          {agCount ? " ค้างติดตาม" : ""}
        </Chip>
      </div>

      <div className="flex flex-col gap-3 px-4 pb-2">
        {!canEditContract ? (
          <Alert variant="warn" title="สัญญานี้ปิดหรือยกเลิกแล้ว">
            เฉพาะ Host เท่านั้นที่แก้ได้ — บัญชีอื่นบันทึกไม่ได้
          </Alert>
        ) : null}
        {detail.stationsTruncated ? (
          <Alert variant="warn" title="รายการสถานีมากกว่า 1,000 แถว">
            หน้าจออ่านสถานีได้สูงสุด 1,000 แถว บางเลขอาจไม่พบ — แจ้งผู้ดูแลระบบ
          </Alert>
        ) : null}
        {readOnly && recorderWindow ? (
          <div data-testid="visit-read-only">
            <Alert variant="warn" title={READ_ONLY_VISIT_TITLE}>
              {readOnlyVisitBody(recorderWindow)}
            </Alert>
          </div>
        ) : null}

        {visitChoices.length > 0 ? (
          <div
            className={cx(SECTION, "flex flex-wrap items-center gap-2 py-2")}
            aria-label={postTerm ? "การเข้าหลังหมดสัญญาที่บันทึกแล้ว" : "การเข้าในเดือนนี้"}
          >
            <span className="text-[12.5px] text-fg-muted">{postTerm ? "บันทึกแล้ว (กดเพื่อแก้):" : "การเข้าในเดือนนี้:"}</span>
            {visitChoices.map((v, i) => (
              <Chip key={v.id} tone="info" selected={chosenVisitId === v.id} onClick={() => onChooseVisit(v.id)}>
                ครั้งที่ {i + 1} · {formatDmy(v.visitDate)}
                {v.makeupForMonth ? " · ชดเชย" : ""}
              </Chip>
            ))}
            {allowNewVisit ? (
              <Chip tone="na" selected={chosenVisitId === "new"} onClick={() => onChooseVisit("new")}>
                + การเข้าใหม่
              </Chip>
            ) : null}
          </div>
        ) : null}

        <fieldset disabled={readOnly} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        {showsEntrySwitch(form, single) ? (
          <VisitTypeSwitch mode={followUp ? "follow_up" : "routine"} onSelect={selectEntry} />
        ) : null}

        {followUp && showsNoRoutineWarning("follow_up", item.routineCountInMonth) ? (
          <Alert variant="warn" title="เดือนนี้ยังไม่มีบริการประจำเดือน">
            ใช่ติดตามผล AG อย่างเดียวจริงไหม — ถ้าเลือกผิด เดือนนี้จะตกบริการ{" "}
            <button type="button" onClick={() => selectEntry("routine")} className="cursor-pointer font-semibold text-accent-strong underline">
              กลับเป็นบริการประจำเดือน
            </button>
          </Alert>
        ) : null}

        {needsSetup ? (
          <StationSetup
            isRenew={isRenew}
            oldStations={detail.oldStations}
            setup={form.setup}
            plan={plan}
            showIssues={showIssues}
            onChange={(setup) => onChange({ setup })}
          />
        ) : null}

        <VisitHeader
          form={form}
          teams={teams}
          issues={issues}
          showIssues={showIssues}
          teamHint={teamHint}
          dateLabel={followUp ? "วันที่เข้าจริง (ตามใบงาน)" : undefined}
          showVisitTypeNote={!followUp}
          onChange={handleChange}
        />

        {followUp ? null : (
        <button
          type="button"
          data-tour="svc-allok"
          aria-pressed={form.normal}
          onClick={() => {
            // เงื่อนไขเดียวกับด่าน IG001 ของฐานข้อมูล (igIcNormal.ts)
            if (!form.normal && hasIgIcActivity(form)) {
              setErrorMsg("มีรายการพบปลวก/เปลี่ยนไม้/งานซ่อมอยู่ — ลบออกก่อนจึงกด “ปกติทั้งหมด” ได้");
              return;
            }
            setErrorMsg(null);
            onChange({ normal: !form.normal });
          }}
          className={cx(
            "flex w-full cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3 text-left",
            form.normal ? "border-ok bg-ok-soft" : "border-border-strong bg-surface hover:bg-surface-2",
          )}
        >
          <span
            aria-hidden="true"
            className={cx(
              "flex size-6 flex-none items-center justify-center rounded-md border-2 text-[14px] font-bold",
              form.normal ? "border-ok bg-ok text-accent-fg" : "border-border-strong text-transparent",
            )}
          >
            ✓
          </span>
          <span className="flex-1">
            <b className="block text-[15px]">IG / IC ปกติทั้งหมด</b>
            <small className="text-fg-muted">ไม่พบปลวก ไม่เปลี่ยนไม้ ไม่มีงานซ่อม · ไม่รวมกล่อง AG</small>
          </span>
          <span className={cx("text-[12.5px]", form.normal ? "font-semibold text-ok" : "text-fg-muted")}>
            {form.normal ? "กดแล้ว ✓" : "ยังไม่ได้กด"}
          </span>
        </button>
        )}

        {followUp ? null : (
          <>
            <FindingsSection
              form={effForm}
              total={points.total}
              stations={needsSetup ? detail.oldStations : detail.stations}
              onGoToAg={() => scrollTo("ag")}
              issues={issues}
              showIssues={showIssues}
              onChange={handleChange}
            />
            <WorksSection
              form={effForm}
              baseline={baseline}
              points={points}
              savedWorks={savedWorks}
              issues={issues}
              showIssues={showIssues}
              onChange={handleChange}
            />
          </>
        )}
        <AgSection
          mode={followUp ? "offround" : "round"}
          onAddPreExisting={() => handleChange({ ag: [...effForm.ag, newPreExistingPoint(newId())] })}
          form={effForm}
          stations={needsSetup ? detail.oldStations : detail.stations}
          history={detail.agHistory}
          issues={issues}
          showIssues={showIssues}
          onChange={handleChange}
        />
        </fieldset>
      </div>

      {/* แถบบันทึก */}
      <div data-sticky-savebar className="sticky bottom-0 flex flex-col gap-2 rounded-b-xl border-t border-border bg-surface px-4 py-3">
        {showIssues && issues.missing.length > 0 ? (
          <div role="alert" className="rounded-lg border border-danger bg-danger-soft px-3 py-2 text-[13px]">
            <b>
              บันทึกไม่ได้ — ยังขาด <small className="font-normal text-fg-muted">(กดเพื่อไปที่ช่อง)</small>
            </b>
            <ul className="m-0 mt-1 list-disc pl-5">
              {issues.missing.map((m) => (
                <li key={m.message}>
                  <button type="button" onClick={() => scrollTo(m.field)} className="cursor-pointer text-left text-danger underline">
                    {m.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {issues.warnings.map((w) => (
          <Alert key={w} variant="warn">
            {w}
          </Alert>
        ))}
        {errorMsg ? (
          <Alert variant="danger" title="บันทึกไม่สำเร็จ">
            {errorMsg}
          </Alert>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {single ? null : (
            <Button onClick={onPrev} aria-label="รายก่อนหน้า" title="รายก่อนหน้า" className="min-w-14" disabled={saving}>
              ←
            </Button>
          )}
          {readOnly ? null : (
          <Button variant="save" onClick={() => void save()} loading={saving}>
            {postTerm
              ? form.isExisting
                ? "บันทึกการแก้ไข"
                : "บันทึกบริการหลังหมดสัญญา"
              : makeupMonth
                ? "บันทึกบริการชดเชย"
                : followUp ? "บันทึกงานกล่อง + รายถัดไป" : "บันทึก + รายถัดไป"}
          </Button>
          )}
          {single ? null : (
            <Button onClick={onSkip} disabled={saving}>
              ข้าม
            </Button>
          )}
          {form.isExisting && !single && !readOnly ? (
            <Button variant="danger" className="ml-auto" onClick={() => setConfirmDelete(true)} disabled={saving}>
              ลบการเข้านี้
            </Button>
          ) : null}
        </div>
      </div>

      {confirmNormal ? (
        <ConfirmDialog
          title="ทุกจุดปกติใช่ไหม"
          message={confirmNormalMessage(item.customerName, item.contractNo, points.inUse.size)}
          confirmLabel="ใช่ ปกติทั้งหมด"
          cancelLabel="กลับไปกรอก"
          onConfirm={() => {
            setConfirmNormal(false);
            onChange({ normal: true });
            // ส่ง true เข้า save ตรงๆ — form ใน closure นี้ยังเป็นค่าก่อนติ๊ก
            void save(true);
          }}
          onCancel={() => setConfirmNormal(false)}
        />
      ) : null}

      {confirmSwitch ? (
        <ConfirmDialog
          title="สลับเป็น “ติดตามผล AG อย่างเดียว”?"
          message="ข้อมูล IG/IC ที่กรอกไว้ (ปกติทั้งหมด / พบปลวก / เปลี่ยนไม้ / งานซ่อม / ตรวจภายใน) จะไม่ถูกบันทึก · วันที่ ทีม เวลา และกล่อง AG ที่กรอกไว้ยังอยู่"
          confirmLabel="สลับ ทิ้งข้อมูล IG/IC"
          cancelLabel="ยกเลิก"
          danger
          onConfirm={() => {
            setConfirmSwitch(false);
            onChange(toFollowUpPatch(form));
          }}
          onCancel={() => setConfirmSwitch(false)}
        />
      ) : null}

      {confirmDelete ? (
        <ConfirmDialog
          title="ลบการเข้าบริการนี้?"
          message="ลบผลตรวจ ทีม และงานซ่อมของการเข้าครั้งนี้ทั้งหมด (สถานีที่ฝังใหม่ในการเข้านี้จะถูกลบ สถานีที่หาย/ถอนออกจะคืนสถานะเดิม) · ย้อนกลับไม่ได้ แต่ประวัติการแก้อยู่ในประวัติการแก้ไข"
          confirmLabel="ลบการเข้านี้"
          cancelLabel="ยกเลิก"
          danger
          onConfirm={remove}
          onCancel={() => setConfirmDelete(false)}
        />
      ) : null}
    </div>
  );
}

/** เติมข้อผิดพลาดการตั้งสถานี (ลูกค้าใหม่) เข้ารายการ "ยังขาด" */
function withSetupErrors<T extends { missing: { message: string; field: string }[] }>(issues: T, errors: readonly string[]): T {
  if (errors.length === 0) return issues;
  return { ...issues, missing: [...errors.map((message) => ({ message, field: "setup" })), ...issues.missing] };
}
