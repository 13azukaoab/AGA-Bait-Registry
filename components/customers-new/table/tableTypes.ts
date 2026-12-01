/** ชนิดข้อมูลร่วมของตารางเปิดงาน (state ของแถวที่กำลังแก้ / เป้าหมายกล่องโต้ตอบ / props ของแถวกรอก) */
import type { checkDraft } from "../draftRow";
import type { DraftRow } from "../types";

/**
 * แถวที่กำลังแก้: `draft` = ค่าที่กำลังพิมพ์ · `original` = ค่าตอนกดแก้ (ไว้เทียบว่าแก้อะไรหรือยัง)
 * `expectedUpdatedAt` = เวลาแก้ล่าสุดของสัญญาตอนกดแก้ (ส่งเป็น `p_expected_updated_at` — M12 กันเขียนทับ)
 * `conflict` = บันทึกแล้วเจอ AG008 (มีคนแก้ไปก่อน) → แสดงปุ่ม "โหลดแถวใหม่"
 */
export type EditState = { draft: DraftRow; original: DraftRow; expectedUpdatedAt: string; conflict: boolean };

/** กล่องค้นหาสัญญาเก่าเปิดได้เฉพาะแถวใหม่ — แถวที่บันทึกแล้วล็อกการผูก (M23 / AG009) */
export type RenewalTarget = { kind: "draft"; key: string };

export type FileTarget =
  | { kind: "saved"; contractId: string }
  | { kind: "draft"; key: string }
  | null;

export type DraftErr = (
  f:
    | "contractNo"
    | "customerName"
    | "saleName"
    | "branch"
    | "startDate"
    | "endDate"
    | "mailDate"
    | "serviceDate"
    | "renewLink"
    | "renewReason"
    | "value",
) => boolean;

/** ปุ่ม บันทึก/ยกเลิก ของแถวที่กำลังแก้ (มีเฉพาะ mode="edit") */
export type EditingControls = {
  saving: boolean;
  /** ยังไม่ได้แก้อะไร — ปิดปุ่มบันทึก (ไม่ส่งคำสั่งเปล่าที่จะลงประวัติโดยไม่มีอะไรเปลี่ยน) */
  unchanged: boolean;
  onSave: () => void;
  onCancel: () => void;
  /** บันทึกแล้วเจอ AG008 (มีคนแก้ไปก่อน) — แสดงปุ่ม "โหลดแถวใหม่" */
  conflict: boolean;
  reloading: boolean;
  onReload: () => void;
};

export type DraftCheck = ReturnType<typeof checkDraft>;
