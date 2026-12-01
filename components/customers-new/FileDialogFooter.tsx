/**
 * FileDialogFooter — ส่วนแสดงผลของกล่องไฟล์แนบ: ปุ่มท้ายกล่อง · แบนเนอร์ผลลัพธ์ · ป้ายสถานะรายไฟล์
 * ตัดสินข้อความที่ `fileDialogView.ts` (pure) — ไฟล์นี้แค่วาด · ใช้ token สีเท่านั้น ปุ่มสูง ≥ 44px
 */
import { Chip } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import {
  bannerKind,
  DRAFT_BANNER_BODY,
  DRAFT_BANNER_TITLE,
  fileChipView,
  footerView,
  SAVED_BANNER_BODY,
  SAVED_BANNER_TITLE,
  type BannerInput,
  type FooterInput,
  type FooterTone,
} from "./fileDialogView";

const TONE_CLASS: Record<FooterTone, string> = {
  primary: "border-accent bg-accent text-accent-fg hover:bg-accent-strong",
  ok: "border-ok bg-ok text-accent-fg hover:opacity-90",
  warn: "border-warn bg-warn-soft text-warn hover:opacity-90",
  danger: "border-danger bg-danger text-accent-fg hover:opacity-90",
  neutral: "border-border-strong bg-surface text-fg hover:bg-surface-2",
};

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3.5 flex-none animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
    />
  );
}

/** แถบปุ่มท้ายกล่อง (sticky ท้ายพื้นที่เลื่อนของ Modal) */
export function FileDialogFooter({
  onClose,
  onRetry,
  statusText,
  ...input
}: FooterInput & {
  onClose: () => void;
  onRetry: () => void;
  /** ข้อความสถานะข้างปุ่ม (ใช้กับแบบ ก) */
  statusText?: string;
}) {
  const view = footerView(input);
  const wide = input.variant === "b" || view.label.length > 12;
  return (
    <div
      data-footer-variant={input.variant}
      className={cx(
        "sticky bottom-0 z-10 -mx-4 -mb-3 mt-4 flex flex-wrap items-center gap-3 border-t border-border bg-surface-2 px-4 py-3",
        wide && "flex-col items-stretch",
      )}
    >
      {input.variant === "a" && statusText ? (
        <p role="status" className="m-0 min-w-0 flex-1 text-[13px] text-fg-muted">
          {statusText}
        </p>
      ) : (
        <span className="flex-1" />
      )}
      <button
        type="button"
        disabled={view.disabled}
        onClick={view.action === "retry" ? onRetry : onClose}
        className={cx(
          "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border px-6 text-[14px] font-semibold",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          "disabled:cursor-not-allowed disabled:opacity-60",
          TONE_CLASS[view.tone],
        )}
      >
        {input.busy && input.variant === "b" ? <Spinner /> : null}
        {view.label}
      </button>
    </div>
  );
}

/** แบนเนอร์ผลลัพธ์ด้านบนของกล่อง (แบบ ค) · role=status อ่านให้ผู้ใช้โปรแกรมอ่านจอ */
export function FileResultBanner(props: BannerInput) {
  const kind = bannerKind(props);
  if (!kind) return null;
  const base = "flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-[13px]";
  if (kind === "saved") {
    return (
      <div role="status" data-banner="saved" className={cx(base, "bg-ok-soft text-ok")}>
        <span aria-hidden="true" className="text-[18px] leading-none">✓</span>
        <span>
          <b>{SAVED_BANNER_TITLE}</b>
          <br />
          {SAVED_BANNER_BODY}
        </span>
      </div>
    );
  }
  if (kind === "draft") {
    return (
      <div role="status" data-banner="draft" className={cx(base, "bg-warn-soft text-warn")}>
        <span aria-hidden="true" className="text-[18px] leading-none">!</span>
        <span>
          <b>{DRAFT_BANNER_TITLE}</b>
          <br />
          {DRAFT_BANNER_BODY}
        </span>
      </div>
    );
  }
  return (
    <div role="status" data-banner="busy" className={cx(base, "bg-accent-soft text-accent")}>
      <Spinner />
      <span>
        <b>{props.mode === "draft" ? "กำลังเตรียมไฟล์" : "กำลังอัปโหลด"}</b>
        <br />
        กรุณารอสักครู่ อย่าปิดหน้านี้
      </span>
    </div>
  );
}

/** ป้ายสถานะรายไฟล์ */
export function FileStatusChip(props: { mode: "draft" | "saved"; busy: boolean; error: boolean; sizeBytes?: number }) {
  const v = fileChipView(props);
  const tone = v.state === "uploaded" ? "ok" : v.state === "pending_save" ? "pend" : v.state === "error" ? "miss" : "info";
  return (
    <Chip tone={tone}>
      {v.state === "uploading" ? <Spinner /> : null}
      {v.text}
    </Chip>
  );
}
