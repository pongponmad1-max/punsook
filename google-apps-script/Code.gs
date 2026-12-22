/**
 * ระบบบันทึกและแสดงผลข้อมูลการลงพื้นที่เรือนจำ โครงการราชทัณฑ์ปันสุขฯ
 * Google Apps Script Backend API (Real-time Read/Write Bridge + Admin Passcode Auth)
 *
 * วิธีติดตั้งและอัปเดต:
 * 1. เปิดไฟล์ Google Sheet > เมนู ส่วนขยาย (Extensions) > Apps Script
 * 2. วางโค้ดทั้งหมดนี้แทนที่โค้ดเดิม แล้วกด บันทึก (Ctrl+S)
 * 3. ตั้งค่ารหัสผ่านเจ้าหน้าที่ (ปลอดภัย ไม่เก็บรหัสในโค้ด):
 *    - ไปที่เมนูรูปเฟือง การตั้งค่าโปรเจกต์ (Project Settings) ด้านซ้าย
 *    - เลื่อนลงมาที่ พร็อพเพอร์ตี้สคริปต์ (Script Properties) > กด เพิ่มพร็อพเพอร์ตี้สคริปต์
 *    - พร็อพเพอร์ตี้ (Property): ADMIN_PASSCODE
 *    - ค่า (Value): <รหัสผ่านเจ้าหน้าที่ที่ต้องการตั้ง>  แล้วกด บันทึกพร็อพเพอร์ตี้สคริปต์
 * 4. กด Deploy:
 *    - ครั้งแรก: Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone)
 *    - อัปเดตครั้งถัดไป (ใช้ URL เดิม): Deploy > Manage deployments > รูปดินสอ (Edit) > Version: New version > Deploy
 */

const SHEET_PRISONS = 'ข้อมูลเรือนจำ';
const SHEET_VISITS = 'ข้อมูลลงพื้นที่';
const TIMEZONE = 'Asia/Bangkok';
const ADMIN_PASSCODE_PROP = 'ADMIN_PASSCODE';

function getSpreadsheet_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getConfiguredPasscode_() {
  const val = PropertiesService.getScriptProperties().getProperty(ADMIN_PASSCODE_PROP);
  return String(val || '').trim();
}

function safeEqual_(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  let diff = s1.length ^ s2.length;
  const maxLen = Math.max(s1.length, s2.length);
  for (let i = 0; i < maxLen; i++) {
    diff |= (s1.charCodeAt(i) || 0) ^ (s2.charCodeAt(i) || 0);
  }
  return diff === 0 && s1.length > 0;
}

function requireAdminAuth_(body) {
  const configured = getConfiguredPasscode_();
  if (!configured) {
    return {
      ok: false,
      authError: true,
      error: 'ยังไม่ได้ตั้งค่ารหัสผ่านเจ้าหน้าที่ (ADMIN_PASSCODE) ใน Script Properties ของ Apps Script'
    };
  }
  const provided = String((body && body.passcode) || '').trim();
  if (!provided || !safeEqual_(provided, configured)) {
    return {
      ok: false,
      authError: true,
      error: 'รหัสผ่านเจ้าหน้าที่ไม่ถูกต้อง หรือยังไม่ได้เข้าสู่ระบบ'
    };
  }
  return null;
}

function jsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'getAll';
    if (action === 'ping') {
      return jsonOutput_({
        ok: true,
        title: getSpreadsheet_().getName(),
        authConfigured: Boolean(getConfiguredPasscode_()),
        serverTime: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss')
      });
    }
    if (action === 'getAll') {
      return jsonOutput_(getAllData_());
    }
    return jsonOutput_({ ok: false, error: 'Unknown GET action: ' + action });
  } catch (err) {
    return jsonOutput_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action || '';

    // 1. Read-only action (ไม่ต้องใช้รหัสผ่าน)
    if (action === 'getAll') {
      return jsonOutput_(getAllData_());
    }

    // 2. Verify staff passcode action
    if (action === 'verifyAuth') {
      const authFail = requireAdminAuth_(body);
      if (authFail) return jsonOutput_(authFail);
      return jsonOutput_({
        ok: true,
        authenticated: true,
        message: 'ยืนยันสิทธิ์เจ้าหน้าที่เรียบร้อยแล้ว'
      });
    }

    // 3. Mutating actions: บังคับตรวจสอบรหัสผ่านเจ้าหน้าที่ฝั่ง Server ทุกคำสั่ง
    const authFail = requireAdminAuth_(body);
    if (authFail) return jsonOutput_(authFail);

    let result;
    switch (action) {
      case 'addTrip':
        result = addTrip_(body.payload || {});
        break;
      case 'updateTrip':
        result = updateTrip_(body.payload || {});
        break;
      case 'deleteTrip':
        result = deleteTrip_(body.payload || {});
        break;
      case 'addPrison':
        result = addPrison_(body.payload || {});
        break;
      case 'updatePrison':
        result = updatePrison_(body.payload || {});
        break;
      case 'deletePrison':
        result = deletePrison_(body.payload || {});
        break;
      case 'normalizeSheet':
        result = normalizeSheetData_();
        break;
      default:
        result = { ok: false, error: 'Unknown POST action: ' + action };
    }
    return jsonOutput_(result);
  } catch (err) {
    return jsonOutput_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function formatDateValue_(val) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    let y = val.getFullYear();
    const m = val.getMonth() + 1;
    const d = val.getDate();
    if (y >= 2400) y -= 543; // แก้กรณีปี พ.ศ. ถูกเก็บเป็น ค.ศ.
    return [y, ('0' + m).slice(-2), ('0' + d).slice(-2)].join('-');
  }
  const s = String(val || '').trim();
  const match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) {
    let y = parseInt(match[3], 10);
    if (y >= 2400) y -= 543;
    const m = ('0' + parseInt(match[2], 10)).slice(-2);
    const d = ('0' + parseInt(match[1], 10)).slice(-2);
    return y + '-' + m + '-' + d;
  }
  return s;
}

function formatTimestampValue_(val) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  }
  return String(val || '').trim();
}

function normalizeLeaderName_(name) {
  const s = String(name || '').trim().replace(/\s+/g, ' ');
  if (s === 'พลเอกไพบูลย์ คุ้มฉายา') return 'พลเอก ไพบูลย์ คุ้มฉายา';
  return s;
}

function parseIsoDateToDateObject_(isoStr) {
  const s = String(isoStr || '').trim();
  let y, m, d;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const parts = s.split('-');
    y = parseInt(parts[0], 10);
    m = parseInt(parts[1], 10);
    d = parseInt(parts[2], 10);
  } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
    const parts = s.split('/');
    d = parseInt(parts[0], 10);
    m = parseInt(parts[1], 10);
    y = parseInt(parts[2], 10);
  } else {
    throw new Error('รูปแบบวันที่ไม่ถูกต้อง: ' + s);
  }
  if (y >= 2400) y -= 543;
  return new Date(y, m - 1, d);
}

function getAllData_() {
  const ss = getSpreadsheet_();
  const pSheet = ss.getSheetByName(SHEET_PRISONS);
  const vSheet = ss.getSheetByName(SHEET_VISITS);
  if (!pSheet || !vSheet) {
    throw new Error('ไม่พบแท็บ "' + SHEET_PRISONS + '" หรือ "' + SHEET_VISITS + '"');
  }

  const pValues = pSheet.getDataRange().getValues();
  const prisons = [];
  for (let i = 1; i < pValues.length; i++) {
    const row = pValues[i];
    const name = String(row[0] || '').trim();
    if (!name) continue;
    prisons.push({
      rowIndex: i + 1,
      name: name,
      type: String(row[1] || '').trim(),
      province: String(row[2] || '').trim(),
      zone: Number(row[3]) || 0,
      hospital: String(row[4] || '').trim()
    });
  }

  const vValues = vSheet.getDataRange().getValues();
  const visits = [];
  for (let i = 1; i < vValues.length; i++) {
    const row = vValues[i];
    const tripId = String(row[0] || '').trim();
    const prison = String(row[3] || '').trim();
    if (!tripId && !prison) continue;
    visits.push({
      rowIndex: i + 1,
      tripId: tripId,
      timestamp: formatTimestampValue_(row[1]),
      visitDate: formatDateValue_(row[2]),
      prison: prison,
      province: String(row[4] || '').trim(),
      zone: Number(row[5]) || 0,
      hospital: String(row[6] || '').trim(),
      leader: String(row[7] || '').trim(),
      mission: String(row[8] || '').trim(),
      note: String(row[9] || '').trim()
    });
  }

  return {
    ok: true,
    title: ss.getName(),
    syncedAt: Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss'+07:00'"),
    prisons: prisons,
    visits: visits
  };
}

function buildPrisonLookup_(ss) {
  const pSheet = ss.getSheetByName(SHEET_PRISONS);
  const vals = pSheet.getDataRange().getValues();
  const map = {};
  for (let i = 1; i < vals.length; i++) {
    const name = String(vals[i][0] || '').trim();
    if (name) {
      map[name] = {
        type: String(vals[i][1] || '').trim(),
        province: String(vals[i][2] || '').trim(),
        zone: Number(vals[i][3]) || 0,
        hospital: String(vals[i][4] || '').trim()
      };
    }
  }
  return map;
}

function addTrip_(payload) {
  const ss = getSpreadsheet_();
  const vSheet = ss.getSheetByName(SHEET_VISITS);
  const prisonNames = Array.isArray(payload.prisons) ? payload.prisons : [];
  if (prisonNames.length === 0) throw new Error('กรุณาเลือกเรือนจำอย่างน้อย 1 แห่ง');

  const now = new Date();
  const tripId = payload.tripId || ('TRIP-' + Utilities.formatDate(now, TIMEZONE, 'yyyyMMdd-HHmmss'));
  const visitDateObj = parseIsoDateToDateObject_(payload.visitDate);
  const leader = normalizeLeaderName_(payload.leader);
  const mission = String(payload.mission || '').trim();
  const note = String(payload.note || '').trim();

  if (!leader) throw new Error('กรุณาระบุผู้ลงพื้นที่หลัก');
  if (!mission) throw new Error('กรุณาระบุภารกิจที่ไป');

  const lookup = buildPrisonLookup_(ss);
  const rowsToAdd = prisonNames.map(function (pName) {
    const cleanName = String(pName || '').trim();
    const info = lookup[cleanName] || {};
    return [
      tripId,
      now,
      visitDateObj,
      cleanName,
      info.province || '',
      info.zone || '',
      info.hospital || '',
      leader,
      mission,
      note
    ];
  });

  const startRow = vSheet.getLastRow() + 1;
  const range = vSheet.getRange(startRow, 1, rowsToAdd.length, 10);
  range.setValues(rowsToAdd);
  vSheet.getRange(startRow, 2, rowsToAdd.length, 1).setNumberFormat('yyyy-MM-dd HH:mm:ss');
  vSheet.getRange(startRow, 3, rowsToAdd.length, 1).setNumberFormat('dd/MM/yyyy');

  const fresh = getAllData_();
  fresh.tripId = tripId;
  fresh.message = 'บันทึกทริป ' + tripId + ' (' + rowsToAdd.length + ' เรือนจำ) เรียบร้อยแล้ว';
  return fresh;
}

function deleteTripRowsOnly_(vSheet, tripId) {
  const vals = vSheet.getDataRange().getValues();
  let deleted = 0;
  for (let i = vals.length - 1; i >= 1; i--) {
    if (String(vals[i][0] || '').trim() === tripId) {
      vSheet.deleteRow(i + 1);
      deleted++;
    }
  }
  return deleted;
}

function updateTrip_(payload) {
  const tripId = String(payload.tripId || '').trim();
  if (!tripId) throw new Error('ไม่พบ Trip ID ที่ต้องการแก้ไข');
  const ss = getSpreadsheet_();
  const vSheet = ss.getSheetByName(SHEET_VISITS);
  const removed = deleteTripRowsOnly_(vSheet, tripId);
  if (removed === 0) throw new Error('ไม่พบข้อมูลทริป ' + tripId);
  const res = addTrip_({
    tripId: tripId,
    visitDate: payload.visitDate,
    leader: payload.leader,
    mission: payload.mission,
    note: payload.note,
    prisons: payload.prisons
  });
  res.message = 'อัปเดตทริป ' + tripId + ' เรียบร้อยแล้ว';
  return res;
}

function deleteTrip_(payload) {
  const tripId = String(payload.tripId || '').trim();
  if (!tripId) throw new Error('ไม่พบ Trip ID ที่ต้องการลบ');
  const ss = getSpreadsheet_();
  const vSheet = ss.getSheetByName(SHEET_VISITS);
  const removed = deleteTripRowsOnly_(vSheet, tripId);
  if (removed === 0) throw new Error('ไม่พบข้อมูลทริป ' + tripId);
  const fresh = getAllData_();
  fresh.message = 'ลบทริป ' + tripId + ' (' + removed + ' แถว) เรียบร้อยแล้ว';
  return fresh;
}

function addPrison_(payload) {
  const ss = getSpreadsheet_();
  const pSheet = ss.getSheetByName(SHEET_PRISONS);
  const name = String(payload.name || '').trim();
  const type = String(payload.type || '').trim();
  const province = String(payload.province || '').trim();
  const zone = Number(payload.zone) || 0;
  const hospital = String(payload.hospital || '').trim();

  if (!name || !province || !zone) throw new Error('กรุณากรอกชื่อเรือนจำ จังหวัด และเขตเรือนจำให้ครบถ้วน');

  const existing = pSheet.getDataRange().getValues();
  for (let i = 1; i < existing.length; i++) {
    if (String(existing[i][0] || '').trim() === name) {
      throw new Error('มีชื่อเรือนจำ "' + name + '" อยู่ในระบบแล้ว');
    }
  }

  pSheet.appendRow([name, type, province, zone, hospital]);
  const fresh = getAllData_();
  fresh.message = 'เพิ่มเรือนจำ "' + name + '" เรียบร้อยแล้ว';
  return fresh;
}

function updatePrison_(payload) {
  const ss = getSpreadsheet_();
  const pSheet = ss.getSheetByName(SHEET_PRISONS);
  const originalName = String(payload.originalName || payload.name || '').trim();
  const name = String(payload.name || '').trim();
  const type = String(payload.type || '').trim();
  const province = String(payload.province || '').trim();
  const zone = Number(payload.zone) || 0;
  const hospital = String(payload.hospital || '').trim();

  if (!originalName || !name || !province || !zone) {
    throw new Error('กรุณากรอกข้อมูลเรือนจำให้ครบถ้วน');
  }

  const vals = pSheet.getDataRange().getValues();
  let targetRow = -1;
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][0] || '').trim() === originalName) {
      targetRow = i + 1;
      break;
    }
  }
  if (targetRow === -1) throw new Error('ไม่พบเรือนจำ "' + originalName + '"');

  pSheet.getRange(targetRow, 1, 1, 5).setValues([[name, type, province, zone, hospital]]);

  // อัปเดตข้อมูลอ้างอิงในแท็บลงพื้นที่ด้วยถ้ามีการเปลี่ยนชื่อ/จังหวัด/เขต/รพ.แม่ข่าย
  if (payload.cascadeVisits !== false) {
    const vSheet = ss.getSheetByName(SHEET_VISITS);
    const vVals = vSheet.getDataRange().getValues();
    for (let i = 1; i < vVals.length; i++) {
      if (String(vVals[i][3] || '').trim() === originalName) {
        vSheet.getRange(i + 1, 4, 1, 4).setValues([[name, province, zone, hospital]]);
      }
    }
  }

  const fresh = getAllData_();
  fresh.message = 'อัปเดตข้อมูลเรือนจำ "' + name + '" เรียบร้อยแล้ว';
  return fresh;
}

function deletePrison_(payload) {
  const ss = getSpreadsheet_();
  const pSheet = ss.getSheetByName(SHEET_PRISONS);
  const vSheet = ss.getSheetByName(SHEET_VISITS);
  const name = String(payload.name || '').trim();
  if (!name) throw new Error('ไม่พบชื่อเรือนจำที่ต้องการลบ');

  if (!payload.force) {
    const vVals = vSheet.getDataRange().getValues();
    for (let i = 1; i < vVals.length; i++) {
      if (String(vVals[i][3] || '').trim() === name) {
        throw new Error('ไม่สามารถลบได้ เนื่องจากมีประวัติการลงพื้นที่ของ "' + name + '" อยู่ในระบบ');
      }
    }
  }

  const vals = pSheet.getDataRange().getValues();
  for (let i = vals.length - 1; i >= 1; i--) {
    if (String(vals[i][0] || '').trim() === name) {
      pSheet.deleteRow(i + 1);
      const fresh = getAllData_();
      fresh.message = 'ลบเรือนจำ "' + name + '" เรียบร้อยแล้ว';
      return fresh;
    }
  }
  throw new Error('ไม่พบเรือนจำ "' + name + '"');
}

function normalizeSheetData_() {
  const ss = getSpreadsheet_();
  const vSheet = ss.getSheetByName(SHEET_VISITS);
  const range = vSheet.getDataRange();
  const vals = range.getValues();
  let fixedDates = 0;
  let fixedLeaders = 0;

  for (let i = 1; i < vals.length; i++) {
    const dVal = vals[i][2];
    if (dVal instanceof Date && dVal.getFullYear() >= 2400) {
      const fixed = new Date(dVal.getFullYear() - 543, dVal.getMonth(), dVal.getDate());
      vSheet.getRange(i + 1, 3).setValue(fixed).setNumberFormat('dd/MM/yyyy');
      fixedDates++;
    }
    const leaderRaw = String(vals[i][7] || '').trim();
    const leaderClean = normalizeLeaderName_(leaderRaw);
    if (leaderRaw !== leaderClean) {
      vSheet.getRange(i + 1, 8).setValue(leaderClean);
      fixedLeaders++;
    }
  }

  const fresh = getAllData_();
  fresh.message = 'ปรับมาตรฐานข้อมูลสำเร็จ: แก้ไขวันที่ พ.ศ. ' + fixedDates + ' แถว และรวมชื่อผู้ลงพื้นที่ ' + fixedLeaders + ' แถว';
  return fresh;
}
