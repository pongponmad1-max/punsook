/**
 * Executive Report Builder & Excel/CSV Export Module
 * - Generates 3-worksheet Excel (.xlsx) via SheetJS
 * - Generates UTF-8 BOM CSV for clean Thai text in Excel
 * - Builds formal Executive A4 Print/PDF Report preview
 */
(function (global) {
  'use strict';

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function exportExcelWorkbook(analytics, formatThaiDate) {
    if (typeof global.XLSX === 'undefined') {
      throw new Error('ไม่สามารถโหลดไลบรารี SheetJS สำหรับส่งออก Excel ได้ กรุณาตรวจสอบอินเทอร์เน็ตหรือใช้ CSV');
    }

    const wb = global.XLSX.utils.book_new();

    // Sheet 1: สรุปภาพรวมรายเขต
    const zoneRows = analytics.zoneStats.map((z) => ({
      'เขตเรือนจำ': `เขต ${z.zone}`,
      'จำนวนเรือนจำทั้งหมด (แห่ง)': z.total,
      'ลงพื้นที่แล้ว (แห่ง)': z.visited,
      'ยังไม่เคยลงพื้นที่ (แห่ง)': z.unvisited,
      'ร้อยละความครอบคลุม (%)': z.pct,
      'จำนวนครั้งที่ลงพื้นที่รวม': z.totalVisits,
      'จังหวัดในเขต': z.provinces.join(', ')
    }));
    zoneRows.push({
      'เขตเรือนจำ': 'รวมทั่วประเทศ',
      'จำนวนเรือนจำทั้งหมด (แห่ง)': analytics.kpis.totalPrisons,
      'ลงพื้นที่แล้ว (แห่ง)': analytics.kpis.visitedPrisons,
      'ยังไม่เคยลงพื้นที่ (แห่ง)': analytics.kpis.unvisitedPrisons,
      'ร้อยละความครอบคลุม (%)': analytics.kpis.coveragePct,
      'จำนวนครั้งที่ลงพื้นที่รวม': analytics.kpis.totalVisits,
      'จังหวัดในเขต': `${analytics.kpis.visitedProvinces}/${analytics.kpis.totalProvinces} จังหวัด`
    });
    const wsZone = global.XLSX.utils.json_to_sheet(zoneRows);
    wsZone['!cols'] = [{ wch: 16 }, { wch: 24 }, { wch: 20 }, { wch: 22 }, { wch: 22 }, { wch: 22 }, { wch: 52 }];
    global.XLSX.utils.book_append_sheet(wb, wsZone, 'สรุปภาพรวมรายเขต');

    // Sheet 2: ข้อมูลลงพื้นที่ (Normalized)
    const visitRows = [];
    analytics.trips.forEach((t) => {
      t.items.forEach((v) => {
        visitRows.push({
          'Trip ID': v.tripId,
          'วันที่ลงพื้นที่ (พ.ศ.)': formatThaiDate(v.visitDateIso),
          'วันที่ลงพื้นที่ (ISO)': v.visitDateIso,
          'สถานะ': t.isUpcoming ? 'แผนลงพื้นที่ล่วงหน้า' : 'ลงพื้นที่แล้ว',
          'เรือนจำ/ทัณฑสถาน': v.prison,
          'ประเภทเรือนจำ': v.prisonType,
          'จังหวัด': v.province,
          'เขตเรือนจำ': v.zone,
          'โรงพยาบาลแม่ข่าย': v.hospital,
          'ผู้ลงพื้นที่หลัก': v.leader,
          'ภารกิจที่ไป': v.mission,
          'หมายเหตุ': v.note
        });
      });
    });
    const wsVisits = global.XLSX.utils.json_to_sheet(visitRows);
    wsVisits['!cols'] = [
      { wch: 22 }, { wch: 18 }, { wch: 14 }, { wch: 20 }, { wch: 30 },
      { wch: 22 }, { wch: 16 }, { wch: 12 }, { wch: 28 }, { wch: 34 }, { wch: 34 }, { wch: 24 }
    ];
    global.XLSX.utils.book_append_sheet(wb, wsVisits, 'ประวัติลงพื้นที่');

    // Sheet 3: สถานะเรือนจำทั้ง 142 แห่ง
    const dirRows = analytics.prisonDirectory.map((p, idx) => ({
      'ลำดับ': idx + 1,
      'ชื่อเรือนจำ': p.name,
      'ประเภทเรือนจำ': p.type,
      'จังหวัด': p.province,
      'เขตเรือนจำ': p.zone,
      'โรงพยาบาลแม่ข่าย': p.hospital,
      'สถานะการลงพื้นที่': p.isVisited ? 'ลงพื้นที่แล้ว' : 'ยังไม่เคยลงพื้นที่',
      'จำนวนครั้งที่ลง': p.visitCount,
      'วันที่ลงล่าสุด': p.lastVisitIso ? formatThaiDate(p.lastVisitIso) : '-',
      'ผู้ลงพื้นที่ล่าสุด': p.lastLeader || '-'
    }));
    const wsDir = global.XLSX.utils.json_to_sheet(dirRows);
    wsDir['!cols'] = [
      { wch: 8 }, { wch: 32 }, { wch: 22 }, { wch: 16 }, { wch: 12 },
      { wch: 30 }, { wch: 20 }, { wch: 14 }, { wch: 18 }, { wch: 34 }
    ];
    global.XLSX.utils.book_append_sheet(wb, wsDir, 'สถานะเรือนจำ_142แห่ง');

    const dateTag = new Date().toISOString().slice(0, 10);
    global.XLSX.writeFile(wb, `รายงานลงพื้นที่_ราชทัณฑ์ปันสุข_${dateTag}.xlsx`);
  }

  function exportCsv(rows, headers, filename) {
    const escapeCell = (val) => {
      const s = String(val == null ? '' : val);
      if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [
      headers.map(escapeCell).join(','),
      ...rows.map((r) => r.map(escapeCell).join(','))
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function renderExecutiveReportHtml(analytics, formatThaiDate) {
    const k = analytics.kpis;
    const todayFormatted = formatThaiDate(new Date().toISOString().slice(0, 10), true);

    const zoneRowsHtml = analytics.zoneStats.map((z) => `
      <tr>
        <td><strong>เขตเรือนจำที่ ${z.zone}</strong></td>
        <td style="text-align:center;">${z.total}</td>
        <td style="text-align:center;color:#0f766e;font-weight:600;">${z.visited}</td>
        <td style="text-align:center;color:${z.unvisited ? '#b45309' : '#0f766e'};font-weight:600;">${z.unvisited}</td>
        <td style="text-align:center;"><strong>${z.pct}%</strong></td>
        <td style="text-align:center;">${z.totalVisits}</td>
      </tr>
    `).join('');

    const leaderRowsHtml = analytics.leaderStats.map((l) => `
      <tr>
        <td>${escHtml(l.name)}</td>
        <td style="text-align:center;">${l.trips} ทริป</td>
        <td style="text-align:center;">${l.visits} ครั้ง</td>
      </tr>
    `).join('');

    const unvisitedList = analytics.prisonDirectory
      .filter((p) => !p.isVisited)
      .sort((a, b) => a.zone - b.zone || a.province.localeCompare(b.province, 'th'));

    const unvisitedHtml = unvisitedList.length
      ? `<div class="unvisited-columns">
          ${unvisitedList.map((p, i) => `
            <div class="unvisited-item">
              <span>${i + 1}. ${escHtml(p.name)}</span>
              <span style="color:#64748b;white-space:nowrap;">จ.${escHtml(p.province)} (เขต ${p.zone})</span>
            </div>
          `).join('')}
        </div>`
      : `<p style="color:#0f766e;font-weight:600;">ลงพื้นที่ครบทุกเรือนจำทั่วประเทศแล้ว (100%)</p>`;

    const recentTripsHtml = analytics.trips.slice(0, 10).map((t) => `
      <tr>
        <td style="white-space:nowrap;">${formatThaiDate(t.visitDateIso)} ${t.isUpcoming ? '<span class="badge badge-upcoming">แผนล่วงหน้า</span>' : ''}</td>
        <td>${escHtml(t.items.map((i) => i.prison).join(', '))}</td>
        <td>${escHtml(t.leader)}</td>
        <td>${escHtml(t.mission)}</td>
      </tr>
    `).join('');

    return `
      <div class="report-header">
        <div class="report-crest">โครงการราชทัณฑ์ปันสุข ทำความ ดี เพื่อชาติ ศาสน์ กษัตริย์</div>
        <h2>รายงานสรุปผลการลงพื้นที่ตรวจเยี่ยมเรือนจำและทัณฑสถานทั่วประเทศ</h2>
        <p>ข้อมูล ณ วันที่ ${todayFormatted} · ครอบคลุมเรือนจำ ${k.visitedPrisons} จาก ${k.totalPrisons} แห่ง (${k.coveragePct}%)</p>
      </div>

      <div class="report-kpi-row">
        <div class="report-kpi-box">
          <div class="num">${k.coveragePct}%</div>
          <div class="lbl">ความครอบคลุม (${k.visitedPrisons}/${k.totalPrisons} แห่ง)</div>
        </div>
        <div class="report-kpi-box">
          <div class="num">${k.unvisitedPrisons}</div>
          <div class="lbl">เรือนจำที่ยังไม่เคยลงพื้นที่ (แห่ง)</div>
        </div>
        <div class="report-kpi-box">
          <div class="num">${k.totalTrips}</div>
          <div class="lbl">จำนวนทริปทั้งหมด (${k.totalVisits} ครั้ง)</div>
        </div>
        <div class="report-kpi-box">
          <div class="num">${k.visitedProvinces}/${k.totalProvinces}</div>
          <div class="lbl">จังหวัดที่ลงพื้นที่แล้ว</div>
        </div>
      </div>

      <div class="report-section">
        <h3>1. ตารางสรุปความครอบคลุมแยกตามเขตเรือนจำ (เขต 1 – 10)</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>เขตเรือนจำ</th>
                <th style="text-align:center;">ทั้งหมด (แห่ง)</th>
                <th style="text-align:center;">ลงพื้นที่แล้ว</th>
                <th style="text-align:center;">คงเหลือ</th>
                <th style="text-align:center;">ร้อยละ</th>
                <th style="text-align:center;">จำนวนครั้งรวม</th>
              </tr>
            </thead>
            <tbody>
              ${zoneRowsHtml}
              <tr style="background:#f8f6fd;font-weight:700;">
                <td>รวมทั้งหมดทั่วประเทศ</td>
                <td style="text-align:center;">${k.totalPrisons}</td>
                <td style="text-align:center;color:#0f766e;">${k.visitedPrisons}</td>
                <td style="text-align:center;color:#b45309;">${k.unvisitedPrisons}</td>
                <td style="text-align:center;">${k.coveragePct}%</td>
                <td style="text-align:center;">${k.totalVisits}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="report-section">
        <h3>2. สรุปผลการลงพื้นที่จำแนกตามผู้ลงพื้นที่หลัก</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>ผู้ลงพื้นที่หลัก</th>
                <th style="text-align:center;">จำนวนทริป</th>
                <th style="text-align:center;">จำนวนเรือนจำที่ลงพื้นที่ (ครั้ง)</th>
              </tr>
            </thead>
            <tbody>${leaderRowsHtml}</tbody>
          </table>
        </div>
      </div>

      <div class="report-section">
        <h3>3. รายชื่อเรือนจำ/ทัณฑสถานที่ยังไม่เคยลงพื้นที่ (${unvisitedList.length} แห่ง) — สำหรับวางแผนทริปถัดไป</h3>
        ${unvisitedHtml}
      </div>

      <div class="report-section">
        <h3>4. รายการลงพื้นที่ล่าสุดและแผนล่วงหน้า (10 ทริปล่าสุด)</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>วันที่ลงพื้นที่</th>
                <th>เรือนจำ/ทัณฑสถาน</th>
                <th>ผู้ลงพื้นที่หลัก</th>
                <th>ภารกิจที่ไป</th>
              </tr>
            </thead>
            <tbody>${recentTripsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  global.ExportReport = {
    exportExcelWorkbook,
    exportCsv,
    renderExecutiveReportHtml
  };
})(window);
