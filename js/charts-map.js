/**
 * ECharts 5 Visualization Module
 * - Interactive 77-Province Thailand Map (Province Coverage & Zone 1-10 Modes)
 * - Zone 1-10 Coverage Stacked Bar Chart
 * - Yearly Visit Trend Chart (Thai Buddhist Era)
 * - Leader & Mission Distribution Chart
 */
(function (global) {
  'use strict';

  const instances = {
    map: null,
    zone: null,
    yearly: null,
    leader: null
  };

  let mapRegistered = false;
  let currentMapMode = 'province'; // 'province' | 'zone'

  function ensureChart(key, elId) {
    const el = document.getElementById(elId);
    if (!el || typeof global.echarts === 'undefined') return null;
    if (!instances[key]) {
      instances[key] = global.echarts.init(el);
    }
    return instances[key];
  }

  function registerThailandGeo() {
    if (mapRegistered || typeof global.echarts === 'undefined' || !global.THAILAND_GEOJSON) return;
    global.echarts.registerMap('THAILAND_77', global.THAILAND_GEOJSON);
    mapRegistered = true;
  }

  function renderThailandMap(analytics, mode, onProvinceClick) {
    currentMapMode = mode || currentMapMode;
    registerThailandGeo();
    const chart = ensureChart('map', 'chart-thailand-map');
    if (!chart || !mapRegistered) return;

    const zoneLookup = new Map(analytics.zoneStats.map((z) => [z.zone, z]));
    const mapData = [];

    analytics.provinceMap.forEach((st, provName) => {
      const zStat = zoneLookup.get(st.zone) || { pct: 0, visited: 0, total: 0 };
      const val = currentMapMode === 'province' ? st.pct : zStat.pct;
      mapData.push({
        name: provName,
        value: val,
        provinceInfo: st,
        zoneInfo: zStat
      });
    });

    const option = {
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: 'rgba(30, 14, 58, 0.96)',
        borderColor: '#cfa03e',
        borderWidth: 1,
        padding: [12, 14],
        textStyle: { color: '#fff', fontFamily: 'Sarabun, sans-serif', fontSize: 13.5 },
        formatter: function (params) {
          const d = params.data;
          if (!d || !d.provinceInfo) {
            return `<strong>${params.name}</strong><br/>ไม่มีข้อมูลเรือนจำ`;
          }
          const st = d.provinceInfo;
          const z = d.zoneInfo;
          const prisonRows = st.prisons
            .map((p) => {
              const icon = p.isVisited ? '🟢' : '🟡';
              const tag = p.isVisited ? `(${p.visitCount} ครั้ง)` : '(ยังไม่ลง)';
              return `<div style="margin-top:3px;">${icon} ${p.name} <span style="color:#e5be63;">${tag}</span></div>`;
            })
            .join('');

          const modeSummary = currentMapMode === 'province'
            ? `<div style="margin:6px 0 4px;">ความครอบคลุมจังหวัด: <strong style="color:#e5be63;">${st.visited}/${st.total} แห่ง (${st.pct}%)</strong> · รวม ${st.totalVisits} ครั้ง</div>`
            : `<div style="margin:6px 0 4px;">ความครอบคลุม <strong>เขต ${st.zone}</strong>: <strong style="color:#e5be63;">${z.visited}/${z.total} แห่ง (${z.pct}%)</strong><br/>เฉพาะจังหวัดนี้: ${st.visited}/${st.total} แห่ง (${st.pct}%)</div>`;

          return `
            <div style="min-width:230px;max-width:320px;">
              <div style="font-family:Prompt,sans-serif;font-size:15px;font-weight:600;border-bottom:1px solid rgba(255,255,255,0.18);padding-bottom:5px;">
                จ.${st.province} <span style="font-size:12px;color:#e5be63;font-weight:500;">(เขตเรือนจำที่ ${st.zone})</span>
              </div>
              ${modeSummary}
              <div style="margin-top:6px;border-top:1px dashed rgba(255,255,255,0.2);padding-top:5px;font-size:12.5px;">
                ${prisonRows}
              </div>
              <div style="margin-top:7px;font-size:11.5px;color:#cbd5e1;">คลิกเพื่อดูรายละเอียดเรือนจำในจังหวัดนี้</div>
            </div>
          `;
        }
      },
      visualMap: {
        type: 'piecewise',
        show: false,
        pieces: [
          { min: 100, max: 100, label: 'ครบ 100%', color: '#0f766e' },
          { min: 60, max: 99.9, label: '60% – 99%', color: '#4c2889' },
          { min: 1, max: 59.9, label: '1% – 59%', color: '#9b7ed9' },
          { min: 0, max: 0, label: 'ยังไม่เคยลงพื้นที่ (0%)', color: '#e9e4f2' }
        ]
      },
      series: [
        {
          name: 'ความครอบคลุมการลงพื้นที่',
          type: 'map',
          map: 'THAILAND_77',
          roam: true,
          scaleLimit: { min: 0.9, max: 5 },
          layoutCenter: ['50%', '50%'],
          layoutSize: '96%',
          selectedMode: false,
          label: {
            show: false,
            fontSize: 10,
            fontFamily: 'Sarabun, sans-serif'
          },
          itemStyle: {
            borderColor: '#ffffff',
            borderWidth: 0.9,
            areaColor: '#e9e4f2'
          },
          emphasis: {
            label: {
              show: true,
              color: '#1e0e3a',
              fontWeight: 'bold',
              backgroundColor: 'rgba(255,255,255,0.88)',
              padding: [2, 5],
              borderRadius: 4
            },
            itemStyle: {
              areaColor: '#cfa03e',
              borderColor: '#2a1452',
              borderWidth: 1.5
            }
          },
          data: mapData
        }
      ]
    };

    chart.setOption(option, true);
    chart.off('click');
    chart.on('click', function (params) {
      if (params && params.name && typeof onProvinceClick === 'function') {
        onProvinceClick(params.name);
      }
    });
  }

  function renderZoneChart(analytics, onZoneClick) {
    const chart = ensureChart('zone', 'chart-zone-coverage');
    if (!chart) return;

    const labels = analytics.zoneStats.map((z) => z.label);
    const visited = analytics.zoneStats.map((z) => z.visited);
    const unvisited = analytics.zoneStats.map((z) => z.unvisited);

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(30, 14, 58, 0.95)',
        borderColor: '#cfa03e',
        textStyle: { color: '#fff', fontFamily: 'Sarabun, sans-serif' },
        formatter: function (params) {
          const idx = params[0].dataIndex;
          const z = analytics.zoneStats[idx];
          return `
            <div style="font-family:Prompt,sans-serif;font-weight:600;margin-bottom:4px;">เขตเรือนจำที่ ${z.zone}</div>
            <div>ลงพื้นที่แล้ว: <strong style="color:#5eead4;">${z.visited} แห่ง</strong></div>
            <div>ยังไม่เคยลงพื้นที่: <strong style="color:#fde68a;">${z.unvisited} แห่ง</strong></div>
            <div>ความครอบคลุม: <strong style="color:#e5be63;">${z.pct}%</strong> (รวมลงพื้นที่ ${z.totalVisits} ครั้ง)</div>
          `;
        }
      },
      legend: {
        top: 0,
        right: 8,
        textStyle: { fontFamily: 'Prompt, sans-serif', fontSize: 12.5, color: '#524b66' }
      },
      grid: { left: 48, right: 20, top: 38, bottom: 32 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#d4cce5' } },
        axisLabel: { fontFamily: 'Prompt, sans-serif', color: '#3b1e6d', fontWeight: 500 }
      },
      yAxis: {
        type: 'value',
        name: 'จำนวนเรือนจำ',
        nameTextStyle: { fontFamily: 'Sarabun, sans-serif', color: '#7a738f' },
        splitLine: { lineStyle: { color: '#efeaf8', type: 'dashed' } }
      },
      series: [
        {
          name: 'ลงพื้นที่แล้ว',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 34,
          data: visited,
          itemStyle: { color: '#4c2889', borderRadius: [0, 0, 4, 4] }
        },
        {
          name: 'ยังไม่เคยลง',
          type: 'bar',
          stack: 'total',
          barMaxWidth: 34,
          data: unvisited,
          itemStyle: { color: '#e5be63', borderRadius: [6, 6, 0, 0] },
          label: {
            show: true,
            position: 'top',
            fontFamily: 'Prompt, sans-serif',
            fontSize: 11.5,
            fontWeight: 600,
            color: '#2a1452',
            formatter: function (p) {
              const z = analytics.zoneStats[p.dataIndex];
              return `${z.pct}%`;
            }
          }
        }
      ]
    }, true);

    chart.off('click');
    chart.on('click', function (params) {
      if (params && typeof onZoneClick === 'function') {
        const z = analytics.zoneStats[params.dataIndex];
        if (z) onZoneClick(z.zone);
      }
    });
  }

  function renderYearlyChart(analytics) {
    const chart = ensureChart('yearly', 'chart-yearly-trend');
    if (!chart) return;

    const years = analytics.yearlyStats.map((y) => `พ.ศ. ${y.yearBE}`);
    const tripsData = analytics.yearlyStats.map((y) => y.trips);
    const visitsData = analytics.yearlyStats.map((y) => y.visits);

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(30, 14, 58, 0.95)',
        borderColor: '#cfa03e',
        textStyle: { color: '#fff', fontFamily: 'Sarabun, sans-serif' }
      },
      legend: {
        top: 0,
        right: 8,
        textStyle: { fontFamily: 'Prompt, sans-serif', fontSize: 12.5, color: '#524b66' }
      },
      grid: { left: 44, right: 20, top: 40, bottom: 30 },
      xAxis: {
        type: 'category',
        data: years,
        axisLine: { lineStyle: { color: '#d4cce5' } },
        axisLabel: { fontFamily: 'Prompt, sans-serif', fontSize: 12, color: '#524b66' }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#efeaf8', type: 'dashed' } }
      },
      series: [
        {
          name: 'จำนวนเรือนจำที่ลงพื้นที่ (ครั้ง)',
          type: 'bar',
          barMaxWidth: 32,
          data: visitsData,
          itemStyle: {
            borderRadius: [6, 6, 0, 0],
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: '#6237ad' },
                { offset: 1, color: '#3b1e6d' }
              ]
            }
          },
          label: { show: true, position: 'top', fontFamily: 'Prompt, sans-serif', fontSize: 12, color: '#3b1e6d' }
        },
        {
          name: 'จำนวนทริป',
          type: 'line',
          smooth: true,
          symbolSize: 8,
          data: tripsData,
          itemStyle: { color: '#cfa03e' },
          lineStyle: { width: 3, color: '#cfa03e' }
        }
      ]
    }, true);
  }

  function renderLeaderChart(analytics) {
    const chart = ensureChart('leader', 'chart-leader-mission');
    if (!chart) return;

    const palette = ['#3b1e6d', '#cfa03e', '#0f766e', '#6237ad', '#b45309'];
    const data = analytics.leaderStats.map((l, idx) => ({
      name: l.name,
      value: l.visits,
      trips: l.trips,
      itemStyle: { color: palette[idx % palette.length] }
    }));

    chart.setOption({
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(30, 14, 58, 0.95)',
        borderColor: '#cfa03e',
        textStyle: { color: '#fff', fontFamily: 'Sarabun, sans-serif' },
        formatter: function (p) {
          return `<strong>${p.name}</strong><br/>ลงพื้นที่: ${p.value} ครั้ง (${p.percent}%)<br/>จำนวนทริป: ${p.data.trips} ทริป`;
        }
      },
      legend: {
        bottom: 0,
        left: 'center',
        textStyle: { fontFamily: 'Sarabun, sans-serif', fontSize: 12.5, color: '#524b66' }
      },
      series: [
        {
          name: 'ผู้ลงพื้นที่หลัก',
          type: 'pie',
          radius: ['44%', '70%'],
          center: ['50%', '42%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 6, borderColor: '#fff', borderWidth: 2 },
          label: {
            show: true,
            fontFamily: 'Prompt, sans-serif',
            fontSize: 12,
            formatter: '{d}%'
          },
          data: data
        }
      ]
    }, true);
  }

  function resizeAll() {
    Object.values(instances).forEach((inst) => {
      if (inst && typeof inst.resize === 'function') inst.resize();
    });
  }

  global.addEventListener('resize', resizeAll);

  global.ChartsMap = {
    renderThailandMap,
    renderZoneChart,
    renderYearlyChart,
    renderLeaderChart,
    resizeAll,
    resetMapZoom() {
      if (instances.map) {
        instances.map.dispatchAction({ type: 'restore' });
      }
    }
  };
})(window);
