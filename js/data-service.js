/**
 * Data Service & Analytics Engine
 * - Real-time read/write via Google Apps Script Web App URL (if configured)
 * - Direct live read from public Google Sheet via Visualization API (gviz JSONP)
 * - Automatic offline fallback to bundled SEED_DATA (142 prisons / 131 visits)
 * - Auto-normalization for mixed Buddhist/Christian Era dates & leader spacing
 */
(function (global) {
  'use strict';

  const STORAGE_KEYS = {
    GAS_URL: 'punsook_gas_url_v1',
    LOCAL_PRISONS: 'punsook_local_prisons_v1',
    LOCAL_VISITS: 'punsook_local_visits_v1',
    LOCAL_DIRTY: 'punsook_local_dirty_v1',
    ADMIN_PASSCODE: 'punsook_admin_passcode_v1'
  };

  const SPREADSHEET_ID = (global.SEED_DATA && global.SEED_DATA.spreadsheetId)
    || '1Ot_b5Tqk7sNMO6TokU6C7UMmC4Pen26rPsSfD3oEez0';

  const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbw45o6Ywy4w-aO-5yzNC0VQ0sVS4N8T9z4xPNk_zW2XKFl0Sbo0CJmp0Iw6OqdWwrLKSQ/exec';

  const THAI_MONTHS_SHORT = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
  ];
  const THAI_MONTHS_FULL = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  // Smart leader -> default mission mapping learned from real Google Sheet
  const LEADER_DEFAULT_MISSION = {
    'สมเด็จพระเจ้าลูกเธอ เจ้าฟ้าพัชรกิติยาภาฯ': 'โครงการราชทัณฑ์ปันสุขฯ',
    'พลเอก ไพบูลย์ คุ้มฉายา': 'โครงการราชทัณฑ์ปันสุขฯ',
    'พลอากาศเอก สมคิด สุขบาง': 'โครงการราชทัณฑ์ปันสุขฯ และโครงการกำลังใจ'
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function normalizeLeader(raw) {
    const clean = String(raw || '').trim().replace(/\s+/g, ' ');
    if (clean === 'พลเอกไพบูลย์ คุ้มฉายา') {
      return { value: 'พลเอก ไพบูลย์ คุ้มฉายา', wasNormalized: true };
    }
    return { value: clean, wasNormalized: false };
  }

  /**
   * Parses any date string from Sheet/GViz/ISO/DD-MM-YYYY(CE or BE)
   * Returns { iso: 'YYYY-MM-DD', yearCE, yearBE, month, day, wasBuddhistEra }
   */
  function parseVisitDate(raw) {
    let y = 0, m = 0, d = 0, wasBE = false;
    const s = String(raw || '').trim();

    // GViz Date(YYYY,M,D) where M is 0-based
    let match = s.match(/^Date\((\d+),(\d+),(\d+)/);
    if (match) {
      y = parseInt(match[1], 10);
      m = parseInt(match[2], 10) + 1;
      d = parseInt(match[3], 10);
    } else if (/^\d{4}-\d{1,2}-\d{1,2}/.test(s)) {
      const parts = s.slice(0, 10).split('-');
      y = parseInt(parts[0], 10);
      m = parseInt(parts[1], 10);
      d = parseInt(parts[2], 10);
    } else {
      match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (match) {
        d = parseInt(match[1], 10);
        m = parseInt(match[2], 10);
        y = parseInt(match[3], 10);
      }
    }

    if (!y || !m || !d) {
      return { iso: '', yearCE: 0, yearBE: 0, month: 0, day: 0, wasBuddhistEra: false, raw: s };
    }

    if (y >= 2400) {
      wasBE = true;
      y = y - 543;
    }

    return {
      iso: `${y}-${pad2(m)}-${pad2(d)}`,
      yearCE: y,
      yearBE: y + 543,
      month: m,
      day: d,
      wasBuddhistEra: wasBE,
      raw: s
    };
  }

  function formatThaiDate(iso, fullMonth) {
    const p = parseVisitDate(iso);
    if (!p.iso) return '-';
    const mName = fullMonth ? THAI_MONTHS_FULL[p.month - 1] : THAI_MONTHS_SHORT[p.month - 1];
    return `${p.day} ${mName} ${p.yearBE}`;
  }

  function getTodayIso() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }

  function generateTripId() {
    const now = new Date();
    return `TRIP-${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  }

  function formatNowTimestamp() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  }

  // ---------- JSONP fetch for public Google Sheet (works even from file:// without CORS) ----------
  function fetchGvizSheet(sheetName, timeoutMs = 9000) {
    return new Promise((resolve, reject) => {
      const cbName = '__gvizCb_' + Math.random().toString(36).slice(2);
      const script = document.createElement('script');
      let settled = false;

      const cleanup = () => {
        if (script.parentNode) script.parentNode.removeChild(script);
        try { delete global[cbName]; } catch (_) { global[cbName] = undefined; }
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Google Sheet GViz timeout'));
      }, timeoutMs);

      global[cbName] = function (resp) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        if (!resp || resp.status === 'error' || !resp.table) {
          reject(new Error('Invalid GViz response'));
          return;
        }
        const rows = (resp.table.rows || []).map((r) =>
          (r.c || []).map((cell) => {
            if (!cell) return '';
            if (cell.f !== undefined && cell.f !== null && cell.f !== '') return String(cell.f);
            if (cell.v !== undefined && cell.v !== null) return String(cell.v);
            return '';
          })
        );
        resolve(rows);
      };

      const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?sheet=${encodeURIComponent(sheetName)}&headers=1&tqx=${encodeURIComponent('out:json;responseHandler:' + cbName)}`;
      script.src = url;
      script.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        reject(new Error('Failed to load GViz script'));
      };
      document.head.appendChild(script);
    });
  }

  // ---------- Apps Script API Call ----------
  async function callAppsScript(gasUrl, action, payload, passcode) {
    const cleanUrl = String(gasUrl || '').trim();
    if (!cleanUrl) throw new Error('ยังไม่ได้ตั้งค่า Google Apps Script URL');

    if (action === 'getAll' || action === 'ping') {
      const sep = cleanUrl.includes('?') ? '&' : '?';
      const resp = await fetch(`${cleanUrl}${sep}action=${encodeURIComponent(action)}&_t=${Date.now()}`, {
        method: 'GET',
        redirect: 'follow'
      });
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || 'Apps Script error');
      return data;
    }

    // Use text/plain to avoid CORS preflight with Google Apps Script Web App
    const reqBody = { action, payload: payload || {} };
    if (passcode !== undefined) reqBody.passcode = passcode;

    const resp = await fetch(cleanUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(reqBody)
    });
    const data = await resp.json();
    if (!data.ok) {
      const err = new Error(data.error || 'Apps Script write error');
      if (data.authError) err.authError = true;
      throw err;
    }
    return data;
  }

  // ---------- Normalization Pipeline ----------
  function processRawDataset(rawPrisons, rawVisits) {
    const prisons = (rawPrisons || [])
      .filter((p) => p && String(p.name || '').trim() !== '')
      .map((p, idx) => ({
        rowIndex: p.rowIndex || idx + 2,
        name: String(p.name).trim(),
        type: String(p.type || '').trim(),
        province: String(p.province || '').trim(),
        zone: Number(p.zone) || 0,
        hospital: String(p.hospital || '').trim()
      }));

    const prisonMap = new Map(prisons.map((p) => [p.name, p]));

    let beDateCount = 0;
    let leaderSpacingCount = 0;
    let hospitalMismatchCount = 0;

    const visits = (rawVisits || [])
      .filter((v) => v && (String(v.tripId || '').trim() || String(v.prison || '').trim()))
      .map((v, idx) => {
        const dt = parseVisitDate(v.visitDate);
        if (dt.wasBuddhistEra) beDateCount++;
        const ld = normalizeLeader(v.leader);
        if (ld.wasNormalized) leaderSpacingCount++;

        const prisonName = String(v.prison || '').trim();
        const master = prisonMap.get(prisonName);
        const hosp = String(v.hospital || '').trim();
        if (master && master.hospital && hosp && master.hospital !== hosp) {
          hospitalMismatchCount++;
        }

        return {
          rowIndex: v.rowIndex || idx + 2,
          tripId: String(v.tripId || '').trim(),
          timestamp: String(v.timestamp || '').trim(),
          visitDateRaw: String(v.visitDate || '').trim(),
          visitDateIso: dt.iso,
          yearCE: dt.yearCE,
          yearBE: dt.yearBE,
          wasBuddhistEra: dt.wasBuddhistEra,
          prison: prisonName,
          prisonType: master ? master.type : '',
          province: String(v.province || (master ? master.province : '')).trim(),
          zone: Number(v.zone) || (master ? master.zone : 0),
          hospital: hosp || (master ? master.hospital : ''),
          leaderRaw: String(v.leader || '').trim(),
          leader: ld.value,
          mission: String(v.mission || '').trim(),
          note: String(v.note || '').trim()
        };
      });

    return {
      prisons,
      visits,
      hygiene: {
        beDateCount,
        leaderSpacingCount,
        hospitalMismatchCount
      }
    };
  }

  // ---------- Compute Full Analytics ----------
  function computeAnalytics(prisons, visits) {
    const todayIso = getTodayIso();

    // Group visits by prison
    const visitsByPrison = new Map();
    visits.forEach((v) => {
      if (!visitsByPrison.has(v.prison)) visitsByPrison.set(v.prison, []);
      visitsByPrison.get(v.prison).push(v);
    });
    visitsByPrison.forEach((arr) => {
      arr.sort((a, b) => (b.visitDateIso || '').localeCompare(a.visitDateIso || ''));
    });

    // Enrich prison directory
    const prisonDirectory = prisons.map((p) => {
      const pVisits = visitsByPrison.get(p.name) || [];
      const pastVisits = pVisits.filter((v) => !v.visitDateIso || v.visitDateIso <= todayIso);
      const upcomingVisits = pVisits.filter((v) => v.visitDateIso && v.visitDateIso > todayIso);
      const latest = pVisits[0] || null;
      return {
        ...p,
        visitCount: pVisits.length,
        pastVisitCount: pastVisits.length,
        upcomingCount: upcomingVisits.length,
        isVisited: pVisits.length > 0,
        lastVisitIso: latest ? latest.visitDateIso : '',
        lastLeader: latest ? latest.leader : '',
        lastMission: latest ? latest.mission : '',
        visits: pVisits
      };
    });

    // Group visits by Trip ID
    const tripMap = new Map();
    visits.forEach((v) => {
      const key = v.tripId || `ROW-${v.rowIndex}`;
      if (!tripMap.has(key)) {
        tripMap.set(key, {
          tripId: key,
          visitDateIso: v.visitDateIso,
          yearCE: v.yearCE,
          yearBE: v.yearBE,
          timestamp: v.timestamp,
          leader: v.leader,
          mission: v.mission,
          note: v.note,
          isUpcoming: Boolean(v.visitDateIso && v.visitDateIso > todayIso),
          items: [],
          zones: new Set(),
          provinces: new Set()
        });
      }
      const g = tripMap.get(key);
      g.items.push(v);
      if (v.zone) g.zones.add(v.zone);
      if (v.province) g.provinces.add(v.province);
      if (!g.note && v.note) g.note = v.note;
    });

    const trips = Array.from(tripMap.values())
      .map((t) => ({
        ...t,
        zones: Array.from(t.zones).sort((a, b) => a - b),
        provinces: Array.from(t.provinces)
      }))
      .sort((a, b) => {
        const cmp = (b.visitDateIso || '').localeCompare(a.visitDateIso || '');
        if (cmp !== 0) return cmp;
        return (b.tripId || '').localeCompare(a.tripId || '');
      });

    // Zone stats (1..10)
    const zoneStats = [];
    for (let z = 1; z <= 10; z++) {
      const zPrisons = prisonDirectory.filter((p) => p.zone === z);
      const visitedCount = zPrisons.filter((p) => p.isVisited).length;
      const total = zPrisons.length;
      const totalVisits = visits.filter((v) => v.zone === z).length;
      zoneStats.push({
        zone: z,
        label: `เขต ${z}`,
        total,
        visited: visitedCount,
        unvisited: total - visitedCount,
        pct: total ? Number(((visitedCount / total) * 100).toFixed(1)) : 0,
        totalVisits,
        provinces: Array.from(new Set(zPrisons.map((p) => p.province))).sort((a, b) => a.localeCompare(b, 'th'))
      });
    }

    // Province stats (77 provinces)
    const provinceMap = new Map();
    prisonDirectory.forEach((p) => {
      if (!provinceMap.has(p.province)) {
        provinceMap.set(p.province, {
          province: p.province,
          zone: p.zone,
          total: 0,
          visited: 0,
          unvisited: 0,
          totalVisits: 0,
          prisons: []
        });
      }
      const st = provinceMap.get(p.province);
      st.total++;
      if (p.isVisited) st.visited++;
      else st.unvisited++;
      st.totalVisits += p.visitCount;
      st.prisons.push(p);
    });
    provinceMap.forEach((st) => {
      st.pct = st.total ? Number(((st.visited / st.total) * 100).toFixed(1)) : 0;
    });

    // Yearly stats (by Buddhist Era year)
    const yearMap = new Map();
    trips.forEach((t) => {
      if (!t.yearBE) return;
      if (!yearMap.has(t.yearBE)) {
        yearMap.set(t.yearBE, { yearBE: t.yearBE, yearCE: t.yearCE, trips: 0, visits: 0 });
      }
      const y = yearMap.get(t.yearBE);
      y.trips++;
      y.visits += t.items.length;
    });
    const yearlyStats = Array.from(yearMap.values()).sort((a, b) => a.yearBE - b.yearBE);

    // Leader & Mission stats
    const leaderMap = new Map();
    const missionMap = new Map();
    trips.forEach((t) => {
      const l = t.leader || 'ไม่ระบุ';
      if (!leaderMap.has(l)) leaderMap.set(l, { name: l, trips: 0, visits: 0 });
      leaderMap.get(l).trips++;
      leaderMap.get(l).visits += t.items.length;

      const m = t.mission || 'ไม่ระบุ';
      if (!missionMap.has(m)) missionMap.set(m, { name: m, trips: 0, visits: 0 });
      missionMap.get(m).trips++;
      missionMap.get(m).visits += t.items.length;
    });

    const totalPrisons = prisonDirectory.length;
    const visitedPrisons = prisonDirectory.filter((p) => p.isVisited).length;
    const unvisitedPrisons = totalPrisons - visitedPrisons;
    const repeatPrisons = prisonDirectory.filter((p) => p.visitCount > 1).length;
    const visitedProvinces = Array.from(provinceMap.values()).filter((p) => p.visited > 0).length;
    const upcomingTrips = trips.filter((t) => t.isUpcoming);

    // Royal protocol rank (higher royal/protocol rank always displayed first)
    function getLeaderProtocolRank(name) {
      const s = String(name || '');
      if (s.includes('พระบาทสมเด็จ')) return 0;
      if (s.includes('สมเด็จพระนางเจ้า')) return 1;
      if (s.includes('สมเด็จพระกนิษฐาธิราชเจ้า') || s.includes('สมเด็จพระเจ้าน้องนางเธอ')) return 2;
      if (s.includes('สมเด็จพระเจ้าลูกเธอ') || s.includes('เจ้าฟ้า')) return 3;
      if (s.includes('พระเจ้าวรวงศ์เธอ') || s.includes('หม่อมเจ้า')) return 4;
      return 100;
    }

    const sortedLeaderStats = Array.from(leaderMap.values()).sort((a, b) => {
      const rankDiff = getLeaderProtocolRank(a.name) - getLeaderProtocolRank(b.name);
      if (rankDiff !== 0) return rankDiff;
      return b.visits - a.visits;
    });

    const uniqueLeaders = Array.from(new Set([
      ...Object.keys(LEADER_DEFAULT_MISSION),
      ...visits.map((v) => v.leader).filter(Boolean)
    ])).sort((a, b) => getLeaderProtocolRank(a) - getLeaderProtocolRank(b));
    const uniqueMissions = Array.from(new Set([
      'โครงการราชทัณฑ์ปันสุขฯ',
      'โครงการราชทัณฑ์ปันสุขฯ และโครงการกำลังใจ',
      ...visits.map((v) => v.mission).filter(Boolean)
    ]));
    const uniqueTypes = Array.from(new Set(prisons.map((p) => p.type).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'th'));
    const uniqueProvinces = Array.from(new Set(prisons.map((p) => p.province).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'th'));

    return {
      kpis: {
        totalPrisons,
        visitedPrisons,
        unvisitedPrisons,
        coveragePct: totalPrisons ? Number(((visitedPrisons / totalPrisons) * 100).toFixed(1)) : 0,
        repeatPrisons,
        totalTrips: trips.length,
        totalVisits: visits.length,
        visitedProvinces,
        totalProvinces: provinceMap.size,
        upcomingTripsCount: upcomingTrips.length,
        completedTripsCount: trips.length - upcomingTrips.length
      },
      prisonDirectory,
      trips,
      upcomingTrips,
      zoneStats,
      provinceMap,
      yearlyStats,
      leaderStats: sortedLeaderStats,
      missionStats: Array.from(missionMap.values()).sort((a, b) => b.visits - a.visits),
      options: {
        leaders: uniqueLeaders,
        missions: uniqueMissions,
        types: uniqueTypes,
        provinces: uniqueProvinces,
        yearsBE: yearlyStats.map((y) => y.yearBE).reverse()
      }
    };
  }

  // ---------- Main DataStore Singleton ----------
  const DataService = {
    SPREADSHEET_ID,
    SPREADSHEET_URL: `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit`,
    LEADER_DEFAULT_MISSION,
    formatThaiDate,
    parseVisitDate,
    getTodayIso,
    generateTripId,
    normalizeLeader,

    state: {
      mode: 'seed', // 'gas' | 'gviz' | 'local' | 'seed'
      syncedAt: '',
      prisons: [],
      visits: [],
      hygiene: { beDateCount: 0, leaderSpacingCount: 0, hospitalMismatchCount: 0 },
      analytics: null
    },

    DEFAULT_GAS_URL,

    getGasUrl() {
      return localStorage.getItem(STORAGE_KEYS.GAS_URL) || DEFAULT_GAS_URL;
    },

    setGasUrl(url) {
      const clean = String(url || '').trim();
      if (clean && clean !== DEFAULT_GAS_URL) localStorage.setItem(STORAGE_KEYS.GAS_URL, clean);
      else localStorage.removeItem(STORAGE_KEYS.GAS_URL);
    },

    hasLocalChanges() {
      return localStorage.getItem(STORAGE_KEYS.LOCAL_DIRTY) === '1';
    },

    clearLocalCache() {
      localStorage.removeItem(STORAGE_KEYS.LOCAL_PRISONS);
      localStorage.removeItem(STORAGE_KEYS.LOCAL_VISITS);
      localStorage.removeItem(STORAGE_KEYS.LOCAL_DIRTY);
    },

    saveLocalSnapshot(prisons, visits, markDirty) {
      localStorage.setItem(STORAGE_KEYS.LOCAL_PRISONS, JSON.stringify(prisons));
      localStorage.setItem(STORAGE_KEYS.LOCAL_VISITS, JSON.stringify(visits));
      if (markDirty) localStorage.setItem(STORAGE_KEYS.LOCAL_DIRTY, '1');
    },

    applyData(rawPrisons, rawVisits, mode, syncedAt) {
      const processed = processRawDataset(rawPrisons, rawVisits);
      this.state.prisons = processed.prisons;
      this.state.visits = processed.visits;
      this.state.hygiene = processed.hygiene;
      this.state.mode = mode;
      this.state.syncedAt = syncedAt || new Date().toISOString();
      this.state.analytics = computeAnalytics(processed.prisons, processed.visits);
      return this.state;
    },

    async loadAll(forceRemote = false) {
      const gasUrl = this.getGasUrl();

      // 1. If Apps Script URL is configured, read real-time from Apps Script
      if (gasUrl) {
        try {
          const data = await callAppsScript(gasUrl, 'getAll');
          this.clearLocalCache();
          return this.applyData(data.prisons, data.visits, 'gas', data.syncedAt);
        } catch (err) {
          console.warn('Apps Script fetch failed, falling back:', err);
        }
      }

      // 2. If user has unsynced local edits (preview mode) and didn't force remote refresh
      if (!forceRemote && this.hasLocalChanges()) {
        try {
          const lp = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_PRISONS) || '[]');
          const lv = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_VISITS) || '[]');
          if (lp.length > 0) {
            return this.applyData(lp, lv, 'local', new Date().toISOString());
          }
        } catch (_) {}
      }

      // 3. Try live read directly from the public Google Sheet via GViz JSONP
      try {
        const [pRows, vRows] = await Promise.all([
          fetchGvizSheet('ข้อมูลเรือนจำ'),
          fetchGvizSheet('ข้อมูลลงพื้นที่')
        ]);
        const prisons = pRows.map((r, i) => ({
          rowIndex: i + 2,
          name: r[0] || '',
          type: r[1] || '',
          province: r[2] || '',
          zone: Number(r[3]) || 0,
          hospital: r[4] || ''
        }));
        const visits = vRows.map((r, i) => ({
          rowIndex: i + 2,
          tripId: r[0] || '',
          timestamp: r[1] || '',
          visitDate: r[2] || '',
          prison: r[3] || '',
          province: r[4] || '',
          zone: Number(r[5]) || 0,
          hospital: r[6] || '',
          leader: r[7] || '',
          mission: r[8] || '',
          note: r[9] || ''
        }));
        if (prisons.length > 0) {
          if (forceRemote) this.clearLocalCache();
          return this.applyData(prisons, visits, 'gviz', new Date().toISOString());
        }
      } catch (err) {
        console.warn('Live GViz read failed, using bundled SEED_DATA:', err);
      }

      // 4. Guaranteed offline fallback to SEED_DATA
      const seed = global.SEED_DATA || { prisons: [], visits: [], syncedAt: '' };
      return this.applyData(seed.prisons, seed.visits, 'seed', seed.syncedAt);
    },

    async testGasConnection(url) {
      return callAppsScript(url, 'ping');
    },

    // ---------- Admin Auth (Session-scoped, Server-verified via Apps Script) ----------
    getAdminPasscode() {
      try { return sessionStorage.getItem(STORAGE_KEYS.ADMIN_PASSCODE) || ''; } catch (_) { return ''; }
    },

    isAdmin() {
      return Boolean(this.getAdminPasscode());
    },

    logoutAdmin() {
      try { sessionStorage.removeItem(STORAGE_KEYS.ADMIN_PASSCODE); } catch (_) {}
    },

    async loginAdmin(passcode) {
      const clean = String(passcode || '').trim();
      if (!clean) throw new Error('กรุณากรอกรหัสผ่านเจ้าหน้าที่');
      const gasUrl = this.getGasUrl();
      if (!gasUrl) throw new Error('ยังไม่ได้เชื่อมต่อ Google Apps Script URL');
      const data = await callAppsScript(gasUrl, 'verifyAuth', {}, clean);
      try { sessionStorage.setItem(STORAGE_KEYS.ADMIN_PASSCODE, clean); } catch (_) {}
      return data;
    },

    async _callAuthorizedWrite(action, payload) {
      const gasUrl = this.getGasUrl();
      const passcode = this.getAdminPasscode();
      if (!passcode) {
        const err = new Error('กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนแก้ไขข้อมูล');
        err.authError = true;
        throw err;
      }
      try {
        return await callAppsScript(gasUrl, action, payload, passcode);
      } catch (err) {
        if (err && err.authError) this.logoutAdmin();
        throw err;
      }
    },

    // ---------- Mutations (Real-time Apps Script with Server Auth OR Local Preview fallback) ----------
    async saveTrip({ tripId, visitDate, leader, mission, note, prisons, isEdit }) {
      const gasUrl = this.getGasUrl();
      if (gasUrl) {
        const action = isEdit ? 'updateTrip' : 'addTrip';
        const data = await this._callAuthorizedWrite(action, {
          tripId, visitDate, leader, mission, note, prisons
        });
        this.applyData(data.prisons, data.visits, 'gas', data.syncedAt);
        return { message: data.message || 'บันทึกข้อมูลลง Google Sheet สำเร็จ', remote: true };
      }

      // Local Preview Mode
      const finalTripId = isEdit && tripId ? tripId : generateTripId();
      const ts = formatNowTimestamp();
      const masterMap = new Map(this.state.prisons.map((p) => [p.name, p]));
      const keptVisits = isEdit
        ? this.state.visits.filter((v) => v.tripId !== finalTripId)
        : [...this.state.visits];

      const rawKept = keptVisits.map((v) => ({
        rowIndex: v.rowIndex,
        tripId: v.tripId,
        timestamp: v.timestamp,
        visitDate: v.visitDateIso || v.visitDateRaw,
        prison: v.prison,
        province: v.province,
        zone: v.zone,
        hospital: v.hospital,
        leader: v.leader,
        mission: v.mission,
        note: v.note
      }));

      const newRows = prisons.map((pName, idx) => {
        const m = masterMap.get(pName) || {};
        return {
          rowIndex: rawKept.length + idx + 2,
          tripId: finalTripId,
          timestamp: ts,
          visitDate: visitDate,
          prison: pName,
          province: m.province || '',
          zone: m.zone || 0,
          hospital: m.hospital || '',
          leader: normalizeLeader(leader).value,
          mission: mission,
          note: note || ''
        };
      });

      const merged = [...rawKept, ...newRows];
      this.saveLocalSnapshot(this.state.prisons, merged, true);
      this.applyData(this.state.prisons, merged, 'local', new Date().toISOString());
      return {
        message: `${isEdit ? 'แก้ไข' : 'บันทึก'}ทริป ${finalTripId} (${prisons.length} เรือนจำ) ในโหมดทดลองแล้ว (เชื่อมต่อ Apps Script เพื่อบันทึกลง Google Sheet จริง)`,
        remote: false
      };
    },

    async deleteTrip(tripId) {
      const gasUrl = this.getGasUrl();
      if (gasUrl) {
        const data = await this._callAuthorizedWrite('deleteTrip', { tripId });
        this.applyData(data.prisons, data.visits, 'gas', data.syncedAt);
        return { message: data.message || `ลบทริป ${tripId} จาก Google Sheet เรียบร้อย`, remote: true };
      }

      const remaining = this.state.visits
        .filter((v) => v.tripId !== tripId)
        .map((v) => ({
          rowIndex: v.rowIndex,
          tripId: v.tripId,
          timestamp: v.timestamp,
          visitDate: v.visitDateIso || v.visitDateRaw,
          prison: v.prison,
          province: v.province,
          zone: v.zone,
          hospital: v.hospital,
          leader: v.leader,
          mission: v.mission,
          note: v.note
        }));
      this.saveLocalSnapshot(this.state.prisons, remaining, true);
      this.applyData(this.state.prisons, remaining, 'local', new Date().toISOString());
      return { message: `ลบทริป ${tripId} ในโหมดทดลองเรียบร้อย`, remote: false };
    },

    async savePrison({ originalName, name, type, province, zone, hospital, isEdit }) {
      const gasUrl = this.getGasUrl();
      if (gasUrl) {
        const action = isEdit ? 'updatePrison' : 'addPrison';
        const data = await this._callAuthorizedWrite(action, {
          originalName, name, type, province, zone: Number(zone), hospital, cascadeVisits: true
        });
        this.applyData(data.prisons, data.visits, 'gas', data.syncedAt);
        return { message: data.message || 'บันทึกข้อมูลเรือนจำลง Google Sheet เรียบร้อย', remote: true };
      }

      const nextPrisons = [...this.state.prisons];
      if (isEdit) {
        const idx = nextPrisons.findIndex((p) => p.name === originalName);
        if (idx === -1) throw new Error('ไม่พบเรือนจำที่ต้องการแก้ไข');
        nextPrisons[idx] = { ...nextPrisons[idx], name, type, province, zone: Number(zone), hospital };
      } else {
        if (nextPrisons.some((p) => p.name === name)) {
          throw new Error(`มีเรือนจำ "${name}" อยู่ในระบบแล้ว`);
        }
        nextPrisons.push({ rowIndex: nextPrisons.length + 2, name, type, province, zone: Number(zone), hospital });
      }

      const nextVisits = this.state.visits.map((v) => {
        const match = isEdit && v.prison === originalName;
        return {
          rowIndex: v.rowIndex,
          tripId: v.tripId,
          timestamp: v.timestamp,
          visitDate: v.visitDateIso || v.visitDateRaw,
          prison: match ? name : v.prison,
          province: match ? province : v.province,
          zone: match ? Number(zone) : v.zone,
          hospital: match ? hospital : v.hospital,
          leader: v.leader,
          mission: v.mission,
          note: v.note
        };
      });

      this.saveLocalSnapshot(nextPrisons, nextVisits, true);
      this.applyData(nextPrisons, nextVisits, 'local', new Date().toISOString());
      return { message: `${isEdit ? 'แก้ไข' : 'เพิ่ม'}ข้อมูล "${name}" ในโหมดทดลองเรียบร้อย`, remote: false };
    },

    async deletePrison(name) {
      const gasUrl = this.getGasUrl();
      if (gasUrl) {
        const data = await this._callAuthorizedWrite('deletePrison', { name, force: false });
        this.applyData(data.prisons, data.visits, 'gas', data.syncedAt);
        return { message: data.message || `ลบเรือนจำ "${name}" เรียบร้อย`, remote: true };
      }

      if (this.state.visits.some((v) => v.prison === name)) {
        throw new Error(`ไม่สามารถลบได้ เนื่องจากมีประวัติการลงพื้นที่ของ "${name}" อยู่ในระบบ`);
      }
      const nextPrisons = this.state.prisons.filter((p) => p.name !== name);
      const rawVisits = this.state.visits.map((v) => ({
        ...v,
        visitDate: v.visitDateIso || v.visitDateRaw
      }));
      this.saveLocalSnapshot(nextPrisons, rawVisits, true);
      this.applyData(nextPrisons, rawVisits, 'local', new Date().toISOString());
      return { message: `ลบเรือนจำ "${name}" ในโหมดทดลองเรียบร้อย`, remote: false };
    },

    async normalizeSheetRemote() {
      const gasUrl = this.getGasUrl();
      if (!gasUrl) throw new Error('กรุณาเชื่อมต่อ Google Apps Script URL ก่อนดำเนินการ');
      const data = await this._callAuthorizedWrite('normalizeSheet', {});
      this.applyData(data.prisons, data.visits, 'gas', data.syncedAt);
      return { message: data.message || 'ปรับมาตรฐานข้อมูลใน Google Sheet เรียบร้อยแล้ว' };
    }
  };

  global.DataService = DataService;
})(window);
