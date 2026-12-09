"use client";

/**
 * WorksSection — หมวด "งานซ่อม / ฝังเพิ่ม" (หมวดเดียว 2 กลุ่ม — ฝังเพิ่มไม่ใช่งานซ่อม · SPEC v1.8 §8.1)
 *
 *   * IG/IC ใช้ "เลขจุดตามการ์ดงานระบบเหยื่อ" (นับต่อกันทุกชนิด 1..รวม · แบบง่าย 9 ธ.ค. 2026) — ไม่ใช่เลขต่อชนิด
 *       - งานเดิมที่แปลงเป็นเลขจุดไม่ได้ (สถานีไม่มีเลขจุด) = แถวล็อก แสดง "IG ยังไม่ระบุจุด" แก้ได้แค่รายละเอียด/ลบ
 *   * งานซ่อม: เปลี่ยนฝาสถานี · สถานีหาย · ถอนสถานีออก · อื่นๆ — IG/IC + เลขจุดเดิม หลายเลข/ช่วงในแถวเดียว
 *     ("3, 5, 8-12" = 7 สถานี · ระบบนับเอง) · "สถานีหาย" และ "อื่นๆ" ต้องระบุรายละเอียด ·
 *     หาย/ถอนออก หักจากจำนวนที่ใช้งาน (เปลี่ยนสถานะ ไม่ลบแถว)
 *   * ฝังเพิ่ม: ฝังสถานีใหม่ IG/IC — กรอกแค่ "จำนวน" ระบบให้เลขจุดต่อท้าย (N+1) เอง
 *   * สรุปสดก่อนบันทึก: "จำนวนสถานีลูกค้า (หลังบันทึก): IG 80 → 85"
 *   * กล่อง AG ใหม่ (S) อยู่ในหมวดกล่อง AG (ใช้ข้อมูลชุดเดียวกัน kind = added, type = AG)
 */
import { Button, Chip } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { formatStationNumbers, parseStationNumbers } from "@/lib/service/stationNumbers";

import { newId } from "./formState";
import { nextAddedPoints, type PointModel } from "./pointIndex";
import { addedStartTotal, isNewAddedPointRow, isUnchangedSavedAdded } from "./pointPayload";
import { parseAddedCount } from "./pointText";
import { ERROR_TEXT, HINT, INPUT, INVALID, SECTION, SECTION_TITLE, STATION_TYPE_TAG } from "./styles";
import type { NumberIndex } from "./stationIndex";
import type { FormState, WorkKind, WorkRow, WorkRowDb } from "./types";
import type { FormIssues } from "./validate";

const KIND_LABEL: Record<WorkKind, string> = {
  cap_replaced: "เปลี่ยนฝาสถานี",
  lost: "สถานีหาย",
  withdrawn: "ถอนสถานีออก",
  other: "อื่นๆ",
  added: "ฝังสถานีใหม่",
};
const REPAIR_KINDS: WorkKind[] = ["cap_replaced", "lost", "withdrawn", "other"];

export function worksDelta(works: readonly WorkRow[]): { IG: number; IC: number } {
  const d = { IG: 0, IC: 0 };
  for (const w of works) {
    if (w.type === "AG") continue;
    const n = workRowCount(w);
    if (w.kind === "added") d[w.type] += n;
    else if (w.kind === "lost" || w.kind === "withdrawn") d[w.type] -= n;
  }
  return d;
}

/** ข้อความแถวฝังเพิ่มใหม่ เช่น "2 สถานีใหม่ → จุด 8–9" */
function addedText(n: number, pts: readonly number[]): string {
  if (n === 0 || pts.length === 0) return "0 สถานีใหม่";
  const first = pts[0] as number;
  const last = pts[pts.length - 1] as number;
  return `${n} สถานีใหม่ → จุด ${first === last ? first : `${first}–${last}`}`;
}

/**
 * ข้อความของแถวล็อก · ฝังเพิ่มของการเข้านี้ = "IG จุด 8, 9" · งานเลขต่อชนิดแบบเดิม (by_point = false) = แสดงแบบเดิม
 * ตาม contract §5 ("IG เลขเดิม 3, 5") เพราะไม่รู้ว่าตรงกับจุดไหนบนการ์ด
 */
function lockedText(type: string, byPoint: boolean, nos: readonly number[]): string {
  return byPoint ? `${type} จุด ${formatStationNumbers(nos)}` : `${type} เลขเดิม ${formatStationNumbers(nos)}`;
}
function lockedTitle(byPoint: boolean): string {
  return byPoint
    ? "สถานีที่ฝังเพิ่มในการเข้านี้"
    : "งานที่บันทึกก่อนใช้เลขจุดตามการ์ดงาน — แก้เลขไม่ได้ ถ้าผิดให้ลบแถวแล้วเพิ่มใหม่ด้วยเลขจุด";
}

/** จำนวนสถานีของแถว (แถวล็อก = จำนวนสถานีเดิม · ฝังเพิ่ม IG/IC = จำนวนที่กรอก) */
export function workRowCount(w: WorkRow): number {
  if (w.saved?.locked) return w.saved.stationNos.length;
  if (w.type !== "AG" && w.kind === "added") return parseAddedCount(w.noText) ?? 0;
  const p = parseStationNumbers(w.noText);
  return p.ok ? p.numbers.length : 0;
}

export function WorksSection({
  form,
  baseline,
  points,
  savedWorks,
  issues,
  showIssues,
  onChange,
}: {
  form: FormState;
  /** ชุดเลขสถานีที่ใช้งานก่อนการเข้านี้ (ไว้แสดงสรุปจำนวน) */
  baseline: NumberIndex;
  /** ดัชนีเลขจุดตามการ์ดงาน ก่อนการเข้านี้ (แสดงจำนวนจุดบนการ์ด) */
  points: PointModel;
  /** งานของการเข้านี้ที่โหลดมา (แก้การเข้าเดิม · ว่าง = บันทึกใหม่) ไว้คำนวณเลขฝังเพิ่มหลังย้อนงานฝังเพิ่มเดิม */
  savedWorks: readonly WorkRowDb[];
  issues: FormIssues;
  showIssues: boolean;
  onChange: (patch: Partial<FormState>) => void;
}) {
  const rows = form.works.filter((w) => w.type !== "AG");
  const update = (id: string, patch: Partial<WorkRow>) =>
    onChange({ works: form.works.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
  /** สลับระหว่าง "ฝังสถานีใหม่" (กรอกจำนวน) กับงานซ่อม (กรอกเลขจุด) → ล้างช่องเลข กันความหมายสลับกัน */
  const changeKind = (w: WorkRow, kind: WorkKind) =>
    update(w.id, (kind === "added") !== (w.kind === "added") ? { kind, noText: "" } : { kind });
  const delta = worksDelta(form.works);
  // เลขจุดที่แถวฝังเพิ่มใหม่จะได้ (N+1… ตามลำดับแถว · ตรงกับที่ pointPayload ส่ง)
  const newAdded = form.works.filter(isNewAddedPointRow);
  const startTotal = points.allPointNos ? addedStartTotal(points.allPointNos, form.works, savedWorks) : points.total;
  const assigned = nextAddedPoints(startTotal, newAdded.map((w) => parseAddedCount(w.noText) ?? 0));
  const willGet = new Map(newAdded.map((w, i) => [w.id, assigned[i] ?? []]));
  const changed = delta.IG !== 0 || delta.IC !== 0;

  const add = (kind: WorkKind) =>
    onChange({
      normal: false,
      works: [...form.works, { id: newId(), kind, type: "IG", noText: "", detail: "" }],
    });

  return (
    <section data-field="works" aria-label="งานซ่อม และ ฝังเพิ่มสถานี" className={SECTION} hidden={!rows.length && form.normal}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={SECTION_TITLE}>งานซ่อม และ ฝังเพิ่มสถานี</h3>
        {changed ? (
          <Chip tone="info">
            จำนวนสถานีลูกค้า (หลังบันทึก): IG {baseline.IG.size} → {baseline.IG.size + delta.IG} · IC {baseline.IC.size} →{" "}
            {baseline.IC.size + delta.IC}
          </Chip>
        ) : (
          <Chip tone="na">งานซ่อมนี้ไม่เปลี่ยนจำนวนสถานี</Chip>
        )}
      </div>
      <p className={HINT}>
        ใช้<b>เลขจุดตามการ์ดงาน</b> (การ์ดนี้มี {points.total} จุด) · <b>ฝังสถานีใหม่</b> กรอกแค่จำนวน ระบบให้เลขจุดต่อท้าย (จุด{" "}
        {startTotal + 1} เป็นต้นไป) · <b>สถานีหาย / ถอนออก</b> ใส่เลขจุดหลายเลขในแถวเดียว (<b>3, 5, 8-12</b> = 7 จุด) ระบบหักออกจากจำนวนที่ใช้งาน ·
        “สถานีหาย” และ “อื่นๆ” ต้องระบุรายละเอียด
      </p>

      <div className="mt-2.5 flex flex-col gap-2.5">
        {rows.map((w) => {
          const issue = (showIssues ? issues.works[w.id] : undefined) ?? {};
          const n = workRowCount(w);
          const locked = w.saved?.locked === true;
          const needsDetail = w.kind === "lost" || w.kind === "other";
          return (
            <div key={w.id} className="rounded-lg border border-border bg-surface-2 p-2.5">
              <div className="flex flex-wrap items-start gap-2">
                <select
                  aria-label="ประเภทงาน"
                  value={w.kind}
                  onChange={(e) => changeKind(w, e.target.value as WorkKind)}
                  disabled={locked}
                  className={cx(INPUT, "w-[190px]")}
                >
                  <optgroup label="งานซ่อม">
                    {REPAIR_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABEL[k]}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="เพิ่มสถานี (ฝังเพิ่ม — ไม่ใช่งานซ่อม)">
                    <option value="added">{KIND_LABEL.added}</option>
                  </optgroup>
                </select>
                {locked && w.saved ? (
                  <span className="self-center text-[13px] text-fg-muted num" title={lockedTitle(w.saved.byPoint)}>
                    {lockedText(w.type, w.saved.byPoint, w.saved.stationNos)}{" "}
                    <span className={STATION_TYPE_TAG}>{w.saved.byPoint ? "ฝังในการเข้านี้" : "งานเดิม"}</span>
                  </span>
                ) : (
                  <>
                    <select
                      aria-label="ชนิดสถานี"
                      value={w.type}
                      onChange={(e) => update(w.id, { type: e.target.value as "IG" | "IC" })}
                      className={cx(INPUT, "w-[70px]")}
                    >
                      <option>IG</option>
                      <option>IC</option>
                    </select>
                    <input
                      aria-label={w.kind === "added" ? "จำนวนสถานีที่ฝังเพิ่ม" : "เลขจุดตามการ์ดงาน (หลายเลขคั่นด้วยจุลภาค หรือช่วงด้วยขีด)"}
                      inputMode={w.kind === "added" ? "numeric" : undefined}
                      placeholder={w.kind === "added" ? "จำนวน เช่น 2" : "เช่น 3, 5, 8-12"}
                      value={w.noText}
                      onChange={(e) => update(w.id, { noText: e.target.value })}
                      className={cx(INPUT, "num w-[210px]", issue.no && INVALID)}
                      aria-invalid={issue.no ? true : undefined}
                    />
                    <span className="self-center text-[12.5px] text-fg-muted num">
                      {w.kind === "added"
                        ? isUnchangedSavedAdded(w) && w.saved
                          ? `${n} สถานี → จุด ${formatStationNumbers(w.saved.stationNos)} (เดิม)`
                          : addedText(n, willGet.get(w.id) ?? [])
                        : `${n} จุด`}{" "}
                      <span className={STATION_TYPE_TAG}>อัตโนมัติ</span>
                    </span>
                  </>
                )}
                <Button
                  variant="danger"
                  size="sm"
                  className="ml-auto"
                  onClick={() => onChange({ works: form.works.filter((x) => x.id !== w.id) })}
                >
                  ลบ
                </Button>
              </div>
              <input
                aria-label="รายละเอียดงาน"
                placeholder={
                  w.kind === "lost"
                    ? "ระบุ เช่น สถานีหาย อุปกรณ์ไม่พอซ่อมรอบนี้ (จำเป็น)"
                    : w.kind === "other"
                      ? "ระบุว่าเกิดอะไรขึ้น (จำเป็น)"
                      : "รายละเอียด (ไม่บังคับ)"
                }
                value={w.detail}
                onChange={(e) => update(w.id, { detail: e.target.value })}
                className={cx(INPUT, "mt-2", needsDetail && "border-warn", issue.detail && INVALID)}
                aria-invalid={issue.detail ? true : undefined}
              />
              {issue.no ? <p className={cx(ERROR_TEXT, "mt-1")}>{issue.no}</p> : null}
              {issue.detail ? <p className={cx(ERROR_TEXT, "mt-1")}>{issue.detail}</p> : null}
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button variant="add" onClick={() => add("cap_replaced")}>
          เพิ่มงานซ่อม
        </Button>
        <Button variant="add" onClick={() => add("added")}>
          ฝังสถานีเพิ่ม
        </Button>
      </div>
    </section>
  );
}
