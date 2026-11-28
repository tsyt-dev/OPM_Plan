# OPM_Plan — ระบบวางแผนสุ่มตัวละคร One Punch Man: The Strongest (Global UR+)

เว็บแอปช่วยวางแผนการเก็บ **ตั๋วดำ (Black Tickets)**, **หินแดงฮีโร่/ปีศาจ**, **กล่องเลือกหินแดง**, **ลูกแก้วตัวละคร** และตารางตู้ตัวละคร **UR+** (ข้อมูลจริง + คาดเดาอิงเซิฟจีน) พร้อมบันทึกข้อมูลลงไฟล์ JSON ที่ AI อ่านต่อได้ทันที

## โครงสร้างไฟล์
- `data/opm_data.json` — **ฐานข้อมูลหลักสำหรับ AI และเว็บแอป** (เก็บไอเทม, ลูกแก้ว, ข้อมูลตัวละคร UR+, และตารางตู้สุ่ม)
- `docs/UR_PLUS_REFERENCE.md` — คู่มือสรุปความสามารถตัวละคร UR+ จากเซิฟจีน (CN) และ Global
- `server.js` — เซิร์ฟเวอร์ Node.js (ไม่ต้องลงไลบรารีเสริม) สำหรับรันเว็บแอปและบันทึกข้อมูลลง `data/opm_data.json` อัตโนมัติ
- `start.bat` — กดดับเบิลคลิกเพื่อเปิดเว็บแอปทันทีบน Windows
- `public/` — หน้าเว็บแอป (`index.html`, `styles.css`, `app.js`)

## วิธีใช้งาน
1. ดับเบิลคลิกไฟล์ **`start.bat`** (หรือรัน `node server.js` ในโฟลเดอร์นี้)
2. เปิดเบราว์เซอร์ไปที่ `http://localhost:3456`
3. แก้ไขจำนวนไอเทม หรือติ๊กเลือกแผนกดสุ่ม/ข้ามได้ทันที ระบบจะบันทึกลง `data/opm_data.json` อัตโนมัติ

## วิธี Push ขึ้น Git Cloud (เช่น GitHub)
```bash
git remote add origin https://github.com/<USERNAME>/<REPO_NAME>.git
git push -u origin main
```
