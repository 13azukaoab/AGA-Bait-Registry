"use client";

/**
 * FindingsSection — หมวด "พบปลวก" และ "เปลี่ยนไม้ล่อ" (IG/IC · กรอกแบบ exception ตั้งต้นว่าทุกจุดปกติ)
 *
 *   * พบปลวก: แต่ละแถวเลือก "จุดที่พบ" = [สถานี IG/IC (ค่าตั้งต้น)] [ในอาคาร] [นอกอาคาร] (offstation.ts · v0.14.4)
 *       - นอกสถานี: ไม่มีเลขจุด · ตำแหน่ง (ต้นไม้/รั้ว-ไม้/ผนัง-วงกบ/อื่นๆ) + หมายเหตุ ≤ 80 + ชนิดปลวก · สวน = เคมีผง N จุด (รวมเข้ายอด)
 *         · ใต้ดิน = ปุ่ม "ติดตั้งกล่อง AG ที่จุดนี้" (เพิ่มงานติดกล่อง S + ผูกกับแถวนี้) · ไม่นับ F · ไม่ขึ้น Dashboard
 *       - ชิปสรุป: ที่สถานี แยกจาก "นอกสถานี X จุด" · เคมีผงรวม = สถานี + นอกสถานี
 *
 *   * เลขที่กรอก = "เลขจุดตามการ์ดงานระบบเหยื่อ" (การ์ดนับต่อกันทุกชนิด 1..รวม) + ชนิด IG/IC ตามที่เลือกในแถว
 *   * พบปลวก: ชนิด IG/IC + เลขจุด + ชนิดปลวก · 1 แถว = ชนิดเดียว (IG หรือ IC ห้ามปน) ใส่ได้หลายจุด "12, 14, 20-22"
 *       ทุกจุดในแถวได้ค่าเดียวกัน (ชนิดปลวก/เหยื่อ/เคมีผง) · แสดง "N จุด × X ก. = Y ก." (ตอนบันทึกแตกเป็นผลตรวจแถวต่อจุด)
 *       - ปลวกใต้ดิน (ชิปสีฟ้า) = ใส่เหยื่อ (0–200 หรือมากกว่า 200 พิมพ์เอง หาร 50) + % การกินเหยื่อ (ไม่บังคับ)
 *       - ปลวกสวน = เคมีผง จำนวนจุด ≥ 1 → แปลงกรัม 0.3 ก./จุด
 *   * เปลี่ยนไม้: ชนิด + เลขจุด (หลายเลข/ช่วง "3, 5, 8-12") → ไม้ IG ×2 · IC ×1 ชิ้น (คำนวณเอง)
 *       + แถว "ไม่ทราบจุด" กรอกจำนวน "ชิ้น" ของ IG / IC (หน่วยตั้งที่ TIMBER_UNKNOWN_UNIT ใน pointText.ts)
 *   * สถานีเดียวกันอยู่ได้ทั้งสองหมวด (ตอนบันทึกรวมเป็นผลตรวจแถวเดียว — ดู buildPayload.ts)
 */
import { Button, Chip } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { parseStationNumbers } from "@/lib/service/stationNumbers";

import { BaitField } from "./BaitField";
import { resolveBait, resolvePowder, EATEN_OPTIONS } from "./bait";
import { newId, rowKey } from "./formState";
import {
  agLabelFor,
  changeGroup,
  changeLocationKind,
  isOffstation,
  kindOf,
  LOCATION_KIND_LABEL,
  LOCATION_NOTE_MAX,
  LOCATION_SPOT_LABEL,
  LOCATION_SPOTS,
  newOffstationRow,
  type LocationKind,
} from "./offstation";
import {
  parseTimberUnknown,
  TIMBER_PIECES_PER_POINT,
  TIMBER_UNKNOWN_UNIT,
  timberUnknownHint,
  timberUnknownPieces,
  timberUnknownUnitWord,
} from "./pointText";
import {
  CHIP_SUBTERRANEAN,
  ERROR_TEXT,
  HINT,
  INPUT,
  INVALID,
  LABEL,
  SECTION,
  SECTION_TITLE,
  STATION_TYPE_TAG,
} from "./styles";
import { nextAgNumber } from "./stationIndex";
import type { EatenSelect, FindingRow, FormState, StationRow, TimberRow } from "./types";
import type { FormIssues } from "./validate";

export function FindingsSection({
  form,
  total,
  stations,
  issues,
  showIssues,
  onChange,
  onGoToAg,
}: {
  form: FormState;
  /** สถานีของสัญญา (ไว้หาเลขกล่อง AG ถัดไปตอนกด "ติดตั้งกล่อง AG ที่จุดนี้") */
  stations: readonly StationRow[];
  /** เลื่อนไปส่วนกล่อง AG */
  onGoToAg: () => void;
  /** จำนวนจุดบนการ์ดงาน (pointIndex.ts) */
  total: number;
  issues: FormIssues;
  showIssues: boolean;
  onChange: (patch: Partial<FormState>) => void;
}) {
  const updateFinding = (key: string, patch: Partial<FindingRow>) =>
    onChange({ findings: form.findings.map((f) => (f.key === key ? { ...f, ...patch } : f)) });
  const updateWhole = (key: string, next: FindingRow) =>
    onChange({ findings: form.findings.map((f) => (f.key === key ? next : f)) });
  const updateTimber = (key: string, patch: Partial<TimberRow>) =>
    onChange({ timbers: form.timbers.map((t) => (t.key === key ? { ...t, ...patch } : t)) });

  let under = 0;
  let garden = 0;
  let baitTotal = 0;
  let points = 0;
  let offUnder = 0;
  let offGarden = 0;
  let offPoints = 0;
  for (const f of form.findings) {
    if (isOffstation(f)) {
      // นอกสถานี: 1 แถว = 1 จุด · สวน = เคมีผงรวมเข้ายอด · ไม่มีเหยื่อ
      if (f.group === "garden") {
        offGarden += 1;
        const p = resolvePowder(f.powderText);
        if (p.status === "ok") offPoints += p.points;
      } else if (f.group === "subterranean") offUnder += 1;
      continue;
    }
    const n = findingRowCount(f);
    if (f.group === "garden") {
      garden += n;
      const p = resolvePowder(f.powderText);
      if (p.status === "ok") points += p.points * n;
    } else if (f.group === "subterranean") {
      under += n;
      const b = resolveBait(f.baitSelect, f.baitCustom);
      if (b.status === "ok") baitTotal += b.grams * n;
    }
  }

  let timberPieces = 0;
  let timberCount = 0;
  for (const t of form.timbers) {
    const n = timberRowCount(t);
    timberCount += n;
    timberPieces += n * TIMBER_PIECES_PER_POINT[t.type];
  }
  const hasUnknown = form.timberUnknownIg !== undefined || form.timberUnknownIc !== undefined;
  const unknownIg = parseTimberUnknown(form.timberUnknownIg) ?? 0;
  const unknownIc = parseTimberUnknown(form.timberUnknownIc) ?? 0;
  const unknownPieces = timberUnknownPieces("IG", unknownIg) + timberUnknownPieces("IC", unknownIc);
  timberPieces += unknownPieces;
  const unknownIssue = showIssues ? issues.timberUnknown : undefined;
  const unitWord = timberUnknownUnitWord();

  return (
    <>
      <section data-field="findings" data-tour="svc-termite" aria-label="พบปลวก" className={SECTION} hidden={!form.findings.length && form.normal}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={SECTION_TITLE}>พบปลวก</h3>
          <Chip tone="ok">ที่เหลือปกติ</Chip>
          <span className={CHIP_SUBTERRANEAN}>ปลวกใต้ดิน {under} จุด</span>
          <Chip tone="pend">ปลวกสวน {garden} จุด</Chip>
          <Chip tone="na">เหยื่อรวม {baitTotal} ก.</Chip>
          <span className="inline-flex items-center rounded-full border border-dashed border-border-strong px-2.5 py-0.5 text-[12px] text-fg-muted">
            <b className="mr-1 text-fg">นอกสถานี {offUnder + offGarden} จุด</b> (ใต้ดิน {offUnder} · สวน {offGarden})
          </span>
          <Chip tone="na">
            เคมีผงรวม {points + offPoints} จุด ({Math.round((points + offPoints) * 0.3 * 100) / 100} ก.)
            {offPoints > 0 ? ` = สถานี ${points} + นอกสถานี ${offPoints}` : ""}
          </Chip>
        </div>
        <p className={HINT}>
          ตั้งต้นว่าจุดอื่นปกติ — เพิ่มเฉพาะจุดที่พบ: พิมพ์<b>เลขจุดตามการ์ดงาน</b> (การ์ดนี้มี {total} จุด) + เลือก IG/IC ตามการ์ด แล้วเลือกชนิดปลวก ·{" "}
          จุดที่พบเหมือนกัน (ชนิดเดียวกัน ค่าเดียวกัน) ใส่หลายจุดในแถวเดียวได้ เช่น <b>12, 14, 20-22</b> · IG กับ IC แยกคนละแถว ·{" "}
          <b>ใต้ดิน</b> = ใส่เหยื่อ · <b>สวน</b> = เคมีผง กรอกจำนวนจุด (0.3 ก./จุด) · ปลวกที่<b>ไม่ได้เจอที่สถานี</b> (ต้นไม้ รั้ว วงกบ ฯลฯ) เลือก “จุดที่พบ” เป็น ในอาคาร / นอกอาคาร
        </p>

        <div className="mt-2.5 flex flex-col gap-2.5">
          {form.findings.map((f) => {
            const issue = (showIssues ? issues.findings[f.key] : undefined) ?? {};
            const count = findingRowCount(f);
            const off = isOffstation(f);
            return (
              <div key={f.key} data-row="finding" className={cx("rounded-lg border bg-surface-2 p-2.5", off ? "border-dashed border-border-strong" : "border-border")}>
                <LocationPicker
                  value={kindOf(f)}
                  onSelect={(k) => updateWhole(f.key, changeLocationKind(f, k))}
                  onDelete={() => onChange({ findings: form.findings.filter((x) => x.key !== f.key) })}
                />
                {off ? (
                  <OffstationFields
                    row={f}
                    issue={issue}
                    linked={Boolean(f.agWorkId && form.works.some((w) => w.id === f.agWorkId))}
                    onPatch={(patch) => updateFinding(f.key, patch)}
                    onGroup={(g) => updateWhole(f.key, changeGroup(f, g))}
                    onInstallAg={() => {
                      const taken = form.works.flatMap((w) => {
                        if (w.type !== "AG" || w.kind !== "added") return [];
                        const n = Number(w.noText);
                        return Number.isFinite(n) ? [n] : [];
                      });
                      const id = newId();
                      onChange({
                        normal: false,
                        works: [
                          ...form.works,
                          { id, kind: "added", type: "AG", noText: String(nextAgNumber(stations, taken)), detail: "", label: agLabelFor(f) },
                        ],
                        findings: form.findings.map((x) => (x.key === f.key ? { ...x, agWorkId: id } : x)),
                      });
                      window.setTimeout(onGoToAg, 50);
                    }}
                    onGoToAg={onGoToAg}
                  />
                ) : (
                <div className="mt-2 flex flex-wrap items-start gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${f.key}-no`} className={LABEL}>
                      จุด (ตามการ์ดงาน)
                    </label>
                    <div className="flex items-center gap-1">
                      <select
                        aria-label="ชนิดสถานี"
                        value={f.type}
                        onChange={(e) => updateFinding(f.key, { type: e.target.value as "IG" | "IC" })}
                        className={cx(INPUT, "w-[70px]")}
                      >
                        <option>IG</option>
                        <option>IC</option>
                      </select>
                      <input
                        id={`${f.key}-no`}
                        inputMode="numeric"
                        placeholder="เลขจุด เช่น 12, 14, 20-22"
                        value={f.noText}
                        onChange={(e) => updateFinding(f.key, { noText: e.target.value })}
                        className={cx(INPUT, "num w-[190px]", issue.no && INVALID)}
                        aria-invalid={issue.no ? true : undefined}
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${f.key}-group`} className={LABEL}>
                      ชนิดปลวก
                    </label>
                    <select
                      id={`${f.key}-group`}
                      value={f.group}
                      onChange={(e) =>
                        updateFinding(f.key, { group: e.target.value as FindingRow["group"] })
                      }
                      className={cx(INPUT, issue.group && INVALID)}
                    >
                      <option value="" disabled>
                        — เลือก —
                      </option>
                      <option value="subterranean">ปลวกใต้ดิน</option>
                      <option value="garden">ปลวกสวน</option>
                    </select>
                  </div>

                  {f.group === "subterranean" ? (
                    <>
                      <BaitField
                        label="ปริมาณเหยื่อ"
                        idPrefix={f.key}
                        select={f.baitSelect}
                        custom={f.baitCustom}
                        error={issue.bait}
                        onChange={(v) => updateFinding(f.key, { baitSelect: v.select, baitCustom: v.custom })}
                      />
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`${f.key}-eat`} className={LABEL}>
                          การกินเหยื่อ <span className="text-fg-faint">(ไม่บังคับ)</span>
                        </label>
                        <select
                          id={`${f.key}-eat`}
                          value={f.eaten}
                          onChange={(e) => updateFinding(f.key, { eaten: e.target.value as EatenSelect })}
                          className={INPUT}
                        >
                          <option value="">— เลือก —</option>
                          {EATEN_OPTIONS.map((v) => (
                            <option key={v} value={String(v)}>
                              {v}%
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  ) : null}

                  {f.group === "garden" ? (
                    <div className="flex flex-col gap-1">
                      <label htmlFor={`${f.key}-powder`} className={LABEL}>
                        เคมีผง (จุด)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id={`${f.key}-powder`}
                          type="number"
                          min={1}
                          inputMode="numeric"
                          placeholder="จำนวนจุด"
                          value={f.powderText}
                          onChange={(e) => updateFinding(f.key, { powderText: e.target.value })}
                          className={cx(INPUT, "num w-[110px]", issue.powder && INVALID)}
                        />
                        <span className="text-[12px] text-fg-muted num">
                          {(() => {
                            const p = resolvePowder(f.powderText);
                            return p.status === "ok" ? `× 0.3 = ${p.grams} ก.` : "× 0.3 ก./จุด";
                          })()}
                        </span>
                      </div>
                    </div>
                  ) : null}

                </div>
                )}
                {count > 1 && !off ? <FindingMultiSummary row={f} count={count} /> : null}
                {issue.no ? <p className={cx(ERROR_TEXT, "mt-1")}>{issue.no}</p> : null}
                {issue.group ? <p className={cx(ERROR_TEXT, "mt-1")}>{issue.group}</p> : null}
                {issue.powder ? <p className={cx(ERROR_TEXT, "mt-1")}>{issue.powder}</p> : null}
              </div>
            );
          })}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button
            variant="add"
            onClick={() => onChange({ normal: false, findings: [...form.findings, newOffstationRow(rowKey("f"))] })}
          >
            เพิ่มจุดที่พบนอกสถานี
          </Button>
          <Button
            variant="add"
            onClick={() =>
              onChange({
                normal: false,
                findings: [
                  ...form.findings,
                  {
                    key: rowKey("f"),
                    type: "IG",
                    noText: "",
                    group: "",
                    baitSelect: "",
                    baitCustom: "",
                    eaten: "",
                    powderText: "",
                  },
                ],
              })
            }
          >
            เพิ่มจุดที่พบปลวก (สถานี)
          </Button>
        </div>
      </section>

      <section data-field="timbers" aria-label="เปลี่ยนไม้ล่อ" className={SECTION} hidden={!form.timbers.length && unknownIg + unknownIc === 0 && form.normal}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={SECTION_TITLE}>เปลี่ยนไม้ล่อ</h3>
          <Chip tone="info">
            เปลี่ยนไม้รวม {timberPieces} ชิ้น ({timberCount} จุด{unknownIg + unknownIc > 0 ? ` + ไม่ทราบจุด ${unknownIg + unknownIc} ${unitWord}` : ""})
          </Chip>
        </div>
        <p className={HINT}>
          พิมพ์<b>เลขจุดตามการ์ดงาน</b>ได้หลายเลขในแถวเดียว เช่น <b>3, 5, 8-12</b> · จำนวนไม้คำนวณเอง (IG = 2 ชิ้น · IC = 1 ชิ้น ต่อจุด)
        </p>
        <div className="mt-2.5 flex flex-col gap-2">
          {form.timbers.map((t) => {
            const msg = showIssues ? issues.timbers[t.key] : undefined;
            const n = timberRowCount(t);
            return (
              <div key={t.key} className="flex flex-wrap items-start gap-2 rounded-lg border border-border bg-surface-2 p-2.5">
                <select
                  aria-label="ชนิดสถานี"
                  value={t.type}
                  onChange={(e) => updateTimber(t.key, { type: e.target.value as "IG" | "IC" })}
                  className={cx(INPUT, "w-[70px]")}
                >
                  <option>IG</option>
                  <option>IC</option>
                </select>
                <input
                  aria-label="เลขจุดตามการ์ดงานที่เปลี่ยนไม้ (เช่น 3, 5, 8-12)"
                  placeholder="เช่น 3, 5, 8-12"
                  value={t.noText}
                  onChange={(e) => updateTimber(t.key, { noText: e.target.value })}
                  className={cx(INPUT, "num w-[200px]", msg && INVALID)}
                  aria-invalid={msg ? true : undefined}
                />
                <span className="self-center text-[12.5px] text-fg-muted num">
                  {n} จุด · {n * TIMBER_PIECES_PER_POINT[t.type]} ชิ้น <span className={STATION_TYPE_TAG}>อัตโนมัติ</span>
                </span>
                <Button
                  variant="danger"
                  size="sm"
                  className="ml-auto"
                  onClick={() => onChange({ timbers: form.timbers.filter((x) => x.key !== t.key) })}
                >
                  ลบ
                </Button>
                {msg ? <p className={cx(ERROR_TEXT, "basis-full")}>{msg}</p> : null}
              </div>
            );
          })}
        </div>
        <div className="mt-2.5">
          <Button
            variant="add"
            onClick={() =>
              onChange({ normal: false, timbers: [...form.timbers, { key: rowKey("t"), type: "IG", noText: "" }] })
            }
          >
            เพิ่มจุดที่เปลี่ยนไม้
          </Button>
        </div>

        {hasUnknown ? (
          <div className="mt-3 rounded-lg border border-dashed border-border-strong p-2.5" aria-label="เปลี่ยนไม้ไม่ทราบจุด">
            <b className="text-[13px]">เปลี่ยนไม้ — ไม่ทราบจุด</b>
            <p className={cx(HINT, "mt-0.5")}>{timberUnknownHint()}</p>
            <div className="mt-2 flex flex-wrap items-start gap-3">
              {(["IG", "IC"] as const).map((type) => {
                const key = type === "IG" ? "timberUnknownIg" : "timberUnknownIc";
                const value = (type === "IG" ? form.timberUnknownIg : form.timberUnknownIc) ?? "";
                const err = type === "IG" ? unknownIssue?.ig : unknownIssue?.ic;
                const parsed = parseTimberUnknown(value);
                return (
                  <div key={type} className="flex flex-col gap-1">
                    <label htmlFor={`timber-unknown-${type}`} className={LABEL}>
                      {type} ไม่ทราบจุด ({unitWord})
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id={`timber-unknown-${type}`}
                        inputMode="numeric"
                        placeholder="0"
                        value={value}
                        onChange={(e) => onChange({ normal: false, [key]: e.target.value })}
                        className={cx(INPUT, "num w-[90px]", err && INVALID)}
                        aria-invalid={err ? true : undefined}
                      />
                      {/* หน่วย "จุด" เท่านั้นที่ต้องแปลงเป็นชิ้นให้ดู · หน่วย "ชิ้น" กรอกตรงอยู่แล้ว */}
                      {TIMBER_UNKNOWN_UNIT === "point" ? (
                        <span className="text-[12px] text-fg-muted num">
                          = {parsed === null ? 0 : timberUnknownPieces(type, parsed)} ชิ้น
                        </span>
                      ) : null}
                    </div>
                    {err ? <p className={ERROR_TEXT}>{err}</p> : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>
    </>
  );
}

const PILL =
  "min-h-11 cursor-pointer rounded-lg border px-3 py-2 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent";
const PILL_ON = "border-accent bg-accent-soft font-semibold text-accent-strong";
const PILL_OFF = "border-border-strong bg-surface text-fg hover:bg-surface-2";

/** "จุดที่พบ": [สถานี IG/IC] [ในอาคาร] [นอกอาคาร] + ปุ่มลบแถว */
function LocationPicker({ value, onSelect, onDelete }: { value: LocationKind; onSelect: (k: LocationKind) => void; onDelete: () => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex flex-col gap-1">
        <span className={LABEL}>จุดที่พบ</span>
        <div role="radiogroup" aria-label="จุดที่พบ" className="flex flex-wrap gap-1.5">
          {(["station", "indoor", "outdoor"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={value === k}
              onClick={() => onSelect(k)}
              className={cx(PILL, value === k ? PILL_ON : PILL_OFF)}
            >
              {LOCATION_KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
      <Button variant="danger" size="sm" className="ml-auto" onClick={onDelete}>
        ลบ
      </Button>
    </div>
  );
}

/** ช่องของแถวนอกสถานี: ตำแหน่ง · หมายเหตุ · ชนิดปลวก · เคมีผง (สวน) / ปุ่มติดตั้งกล่อง AG (ใต้ดิน) */
function OffstationFields({
  row,
  issue,
  linked,
  onPatch,
  onGroup,
  onInstallAg,
  onGoToAg,
}: {
  row: FindingRow;
  issue: { spot?: string; group?: string; powder?: string; note?: string };
  linked: boolean;
  onPatch: (patch: Partial<FindingRow>) => void;
  onGroup: (g: FindingRow["group"]) => void;
  onInstallAg: () => void;
  onGoToAg: () => void;
}) {
  const powder = resolvePowder(row.powderText);
  const note = row.locationNote ?? "";
  return (
    <div className="mt-2 flex flex-col gap-2.5">
      <div className="flex flex-col gap-1" data-field="offstation-spot">
        <span className={LABEL}>ตำแหน่ง</span>
        <div role="radiogroup" aria-label="ตำแหน่งที่พบ" className="flex flex-wrap gap-1.5">
          {LOCATION_SPOTS.map((sp) => (
            <button
              key={sp}
              type="button"
              role="radio"
              aria-checked={row.locationSpot === sp}
              onClick={() => onPatch({ locationSpot: sp })}
              className={cx(PILL, row.locationSpot === sp ? PILL_ON : PILL_OFF, issue.spot && !row.locationSpot && "border-danger")}
            >
              {LOCATION_SPOT_LABEL[sp]}
            </button>
          ))}
        </div>
        {issue.spot ? <p className={ERROR_TEXT}>{issue.spot}</p> : null}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${row.key}-note`} className={LABEL}>
          หมายเหตุ <span className="text-fg-faint">(ไม่บังคับ · สั้นๆ)</span>
        </label>
        <input
          id={`${row.key}-note`}
          type="text"
          maxLength={LOCATION_NOTE_MAX}
          autoComplete="off"
          placeholder="เช่น วงกบประตูครัว / ต้นมะม่วงหน้าบ้าน"
          value={note}
          onChange={(e) => onPatch({ locationNote: e.target.value })}
          className={cx(INPUT, issue.note && INVALID)}
        />
        {issue.note ? <p className={ERROR_TEXT}>{issue.note}</p> : null}
      </div>

      <div className="flex flex-col gap-1" data-field="offstation-group">
        <span className={LABEL}>ชนิดปลวก</span>
        <div role="radiogroup" aria-label="ชนิดปลวก" className="flex flex-wrap gap-1.5">
          {(
            [
              ["subterranean", "ปลวกใต้ดิน"],
              ["garden", "ปลวกสวน"],
            ] as const
          ).map(([g, label]) => (
            <button
              key={g}
              type="button"
              role="radio"
              aria-checked={row.group === g}
              onClick={() => onGroup(g)}
              className={cx(PILL, row.group === g ? PILL_ON : PILL_OFF, issue.group && !row.group && "border-danger")}
            >
              {label}
            </button>
          ))}
        </div>
        {issue.group ? <p className={ERROR_TEXT}>{issue.group}</p> : null}
      </div>

      {row.group === "garden" ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${row.key}-powder`} className={LABEL}>
            เคมีผง (จุด)
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id={`${row.key}-powder`}
              type="number"
              min={1}
              inputMode="numeric"
              placeholder="จำนวนจุด"
              value={row.powderText}
              onChange={(e) => onPatch({ powderText: e.target.value })}
              className={cx(INPUT, "num w-[110px]", issue.powder && INVALID)}
            />
            <span className="text-[12px] text-fg-muted num">{powder.status === "ok" ? `× 0.3 = ${powder.grams} ก. · รวมเข้ายอดเคมีผง` : "× 0.3 ก./จุด"}</span>
          </div>
          {issue.powder ? <p className={ERROR_TEXT}>{issue.powder}</p> : null}
        </div>
      ) : null}

      {row.group === "subterranean" ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info bg-info-soft px-3 py-2 text-[13px]">
          {linked ? (
            <>
              <span>ติดกล่อง AG แล้ว — อยู่ในส่วนกล่อง AG (ติดกล่องใหม่ S)</span>
              <Button size="sm" onClick={onGoToAg}>
                ไปที่กล่อง AG
              </Button>
            </>
          ) : (
            <>
              <span>ปลวกใต้ดินนอกสถานีไม่มีช่องเหยื่อ — ติดกล่อง AG ที่จุดนี้แล้วกรอกเหยื่อในส่วนกล่อง AG (ยังไม่ติดก็บันทึกได้)</span>
              <Button size="sm" onClick={onInstallAg} className="ml-auto">
                ติดตั้งกล่อง AG ที่จุดนี้
              </Button>
            </>
          )}
        </div>
      ) : null}

      <p className="m-0 rounded-lg bg-surface-3 px-3 py-1.5 text-[12px] text-fg-muted">
        <b>นอกสถานี</b> — ไม่นับรอบ F (F นับต่อสถานีเท่านั้น) และไม่ขึ้น Dashboard · เก็บไว้ในประวัติลูกค้า
        {row.group === "garden" ? " และรวมเข้ายอดเคมีผง" : ""}
      </p>
    </div>
  );
}

/** จำนวนจุดของแถวพบปลวก (อ่านไม่ได้/ว่าง = นับเป็น 1 แถวเหมือนเดิม) */
function findingRowCount(f: FindingRow): number {
  const parsed = parseStationNumbers(f.noText);
  return parsed.ok && parsed.numbers.length > 0 ? parsed.numbers.length : 1;
}

/** แถวหลายจุด: "N จุด × X ก. = Y ก." (ใต้ดิน = เหยื่อ · สวน = เคมีผง) */
function FindingMultiSummary({ row, count }: { row: FindingRow; count: number }) {
  let text: string | null = null;
  if (row.group === "subterranean") {
    const b = resolveBait(row.baitSelect, row.baitCustom);
    if (b.status === "ok") text = `${count} จุด × ${b.grams} ก. = ${Math.round(b.grams * count * 100) / 100} ก.`;
  } else if (row.group === "garden") {
    const p = resolvePowder(row.powderText);
    if (p.status === "ok") {
      text = `${count} จุด × เคมีผง ${p.points} จุด = ${count * p.points} จุด (${Math.round(count * p.grams * 100) / 100} ก.)`;
    }
  }
  return (
    <p className="m-0 mt-1.5 text-[12.5px] text-fg-muted num" aria-live="polite">
      <span className={STATION_TYPE_TAG}>{row.type}</span> {text ?? `${count} จุด · ค่าเดียวกันทุกจุดในแถว`}
    </p>
  );
}

/** จำนวนจุดของแถวเปลี่ยนไม้ */
function timberRowCount(t: TimberRow): number {
  const parsed = parseStationNumbers(t.noText);
  return parsed.ok ? parsed.numbers.length : 0;
}
