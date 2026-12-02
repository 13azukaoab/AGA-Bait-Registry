"use client";

/**
 * FileDialog — กล่องจัดการไฟล์แนบของ 1 สัญญา
 *
 * 2 โหมด:
 *   * "draft" (แถวยังไม่บันทึก): เลือก PDF สัญญาไว้ก่อน (เก็บในหน่วยความจำ) อัปโหลดหลังบันทึกแถว
 *   * "saved" (บันทึกแล้ว): PDF สัญญา (แนบ/เปลี่ยน/ลบ/เปิดดู) + Site plan หลายเวอร์ชัน
 *     (ต้องกรอกเหตุผลก่อนเลือกไฟล์ · ต้องมี PDF สัญญาก่อน · เก็บทุกเวอร์ชัน)
 *
 * กฎไฟล์: PDF สัญญารับ PDF อย่างเดียว · Site plan รับ PDF/PNG/JPG · ≤5 MB รับเลย ·
 *   5–10 MB บีบก่อน · >10 MB ปฏิเสธ (fileRules.ts) · สิทธิ์ตัดสินที่ RLS ของ DB/Storage
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { useRef, useState } from "react";

import { Alert, Button } from "@/components/ui";
import { formatDmyDateTime } from "@/lib/dates/dmy";

import { fetchContractFiles } from "./data";
import { downloadFileName, extensionOf } from "./downloadName";
import { NO_PDF_EXPLAIN, NO_PDF_TITLE, REASON_LABEL, REASON_PLACEHOLDER, sitePlanGate } from "./fileDialogHints";
import { FileDialogFooter, FileResultBanner, FileStatusChip } from "./FileDialogFooter";
import {
  deriveContractLabels,
  downloadHint,
  FOOTER_VARIANT,
  sizeText,
  type FooterVariant,
} from "./fileDialogView";
import {
  addSitePlan,
  deleteContractFile,
  downloadFile,
  openFile,
  prepareFile,
  putContractPdf,
} from "./files";
import { Modal } from "./Modal";
import type { ContractFileRow, PendingFile } from "./types";

type Props = {
  supabase: SupabaseClient;
  title: string;
  subtitle: string;
  onClose: () => void;
  /** เลขที่สัญญา/ชื่อลูกค้า ใช้ตั้งชื่อไฟล์ตอนดาวน์โหลด — ไม่ส่ง = แกะจาก title/subtitle ("ไฟล์แนบ · <เลขที่>" / ชื่อลูกค้า) */
  contractNo?: string;
  customerName?: string;
  /** แบบปุ่มท้ายกล่อง ก/ข/ค — ไม่ส่ง = ค่าคงที่ FOOTER_VARIANT ใน fileDialogView.ts */
  footerVariant?: FooterVariant;
} & (
  | {
      mode: "draft";
      pending: PendingFile | null;
      onPick: (file: PendingFile | null) => void;
    }
  | {
      mode: "saved";
      contractId: string;
      files: ContractFileRow[];
      /** เรียกหลังไฟล์เปลี่ยน เพื่อให้หน้าโหลดข้อมูลใหม่ */
      onChanged: () => void;
      /** สัญญาปิดแล้ว — ไฟล์ถูกล็อก (trigger ใน DB) ปิดปุ่มแนบ/เปลี่ยน/ลบ เหลือเปิดดูอย่างเดียว */
      locked?: boolean;
      /** เหตุผลที่ล็อก (แสดงในกล่องเตือนและ tooltip ปุ่ม) — ไม่ส่ง = ใช้ข้อความ "สัญญาปิดแล้ว" */
      lockedReason?: string;
    }
);

const dateText = (iso: string) => formatDmyDateTime(iso) || iso;

export function FileDialog(props: Props) {
  const { supabase, title, subtitle, onClose } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  /** saved: เพิ่งอัปโหลดสำเร็จในรอบนี้ (ใช้แสดงแบนเนอร์เขียว) */
  const [justUploaded, setJustUploaded] = useState(false);
  /** งานที่ลองใหม่ได้หลังล้มเหลว (เก็บไฟล์ที่เพิ่งเลือกไว้) */
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [reason, setReason] = useState("");
  const [files, setFiles] = useState<ContractFileRow[]>(
    props.mode === "saved" ? props.files : [],
  );

  const pdf = files.find((f) => f.kind === "contract_pdf") ?? null;
  const locked = props.mode === "saved" && props.locked === true;
  const lockedReason =
    (props.mode === "saved" ? props.lockedReason : undefined) ?? "สัญญาปิดแล้ว ไฟล์ถูกล็อก เปิดดูได้อย่างเดียว";
  const sitePlans = files.filter((f) => f.kind === "site_plan");
  const pdfInput = useRef<HTMLInputElement | null>(null);
  const reasonInput = useRef<HTMLInputElement | null>(null);
  const gate = sitePlanGate({ hasPdf: pdf !== null, reason, locked, busy });

  const variant = props.footerVariant ?? FOOTER_VARIANT;
  const derived = deriveContractLabels(title, subtitle);
  const contractNo = props.contractNo ?? derived.contractNo;
  const customerName = props.customerName ?? derived.customerName;
  const heldFile = props.mode === "draft" ? props.pending : null;
  const hasFile = props.mode === "draft" ? heldFile !== null : files.length > 0;
  const dlName = (f: ContractFileRow) =>
    downloadFileName({
      contractNo,
      customerName,
      kind: f.kind,
      version: f.kind === "site_plan" ? f.version : null,
      ext: extensionOf(f.fileName) || (f.kind === "contract_pdf" ? "pdf" : ""),
    });

  async function refresh(contractId: string) {
    const res = await fetchContractFiles(supabase, contractId);
    if (res.error) {
      // รายการในกล่องอาจไม่ตรงความจริง — บอกผู้ใช้ ไม่ปล่อยให้เห็นรายการเก่าเงียบๆ
      setError("ทำรายการแล้ว แต่โหลดรายการไฟล์ล่าสุดไม่สำเร็จ ปิดกล่องแล้วรีเฟรชหน้า");
    } else {
      setFiles(res.files);
    }
    if (props.mode === "saved") props.onChanged();
  }

  /** รันงานไฟล์พร้อมสถานะ busy/error รวมที่เดียว */
  async function run(
    job: () => Promise<{ ok: boolean; error?: string; warning?: string }>,
    done: string,
  ) {
    setBusy(true);
    setError(null);
    setInfo(null);
    setWarning(null);
    setJustUploaded(false);
    setRetry(null);
    const res = await job();
    setBusy(false);
    if (!res.ok) setError(res.error ?? "ทำรายการไม่สำเร็จ");
    else {
      setInfo(done);
      setWarning(res.warning ?? null);
    }
    return res.ok;
  }

  async function pickPdf(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    setJustUploaded(false);
    setRetry(null);
    const prep = await prepareFile("contract_pdf", file);
    if (!prep.ok) {
      setBusy(false);
      setError(prep.error);
      setRetry(() => () => void pickPdf(file));
      return;
    }
    if (props.mode === "draft") {
      setBusy(false);
      props.onPick(prep.pending);
      setInfo(
        prep.pending.wasCompressed
          ? "แนบไว้แล้ว (บีบไฟล์ให้แล้ว) แต่ยังไม่บันทึก — กดปุ่ม 'บันทึกเข้าทะเบียน' ด้านล่างตาราง เพื่อบันทึกจริง"
          : "แนบไว้แล้ว ยังไม่บันทึก — กดปุ่ม 'บันทึกเข้าทะเบียน' ด้านล่างตาราง เพื่อบันทึกจริง",
      );
      return;
    }
    const contractId = props.contractId;
    const ok = await run(
      () =>
        putContractPdf(
          supabase,
          contractId,
          prep.pending,
          pdf ? { id: pdf.id, storagePath: pdf.storagePath } : null,
        ),
      pdf ? "เปลี่ยนไฟล์สัญญาแล้ว" : "แนบไฟล์สัญญาแล้ว",
    );
    if (ok) {
      setJustUploaded(true);
      await refresh(contractId);
    } else {
      setRetry(() => () => void pickPdf(file));
    }
  }

  async function pickSitePlan(file: File | undefined) {
    if (!file || props.mode !== "saved") return;
    const contractId = props.contractId;
    setBusy(true);
    setError(null);
    setInfo(null);
    setJustUploaded(false);
    setRetry(null);
    const prep = await prepareFile("site_plan", file);
    if (!prep.ok) {
      setBusy(false);
      setError(prep.error);
      setRetry(() => () => void pickSitePlan(file));
      return;
    }
    const ok = await run(
      () => addSitePlan(supabase, contractId, reason, prep.pending),
      "เพิ่ม Site plan เวอร์ชันใหม่แล้ว",
    );
    if (ok) {
      setReason("");
      setJustUploaded(true);
      await refresh(contractId);
    } else {
      setRetry(() => () => void pickSitePlan(file));
    }
  }

  async function remove(file: ContractFileRow) {
    if (props.mode !== "saved") return;
    const label = file.kind === "contract_pdf" ? "ไฟล์สัญญา" : `Site plan v${file.version}`;
    if (!window.confirm(`ลบ${label} (${file.fileName}) ?\nลบแล้วเอากลับคืนไม่ได้`)) return;
    const contractId = props.contractId;
    const ok = await run(() => deleteContractFile(supabase, file), `ลบ${label}แล้ว`);
    if (ok) await refresh(contractId);
  }

  async function view(file: ContractFileRow) {
    const res = await openFile(supabase, file.storagePath);
    if (!res.ok) setError(res.error);
  }

  async function download(file: ContractFileRow) {
    const res = await downloadFile(supabase, file.storagePath, dlName(file));
    if (!res.ok) setError(res.error);
  }

  const statusText = busy
    ? "กำลังทำงาน…"
    : error
      ? "ยังไม่สำเร็จ"
      : !hasFile
        ? "ยังไม่มีไฟล์"
        : props.mode === "draft"
          ? "รอบันทึก · ยังไม่ได้เก็บเข้าระบบ"
          : "✓ อัปโหลดแล้ว";
  // แบบ ค: แบนเนอร์ผลลัพธ์แทนข้อความ info เดิม (กันซ้ำ)
  const bannerShown =
    variant === "c" && (busy || (!error && (props.mode === "draft" ? heldFile !== null : justUploaded)));

  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose}>
      <div className="flex flex-col gap-4 text-[13px]">
        <FileResultBanner
          variant={variant}
          mode={props.mode}
          busy={busy}
          error={error}
          hasHeldFile={heldFile !== null}
          justUploaded={justUploaded}
        />
        {error ? (
          <Alert variant="danger">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">{error}</span>
              {retry ? (
                <Button size="sm" className="min-h-11" onClick={retry} disabled={busy}>
                  ลองใหม่
                </Button>
              ) : null}
            </div>
          </Alert>
        ) : null}
        {info && !bannerShown ? <Alert variant="ok">{info}</Alert> : null}
        {warning ? <Alert variant="warn">{warning}</Alert> : null}
        {locked ? (
          <Alert variant="warn">{lockedReason}</Alert>
        ) : null}

        {props.mode === "saved" && !pdf && !locked ? (
          <Alert variant="warn">
            <div className="flex flex-col gap-2">
              <b>{NO_PDF_TITLE}</b>
              <span>{NO_PDF_EXPLAIN}</span>
              <Button
                size="sm"
                variant="primary"
                className="min-h-11 w-fit"
                disabled={busy}
                onClick={() => {
                  pdfInput.current?.scrollIntoView({ block: "center" });
                  pdfInput.current?.click();
                }}
              >
                เลือกไฟล์ PDF สัญญา (สัญญา + Site plan)
              </Button>
            </div>
          </Alert>
        ) : null}

        <section aria-labelledby="fd-pdf" className="flex flex-col gap-2">
          <h3 id="fd-pdf" className="m-0 text-[13px] font-semibold">
            PDF สัญญา + Site plan <span className="font-normal text-fg-muted">(ไฟล์เดียว · PDF เท่านั้น)</span>
          </h3>

          {props.mode === "draft" ? (
            props.pending ? (
              <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2">
                <span className="num min-w-0 break-all">
                  {props.pending.file.name} · {sizeText(props.pending.file.size)}
                  {props.pending.wasCompressed ? " · บีบแล้ว" : ""}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <FileStatusChip mode="draft" busy={false} error={false} />
                  <span className="flex-1" />
                  <Button size="sm" className="min-h-11" disabled title={downloadHint("draft", "")}>
                    ⬇ ดาวน์โหลด
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    className="min-h-11"
                    onClick={() => props.onPick(null)}
                    disabled={busy}
                  >
                    เอาออก
                  </Button>
                </div>
                <p className="m-0 text-[11.5px] text-fg-muted">{downloadHint("draft", "")}</p>
              </div>
            ) : (
              <p className="m-0 text-fg-muted">ยังไม่ได้เลือกไฟล์ — แนบทีหลังได้ ไม่บล็อกการบันทึกแถว</p>
            )
          ) : pdf ? (
            <FileLine
              file={pdf}
              onView={view}
              onDownload={download}
              onRemove={remove}
              busy={busy}
              locked={locked}
              lockedReason={lockedReason}
              dlName={dlName(pdf)}
            />
          ) : (
            <p className="m-0 text-fg-muted">ยังไม่ได้แนบไฟล์สัญญา</p>
          )}

          <label className="inline-flex w-fit cursor-pointer items-center rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-[12.5px] hover:bg-surface-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
              title={locked ? lockedReason : undefined}>
            {props.mode === "draft"
              ? props.pending
                ? "เลือกไฟล์ใหม่"
                : "เลือกไฟล์ PDF"
              : pdf
                ? "เปลี่ยนไฟล์ PDF"
                : "เลือกไฟล์ PDF"}
            <input
              ref={pdfInput}
              type="file"
              accept="application/pdf"
              className="sr-only"
              disabled={busy || locked}
              onChange={(e) => {
                void pickPdf(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <p className="m-0 text-[11.5px] text-fg-muted">
            PDF ต้องไม่เกิน 5 MB — ถ้าใหญ่กว่าให้สแกนใหม่ที่ 150–200 dpi แบบขาวดำหรือเทา
          </p>
        </section>

        {props.mode === "saved" ? (
          <section aria-labelledby="fd-sp" className="flex flex-col gap-2 border-t border-border pt-3">
            <h3 id="fd-sp" className="m-0 text-[13px] font-semibold">
              อัปเดต Site plan <span className="font-normal text-fg-muted">(แก้ตอนติดตั้ง · เก็บทุกเวอร์ชัน)</span>
            </h3>

            {sitePlans.length === 0 ? (
              <p className="m-0 text-fg-muted">ยังไม่มีการอัปเดต Site plan</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {sitePlans.map((f) => (
                  <li key={f.id} className="rounded-lg border border-border px-3 py-2">
                    <FileLine
                      file={f}
                      onView={view}
                      onDownload={download}
                      onRemove={remove}
                      busy={busy}
                      locked={locked}
                      lockedReason={lockedReason}
                      dlName={dlName(f)}
                    />
                  </li>
                ))}
              </ul>
            )}

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-fg">{REASON_LABEL}</span>
              <input
                ref={reasonInput}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={120}
                placeholder={REASON_PLACEHOLDER}
                disabled={!pdf || busy || locked}
                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-fg placeholder:text-fg-faint disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-accent"
              />
            </label>
            <label className="inline-flex w-fit cursor-pointer items-center rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-[12.5px] hover:bg-surface-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
              title={locked ? lockedReason : undefined}>
              {gate.label}
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                className="sr-only"
                disabled={gate.disabled}
                onChange={(e) => {
                  void pickSitePlan(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            {pdf && !locked && reason.trim() === "" ? (
              <button
                type="button"
                className="w-fit text-[11.5px] text-accent underline"
                onClick={() => reasonInput.current?.focus()}
              >
                ไปพิมพ์เหตุผล
              </button>
            ) : null}
          </section>
        ) : null}

        {busy && variant !== "c" ? (
          <p role="status" className="m-0 text-fg-muted">
            กำลังดำเนินการ…
          </p>
        ) : null}

        <FileDialogFooter
          variant={variant}
          mode={props.mode}
          hasFile={hasFile}
          busy={busy}
          hasError={error !== null}
          canRetry={retry !== null}
          justUploaded={justUploaded}
          statusText={statusText}
          onClose={onClose}
          onRetry={() => retry?.()}
        />
      </div>
    </Modal>
  );
}

function FileLine({
  file,
  onView,
  onDownload,
  onRemove,
  busy,
  locked,
  lockedReason,
  dlName,
}: {
  file: ContractFileRow;
  onView: (f: ContractFileRow) => void;
  onDownload: (f: ContractFileRow) => void;
  onRemove: (f: ContractFileRow) => void;
  busy: boolean;
  locked: boolean;
  lockedReason: string;
  /** ชื่อที่ไฟล์จะถูกบันทึกเมื่อดาวน์โหลด */
  dlName: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {file.kind === "site_plan" ? (
          <span className="font-semibold">
            v{file.version}
            {file.isCurrent ? " (ปัจจุบัน)" : ""}
          </span>
        ) : null}
        <span className="num min-w-0 break-all">{file.fileName}</span>
        <span className="num text-fg-muted">
          {sizeText(file.sizeBytes)}
          {file.wasCompressed ? " · บีบแล้ว" : ""} · {dateText(file.uploadedAt)}
        </span>
        <span className="flex-1" />
        <FileStatusChip mode="saved" busy={false} error={false} sizeBytes={file.sizeBytes} />
        <Button size="sm" className="min-h-11" onClick={() => onView(file)} disabled={busy}>
          เปิดดู
        </Button>
        <Button size="sm" variant="primary" className="min-h-11" onClick={() => onDownload(file)} disabled={busy}>
          ⬇ ดาวน์โหลด
        </Button>
        <Button
          size="sm"
          variant="danger"
          className="min-h-11"
          onClick={() => onRemove(file)}
          disabled={busy || locked}
          title={locked ? lockedReason : undefined}
        >
          ลบ
        </Button>
      </div>
      <p className="m-0 text-[11.5px] text-fg-muted [overflow-wrap:anywhere]">{downloadHint("saved", dlName)}</p>
      {file.reason ? <p className="m-0 text-[12px] text-fg-muted">เหตุผล: {file.reason}</p> : null}
    </div>
  );
}
