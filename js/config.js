/* ===== ตั้งค่าระบบ — แก้ไขไฟล์นี้ไฟล์เดียว ===== */
window.APP_CONFIG = {
  // วาง URL เว็บแอปจาก Google Apps Script (ลงท้ายด้วย /exec)
  // ถ้าเว้นว่าง ระบบจะทำงานใน "โหมดทดลอง" เก็บข้อมูลไว้ในเบราว์เซอร์เครื่องนี้เท่านั้น
  API_URL: 'https://script.google.com/macros/s/AKfycbz_WZdO12HIQWM3fXb2GdhIrsIWsmn0qGyDVE8S6qXDKDZykG8r4TuF48F5dh8Uu_a9/exec',

  APP_NAME: 'ระบบบริหารจองเตียงผู้ป่วยใน ICU',
  HOSPITAL: 'โรงพยาบาลบุรีรัมย์',

  REFRESH_SEC: 60,          // ตรวจการจองใหม่ทุกกี่วินาที
  PENDING_ALERT_HOURS: 2,   // รอตอบรับเกินกี่ชั่วโมงให้ขึ้นสีแดง
  SOUND_ALERT: true,        // เสียงแจ้งเตือนเมื่อมีการจองใหม่ / ICU ตอบกลับ
  REQUIRE_SIGNATURE: false  // true = บังคับเซ็นลายเซ็นแพทย์ผู้จองก่อนส่งใบจอง
};
