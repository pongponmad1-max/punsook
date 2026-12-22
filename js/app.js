/**
 * Main Application Controller
 * Wires all 5 views:
 * 1. Executive Dashboard & 77-Province Thailand Map
 * 2. Multi-Prison Trip Entry / Edit Form with Smart Dropdowns
 * 3. Trip History (Card & Table Views + Edit/Delete)
 * 4. Prison Directory & Master Management (142 Prisons CRUD)
 * 5. Executive Report Preview & Excel/CSV/PDF Export
 */
(function (global) {
  'use strict';

  const DS = global.DataService;
  const CM = global.ChartsMap;
  const ER = global.ExportReport;

  const VIEW_META = {
    dashboard: {
      title: 'แดชบอร์ดภาพรวมการลงพื้นที่เรือนจำ',
      subtitle: 'โครงการราชทัณฑ์ปันสุข ทำความ ดี เพื่อชาติ ศาสน์ กษัตริย์'
    },
    'add-trip': {
      title: 'บันทึกข้อมูลการลงพื้นที่เรือนจำ',
      subtitle: 'เลือกวันที่ ผู้ลงพื้นที่ ภารกิจ และเพิ่มหลายเรือนจำใน 1 ทริปได้ทันที'
    },
    trips: {
      title: 'ประวัติการลงพื้นที่และแผนล่วงหน้า',
      subtitle: 'ตรวจสอบ ค้นหา แก้ไข หรือส่งออกรายการลงพื้นที่ทั้งหมด'
    },
    prisons: {
      title: 'ฐานข้อมูลเรือนจำและทัณฑสถาน (Master Data)',
      subtitle: 'ติดตามสถานะความครอบคลุมทั้ง 142 แห่ง และจัดการข้อมูลโรงพยาบาลแม่ข่าย'
    },
    report: {
      title: 'รายงานสรุปสำหรับผู้บริหาร & ส่งออกข้อมูล',
      subtitle: 'พร้อมส่งออก Excel (.xlsx), CSV (UTF-8) และพิมพ์เป็น PDF ขนาด A4'
    }
  };

  const ui = {
    activeView: 'dashboard',
    mapMode: 'province',
    tripsViewMode: 'cards',
    prisonStatusFilter: 'all',
    pickerUnvisitedOnly: false,
    selectedPrisons: new Set(),
    confirmCallback: null,
    pendingAdminAction: null,
    activeDetailPrison: null,
    activeDetailProvince: null
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function refreshIcons() {
    if (global.lucide && typeof global.lucide.createIcons === 'function') {
      global.lucide.createIcons();
    }
  }

  function showToast(message, type = 'info') {
    const box = $('toast-container');
    if (!box) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<span>${esc(message)}</span>`;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3800);
  }

  function openConfirm(title, message, onConfirm) {
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    ui.confirmCallback = onConfirm;
    $('dialog-confirm').showModal();
  }

  // ---------- Admin Auth UI Helpers ----------
  function updateAuthUI() {
    const isAdmin = DS.isAdmin();
    document.body.classList.toggle('is-admin', isAdmin);
    const meta = $('sidebar-auth-meta');
    if (meta) {
      meta.textContent = isAdmin ? 'สิทธิ์เจ้าหน้าที่ (แก้ไขข้อมูลได้)' : 'โหมดดูข้อมูล (อ่านอย่างเดียว)';
      meta.style.color = isAdmin ? '#6ee7b7' : 'var(--gold-400)';
    }
    const lockBadge = $('nav-badge-add-lock');
    if (lockBadge) {
      lockBadge.textContent = isAdmin ? 'ปลดล็อก' : 'เจ้าหน้าที่';
    }
    refreshIcons();
  }

  function openAdminLoginDialog(errorMessage, pendingAction) {
    ui.pendingAdminAction = typeof pendingAction === 'function' ? pendingAction : null;
    const errBox = $('admin-login-error');
    if (errorMessage) {
      errBox.textContent = errorMessage;
      errBox.classList.add('visible');
    } else {
      errBox.textContent = '';
      errBox.classList.remove('visible');
    }
    $('input-admin-passcode').value = '';
    $('input-admin-passcode').type = 'password';
    $('dialog-admin-login').showModal();
    setTimeout(() => $('input-admin-passcode').focus(), 40);
  }

  function requireAdmin(actionFn) {
    if (DS.isAdmin()) {
      actionFn();
      return;
    }
    openAdminLoginDialog('', actionFn);
  }

  function handleAuthFailure(err, fallbackMsg) {
    if (err && err.authError) {
      updateAuthUI();
      if (ui.activeView === 'add-trip') switchView('dashboard');
      openAdminLoginDialog(err.message || 'สิทธิ์เจ้าหน้าที่หมดอายุ กรุณาเข้าสู่ระบบใหม่');
      return;
    }
    showToast((fallbackMsg ? fallbackMsg + ': ' : '') + (err && err.message ? err.message : 'เกิดข้อผิดพลาด'), 'error');
  }

  // ---------- Navigation ----------
  function switchView(viewName) {
    if (viewName === 'add-trip' && !DS.isAdmin()) {
      requireAdmin(() => switchView('add-trip'));
      return;
    }
    ui.activeView = viewName;
    document.querySelectorAll('.view-panel').forEach((p) => p.classList.remove('active'));
    const target = $(`view-${viewName}`);
    if (target) target.classList.add('active');

    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === viewName);
    });

    const meta = VIEW_META[viewName] || VIEW_META.dashboard;
    $('topbar-title').textContent = meta.title;
    $('topbar-subtitle').textContent = meta.subtitle;

    // Close mobile sidebar
    $('sidebar').classList.remove('open');
    $('sidebar-backdrop').classList.remove('open');

    if (viewName === 'dashboard') {
      setTimeout(() => {
        renderChartsAndMap();
        CM.resizeAll();
      }, 40);
    } else if (viewName === 'report') {
      renderReportView();
    } else if (viewName === 'add-trip') {
      renderPrisonPicker();
      renderSelectedTray();
    }
  }

  // ---------- Sync Status Badge ----------
  function renderSyncStatus() {
    const st = DS.state;
    const dot = $('sync-dot');
    const lbl = $('sync-status-label');
    const meta = $('sync-meta-time');

    dot.className = 'status-dot';
    if (st.mode === 'gas') {
      dot.classList.add('live-rw');
      lbl.textContent = 'Real-time Read/Write';
    } else if (st.mode === 'gviz') {
      dot.classList.add('live-ro');
      lbl.textContent = 'Live Read (Google Sheet)';
    } else if (st.mode === 'local') {
      dot.classList.add('live-ro');
      lbl.textContent = 'โหมดทดลอง (Local Edit)';
    } else {
      dot.classList.add('offline');
      lbl.textContent = 'ข้อมูลสำรอง (Offline)';
    }

    const t = st.syncedAt ? new Date(st.syncedAt) : new Date();
    const timeStr = isNaN(t.getTime()) ? '' : t.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
    meta.textContent = `อัปเดตล่าสุด ${timeStr || '-'} น. · ${st.prisons.length} แห่ง`;
  }

  // ---------- Populate All Filter Dropdowns ----------
  function populateDropdowns() {
    const an = DS.state.analytics;
    if (!an) return;

    const zoneOpts = Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}">เขตเรือนจำที่ ${i + 1}</option>`).join('');
    const provOpts = an.options.provinces.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
    const typeOpts = an.options.types.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    const yearOpts = an.options.yearsBE.map((y) => `<option value="${y}">พ.ศ. ${y}</option>`).join('');
    const leaderOpts = an.options.leaders.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
    const missionOpts = an.options.missions.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('');

    // Form Leader & Mission dropdowns
    const curLeader = $('select-trip-leader').value;
    $('select-trip-leader').innerHTML =
      `<option value="">-- เลือกผู้ลงพื้นที่หลัก --</option>` +
      leaderOpts +
      `<option value="__custom__">+ ระบุผู้ลงพื้นที่หลักท่านอื่น...</option>`;
    if (curLeader) $('select-trip-leader').value = curLeader;

    const curMission = $('select-trip-mission').value;
    $('select-trip-mission').innerHTML =
      `<option value="">-- เลือกภารกิจที่ไป --</option>` +
      missionOpts +
      `<option value="__custom__">+ ระบุภารกิจอื่น...</option>`;
    if (curMission) $('select-trip-mission').value = curMission;

    // Multi-prison picker filters
    const pkZone = $('picker-zone').value;
    $('picker-zone').innerHTML = `<option value="">ทุกเขตเรือนจำ (1–10)</option>${zoneOpts}`;
    if (pkZone) $('picker-zone').value = pkZone;

    const pkType = $('picker-type').value;
    $('picker-type').innerHTML = `<option value="">ทุกประเภทเรือนจำ</option>${typeOpts}`;
    if (pkType) $('picker-type').value = pkType;

    updatePickerProvinces();

    // Trips history filters
    const tfYear = $('trips-filter-year').value;
    $('trips-filter-year').innerHTML = `<option value="">ทุกปี พ.ศ.</option>${yearOpts}`;
    if (tfYear) $('trips-filter-year').value = tfYear;

    const tfZone = $('trips-filter-zone').value;
    $('trips-filter-zone').innerHTML = `<option value="">ทุกเขต (1–10)</option>${zoneOpts}`;
    if (tfZone) $('trips-filter-zone').value = tfZone;

    const tfLead = $('trips-filter-leader').value;
    $('trips-filter-leader').innerHTML = `<option value="">ผู้ลงพื้นที่หลักทั้งหมด</option>${leaderOpts}`;
    if (tfLead) $('trips-filter-leader').value = tfLead;

    const tfMis = $('trips-filter-mission').value;
    $('trips-filter-mission').innerHTML = `<option value="">ภารกิจทั้งหมด</option>${missionOpts}`;
    if (tfMis) $('trips-filter-mission').value = tfMis;

    // Prisons directory filters
    const pfZone = $('prisons-filter-zone').value;
    $('prisons-filter-zone').innerHTML = `<option value="">ทุกเขต (1–10)</option>${zoneOpts}`;
    if (pfZone) $('prisons-filter-zone').value = pfZone;

    const pfProv = $('prisons-filter-province').value;
    $('prisons-filter-province').innerHTML = `<option value="">ทุกจังหวัด (77 จังหวัด)</option>${provOpts}`;
    if (pfProv) $('prisons-filter-province').value = pfProv;

    const pfType = $('prisons-filter-type').value;
    $('prisons-filter-type').innerHTML = `<option value="">ทุกประเภทเรือนจำ</option>${typeOpts}`;
    if (pfType) $('prisons-filter-type').value = pfType;

    // Master prison datalists
    $('datalist-prison-types').innerHTML = an.options.types.map((t) => `<option value="${esc(t)}"></option>`).join('');
    $('datalist-provinces').innerHTML = an.options.provinces.map((p) => `<option value="${esc(p)}"></option>`).join('');
  }

  function updatePickerProvinces() {
    const an = DS.state.analytics;
    if (!an) return;
    const zoneVal = Number($('picker-zone').value) || 0;
    const prev = $('picker-province').value;
    const provs = zoneVal
      ? Array.from(new Set(an.prisonDirectory.filter((p) => p.zone === zoneVal).map((p) => p.province))).sort((a, b) => a.localeCompare(b, 'th'))
      : an.options.provinces;
    $('picker-province').innerHTML =
      `<option value="">ทุกจังหวัด (${provs.length} จังหวัด)</option>` +
      provs.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
    if (provs.includes(prev)) $('picker-province').value = prev;
  }

  // ---------- Render Dashboard ----------
  function renderDashboard() {
    const an = DS.state.analytics;
    if (!an) return;
    const k = an.kpis;

    $('nav-badge-trips').textContent = k.totalTrips;
    $('nav-badge-prisons').textContent = k.totalPrisons;

    // KPI Cards
    $('kpi-coverage-pct').textContent = `${k.coveragePct}%`;
    $('kpi-coverage-ratio').textContent = `(${k.visitedPrisons}/${k.totalPrisons} แห่ง)`;
    $('kpi-coverage-bar').style.width = `${Math.min(100, k.coveragePct)}%`;
    $('kpi-unvisited-text').textContent = `ยังไม่เคยลงพื้นที่ ${k.unvisitedPrisons} แห่ง`;

    $('kpi-total-trips').textContent = k.totalTrips;
    $('kpi-total-visits').textContent = `รวมลงพื้นที่ ${k.totalVisits} ครั้ง`;
    $('kpi-repeat-text').textContent = `ลงซ้ำ ${k.repeatPrisons} แห่ง`;

    $('kpi-visited-provinces').textContent = k.visitedProvinces;
    $('kpi-total-provinces').textContent = `/ ${k.totalProvinces} จังหวัด`;
    $('kpi-provinces-remaining').textContent = `ยังไม่เคยลงพื้นที่ ${k.totalProvinces - k.visitedProvinces} จังหวัด`;

    $('kpi-upcoming-count').textContent = k.upcomingTripsCount;
    $('kpi-completed-text').textContent = `ดำเนินการแล้ว ${k.completedTripsCount} ทริป`;

    // Upcoming trips banner
    const upSlot = $('upcoming-banner-slot');
    if (an.upcomingTrips.length > 0) {
      const next = an.upcomingTrips[an.upcomingTrips.length - 1];
      const names = next.items.map((i) => i.prison).join(', ');
      upSlot.innerHTML = `
        <div class="upcoming-banner">
          <div class="upcoming-left">
            <div class="upcoming-icon"><i data-lucide="calendar-check-2" style="width:22px;height:22px;"></i></div>
            <div>
              <div class="upcoming-title">แผนลงพื้นที่ล่วงหน้าถัดไป · ${DS.formatThaiDate(next.visitDateIso, true)}</div>
              <div class="upcoming-desc"><strong>${esc(names)}</strong> · โดย ${esc(next.leader)} (${esc(next.mission)})</div>
            </div>
          </div>
          <button type="button" class="btn btn-gold btn-sm" id="btn-banner-view-trips">ดูรายละเอียดทริป</button>
        </div>
      `;
      const btn = $('btn-banner-view-trips');
      if (btn) btn.addEventListener('click', () => switchView('trips'));
    } else {
      upSlot.innerHTML = '';
    }

    // Data hygiene notice (if BE dates or spacing mismatch detected in raw sheet)
    const hyg = DS.state.hygiene;
    const hSlot = $('hygiene-notice-slot');
    if (hyg.beDateCount > 0 || hyg.leaderSpacingCount > 0) {
      const parts = [];
      if (hyg.beDateCount > 0) parts.push(`วันที่ปี พ.ศ. ${hyg.beDateCount} แถว`);
      if (hyg.leaderSpacingCount > 0) parts.push(`ชื่อผู้ลงพื้นที่เว้นวรรคต่างกัน ${hyg.leaderSpacingCount} แถว`);
      hSlot.innerHTML = `
        <div class="hygiene-notice">
          <div>
            <strong>ปรับมาตรฐานการแสดงผลอัตโนมัติ:</strong> ระบบตรวจพบข้อมูลเก่าใน Google Sheet (${parts.join(' และ ')}) และได้แปลงให้แสดงผลอย่างถูกต้องแล้ว
          </div>
          <button type="button" class="btn btn-secondary btn-sm admin-only" id="btn-hygiene-settings">จัดการในตั้งค่า</button>
        </div>
      `;
      $('btn-hygiene-settings').addEventListener('click', openSettingsDialog);
    } else {
      hSlot.innerHTML = '';
    }

    // Zone mini cards
    $('zone-mini-grid').innerHTML = an.zoneStats.map((z) => {
      const cls = z.pct >= 100 ? 'full' : z.pct >= 65 ? 'high' : 'low';
      return `
        <div class="zone-mini-item" data-jump-zone="${z.zone}">
          <div class="zone-mini-head">
            <span>เขตเรือนจำที่ ${z.zone}</span>
            <span class="zone-mini-pct ${cls}">${z.pct}%</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-muted);margin-top:3px;">
            ลงแล้ว ${z.visited}/${z.total} แห่ง · เหลือ ${z.unvisited} แห่ง
          </div>
        </div>
      `;
    }).join('');

    document.querySelectorAll('[data-jump-zone]').forEach((el) => {
      el.addEventListener('click', () => jumpToPrisonsFilter({ zone: el.dataset.jumpZone }));
    });

    // Recent trips table
    $('dashboard-recent-tbody').innerHTML = an.trips.slice(0, 6).map((t) => `
      <tr>
        <td style="white-space:nowrap;">
          <strong>${DS.formatThaiDate(t.visitDateIso)}</strong>
          ${t.isUpcoming ? '<span class="badge badge-upcoming" style="margin-left:5px;">แผนล่วงหน้า</span>' : ''}
        </td>
        <td>
          ${t.items.map((i) => `<span class="link-cell" data-open-prison="${esc(i.prison)}">${esc(i.prison)}</span>`).join('<br/>')}
        </td>
        <td>
          ${esc(t.provinces.join(', '))}
          <div style="font-size:12px;color:var(--text-muted);">เขต ${t.zones.join(', ')}</div>
        </td>
        <td>${esc(t.leader)}</td>
        <td><span class="badge ${t.mission.includes('กำลังใจ') ? 'badge-gold' : 'badge-royal'}">${esc(t.mission)}</span></td>
      </tr>
    `).join('');

    bindPrisonDetailLinks($('dashboard-recent-tbody'));
    renderChartsAndMap();
    refreshIcons();
  }

  function renderChartsAndMap() {
    const an = DS.state.analytics;
    if (!an) return;
    CM.renderThailandMap(an, ui.mapMode, openProvinceDialog);
    CM.renderZoneChart(an, (zone) => jumpToPrisonsFilter({ zone: String(zone) }));
    CM.renderYearlyChart(an);
    CM.renderLeaderChart(an);
  }

  // ---------- View 2: Multi-Prison Trip Form ----------
  function initTripFormDefaults() {
    if (!$('input-trip-date').value) {
      $('input-trip-date').value = DS.getTodayIso();
    }
    updateThaiDatePreview();
  }

  function updateThaiDatePreview() {
    const val = $('input-trip-date').value;
    const box = $('thai-date-display');
    if (!val) {
      box.innerHTML = `<i data-lucide="calendar" style="width:14px;height:14px;"></i><span>กรุณาเลือกวันที่</span>`;
    } else {
      const isFuture = val > DS.getTodayIso();
      box.innerHTML = `<i data-lucide="calendar" style="width:14px;height:14px;"></i><span>${DS.formatThaiDate(val, true)}${isFuture ? ' (แผนลงพื้นที่ล่วงหน้า)' : ''}</span>`;
    }
    refreshIcons();
  }

  function renderPrisonPicker() {
    const an = DS.state.analytics;
    if (!an) return;
    const q = ($('picker-search').value || '').trim().toLowerCase();
    const z = Number($('picker-zone').value) || 0;
    const prov = $('picker-province').value || '';
    const type = $('picker-type').value || '';

    const list = an.prisonDirectory.filter((p) => {
      if (z && p.zone !== z) return false;
      if (prov && p.province !== prov) return false;
      if (type && p.type !== type) return false;
      if (ui.pickerUnvisitedOnly && p.isVisited) return false;
      if (q) {
        const hay = `${p.name} ${p.province} ${p.hospital} ${p.type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $('picker-result-count').textContent = `แสดง ${list.length} จาก ${an.prisonDirectory.length} แห่ง`;

    if (list.length === 0) {
      $('prison-picker-list').innerHTML = `<div class="empty-state" style="grid-column:1/-1;padding:24px;">ไม่พบเรือนจำตามเงื่อนไขที่ค้นหา</div>`;
      return;
    }

    $('prison-picker-list').innerHTML = list.map((p) => {
      const sel = ui.selectedPrisons.has(p.name);
      const statusBadge = p.isVisited
        ? `<span class="badge badge-visited" style="font-size:11px;padding:1px 7px;">เคยลง ${p.visitCount} ครั้ง</span>`
        : `<span class="badge badge-unvisited" style="font-size:11px;padding:1px 7px;">ยังไม่เคยลง</span>`;
      return `
        <button type="button" class="prison-option ${sel ? 'selected' : ''}" data-toggle-prison="${esc(p.name)}">
          <span class="picker-check">${sel ? '✓' : ''}</span>
          <span style="min-width:0;flex:1;">
            <div class="prison-opt-name">${esc(p.name)}</div>
            <div class="prison-opt-meta">จ.${esc(p.province)} · เขต ${p.zone} · ${statusBadge}</div>
            <div class="prison-opt-meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">รพ.แม่ข่าย: ${esc(p.hospital || '-')}</div>
          </span>
        </button>
      `;
    }).join('');

    $('prison-picker-list').querySelectorAll('[data-toggle-prison]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.dataset.togglePrison;
        if (ui.selectedPrisons.has(name)) ui.selectedPrisons.delete(name);
        else ui.selectedPrisons.add(name);
        renderPrisonPicker();
        renderSelectedTray();
      });
    });
  }

  function renderSelectedTray() {
    const an = DS.state.analytics;
    const count = ui.selectedPrisons.size;
    $('selected-count-badge').textContent = count;
    $('preview-row-count').textContent = `${count} แถว (${count} เรือนจำ)`;

    const editId = $('trip-edit-id').value;
    $('preview-trip-id').textContent = editId || (count > 0 ? DS.generateTripId() : 'สร้างอัตโนมัติเมื่อบันทึก');

    const tray = $('selected-tray-list');
    if (count === 0) {
      tray.innerHTML = `<div style="font-size:13.5px;color:var(--text-muted);text-align:center;padding:10px;">ยังไม่ได้เลือกเรือนจำ — คลิกเลือกเรือนจำจากรายการด้านบนได้เลย (เลือกได้หลายแห่ง)</div>`;
      return;
    }

    const dirMap = new Map(an.prisonDirectory.map((p) => [p.name, p]));
    tray.innerHTML = Array.from(ui.selectedPrisons).map((name, idx) => {
      const p = dirMap.get(name) || { name, province: '-', zone: '-', hospital: '-', visitCount: 0 };
      return `
        <div class="selected-prison-row">
          <div class="selected-prison-info">
            <div class="selected-prison-name">${idx + 1}. ${esc(p.name)}</div>
            <div class="selected-prison-sub">จ.${esc(p.province)} · เขต ${p.zone} · รพ.แม่ข่าย: ${esc(p.hospital || '-')}</div>
          </div>
          <button type="button" class="btn btn-danger-outline btn-sm" data-remove-prison="${esc(name)}">ลบออก</button>
        </div>
      `;
    }).join('');

    tray.querySelectorAll('[data-remove-prison]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.selectedPrisons.delete(btn.dataset.removePrison);
        renderPrisonPicker();
        renderSelectedTray();
      });
    });
  }

  function resetTripForm() {
    $('trip-edit-id').value = '';
    $('trip-form-heading').innerHTML = `<i data-lucide="clipboard-plus" style="width:18px;height:18px;color:var(--royal-700);"></i><span>ข้อมูลทริปลงพื้นที่ใหม่</span>`;
    $('btn-cancel-edit-trip').style.display = 'none';
    $('btn-submit-trip').innerHTML = `<i data-lucide="save" style="width:17px;height:17px;"></i><span>บันทึกการลงพื้นที่</span>`;
    $('input-trip-date').value = DS.getTodayIso();
    $('select-trip-leader').value = '';
    $('input-trip-leader-custom').style.display = 'none';
    $('input-trip-leader-custom').value = '';
    $('select-trip-mission').value = '';
    $('input-trip-mission-custom').style.display = 'none';
    $('input-trip-mission-custom').value = '';
    $('input-trip-note').value = '';
    ui.selectedPrisons.clear();
    updateThaiDatePreview();
    renderPrisonPicker();
    renderSelectedTray();
    refreshIcons();
  }

  function loadTripIntoForm(tripId) {
    const trip = DS.state.analytics.trips.find((t) => t.tripId === tripId);
    if (!trip) return;

    resetTripForm();
    $('trip-edit-id').value = trip.tripId;
    $('trip-form-heading').innerHTML = `<i data-lucide="edit-3" style="width:18px;height:18px;color:var(--gold-600);"></i><span>แก้ไขทริป ${esc(trip.tripId)}</span>`;
    $('btn-cancel-edit-trip').style.display = 'inline-flex';
    $('btn-submit-trip').innerHTML = `<i data-lucide="save" style="width:17px;height:17px;"></i><span>บันทึกการแก้ไขทริป</span>`;

    $('input-trip-date').value = trip.visitDateIso || '';
    updateThaiDatePreview();

    const leaderSel = $('select-trip-leader');
    if (Array.from(leaderSel.options).some((o) => o.value === trip.leader)) {
      leaderSel.value = trip.leader;
    } else {
      leaderSel.value = '__custom__';
      $('input-trip-leader-custom').style.display = 'block';
      $('input-trip-leader-custom').value = trip.leader;
    }

    const missionSel = $('select-trip-mission');
    if (Array.from(missionSel.options).some((o) => o.value === trip.mission)) {
      missionSel.value = trip.mission;
    } else {
      missionSel.value = '__custom__';
      $('input-trip-mission-custom').style.display = 'block';
      $('input-trip-mission-custom').value = trip.mission;
    }

    $('input-trip-note').value = trip.note || '';
    trip.items.forEach((i) => ui.selectedPrisons.add(i.prison));

    switchView('add-trip');
    renderPrisonPicker();
    renderSelectedTray();
    refreshIcons();
  }

  // ---------- View 3: Trip History ----------
  function getFilteredTrips() {
    const an = DS.state.analytics;
    if (!an) return [];
    const q = ($('trips-search').value || '').trim().toLowerCase();
    const yr = Number($('trips-filter-year').value) || 0;
    const z = Number($('trips-filter-zone').value) || 0;
    const ld = $('trips-filter-leader').value || '';
    const ms = $('trips-filter-mission').value || '';

    return an.trips.filter((t) => {
      if (yr && t.yearBE !== yr) return false;
      if (z && !t.zones.includes(z)) return false;
      if (ld && t.leader !== ld) return false;
      if (ms && t.mission !== ms) return false;
      if (q) {
        const hay = [
          t.tripId, t.leader, t.mission, t.note,
          ...t.items.map((i) => `${i.prison} ${i.province} ${i.hospital}`)
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderTripsView() {
    const filtered = getFilteredTrips();
    const totalRows = filtered.reduce((acc, t) => acc + t.items.length, 0);
    $('trips-count-summary').textContent = `แสดง ${filtered.length} ทริป (รวม ${totalRows} รายการลงพื้นที่)`;

    const cardsBox = $('trips-cards-container');
    const tableBox = $('trips-table-container');

    if (ui.tripsViewMode === 'cards') {
      cardsBox.style.display = 'grid';
      tableBox.style.display = 'none';

      if (filtered.length === 0) {
        cardsBox.innerHTML = `<div class="empty-state card" style="grid-column:1/-1;">ไม่พบประวัติการลงพื้นที่ตามเงื่อนไขที่เลือก</div>`;
        return;
      }

      cardsBox.innerHTML = filtered.map((t) => `
        <article class="trip-card ${t.isUpcoming ? 'upcoming' : ''}">
          <div class="trip-card-head">
            <div>
              <div class="trip-date-big">${DS.formatThaiDate(t.visitDateIso, true)}</div>
              <div class="trip-id-code">${esc(t.tripId)}</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
              ${t.isUpcoming ? '<span class="badge badge-upcoming">แผนล่วงหน้า</span>' : '<span class="badge badge-visited">เสร็จสิ้น</span>'}
              <span class="badge badge-neutral">${t.items.length} แห่ง</span>
            </div>
          </div>

          <div class="trip-meta-row">
            <span class="badge badge-royal">${esc(t.leader)}</span>
            <span class="badge ${t.mission.includes('กำลังใจ') ? 'badge-gold' : 'badge-neutral'}">${esc(t.mission)}</span>
          </div>

          <div class="trip-prisons-chips">
            ${t.items.map((i) => `
              <div class="trip-prison-chip" data-open-prison="${esc(i.prison)}">
                <div>
                  <strong style="color:var(--royal-900);">${esc(i.prison)}</strong>
                  <div style="font-size:12px;color:var(--text-muted);">รพ.แม่ข่าย: ${esc(i.hospital || '-')}</div>
                </div>
                <span style="font-size:12.5px;color:var(--text-secondary);white-space:nowrap;">จ.${esc(i.province)} (เขต ${i.zone})</span>
              </div>
            `).join('')}
          </div>

          ${t.note ? `<div style="font-size:13px;color:var(--text-secondary);background:var(--gold-50);padding:8px 10px;border-radius:8px;"><strong>หมายเหตุ:</strong> ${esc(t.note)}</div>` : ''}

          <div class="trip-card-actions admin-only">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-trip="${esc(t.tripId)}">
              <i data-lucide="edit-2" style="width:14px;height:14px;"></i>
              <span>แก้ไข</span>
            </button>
            <button type="button" class="btn btn-danger-outline btn-sm" data-delete-trip="${esc(t.tripId)}">
              <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
              <span>ลบทริป</span>
            </button>
          </div>
        </article>
      `).join('');

      bindPrisonDetailLinks(cardsBox);
      bindTripRowActions(cardsBox);
    } else {
      cardsBox.style.display = 'none';
      tableBox.style.display = 'block';

      const rows = [];
      filtered.forEach((t) => {
        t.items.forEach((v) => rows.push({ trip: t, v }));
      });

      if (rows.length === 0) {
        $('trips-table-tbody').innerHTML = `<tr><td colspan="9" class="empty-state">ไม่พบข้อมูลตามเงื่อนไขที่เลือก</td></tr>`;
        return;
      }

      $('trips-table-tbody').innerHTML = rows.map(({ trip, v }) => `
        <tr>
          <td style="font-family:monospace;font-size:12.5px;">${esc(v.tripId)}</td>
          <td style="white-space:nowrap;">${DS.formatThaiDate(v.visitDateIso)} ${trip.isUpcoming ? '<span class="badge badge-upcoming">แผน</span>' : ''}</td>
          <td><span class="link-cell" data-open-prison="${esc(v.prison)}">${esc(v.prison)}</span></td>
          <td>${esc(v.province)}</td>
          <td style="text-align:center;">${v.zone}</td>
          <td>${esc(v.hospital || '-')}</td>
          <td>${esc(v.leader)}</td>
          <td>${esc(v.mission)}</td>
          <td class="admin-only" style="white-space:nowrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-trip="${esc(v.tripId)}">แก้ไข</button>
            <button type="button" class="btn btn-danger-outline btn-sm" data-delete-trip="${esc(v.tripId)}">ลบ</button>
          </td>
        </tr>
      `).join('');

      bindPrisonDetailLinks($('trips-table-tbody'));
      bindTripRowActions($('trips-table-tbody'));
    }

    refreshIcons();
  }

  function bindTripRowActions(container) {
    container.querySelectorAll('[data-edit-trip]').forEach((btn) => {
      btn.addEventListener('click', () => requireAdmin(() => loadTripIntoForm(btn.dataset.editTrip)));
    });
    container.querySelectorAll('[data-delete-trip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tripId = btn.dataset.deleteTrip;
        requireAdmin(() => {
          openConfirm(
            'ยืนยันการลบทริปลงพื้นที่',
            `ต้องการลบทริป "${tripId}" และรายการเรือนจำทั้งหมดในทริปนี้ออกจากระบบใช่หรือไม่?`,
            async () => {
              try {
                const res = await DS.deleteTrip(tripId);
                showToast(res.message, 'success');
                renderAll();
              } catch (err) {
                handleAuthFailure(err, 'ลบข้อมูลไม่สำเร็จ');
              }
            }
          );
        });
      });
    });
  }

  // ---------- View 4: Prison Directory & Master Management ----------
  function renderPrisonsView() {
    const an = DS.state.analytics;
    if (!an) return;

    const k = an.kpis;
    $('pill-all').textContent = k.totalPrisons;
    $('pill-visited').textContent = k.visitedPrisons;
    $('pill-unvisited').textContent = k.unvisitedPrisons;
    $('pill-repeat').textContent = k.repeatPrisons;

    const q = ($('prisons-search').value || '').trim().toLowerCase();
    const z = Number($('prisons-filter-zone').value) || 0;
    const prov = $('prisons-filter-province').value || '';
    const type = $('prisons-filter-type').value || '';

    const list = an.prisonDirectory.filter((p) => {
      if (ui.prisonStatusFilter === 'visited' && !p.isVisited) return false;
      if (ui.prisonStatusFilter === 'unvisited' && p.isVisited) return false;
      if (ui.prisonStatusFilter === 'repeat' && p.visitCount <= 1) return false;
      if (z && p.zone !== z) return false;
      if (prov && p.province !== prov) return false;
      if (type && p.type !== type) return false;
      if (q) {
        const hay = `${p.name} ${p.type} ${p.province} ${p.hospital}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const tbody = $('prisons-directory-tbody');
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">ไม่พบข้อมูลเรือนจำตามเงื่อนไขที่กรอง</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map((p) => `
      <tr>
        <td>
          <span class="link-cell" data-open-prison="${esc(p.name)}">${esc(p.name)}</span>
        </td>
        <td><span class="badge badge-neutral">${esc(p.type || '-')}</span></td>
        <td>${esc(p.province)}</td>
        <td style="text-align:center;"><strong>เขต ${p.zone}</strong></td>
        <td>${esc(p.hospital || '-')}</td>
        <td>
          ${p.isVisited
            ? `<span class="badge badge-visited">ลงแล้ว ${p.visitCount} ครั้ง</span>`
            : `<span class="badge badge-unvisited">ยังไม่เคยลง</span>`}
        </td>
        <td style="white-space:nowrap;">${p.lastVisitIso ? DS.formatThaiDate(p.lastVisitIso) : '-'}</td>
        <td class="admin-only" style="text-align:right;white-space:nowrap;">
          <button type="button" class="btn btn-secondary btn-sm" data-edit-master="${esc(p.name)}">แก้ไข</button>
          <button type="button" class="btn btn-danger-outline btn-sm" data-delete-master="${esc(p.name)}" ${p.visitCount > 0 ? 'title="มีประวัติลงพื้นที่แล้ว"' : ''}>ลบ</button>
        </td>
      </tr>
    `).join('');

    bindPrisonDetailLinks(tbody);

    tbody.querySelectorAll('[data-edit-master]').forEach((btn) => {
      btn.addEventListener('click', () => requireAdmin(() => openMasterPrisonDialog(btn.dataset.editMaster)));
    });
    tbody.querySelectorAll('[data-delete-master]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.dataset.deleteMaster;
        requireAdmin(() => {
          openConfirm(
            'ยืนยันการลบข้อมูลเรือนจำ (Master)',
            `ต้องการลบ "${name}" ออกจากฐานข้อมูลเรือนจำใช่หรือไม่?`,
            async () => {
              try {
                const res = await DS.deletePrison(name);
                showToast(res.message, 'success');
                renderAll();
              } catch (err) {
                handleAuthFailure(err, 'ไม่สามารถลบได้');
              }
            }
          );
        });
      });
    });
  }

  function jumpToPrisonsFilter({ zone = '', province = '', status = 'all' }) {
    ui.prisonStatusFilter = status;
    document.querySelectorAll('#prison-status-pills .pill-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.status === status);
    });
    $('prisons-filter-zone').value = zone;
    $('prisons-filter-province').value = province;
    $('prisons-filter-type').value = '';
    $('prisons-search').value = '';
    switchView('prisons');
    renderPrisonsView();
  }

  // ---------- View 5: Executive Report ----------
  function renderReportView() {
    const an = DS.state.analytics;
    if (!an) return;
    $('executive-report-paper').innerHTML = ER.renderExecutiveReportHtml(an, DS.formatThaiDate);
  }

  // ---------- Dialogs ----------
  function bindPrisonDetailLinks(root) {
    if (!root) return;
    root.querySelectorAll('[data-open-prison]').forEach((el) => {
      el.addEventListener('click', () => openPrisonDetailDialog(el.dataset.openPrison));
    });
  }

  function openPrisonDetailDialog(prisonName) {
    const p = DS.state.analytics.prisonDirectory.find((x) => x.name === prisonName);
    if (!p) return;
    ui.activeDetailPrison = p.name;

    $('detail-prison-title').textContent = p.name;
    const historyHtml = p.visits.length > 0
      ? `<div class="table-wrap" style="margin-top:12px;">
          <table class="data-table">
            <thead><tr><th>วันที่ลงพื้นที่</th><th>Trip ID</th><th>ผู้ลงพื้นที่หลัก</th><th>ภารกิจ</th></tr></thead>
            <tbody>
              ${p.visits.map((v) => `
                <tr>
                  <td style="white-space:nowrap;">${DS.formatThaiDate(v.visitDateIso)}</td>
                  <td style="font-family:monospace;font-size:12px;">${esc(v.tripId)}</td>
                  <td>${esc(v.leader)}</td>
                  <td>${esc(v.mission)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>`
      : `<div class="empty-state" style="padding:20px;background:var(--gold-50);border-radius:10px;margin-top:12px;">
          <strong style="color:var(--gold-700);">ยังไม่มีประวัติการลงพื้นที่ในระบบ</strong>
          <p>สามารถกดปุ่ม “บันทึกทริปลงพื้นที่เรือนจำนี้” ด้านล่างเพื่อวางแผนหรือบันทึกได้ทันที</p>
        </div>`;

    $('detail-prison-body').innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;background:var(--bg-subtle);padding:14px 16px;border-radius:12px;border:1px solid var(--border-color);">
        <div><span style="font-size:12.5px;color:var(--text-muted);">ประเภทเรือนจำ</span><div style="font-weight:600;">${esc(p.type || '-')}</div></div>
        <div><span style="font-size:12.5px;color:var(--text-muted);">จังหวัด / เขตเรือนจำ</span><div style="font-weight:600;">จ.${esc(p.province)} · เขตเรือนจำที่ ${p.zone}</div></div>
        <div><span style="font-size:12.5px;color:var(--text-muted);">โรงพยาบาลแม่ข่าย</span><div style="font-weight:600;">${esc(p.hospital || '-')}</div></div>
        <div><span style="font-size:12.5px;color:var(--text-muted);">สถานะการลงพื้นที่</span><div>${p.isVisited ? `<span class="badge badge-visited">ลงพื้นที่แล้ว ${p.visitCount} ครั้ง</span>` : '<span class="badge badge-unvisited">ยังไม่เคยลงพื้นที่</span>'}</div></div>
      </div>
      <h4 style="margin-top:18px;font-size:15px;color:var(--royal-900);">ประวัติการลงพื้นที่ (${p.visits.length} ครั้ง)</h4>
      ${historyHtml}
    `;
    $('dialog-prison-detail').showModal();
  }

  function openProvinceDialog(provinceName) {
    const st = DS.state.analytics.provinceMap.get(provinceName);
    if (!st) return;
    ui.activeDetailProvince = provinceName;
    $('detail-province-title').textContent = `จังหวัด${st.province} (เขตเรือนจำที่ ${st.zone})`;
    $('detail-province-body').innerHTML = `
      <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
        <span class="badge badge-royal">เรือนจำทั้งหมด ${st.total} แห่ง</span>
        <span class="badge badge-visited">ลงพื้นที่แล้ว ${st.visited} แห่ง (${st.pct}%)</span>
        <span class="badge badge-unvisited">ยังไม่เคยลง ${st.unvisited} แห่ง</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>ชื่อเรือนจำ</th><th>ประเภท</th><th>รพ.แม่ข่าย</th><th>สถานะ</th></tr></thead>
          <tbody>
            ${st.prisons.map((p) => `
              <tr>
                <td><span class="link-cell" data-open-prison="${esc(p.name)}">${esc(p.name)}</span></td>
                <td>${esc(p.type)}</td>
                <td>${esc(p.hospital || '-')}</td>
                <td>${p.isVisited ? `<span class="badge badge-visited">${p.visitCount} ครั้ง</span>` : '<span class="badge badge-unvisited">ยังไม่เคยลง</span>'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    bindPrisonDetailLinks($('detail-province-body'));
    $('dialog-province-detail').showModal();
  }

  function openMasterPrisonDialog(editName) {
    const form = $('master-prison-form');
    form.reset();
    if (editName) {
      const p = DS.state.prisons.find((x) => x.name === editName);
      if (!p) return;
      $('mp-dialog-title').textContent = 'แก้ไขข้อมูลเรือนจำ (Master)';
      $('mp-original-name').value = p.name;
      $('mp-name').value = p.name;
      $('mp-type').value = p.type;
      $('mp-zone').value = String(p.zone);
      $('mp-province').value = p.province;
      $('mp-hospital').value = p.hospital;
    } else {
      $('mp-dialog-title').textContent = 'เพิ่มเรือนจำใหม่เข้าฐานข้อมูล Master';
      $('mp-original-name').value = '';
    }
    $('dialog-master-prison').showModal();
  }

  function openSettingsDialog() {
    $('input-gas-url').value = DS.getGasUrl();
    const modeMap = {
      gas: 'เชื่อมต่อ <strong>Google Apps Script Web App</strong> สำเร็จ — อ่านและเขียนข้อมูลลง Google Sheet แบบ Real-time 100%',
      gviz: 'กำลังอ่านข้อมูลสดจาก <strong>Google Sheet (Live Read)</strong> — หากต้องการบันทึก/แก้ไขกลับเข้าชีตจริง กรุณาวาง Apps Script URL ด้านล่าง',
      local: 'กำลังใช้งานใน <strong>โหมดทดลอง (Local Preview)</strong> มีข้อมูลที่บันทึกไว้ในเบราว์เซอร์ — เชื่อมต่อ Apps Script เพื่อบันทึกขึ้นชีตจริง',
      seed: 'กำลังแสดงผลจากชุดข้อมูลสำรองในโปรเจกต์ (Offline Mode)'
    };
    $('settings-mode-desc').innerHTML = modeMap[DS.state.mode] || '';

    const hyg = DS.state.hygiene;
    $('settings-hygiene-desc').textContent =
      (hyg.beDateCount > 0 || hyg.leaderSpacingCount > 0)
        ? `พบวันที่ปี พ.ศ. ${hyg.beDateCount} แถว และชื่อผู้ลงพื้นที่เว้นวรรคไม่ตรงกัน ${hyg.leaderSpacingCount} แถว — สามารถกดปุ่มด้านล่างเพื่อปรับมาตรฐานใน Google Sheet จริงได้ทันที`
        : 'สามารถกดปุ่มด้านล่างเพื่อตรวจสอบและปรับมาตรฐานวันที่ พ.ศ. และชื่อผู้ลงพื้นที่ใน Google Sheet จริงได้ทุกเมื่อ';
    $('btn-normalize-sheet').disabled = !DS.getGasUrl();

    $('dialog-settings').showModal();
  }

  // ---------- Render Everything ----------
  function renderAll() {
    updateAuthUI();
    renderSyncStatus();
    populateDropdowns();
    renderDashboard();
    renderPrisonPicker();
    renderSelectedTray();
    renderTripsView();
    renderPrisonsView();
    if (ui.activeView === 'report') renderReportView();
    refreshIcons();
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    // Navigation buttons
    document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    $('btn-quick-add').addEventListener('click', () => {
      requireAdmin(() => {
        resetTripForm();
        switchView('add-trip');
      });
    });

    // Staff Admin Login / Logout Controls
    const triggerLogin = () => openAdminLoginDialog('');
    $('btn-open-admin-login').addEventListener('click', triggerLogin);
    $('btn-sidebar-login').addEventListener('click', triggerLogin);

    const triggerLogout = () => {
      DS.logoutAdmin();
      updateAuthUI();
      if (ui.activeView === 'add-trip') switchView('dashboard');
      showToast('ออกจากระบบเจ้าหน้าที่แล้ว (กลับสู่โหมดอ่านอย่างเดียว)', 'info');
    };
    $('btn-sidebar-logout').addEventListener('click', triggerLogout);
    $('btn-topbar-logout').addEventListener('click', triggerLogout);

    $('btn-toggle-passcode').addEventListener('click', () => {
      const inp = $('input-admin-passcode');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    $('admin-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pass = $('input-admin-passcode').value.trim();
      const errBox = $('admin-login-error');
      const submitBtn = $('btn-admin-login-submit');
      errBox.classList.remove('visible');
      submitBtn.disabled = true;
      try {
        await DS.loginAdmin(pass);
        $('dialog-admin-login').close();
        updateAuthUI();
        showToast('เข้าสู่ระบบเจ้าหน้าที่เรียบร้อยแล้ว', 'success');
        if (typeof ui.pendingAdminAction === 'function') {
          const next = ui.pendingAdminAction;
          ui.pendingAdminAction = null;
          next();
        }
      } catch (err) {
        errBox.textContent = err.message || 'รหัสผ่านเจ้าหน้าที่ไม่ถูกต้อง';
        errBox.classList.add('visible');
        $('input-admin-passcode').focus();
      } finally {
        submitBtn.disabled = false;
      }
    });

    $('btn-see-all-trips').addEventListener('click', () => switchView('trips'));

    $('link-filter-unvisited').addEventListener('click', (e) => {
      e.preventDefault();
      jumpToPrisonsFilter({ status: 'unvisited' });
    });

    // Mobile menu
    $('btn-mobile-menu').addEventListener('click', () => {
      $('sidebar').classList.toggle('open');
      $('sidebar-backdrop').classList.toggle('open');
    });
    $('sidebar-backdrop').addEventListener('click', () => {
      $('sidebar').classList.remove('open');
      $('sidebar-backdrop').classList.remove('open');
    });

    // Sync refresh
    $('btn-refresh-sync').addEventListener('click', async () => {
      const btn = $('btn-refresh-sync');
      btn.disabled = true;
      try {
        await DS.loadAll(true);
        renderAll();
        showToast('ดึงข้อมูลล่าสุดจาก Google Sheet เรียบร้อยแล้ว', 'success');
      } catch (err) {
        showToast('ซิงค์ข้อมูลไม่สำเร็จ: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Map mode toggle
    document.querySelectorAll('[data-map-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.mapMode = btn.dataset.mapMode;
        document.querySelectorAll('[data-map-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        CM.renderThailandMap(DS.state.analytics, ui.mapMode, openProvinceDialog);
      });
    });
    $('btn-reset-map').addEventListener('click', () => CM.resetMapZoom());

    // Trip Form Controls
    $('input-trip-date').addEventListener('change', updateThaiDatePreview);
    $('btn-set-today').addEventListener('click', () => {
      $('input-trip-date').value = DS.getTodayIso();
      updateThaiDatePreview();
    });

    // Smart Leader -> Auto-fill Mission
    $('select-trip-leader').addEventListener('change', (e) => {
      const val = e.target.value;
      const customInput = $('input-trip-leader-custom');
      customInput.style.display = val === '__custom__' ? 'block' : 'none';
      if (val === '__custom__') customInput.focus();

      const suggestedMission = DS.LEADER_DEFAULT_MISSION[val];
      if (suggestedMission) {
        const mSel = $('select-trip-mission');
        if (Array.from(mSel.options).some((o) => o.value === suggestedMission)) {
          mSel.value = suggestedMission;
          $('input-trip-mission-custom').style.display = 'none';
        }
      }
    });

    $('select-trip-mission').addEventListener('change', (e) => {
      const isCustom = e.target.value === '__custom__';
      $('input-trip-mission-custom').style.display = isCustom ? 'block' : 'none';
      if (isCustom) $('input-trip-mission-custom').focus();
    });

    // Multi-prison picker filters
    $('picker-search').addEventListener('input', renderPrisonPicker);
    $('picker-zone').addEventListener('change', () => {
      updatePickerProvinces();
      renderPrisonPicker();
    });
    $('picker-province').addEventListener('change', renderPrisonPicker);
    $('picker-type').addEventListener('change', renderPrisonPicker);
    $('btn-picker-unvisited').addEventListener('click', () => {
      ui.pickerUnvisitedOnly = !ui.pickerUnvisitedOnly;
      $('btn-picker-unvisited').classList.toggle('active', ui.pickerUnvisitedOnly);
      renderPrisonPicker();
    });
    $('btn-clear-selected-prisons').addEventListener('click', () => {
      ui.selectedPrisons.clear();
      renderPrisonPicker();
      renderSelectedTray();
    });

    $('btn-reset-trip-form').addEventListener('click', resetTripForm);
    $('btn-cancel-edit-trip').addEventListener('click', () => {
      resetTripForm();
      switchView('trips');
    });

    // Submit Trip Form
    $('trip-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const visitDate = $('input-trip-date').value;
      const leaderSel = $('select-trip-leader').value;
      const leader = leaderSel === '__custom__' ? $('input-trip-leader-custom').value.trim() : leaderSel;
      const missionSel = $('select-trip-mission').value;
      const mission = missionSel === '__custom__' ? $('input-trip-mission-custom').value.trim() : missionSel;
      const note = $('input-trip-note').value.trim();
      const prisons = Array.from(ui.selectedPrisons);
      const editId = $('trip-edit-id').value;

      if (!visitDate) return showToast('กรุณาเลือกวันที่ลงพื้นที่', 'error');
      if (!leader) return showToast('กรุณาเลือกหรือระบุผู้ลงพื้นที่หลัก', 'error');
      if (!mission) return showToast('กรุณาเลือกหรือระบุภารกิจที่ไป', 'error');
      if (prisons.length === 0) return showToast('กรุณาเลือกเรือนจำอย่างน้อย 1 แห่ง', 'error');

      const btn = $('btn-submit-trip');
      btn.disabled = true;
      try {
        const res = await DS.saveTrip({
          tripId: editId,
          visitDate,
          leader,
          mission,
          note,
          prisons,
          isEdit: Boolean(editId)
        });
        showToast(res.message, 'success');
        resetTripForm();
        renderAll();
        switchView('trips');
      } catch (err) {
        handleAuthFailure(err, 'บันทึกไม่สำเร็จ');
      } finally {
        btn.disabled = false;
      }
    });

    // Trips History Filters
    ['trips-search', 'trips-filter-year', 'trips-filter-zone', 'trips-filter-leader', 'trips-filter-mission'].forEach((id) => {
      $(id).addEventListener(id === 'trips-search' ? 'input' : 'change', renderTripsView);
    });
    document.querySelectorAll('[data-trips-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.tripsViewMode = btn.dataset.tripsMode;
        document.querySelectorAll('[data-trips-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        renderTripsView();
      });
    });
    $('btn-export-trips-csv').addEventListener('click', () => {
      const filtered = getFilteredTrips();
      const rows = [];
      filtered.forEach((t) => {
        t.items.forEach((v) => {
          rows.push([v.tripId, DS.formatThaiDate(v.visitDateIso), v.visitDateIso, v.prison, v.province, v.zone, v.hospital, v.leader, v.mission, v.note]);
        });
      });
      ER.exportCsv(
        rows,
        ['Trip ID', 'วันที่ลงพื้นที่ (พ.ศ.)', 'วันที่ (ISO)', 'เรือนจำ/ทัณฑสถาน', 'จังหวัด', 'เขตเรือนจำ', 'โรงพยาบาลแม่ข่าย', 'ผู้ลงพื้นที่หลัก', 'ภารกิจที่ไป', 'หมายเหตุ'],
        `ประวัติลงพื้นที่_${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast('ดาวน์โหลดไฟล์ CSV เรียบร้อยแล้ว', 'success');
    });

    // Prisons Directory Filters & Master CRUD
    document.querySelectorAll('#prison-status-pills .pill-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.prisonStatusFilter = btn.dataset.status;
        document.querySelectorAll('#prison-status-pills .pill-tab').forEach((b) => b.classList.toggle('active', b === btn));
        renderPrisonsView();
      });
    });
    ['prisons-search', 'prisons-filter-zone', 'prisons-filter-province', 'prisons-filter-type'].forEach((id) => {
      $(id).addEventListener(id === 'prisons-search' ? 'input' : 'change', renderPrisonsView);
    });
    $('btn-reset-prison-filters').addEventListener('click', () => {
      jumpToPrisonsFilter({ zone: '', province: '', status: 'all' });
    });
    $('btn-add-master-prison').addEventListener('click', () => requireAdmin(() => openMasterPrisonDialog(null)));

    $('master-prison-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const originalName = $('mp-original-name').value;
      const payload = {
        originalName,
        name: $('mp-name').value.trim(),
        type: $('mp-type').value.trim(),
        zone: Number($('mp-zone').value),
        province: $('mp-province').value.trim(),
        hospital: $('mp-hospital').value.trim(),
        isEdit: Boolean(originalName)
      };
      try {
        const res = await DS.savePrison(payload);
        $('dialog-master-prison').close();
        showToast(res.message, 'success');
        renderAll();
      } catch (err) {
        handleAuthFailure(err, 'บันทึกไม่สำเร็จ');
      }
    });

    // Report & Export Actions
    $('btn-export-xlsx').addEventListener('click', () => {
      try {
        ER.exportExcelWorkbook(DS.state.analytics, DS.formatThaiDate);
        showToast('ส่งออกไฟล์ Excel (.xlsx) ครบ 3 ชีตเรียบร้อยแล้ว', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    $('btn-export-csv-all').addEventListener('click', () => {
      const rows = DS.state.analytics.prisonDirectory.map((p, i) => [
        i + 1, p.name, p.type, p.province, p.zone, p.hospital,
        p.isVisited ? 'ลงพื้นที่แล้ว' : 'ยังไม่เคยลงพื้นที่',
        p.visitCount, p.lastVisitIso ? DS.formatThaiDate(p.lastVisitIso) : '-'
      ]);
      ER.exportCsv(
        rows,
        ['ลำดับ', 'ชื่อเรือนจำ', 'ประเภทเรือนจำ', 'จังหวัด', 'เขตเรือนจำ', 'โรงพยาบาลแม่ข่าย', 'สถานะ', 'จำนวนครั้งที่ลง', 'วันที่ลงล่าสุด'],
        `สถานะเรือนจำ_142แห่ง_${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast('ส่งออกไฟล์ CSV เรียบร้อยแล้ว', 'success');
    });
    $('btn-print-pdf').addEventListener('click', () => {
      renderReportView();
      global.print();
    });

    // Dialog Close Buttons & Light-Dismiss on Backdrop Click
    document.querySelectorAll('dialog.app-dialog').forEach((dlg) => {
      dlg.addEventListener('click', (e) => {
        if (e.target === dlg) dlg.close();
      });
      dlg.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => dlg.close());
      });
    });

    // Detail Dialog Actions
    $('btn-detail-create-trip').addEventListener('click', () => {
      const pName = ui.activeDetailPrison;
      $('dialog-prison-detail').close();
      resetTripForm();
      if (pName) ui.selectedPrisons.add(pName);
      switchView('add-trip');
      renderPrisonPicker();
      renderSelectedTray();
    });

    $('btn-province-open-dir').addEventListener('click', () => {
      const prov = ui.activeDetailProvince;
      $('dialog-province-detail').close();
      jumpToPrisonsFilter({ province: prov || '', status: 'all' });
    });

    // Confirm Dialog OK
    $('btn-confirm-ok').addEventListener('click', async () => {
      $('dialog-confirm').close();
      if (typeof ui.confirmCallback === 'function') {
        const cb = ui.confirmCallback;
        ui.confirmCallback = null;
        await cb();
      }
    });

    // Settings Dialog Actions
    $('btn-open-settings').addEventListener('click', () => requireAdmin(openSettingsDialog));
    $('btn-test-gas').addEventListener('click', async () => {
      const url = $('input-gas-url').value.trim();
      if (!url) return showToast('กรุณาวาง Google Apps Script URL ก่อนทดสอบ', 'error');
      try {
        const res = await DS.testGasConnection(url);
        const authNote = res.authConfigured === false
          ? ' (คำเตือน: ยังไม่ได้ตั้ง ADMIN_PASSCODE ใน Script Properties)'
          : res.authConfigured === true ? ' · ตั้งรหัสผ่านเจ้าหน้าที่แล้ว' : '';
        showToast(`เชื่อมต่อสำเร็จ: ${res.title}${authNote}`, 'success');
      } catch (err) {
        showToast('เชื่อมต่อไม่สำเร็จ: ' + err.message, 'error');
      }
    });
    $('btn-save-gas').addEventListener('click', async () => {
      const url = $('input-gas-url').value.trim();
      DS.setGasUrl(url);
      try {
        await DS.loadAll(true);
        $('dialog-settings').close();
        renderAll();
        showToast(url ? 'บันทึก Apps Script URL และซิงค์ข้อมูล Real-time สำเร็จ' : 'ยกเลิก Apps Script URL แล้ว (กลับเป็น Live Read)', 'success');
      } catch (err) {
        showToast('เกิดข้อผิดพลาดในการซิงค์: ' + err.message, 'error');
      }
    });
    $('btn-clear-local-edits').addEventListener('click', async () => {
      DS.clearLocalCache();
      await DS.loadAll(true);
      $('dialog-settings').close();
      renderAll();
      showToast('ล้างข้อมูลทดลองและโหลดข้อมูลจริงจาก Google Sheet เรียบร้อย', 'success');
    });
    $('btn-normalize-sheet').addEventListener('click', async () => {
      try {
        const res = await DS.normalizeSheetRemote();
        $('dialog-settings').close();
        renderAll();
        showToast(res.message, 'success');
      } catch (err) {
        handleAuthFailure(err, 'ปรับมาตรฐานไม่สำเร็จ');
      }
    });
  }

  // ---------- Bootstrap ----------
  async function boot() {
    bindEvents();
    initTripFormDefaults();

    // Instant paint with bundled SEED_DATA first so there's zero blank screen
    if (global.SEED_DATA) {
      DS.applyData(global.SEED_DATA.prisons, global.SEED_DATA.visits, 'seed', global.SEED_DATA.syncedAt);
      renderAll();
    }

    // Then silently fetch latest live data from Google Sheet / Apps Script
    try {
      await DS.loadAll(false);
      renderAll();
    } catch (err) {
      console.warn('Initial remote load skipped:', err);
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})(window);
