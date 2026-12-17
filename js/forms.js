/* แบบฟอร์มจองเตียงของแต่ละหน่วย ICU — เรียงตามใบจองกระดาษเดิมทุกช่อง
   ชนิดช่อง
     h           หัวข้อส่วน (color: teal|blue|amber|violet|rose|green|slate, icon)
     text number date time datetime textarea select
     checks      ติ๊กได้หลายข้อ        radio   เลือกข้อเดียว     (other:true = มี "อื่นๆ ระบุ")
     drugs       ยา + ความเข้มข้น (…:…) + rate ml/h
     checkdetail ติ๊ก + ช่องรายละเอียด/วันที่
     lines       หลายบรรทัดมีเลขกำกับ (n: จำนวนบรรทัด)
     sig         ลงชื่อ + ลายเซ็นอิเล็กทรอนิกส์ (เซ็นบนจอ/แนบรูป)
     ward        หน่วยงานที่ขอจอง (ระบบเติมให้)
     icu         ช่องที่หน่วย ICU เป็นผู้บันทึก (k = คอลัมน์ในระบบ เช่น admitAt)
     icusig      ลายเซ็นฝั่ง ICU (receiver = ผู้รับข้อมูล, sender = ผู้ส่งออก)
   ช่องหลักที่ระบบใช้: patientName*, hn*, diagnosis*, age, an, bed, underlying, bookAt, priority, requestDoctor
   w: 'full' | 'half' | 'q' (1/4) | 't' (1/3) ; showIf: {k, eq} */

window.CORE_KEYS = ['patientName', 'age', 'hn', 'an', 'bed', 'diagnosis', 'underlying', 'bookAt', 'priority', 'requestDoctor'];
const PRIORITY = window.PRIORITY = { k: 'priority', label: 'ความเร่งด่วน', type: 'select', w: 'q', options: [['normal', 'ปกติ'], ['urgent', 'ด่วน']] };

const MED_DRUGS = ['Adrenalin', 'Levophed (4:250) peripheral line', 'Levophed (8:250) central line', 'Dopamine', 'Dobutamine'];

const ICU_INDICATIONS = [
    'Acute respiratory failure',
    'ARDS (ต่อ transport ventilator มา ICU ด้วย*)',
    'Rheumato / Hemato emergency: NPSLE, catastrophic APS, TTP, Pul Hemorrhage, RPGN, SSc renal crisis',
    'Septic shock, multiple organ failure',
    'Multi-Lobar pneumonia',
    'COPD with exacerbation, subcut emphysema',
    'Post arrest with ROSC, therapeutic hypothermia',
    'Neuro emergency: status epilepticus, EEG, plasma exchange',
    'Endocrine emer: thyroid storm, DKA',
    'Immunocompromised host',
    'AKI, hyperkalemia, HD/CRRT, gm negative sepsis plan absorption',
    'High risk patient / VIP / ญาติเจ้าหน้าที่ / คนท้อง',
    'Levophed (4:250) peripheral line rate ≥40 ml/h หรือ (8:250) central line rate ≥20 ml/h หรือ Vasopressor ≥2 ตัวขึ้นไป'];

function medicalForm(code, indCode, title, indications) {
  return {
    title, revised: 'Revised 23/11/61',
    fields: [
      { type: 'h', label: 'ข้อมูลผู้ป่วย', color: 'teal', icon: '🧑‍⚕️' },
      { k: 'patientName', label: 'ผู้ป่วยชื่อ', type: 'text', req: true, w: 'half' },
      { k: 'age', label: 'อายุ (ปี)', type: 'text', w: 'q' },
      { k: 'ward', label: 'ward', type: 'ward', w: 'q' },
      { k: 'hn', label: 'HN', type: 'text', req: true, w: 'q' },
      { k: 'bookAt', label: `วันที่จองเข้า ${code} / เวลา`, type: 'datetime', req: true, w: 'q' },
      { k: 'admitAt', label: `วันที่ ${code} รับ`, type: 'icu', w: 'q' },
      PRIORITY,
      { k: 'diagnosis', label: 'Diagnosis', type: 'textarea', req: true, rows: 3 },
      { type: 'h', label: `ข้อบ่งชี้ในการขอย้าย ${indCode}`, color: 'blue', icon: '📋' },
      { k: 'indication', label: '', type: 'checks', req: true, other: true, options: indications },
      { type: 'h', label: 'ทางเดินหายใจ / APACHE II / LAB', color: 'violet', icon: '🫁' },
      { k: 'airway', label: 'การช่วยหายใจ', type: 'checks', w: 'half', options: ['ET tube', 'O2 canula / mask with bag'] },
      { k: 'apache', label: 'APACHE II score (ค่าแย่ที่สุดใน 24 ชม.แรกที่ admit) คะแนน', type: 'number', w: 'half' },
      { k: 'lab', label: 'LAB', type: 'textarea', rows: 3 },
      { type: 'h', label: 'Inotrope / Central line', color: 'amber', icon: '💉' },
      { k: 'inotrope', label: 'Inotrope', type: 'drugs', options: MED_DRUGS },
      { k: 'centralLine', label: 'Central line', type: 'checks', options: ['Internal jugular vein', 'Cut-down'] },
      { type: 'h', label: 'ลงชื่อ', color: 'slate', icon: '✍️' },
      { k: 'requestDoctor', label: 'แพทย์ผู้ขอ / แพทย์เจ้าของไข้', type: 'sig', req: true }
    ]
  };
}

window.UNIT_FORMS = {
  /* ---------------- ICU CVT ---------------- */
  CVT: {
    title: 'ใบจองเตียง ICU CVT',
    fields: [
      { type: 'h', label: 'ข้อมูลผู้ป่วย', color: 'teal', icon: '🧑‍⚕️' },
      { k: 'patientName', label: 'ชื่อ - สกุล ผู้ป่วย (Sticker)', type: 'text', req: true, w: 'half' },
      { k: 'hn', label: 'HN', type: 'text', req: true, w: 'q' },
      { k: 'age', label: 'อายุ (ปี)', type: 'text', w: 'q' },
      { k: 'diagnosis', label: 'Diagnosis', type: 'textarea', req: true, rows: 2 },
      { k: 'underlying', label: 'Underlying Disease', type: 'text', w: 'full' },
      { k: 'bookAt', label: 'วันที่จอง ICU CVT', type: 'datetime', req: true, w: 'q' },
      { k: 'admitAt', label: 'วันที่รับเข้า ICU CVT', type: 'icu', w: 'q' },
      { k: 'ward', label: 'หน่วยงาน', type: 'ward', w: 'q' },
      PRIORITY,
      { k: 'operation', label: 'Operation', type: 'text', w: 'half' },
      { k: 'opDate', label: 'วันที่', type: 'date', w: 'q' },
      { type: 'h', label: 'ข้อบ่งชี้การขอย้าย', color: 'blue', icon: '📋' },
      { k: 'indication', label: '', type: 'checks', req: true, other: true, options: [
        'Post-op open heart surgery ทุกราย',
        'Close heart surgery ที่อายุมากกว่า 15 ปีขึ้นไป',
        'ผู้ป่วย Aortic aneurysm',
        'ผู้ป่วยหลังผ่าตัดทรวงอกและอวัยวะช่องอกทุกราย'] },
      { type: 'h', label: 'ยาที่ต้องเฝ้าระวัง', color: 'amber', icon: '💉' },
      { k: 'drugs', label: '', type: 'drugs', other: true, options: ['Levophed', 'Adrenaline', 'Dopamine', 'Cordarone', 'Dobutamine', 'Heparin', 'Xylocain', 'Primacor'] },
      { type: 'h', label: 'อุปกรณ์', color: 'violet', icon: '🫁' },
      { k: 'equipment', label: '', type: 'checks', options: ['ETT', 'HFNC', 'Mask c bag', 'Canular'] },
      { type: 'h', label: 'ลงชื่อ', color: 'slate', icon: '✍️' },
      { k: 'informant', label: 'ลงชื่อผู้ให้ข้อมูล', type: 'sig' },
      { k: 'requestDoctor', label: 'ลงชื่อแพทย์ผู้จอง', type: 'sig', req: true }
    ]
  },

  /* ---------------- MICU ---------------- */
  MICU: medicalForm('ICU', 'MICU', 'แบบฟอร์มการจองย้ายผู้ป่วยเข้า หอผู้ป่วยวิกฤตอายุรกรรม (Medical ICU ward)', ICU_INDICATIONS),

  /* ---------------- ICCU (ใช้แบบฟอร์มเดียวกับ ICU) ---------------- */
  ICCU: medicalForm('ICCU', 'ICCU', 'แบบฟอร์มการจองย้ายผู้ป่วยเข้า หอผู้ป่วยวิกฤต (ICCU)', ICU_INDICATIONS),

  /* ---------------- MIW ---------------- */
  MIW: medicalForm('MIW', 'MIW', 'แบบฟอร์มการจองย้ายผู้ป่วยเข้า หอผู้ป่วยกึ่งวิกฤตอายุรกรรม (Medical intermediate ward)', [
    'Acute respiratory failure',
    'Weaning, chronic respiratory care',
    'Septic shock, 1 organ failure',
    'High risk patient / VIP / ญาติเจ้าหน้าที่ / คนท้อง',
    'End of life care, palliative care ที่รับย้ายออกจาก ICU',
    'COPD or Asthma with acute respiratory failure',
    'Lobar pneumonia',
    'Levophed (4:250) peripheral line rate 0-40 ml/h หรือ (8:250) central line rate 0-20 ml/h']),

  /* ---------------- SICU ---------------- */
  SICU: {
    title: 'The Surgical Intensive Care Unit Transfer Form',
    fields: [
      { type: 'h', label: 'Patient', color: 'teal', icon: '🧑‍⚕️' },
      { k: 'ward', label: 'Ward', type: 'ward', w: 'half' },
      { k: 'bookAt', label: 'วันที่ / เวลาที่จอง', type: 'datetime', req: true, w: 'q' },
      PRIORITY,
      { k: 'patientName', label: 'Name', type: 'text', req: true, w: 'half' },
      { k: 'hn', label: 'HN', type: 'text', req: true, w: 'q' },
      { k: 'age', label: 'Age', type: 'text', w: 'q' },
      { k: 'diagnosis', label: 'Diagnosis', type: 'text', req: true, w: 'full' },
      { k: 'underlying', label: 'Underlying', type: 'text', w: 'full' },
      { k: 'operation', label: 'Operation', type: 'text', w: 'half' },
      { k: 'opDate', label: 'Date', type: 'date', w: 'q' },
      { k: 'caseType', label: 'ประเภทการย้าย', type: 'radio', req: true, w: 'half', options: ['Emergency', 'Elective'] },
      { type: 'h', label: '1. Emergency', color: 'rose', icon: '🚨', showIf: { k: 'caseType', eq: 'Emergency' } },
      { k: 'respFail', label: '', type: 'checks', showIf: { k: 'caseType', eq: 'Emergency' }, options: ['Respiratory failure'] },
      { k: 'hypoxia', label: 'ระดับ hypoxia', type: 'radio', showIf: { k: 'caseType', eq: 'Emergency' }, options: ['Mild hypoxia', 'Moderate hypoxia', 'Severe hypoxia'] },
      { k: 'abg', label: 'ABG', type: 'text', w: 'full', showIf: { k: 'caseType', eq: 'Emergency' } },
      { k: 'shockType', label: 'Shock', type: 'checkdetail', showIf: { k: 'caseType', eq: 'Emergency' },
        options: ['Hypovolemic shock', 'Obstructive shock', 'Cardiogenic shock', 'Distributive shock'] },
      { k: 'emergencyOther', label: '', type: 'checks', other: true, showIf: { k: 'caseType', eq: 'Emergency' }, options: ['Multiple organ dysfunction Syndrome'] },
      { type: 'h', label: '2. Elective', color: 'green', icon: '🗓️', showIf: { k: 'caseType', eq: 'Elective' } },
      { k: 'majorOp', label: 'Major operation', type: 'text', w: 'half', showIf: { k: 'caseType', eq: 'Elective' } },
      { k: 'electiveDate', label: 'Date', type: 'date', w: 'q', showIf: { k: 'caseType', eq: 'Elective' } },
      { type: 'h', label: 'Transferring Personnel', color: 'slate', icon: '✍️' },
      { k: 'requestDoctor', label: 'Doctor', type: 'sig', req: true },
      { k: 'nurse', label: 'Nurse', type: 'sig' }
    ]
  },

  /* ---------------- CCU ---------------- */
  CCU: {
    title: 'แบบฟอร์มการสื่อสารข้อมูลผู้ป่วยระหว่างหอผู้ป่วยวิกฤตอายุรกรรมหัวใจ (CCU) และหน่วยงานที่เกี่ยวข้อง (อายุรกรรม / Cathlab / ER / MICU / อื่นๆ)',
    fields: [
      { type: 'h', label: 'ข้อมูลผู้ป่วย', color: 'teal', icon: '🧑‍⚕️' },
      { k: 'patientName', label: 'ผู้ป่วยชื่อ - นามสกุล', type: 'text', req: true, w: 'half' },
      { k: 'age', label: 'อายุ (ปี)', type: 'text', w: 'q' },
      PRIORITY,
      { k: 'hn', label: 'HN', type: 'text', req: true, w: 'q' },
      { k: 'an', label: 'AN', type: 'text', w: 'q' },
      { k: 'bookAt', label: 'วันที่จองเข้า CCU', type: 'datetime', req: true, w: 'q' },
      { k: 'admitAt', label: 'วันที่ CCU รับ', type: 'icu', w: 'q' },
      { k: 'ward', label: 'หน่วยงาน', type: 'ward', w: 'half' },
      { k: 'diagnosis', label: 'Diagnosis', type: 'text', req: true, w: 'half' },
      { k: 'underlying', label: 'Underlying disease', type: 'text', w: 'full' },
      { type: 'h', label: 'ข้อบ่งชี้ในการขอย้าย', color: 'blue', icon: '📋' },
      { k: 'indication', label: '', type: 'checks', req: true, other: true, options: [
        'ACS (STEMI, NSTEMI, UA)',
        'CHF, on Respirator',
        'Malignant arrhythmia (CHB, VF, VT)',
        'Cardiogenic shock / on IABP',
        'ก่อน/หลังทำหัตถการสวนหัวใจ, TPM, PPM, ASD, EP ฯลฯ',
        'Valvular HD (MS, MR, AR ฯลฯ)'] },
      { type: 'h', label: 'ยาที่ต้องเฝ้าระวัง', color: 'amber', icon: '💉' },
      { k: 'drugs', label: '', type: 'drugs', other: true, options: ['Levophed', 'Dopamine', 'Dobutamine', 'Adrenalin', 'Cordarone', 'Heparin'] },
      { type: 'h', label: 'ข้อมูลสำคัญที่ต้องส่งต่อ — 1. หัตถการที่ทำ (Cathlab)', color: 'violet', icon: '🫀' },
      { k: 'procedure', label: 'หัตถการที่ทำ (Cathlab)', type: 'text', w: 'full' },
      { k: 'cathInfo', label: '', type: 'checkdetail', options: ['ยาที่ให้', 'รายละเอียดที่ต้องเฝ้าระวัง', 'ภาวะแทรกซ้อน'] },
      { k: 'informant1', label: 'ลงชื่อผู้ให้ข้อมูล', type: 'sig' },
      { k: 'receiver', label: 'ลงชื่อผู้รับข้อมูล', type: 'icusig' },
      { type: 'h', label: '2. ข้อมูลจาก CCU / หน่วยงาน', color: 'green', icon: '🗂️' },
      { k: 'fromUnit2', label: 'ข้อมูลจาก CCU / หน่วยงาน (ระบุ)', type: 'text', w: 'half' },
      { k: 'problems', label: '1. ปัญหาผู้ป่วยที่ต้องดูแลต่อเนื่อง', type: 'lines', n: 4 },
      { k: 'documents', label: '2. อุปกรณ์ / เอกสาร (กรณีเตรียมส่งไปผ่าตัด)', type: 'checkdetail', options: ['CD', 'เอกสาร'] },
      { k: 'tests', label: '3. ตรวจพิเศษ (ระบุวันที่)', type: 'checkdetail', options: ['Echo วันที่', 'MIBI scan วันที่', 'อื่นๆ ระบุ'] },
      { k: 'requestDoctor', label: 'ลงชื่อแพทย์', type: 'sig', req: true },
      { k: 'informant2', label: 'ลงชื่อผู้ให้ข้อมูล', type: 'sig' },
      { k: 'receiver', label: 'ลงชื่อผู้รับข้อมูล', type: 'icusig' }
    ]
  },

  /* ---------------- PICU ---------------- */
  PICU: {
    title: 'แบบฟอร์มการจองเตียงหลังผ่าตัดหอผู้ป่วยหนักกุมารเวชกรรม (PICU)',
    fields: [
      { type: 'h', label: 'ข้อมูลผู้ป่วย', color: 'teal', icon: '🧒' },
      { k: 'ward', label: 'Ward', type: 'ward', w: 'half' },
      { k: 'bed', label: 'เตียงที่', type: 'text', w: 'q' },
      PRIORITY,
      { k: 'patientName', label: 'ชื่อผู้ป่วย', type: 'text', req: true, w: 'half' },
      { k: 'age', label: 'อายุ (ปี)', type: 'text', w: 'q' },
      { k: 'weight', label: 'น้ำหนัก (Kg)', type: 'number', w: 'q' },
      { k: 'hn', label: 'HN', type: 'text', req: true, w: 'q' },
      { k: 'an', label: 'AN', type: 'text', w: 'q' },
      { k: 'bookAt', label: 'วันที่ / เวลาที่จอง', type: 'datetime', req: true, w: 'half' },
      { k: 'diagnosis', label: 'Diagnosis', type: 'text', req: true, w: 'full' },
      { k: 'underlying', label: 'Underlying', type: 'text', w: 'full' },
      { type: 'h', label: 'การผ่าตัด', color: 'blue', icon: '🩺' },
      { k: 'operation', label: 'Operation', type: 'text', w: 'half' },
      { k: 'opDate', label: 'เมื่อวันที่', type: 'date', w: 'q' },
      { k: 'opTime', label: 'เวลา', type: 'time', w: 'q' },
      { k: 'gm', label: 'G/M', type: 'text', w: 'full' },
      { k: 'surgeon', label: 'แพทย์ที่ผ่าตัด', type: 'text', w: 'half' },
      { k: 'attending', label: 'แพทย์เจ้าของไข้', type: 'text', w: 'half' },
      { type: 'h', label: 'ผู้จอง', color: 'slate', icon: '✍️' },
      { k: 'requestDoctor', label: 'แพทย์ / พยาบาลผู้จอง', type: 'sig', req: true },
      { type: 'h', label: 'ICU Note (PICU เป็นผู้บันทึก)', color: 'green', icon: '🏥' },
      { k: 'admitAt', label: 'รับเข้าหอ PICU เมื่อวันที่ / เวลา', type: 'icu', w: 'half' },
      { k: 'dischargeAt', label: 'ย้ายออกจาก PICU เมื่อวันที่ / เวลา', type: 'icu', w: 'half' },
      { k: 'dischargeReason', label: 'เหตุผลการย้ายออก (1. หายดีขึ้น 2. ต้องการเตียงสำหรับผู้ป่วยอื่น 3. อื่นๆ)', type: 'icu', w: 'full' },
      { k: 'sender', label: 'แพทย์ / พยาบาลผู้ส่งออก', type: 'icusig' }
    ]
  }
};
