# ระบบบันทึกและแสดงผลข้อมูลการลงพื้นที่เรือนจำ (โครงการราชทัณฑ์ปันสุขฯ)

เว็บไซต์สำหรับบันทึกข้อมูลการลงพื้นที่ตรวจเยี่ยมเรือนจำ/ทัณฑสถาน และแสดงแดชบอร์ดภาพรวมความครอบคลุมทั่วประเทศ เชื่อมต่อแบบ Real-time กับ Google Sheet:  
https://docs.google.com/spreadsheets/d/1Ot_b5Tqk7sNMO6TokU6C7UMmC4Pen26rPsSfD3oEez0/edit

## โครงสร้างไฟล์

- `index.html` — หน้าเว็บหลัก (เปิดใช้งานได้ทันทีโดยไม่ต้อง Build)
- `css/styles.css` — สไตล์ธีมม่วง-ทองทางการ พร้อม `@media print` สำหรับพิมพ์รายงาน A4 / PDF
- `js/data-service.js` — ระบบดึงข้อมูล Real-time จาก Google Sheet / Apps Script, แปลงวันที่ พ.ศ./ค.ศ. และชื่อผู้ลงพื้นที่อัตโนมัติ
- `js/charts-map.js` — แผนที่ประเทศไทย 77 จังหวัด (สลับมุมมองรายจังหวัด / รายเขต 1–10) และกราฟวิเคราะห์
- `js/export-report.js` — ระบบส่งออก Excel (`.xlsx` 3 แท็บ), CSV (UTF-8) และรายงานผู้บริหารขนาด A4
- `js/app.js` — ตัวควบคุมฟอร์มเพิ่มทริปหลายเรือนจำ, ประวัติการลงพื้นที่, และระบบจัดการข้อมูล Master 142 แห่ง
- `data/seed-data.js` — ชุดข้อมูลสำรองล่าสุดจาก Google Sheet (142 เรือนจำ / 131 รายการ)
- `data/thailand-geo.js` — แผนที่ประเทศไทย 77 จังหวัดที่แมปชื่อจังหวัดตรงกับ Google Sheet 100%
- `google-apps-script/Code.gs` — โค้ด Backend สำหรับติดตั้งใน Google Sheet เพื่อรองรับการ **อ่าน–เขียน–แก้ไข–ลบแบบ Real-time**
- `start-server.ps1` — สคริปต์รันเว็บเซิร์ฟเวอร์จำลองในเครื่อง Windows (`http://localhost:8080`)

## วิธีเปิดใช้งานเว็บไซต์

1. ดับเบิลคลิกเปิดไฟล์ `index.html` ในเบราว์เซอร์ หรือรันคำสั่งใน PowerShell:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\start-server.ps1
   ```
   แล้วเปิดเบราว์เซอร์ไปที่ `http://localhost:8080`
2. เว็บไซต์จะดึงข้อมูลล่าสุดจาก Google Sheet มาแสดงแบบ **Live Read** ทันที

## วิธีเปิดใช้งาน Real-time Write (บันทึก/แก้ไขกลับเข้า Google Sheet)

1. เปิดไฟล์ Google Sheet แล้วเลือกเมนู **ส่วนขยาย (Extensions) > Apps Script**
2. คัดลอกโค้ดทั้งหมดจาก `google-apps-script/Code.gs` ไปวางแทนที่โค้ดเดิม แล้วกด **บันทึก (Ctrl+S)**
3. กด **ทำให้ใช้งานได้ (Deploy) > รายการการทำให้ใช้งานได้ใหม่ (New deployment)**
4. เลือกประเภทเป็น **เว็บแอป (Web app)**
   - **ดำเนินการในฐานะ (Execute as):** ฉัน (Me)
   - **ผู้มีสิทธิ์เข้าถึง (Who has access):** ทุกคน (Anyone)
5. กด **ทำให้ใช้งานได้** และคัดลอก **Web app URL**
6. เปิดเว็บไซต์ คลิกปุ่ม **ตั้งค่าเชื่อมต่อ Google Sheet** ที่แถบซ้ายล่าง วาง URL แล้วกด **บันทึก URL และซิงค์ทันที**
