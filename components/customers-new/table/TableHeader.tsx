import { cx } from "@/components/ui";

import { TH } from "./columns";

/** หัวตาราง 24 คอลัมน์ของหน้าเปิดงาน (ความกว้างคอลัมน์ + data-tour อยู่ที่นี่) */
export function TableHeader() {
  return (
    <thead>
      <tr>
        <th scope="col" className={cx(TH, "w-[44px] text-center")}>ลำดับ</th>
        <th scope="col" className={cx(TH, "w-[140px] min-w-[140px]")}>เลขที่สัญญา</th>
        <th scope="col" data-tour="new-form" className={cx(TH, "w-[300px] min-w-[260px]")}>รายชื่อ</th>
        <th scope="col" className={cx(TH, "w-[52px] text-center")}>เบิกด่วน</th>
        <th scope="col" className={cx(TH, "w-[110px]")}>ประเภทงาน</th>
        <th scope="col" className={cx(TH, "w-[150px]")}>ลูกค้าเดิม (Renew)</th>
        <th scope="col" className={cx(TH, "w-[180px]")}>ผู้ขาย</th>
        <th scope="col" className={cx(TH, "w-[92px]")}>ตำแหน่ง</th>
        <th scope="col" className={cx(TH, "w-[130px] min-w-[130px]")}>สาขา</th>
        <th scope="col" className={cx(TH, "w-[64px]")}>เขต</th>
        <th scope="col" className={cx(TH, "w-[130px]")}>วันที่รับ Mail</th>
        <th scope="col" className={cx(TH, "w-[130px]")}>วันที่บริการ</th>
        <th scope="col" className={cx(TH, "w-[90px]")}>เวลาบริการ</th>
        <th scope="col" className={cx(TH, "w-[90px]")}>ทีม</th>
        <th scope="col" className={cx(TH, "w-[170px]")}>ประเภท</th>
        <th scope="col" className={cx(TH, "w-[130px]")}>เริ่มสัญญา</th>
        <th scope="col" className={cx(TH, "w-[130px]")}>สิ้นสุด</th>
        <th scope="col" className={cx(TH, "w-[130px] min-w-[130px] text-right")}>มูลค่า 1 ปี</th>
        <th scope="col" className={cx(TH, "w-[130px] min-w-[130px] text-right")}>มูลค่า 3 ปี</th>
        <th scope="col" data-tour="new-tier" className={cx(TH, "w-[64px] text-center")}>Tier</th>
        <th scope="col" className={cx(TH, "w-[184px]")}>หมายเหตุ</th>
        <th scope="col" data-tour="cust-upload" className={cx(TH, "w-[100px] text-center")}>ไฟล์แนบ</th>
        <th scope="col" className={cx(TH, "w-[170px] text-center")}>สถานะ</th>
        <th scope="col" className={cx(TH, "w-[152px]")}>
          <span className="sr-only">ประวัติ / แก้ / ลบ</span>
        </th>
      </tr>
    </thead>
  );
}
