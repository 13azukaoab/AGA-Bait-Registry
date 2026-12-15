"use client";

/**
 * MoveBranchDialog — กล่องยืนยัน "ย้ายสาขาลูกค้า" ตอนกดบันทึกแถวที่แก้สาขา (M70)
 *
 * Logic summary:
 *   * ย้ายทั้งลูกค้า → ทุกสัญญาของลูกค้ารายนี้เปลี่ยนสาขาตาม (บอกชัดในกล่อง) · ต้องใส่เหตุผล 1–500 ตัวอักษร
 *   * การเรียก RPC อยู่ที่หน้าหลัก (`onConfirm`) — กล่องนี้แค่เก็บเหตุผลและแสดงผล/error ที่ `describeMoveError` แปลมา
 *   * MV002 (มีข้อมูลในเดือนที่ปิดแล้ว): เจ้าของ/OM เห็นคำเตือน + ปุ่ม "ยืนยันย้ายต่อ" (ส่ง p_force) · แอดมินเห็นแค่ข้อความให้ไปขอเจ้าของ
 *   * MV003 (ชื่อซ้ำในสาขาปลายทาง): แสดงชื่อลูกค้าที่ชนกัน ย้ายต่อไม่ได้
 *   * ปุ่มกดได้เฉพาะตอนไม่ busy · สีใช้ token เท่านั้น
 */
import { useId, useState } from "react";

import { Alert, Button } from "@/components/ui";

import {
  MOVE_FORCE_WARNING,
  MOVE_REASON_MAX,
  MOVE_SCOPE_NOTICE,
  validateMoveReason,
  type MoveFailure,
} from "./branchGuard";
import { Modal } from "./Modal";

export function MoveBranchDialog({
  contractNo,
  customerName,
  fromName,
  toName,
  busy,
  failure,
  willSaveOtherChanges,
  onConfirm,
  onClose,
}: {
  contractNo: string;
  customerName: string;
  fromName: string;
  toName: string;
  busy: boolean;
  failure: MoveFailure | null;
  /** แถวนี้มีการแก้ช่องอื่นด้วย → หลังย้ายสำเร็จจะบันทึกส่วนที่เหลือต่อ */
  willSaveOtherChanges: boolean;
  onConfirm: (reason: string, force: boolean) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const reasonId = useId();
  const reasonError = validateMoveReason(reason);
  const needForce = failure?.kind === "closed_months" && failure.canForce === true;
  // MV002 ของแอดมิน / MV003 / ไม่มีสิทธิ์ = ย้ายต่อไม่ได้ ต้องกลับไปแก้ที่ต้นเหตุ
  const blocked =
    failure !== null &&
    (failure.kind === "duplicate" ||
      failure.kind === "forbidden" ||
      failure.kind === "not_found" ||
      failure.kind === "branch_not_allowed" ||
      (failure.kind === "closed_months" && !failure.canForce));

  function submit(force: boolean) {
    setTouched(true);
    if (reasonError || busy) return;
    onConfirm(reason.trim(), force);
  }

  return (
    <Modal
      title="ย้ายสาขาลูกค้า"
      subtitle={`สัญญา ${contractNo} · ${customerName}`}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
          <Button size="sm" onClick={onClose} disabled={busy}>
            ยกเลิก
          </Button>
          {needForce ? (
            <Button size="sm" variant="primary" loading={busy} onClick={() => submit(true)}>
              ยืนยันย้ายต่อ (เดือนที่ปิดแล้ว)
            </Button>
          ) : (
            <Button size="sm" variant="primary" loading={busy} disabled={blocked} onClick={() => submit(false)}>
              ยืนยันย้ายสาขา
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-[13px]">
        <p className="m-0">
          ย้ายลูกค้า <b>{customerName}</b> จากสาขา <b>{fromName}</b> ไปสาขา <b>{toName}</b>
        </p>
        <Alert variant="warn">
          {MOVE_SCOPE_NOTICE}
          {willSaveOtherChanges ? " · ย้ายสำเร็จแล้วระบบจะบันทึกส่วนที่แก้อื่นของสัญญานี้ต่อทันที" : ""}
        </Alert>

        <div className="flex flex-col gap-1">
          <label htmlFor={reasonId} className="text-[11px] text-fg-muted">
            เหตุผลที่ย้ายสาขา (จำเป็น · ไม่เกิน {MOVE_REASON_MAX} ตัวอักษร)
          </label>
          <textarea
            id={reasonId}
            autoFocus
            value={reason}
            maxLength={MOVE_REASON_MAX}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={touched && reasonError ? true : undefined}
            placeholder="เช่น ลูกค้าลงสาขาผิดตอนเปิดงาน"
            className="min-h-20 w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-fg placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-accent"
          />
          {touched && reasonError ? <p className="m-0 text-[12px] text-danger">{reasonError}</p> : null}
        </div>

        {failure ? (
          <Alert variant={failure.kind === "closed_months" && failure.canForce ? "warn" : "danger"}>
            {failure.message}
            {failure.kind === "closed_months" && failure.canForce ? (
              <>
                <br />
                <b>{MOVE_FORCE_WARNING}</b> — กด “ยืนยันย้ายต่อ” ถ้าต้องการย้ายจริง
              </>
            ) : null}
          </Alert>
        ) : null}
      </div>
    </Modal>
  );
}
