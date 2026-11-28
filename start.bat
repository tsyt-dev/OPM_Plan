@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo กำลังเปิดเซิร์ฟเวอร์ OPM_Plan ที่ http://localhost:3456 ...
start "" http://localhost:3456
node server.js
pause
