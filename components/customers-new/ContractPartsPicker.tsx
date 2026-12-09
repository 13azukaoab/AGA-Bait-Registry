"use client";

/**
 * ContractPartsPicker — ช่องเลือกไฟล์สัญญาหลายไฟล์ (PDF / JPG / PNG) ในกล่องไฟล์แนบ
 *
 * Logic summary:
 *   * ลากไฟล์มาวาง หรือกดปุ่มเลือก (เลือกได้ทีละหลายไฟล์ · มือถือเลือกจากแกลเลอรี/ถ่ายรูปได้)
 *   * รายการเรียงตามลำดับหน้าที่จะรวม · จัดลำดับด้วยการลาก (เมาส์) หรือปุ่ม ▲▼ (มือถือ/คีย์บอร์ด) · ลบรายตัวได้
 *   * รูป = 1 หน้า (มีภาพย่อ) · PDF = ทั้งไฟล์ (แสดงจำนวนหน้า) — คอมโพเนนต์นี้ไม่รวมไฟล์เอง
 *     แค่แจ้ง parent (FileDialog) ซึ่งเรียก `buildContractPdf` แล้วเก็บผลเป็น PendingFile ไฟล์เดียว
 */
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui";

import { PdfIcon } from "./PdfIcon";
import { INPUT_ACCEPT } from "./mergeContract";
import { sizeText } from "./fileDialogView";

export interface PartItem {
  id: string;
  file: File;
  /** จำนวนหน้า (PDF = จำนวนหน้าจริง · รูป = 1) */
  pages: number;
}

function Thumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  if (!file.type.startsWith("image/")) {
    return (
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-border bg-surface-2" aria-hidden="true">
        <PdfIcon />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- ภาพย่อจาก blob URL ในเครื่อง ไม่ผ่าน next/image
    <img src={url ?? undefined} alt="" className="h-12 w-12 shrink-0 rounded border border-border object-cover" />
  );
}

type Props = {
  items: readonly PartItem[];
  busy: boolean;
  locked: boolean;
  lockedReason?: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onAdd: (files: File[]) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (id: string) => void;
};

export function ContractPartsPicker({ items, busy, locked, lockedReason, inputRef, onAdd, onMove, onRemove }: Props) {
  const [over, setOver] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const disabled = busy || locked;
  const dropRef = useRef<HTMLDivElement | null>(null);

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={dropRef}
        onDragOver={(e) => {
          if (disabled || !hasFiles(e)) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (disabled || !hasFiles(e)) return;
          e.preventDefault();
          setOver(false);
          onAdd(Array.from(e.dataTransfer.files));
        }}
        className={`flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-3 py-4 text-center ${
          over ? "border-accent bg-surface-2" : "border-border-strong"
        } ${disabled ? "opacity-60" : ""}`}
        data-testid="contract-dropzone"
      >
        <p className="m-0 text-[12.5px] text-fg-muted">
          ลากไฟล์สัญญามาวางที่นี่ (PDF · JPG · PNG) — เลือกได้หลายไฟล์พร้อมกัน
        </p>
        <label
          className="inline-flex cursor-pointer items-center rounded-lg border border-border-strong bg-surface px-3 py-1.5 min-h-11 text-[12.5px] hover:bg-surface-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
          title={locked ? lockedReason : undefined}
        >
          {items.length === 0 ? "เลือกไฟล์สัญญา" : "+ เพิ่มไฟล์"}
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={INPUT_ACCEPT}
            className="sr-only"
            disabled={disabled}
            onChange={(e) => {
              onAdd(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </label>
      </div>

      {items.length > 0 ? (
        <ol className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="ไฟล์สัญญาตามลำดับหน้า">
          {items.map((it, i) => (
            <li
              key={it.id}
              draggable={!disabled}
              onDragStart={(e) => {
                setDragFrom(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i));
              }}
              onDragOver={(e) => {
                if (dragFrom !== null && !hasFiles(e)) e.preventDefault();
              }}
              onDrop={(e) => {
                if (dragFrom === null || hasFiles(e)) return;
                e.preventDefault();
                if (dragFrom !== i) onMove(dragFrom, i);
                setDragFrom(null);
              }}
              onDragEnd={() => setDragFrom(null)}
              className={`flex items-center gap-2 rounded-lg border border-border bg-surface px-2 py-1.5 ${
                dragFrom === i ? "opacity-50" : ""
              } ${disabled ? "" : "cursor-grab"}`}
              data-testid="contract-part"
            >
              <span className="num w-5 shrink-0 text-center text-[12px] text-fg-muted">{i + 1}</span>
              <Thumb file={it.file} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="num min-w-0 break-all text-[12.5px]">{it.file.name}</span>
                <span className="text-[11.5px] text-fg-muted">
                  {it.file.type === "application/pdf" ? `PDF · ${it.pages} หน้า` : "รูป · 1 หน้า"} · {sizeText(it.file.size)}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <Button
                  size="sm"
                  className="min-h-11 min-w-11"
                  aria-label={`เลื่อน ${it.file.name} ขึ้น`}
                  disabled={disabled || i === 0}
                  onClick={() => onMove(i, i - 1)}
                >
                  ▲
                </Button>
                <Button
                  size="sm"
                  className="min-h-11 min-w-11"
                  aria-label={`เลื่อน ${it.file.name} ลง`}
                  disabled={disabled || i === items.length - 1}
                  onClick={() => onMove(i, i + 1)}
                >
                  ▼
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  className="min-h-11"
                  aria-label={`เอา ${it.file.name} ออก`}
                  disabled={disabled}
                  onClick={() => onRemove(it.id)}
                >
                  เอาออก
                </Button>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
