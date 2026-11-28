# คู่มือเปิดใช้งานฟรีบน GitHub Pages + ระบบสมัคร/Login (Supabase)

ทำตาม 3 ขั้นตอนนี้ (ใช้เวลาประมาณ 5 นาที ฟรี 100%) เว็บแอปจะใช้งานได้จากทุกที่ ทุกคนสมัครใช้แค่ **Username + Password (ขั้นต่ำ 6 หลัก)** และซิงค์ข้อมูลแยกตามบัญชีได้ทันที

---

## ขั้นตอนที่ 1: สร้างฐานข้อมูลและระบบ Login ฟรีบน Supabase
1. ไปที่ https://supabase.com แล้วกด **Start your project** (ล็อกอินด้วย GitHub ได้เลย)
2. กด **New project** ตั้งชื่อโปรเจกต์ (เช่น `opm-plan`) เลือก Region ใกล้ไทย (เช่น `Singapore`) แล้วกด **Create new project**
3. **สร้างตารางข้อมูล (ทำครั้งเดียว):**
   * เมนูซ้ายคลิก **SQL Editor** → กด **New query**
   * เปิดไฟล์ `supabase/schema.sql` ในโปรเจกต์นี้ ก๊อปปี้โค้ดทั้งหมดมาวาง แล้วกด **Run**
   * หากขึ้น `Success. No rows returned` แปลว่าเสร็จสมบูรณ์
4. **ปิดการยืนยันอีเมล (เพื่อให้สมัครด้วย Username + Password 6 หลักแล้วเข้าได้เลย):**
   * เมนูซ้ายคลิก **Authentication** → **Providers** → คลิก **Email**
   * ปิดสวิตช์ **Confirm email** → กด **Save**
5. **คัดลอกคีย์มาใส่ในเว็บแอป:**
   * เมนูซ้ายคลิก **Project Settings** (รูปฟันเฟือง) → **API**
   * คัดลอก **Project URL** และ **anon public key**

---

## ขั้นตอนที่ 2: วางคีย์ลงใน `config.js`
เปิดไฟล์ `config.js` แล้ววางค่าที่คัดลอกมา:
```javascript
window.OPM_CONFIG = {
  SUPABASE_URL: 'https://xxxxxxxxxxxx.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  USERNAME_EMAIL_DOMAIN: 'opmplan.app'
};
```
*(หมายเหตุ: `anon public key` ออกแบบมาให้ใส่ไว้ฝั่งหน้าเว็บได้อย่างปลอดภัย เพราะเราเปิด Row Level Security ในขั้นตอนที่ 1 แล้ว ผู้ใช้จะเห็นและแก้ได้เฉพาะข้อมูลของบัญชีตัวเองเท่านั้น)*

---

## ขั้นตอนที่ 3: Push ขึ้น GitHub และเปิด Host ฟรี (GitHub Pages)
1. ไปที่ https://github.com/new สร้าง Repository ใหม่ (ตั้งชื่อเช่น `OPM_Plan` เลือก **Public**)
2. เปิด Terminal ในโฟลเดอร์ `D:\1.Lex\โปรแกรม\OPM_Plan` แล้วรัน:
   ```bash
   git add config.js
   git commit -m "Configure Supabase URL and anon key"
   git remote add origin https://github.com/<USERNAME>/OPM_Plan.git
   git push -u origin main
   ```
3. บนหน้า GitHub Repository ของคุณ:
   * ไปที่แท็บ **Settings** → เมนูซ้าย **Pages**
   * ตรง **Build and deployment → Source** เลือก `Deploy from a branch`
   * ตรง **Branch** เลือก `main` และโฟลเดอร์ `/ (root)` แล้วกด **Save**
4. รอประมาณ 1–2 นาที จะได้ลิงก์เว็บแอปฟรี เช่น:
   `https://<USERNAME>.github.io/OPM_Plan/`

---

## เคล็ดลับสำหรับคุณ (เจ้าของโปรเจกต์)
* หากต้องการนำข้อมูลไอเทมปัจจุบันของคุณ (`117 ตั๋วดำ`, `หินแดงฮีโร่ 1`, `กล่องเลือก 2`, `ลูกแก้วกาโร่ UR`) เข้าสู่บัญชีคลาวด์ทันที:
  1. สมัครบัญชี Username ของคุณเองบนเว็บ
  2. กดปุ่ม **⬆️ Import** ด้านขวาบน แล้วเลือกไฟล์ `data/opm_data.json` จากเครื่องของคุณ → ข้อมูลทั้งหมดจะถูกซิงค์ขึ้นบัญชีของคุณทันที!
* ในอนาคตเมื่อมีตัวละคร UR+ ใหม่เข้าเซิฟจีน เพียงอัปเดต `data/opm_data.json` แล้ว `git push` ขึ้น GitHub ผู้ใช้ทุกคนจะเห็นตัวละครและตารางใหม่พร้อมกันโดยข้อมูลไอเทมส่วนตัวไม่หาย
