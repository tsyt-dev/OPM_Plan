# OPM_Plan — ระบบวางแผนสุ่มตัวละคร One Punch Man: The Strongest (Global UR+)

เว็บแอปช่วยวางแผนการเก็บ **ตั๋วดำ (Black Tickets)**, **หินแดงฮีโร่/ปีศาจ**, **กล่องเลือกหินแดง**, **ลูกแก้วตัวละคร** และตารางตู้ตัวละคร **UR+** (ข้อมูลจริง + คาดเดาอิงเซิฟจีน)

รองรับการใช้งานได้ 2 รูปแบบ:
1. **ออนไลน์ผ่าน GitHub Pages + Supabase (ฟรี 100%):** สมัคร/เข้าสู่ระบบด้วย **Username + Password (ขั้นต่ำ 6 หลัก)** ซิงค์ข้อมูลข้ามอุปกรณ์ ใครก็ใช้งานได้
2. **รันในเครื่องผ่าน `start.bat`:** บันทึกข้อมูลลง `data/opm_data.json` อัตโนมัติเพื่อให้ AI อ่านต่อได้ทันที

## โครงสร้างไฟล์
- `index.html`, `styles.css`, `app.js`, `config.js` — หน้าเว็บแอป (พร้อมโฮสต์บน GitHub Pages จาก root ทันที)
- `data/opm_data.json` — ฐานข้อมูลกลางตัวละคร UR+, ตารางตู้ และไฟล์อ้างอิงสำหรับ AI
- `supabase/schema.sql` — สคริปต์สร้างตารางและระบบความปลอดภัย (RLS) บน Supabase
- `docs/UR_PLUS_REFERENCE.md` — คู่มือความสามารถตัวละคร UR+ (CN & Global)
- `docs/DEPLOY_GUIDE.md` — คู่มือเปิดระบบสมัคร/Login บน Supabase และโฮสต์ฟรีบน GitHub Pages
- `server.js`, `start.bat` — เซิร์ฟเวอร์ Local สำหรับใช้งานออฟไลน์และบันทึกไฟล์ JSON ในเครื่อง

## วิธีเปิดใช้งาน
- **แบบออนไลน์ (GitHub Pages + สมัคร/Login):** ดูขั้นตอนทีละคลิกใน [docs/DEPLOY_GUIDE.md](docs/DEPLOY_GUIDE.md)
- **แบบในเครื่อง:** ดับเบิลคลิก `start.bat` แล้วเปิด `http://localhost:3456`
