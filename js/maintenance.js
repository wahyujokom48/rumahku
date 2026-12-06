import { formatDateId, formatCurrencyIdr } from './utils.js';
import { parseGoogleSheetId } from './integrations.js';

const INDONESIAN_MONTHS = {
  januari: 1,
  jan: 1,
  februari: 2,
  feb: 2,
  pebruari: 2,
  maret: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mei: 5,
  juni: 6,
  jun: 6,
  juli: 7,
  jul: 7,
  agustus: 8,
  agu: 8,
  agt: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  okt: 10,
  november: 11,
  nov: 11,
  nopember: 11,
  desember: 12,
  des: 12
};

const MONTH_NAMES_ID = [
  '',
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

export const ASSET_TYPE_LABELS = {
  motor: 'Motor',
  mobil: 'Mobil',
  rumah: 'Rumah & AC',
  lainnya: 'Lainnya'
};

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function addMonthsIso(dateIso, months) {
  if (!dateIso || !months) return '';
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const d = new Date(parts[0], parts[1] - 1 + Number(months), parts[2]);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function computeNextAnnualDate(annualMonth, annualDay = 15, referenceDateIso = new Date().toISOString().slice(0, 10)) {
  const m = Number(annualMonth || 0);
  if (!m || m < 1 || m > 12) return '';
  const day = Math.min(28, Math.max(1, Number(annualDay || 15)));
  const refYear = Number(referenceDateIso.slice(0, 4)) || new Date().getFullYear();
  const candidate = `${refYear}-${pad2(m)}-${pad2(day)}`;
  if (candidate > referenceDateIso) {
    return candidate;
  }
  return `${refYear + 1}-${pad2(m)}-${pad2(day)}`;
}

export function computeNextSchedule(item) {
  const scheduleType = item.scheduleType || 'interval_months';
  const lastDate = item.lastDoneDate || new Date().toISOString().slice(0, 10);
  const lastKm = Number(item.lastOdometer || 0);
  const intervalMonths = Number(item.intervalMonths || 0);
  const intervalKm = Number(item.intervalKm || 0);

  let nextDueDate = '';
  let nextDueKm = 0;

  if (scheduleType === 'annual_month' && item.annualMonth) {
    nextDueDate = computeNextAnnualDate(item.annualMonth, item.annualDay || 15, lastDate);
  } else if (intervalMonths > 0) {
    nextDueDate = addMonthsIso(lastDate, intervalMonths);
  } else if (scheduleType === 'interval_km') {
    // Fallback time reminder (6 months) in case odometer is rarely updated
    nextDueDate = addMonthsIso(lastDate, 6);
  }

  if (intervalKm > 0 && lastKm > 0) {
    nextDueKm = lastKm + intervalKm;
  } else if (intervalKm > 0 && Number(item.currentOdometer || 0) > 0) {
    nextDueKm = Number(item.currentOdometer) + intervalKm;
  }

  return { nextDueDate, nextDueKm };
}

export function parseIndonesianDateText(text) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;

  if (/\bhari ini\b/.test(lower)) return todayIso;
  if (/\bbesok\b/.test(lower)) {
    const d = new Date(now.getTime() + 86400000);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  if (/\bkemarin\b/.test(lower)) {
    const d = new Date(now.getTime() - 86400000);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  const isoMatch = raw.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${pad2(isoMatch[2])}-${pad2(isoMatch[3])}`;
  }

  const dmyText = lower.match(
    /(?:tanggal|tgl\.?)?\s*(\d{1,2})\s+(januari|jan|februari|feb|pebruari|maret|mar|april|apr|mei|juni|jun|juli|jul|agustus|agu|agt|september|sep|sept|oktober|okt|november|nov|nopember|desember|des)(?:\s+(20\d{2}))?\b/i
  );
  if (dmyText) {
    const day = Number(dmyText[1]);
    const month = INDONESIAN_MONTHS[dmyText[2].toLowerCase()];
    const year = dmyText[3] ? Number(dmyText[3]) : now.getFullYear();
    if (day >= 1 && day <= 31 && month) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  const slashMatch = raw.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (slashMatch) {
    return `${slashMatch[3]}-${pad2(slashMatch[2])}-${pad2(slashMatch[1])}`;
  }

  return '';
}

export function parseKmIntervalFromText(text) {
  const lower = String(text || '').toLowerCase();
  const match = lower.match(/(?:tiap|setiap|per)\s+(\d+(?:[.,]\d+)?)\s*(k|rb|ribu)?\s*km\b/);
  if (!match) return 0;
  const num = Number(match[1].replace(',', '.'));
  if (Number.isNaN(num) || num <= 0) return 0;
  if (match[2]) return Math.round(num * 1000);
  if (num < 100) return Math.round(num * 1000);
  return Math.round(num);
}

export function parseOdometerFromText(text) {
  const lower = String(text || '').toLowerCase();
  const m1 = lower.match(/(?:odometer|odo|posisi km|km sekarang|km)\s*[:=]?\s*(\d{1,3}(?:[.,]\d{3})+|\d{3,6})(?:\s*(k|rb))?\b/);
  if (m1) {
    if (m1[2]) return Math.round(Number(m1[1].replace(',', '.')) * 1000);
    return Number(m1[1].replace(/[.,]/g, ''));
  }
  const m2 = lower.match(/(?:di|pada)\s+(\d{1,3}(?:[.,]\d{3})+|\d{4,6})\s*km\b/);
  if (m2) {
    return Number(m2[1].replace(/[.,]/g, ''));
  }
  return 0;
}

export function parseIntervalMonthsFromText(text) {
  const lower = String(text || '').toLowerCase();
  const m1 = lower.match(/(?:tiap|setiap|per)\s+(\d+)\s*bulan\b/);
  if (m1) return Number(m1[1]);
  const m2 = lower.match(/\b(\d+)\s*bulan\s*sekali\b/);
  if (m2) return Number(m2[1]);
  return 0;
}

export function parseAnnualMonthFromText(text) {
  const lower = String(text || '').toLowerCase();
  const numPair = lower.match(/(?:tiap|setiap)\s+bulan\s+(\d{1,2})(?:\s*\/\s*(\d{1,2}))?/);
  if (numPair) {
    const m = Number(numPair[1]);
    if (m >= 1 && m <= 12) return m;
  }
  const nameMatch = lower.match(
    /(?:tiap|setiap)\s+(?:bulan\s+)?(januari|jan|februari|feb|pebruari|maret|mar|april|apr|mei|juni|jun|juli|jul|agustus|agu|agt|september|sep|sept|oktober|okt|november|nov|nopember|desember|des)\b/
  );
  if (nameMatch) {
    return INDONESIAN_MONTHS[nameMatch[1].toLowerCase()] || 0;
  }
  return 0;
}

export function buildSmartRecommendation(item) {
  const text = `${item.title || ''} ${item.notes || ''}`.toLowerCase();
  const tips = [];

  if (item.assetType === 'motor' || /motor/.test(text)) {
    const hasOli = /oli/.test(text);
    const hasRem = /rem|kampas/.test(text);
    const hasCvt = /cvt|v-?belt|roller|rantai/.test(text);
    const hasFilter = /filter|busi/.test(text);
    if (!hasOli) tips.push('Pastikan ganti oli mesin/gardan tiap 2.000 km atau 2 bulan');
    else tips.push('Oli sudah dicatat; jadwalkan ganti oli berikutnya 2 bulan / 2.000 km lagi');
    if (!hasRem) tips.push('Cek ketebalan kampas rem & tekanan angin ban');
    if (!hasCvt) tips.push('Cek kebersihan CVT / rantai & oli gardan di servis berikutnya');
    if (!hasFilter) tips.push('Cek filter udara & busi tiap 2-3 kali servis');
  } else if (item.assetType === 'mobil' && /pajak|stnk/.test(text)) {
    tips.push('Siapkan STNK asli, KTP pemilik sesuai STNK, dan dana pajak 30 hari sebelum jatuh tempo');
    if (item.annualMonth) {
      const mName = MONTH_NAMES_ID[Number(item.annualMonth)] || `Bulan ${item.annualMonth}`;
      tips.push(`Sisihkan dana bulanan agar ringan saat pembayaran di bulan ${mName}`);
    }
    tips.push('Cek apakah tahun ini bertepatan dengan pajak 5 tahunan (ganti plat & cek fisik)');
  } else if (item.assetType === 'mobil' || /mobil/.test(text)) {
    const stepKm = Number(item.intervalKm || 5000);
    tips.push(`Ganti oli mesin & filter oli setiap ${stepKm.toLocaleString('id-ID')} km (atau maksimal 6 bulan)`);
    tips.push('Cek air radiator, minyak rem, air wiper, dan tegangan aki');
    tips.push('Lakukan spooring, balancing, dan rotasi ban setiap kelipatan 10.000 km');
  } else if (/ac\b|pendingin/.test(text)) {
    const stepMo = Number(item.intervalMonths || 3);
    tips.push(`Cuci unit indoor/outdoor rutin setiap ${stepMo} bulan agar udara bersih untuk keluarga & hemat listrik`);
    tips.push('Minta teknisi cek tekanan freon & bersihkan saluran pembuangan air agar tidak menetes');
  } else {
    tips.push('Catat rincian pekerjaan & biaya setiap kali selesai agar riwayat perawatan rumah rapi');
  }

  return tips;
}

export function computeMaintenanceStatus(item) {
  const todayIso = new Date().toISOString().slice(0, 10);
  let daysLeft = null;
  if (item.nextDueDate) {
    const diff = new Date(`${item.nextDueDate}T00:00:00`) - new Date(`${todayIso}T00:00:00`);
    daysLeft = Math.ceil(diff / 86400000);
  }

  let kmLeft = null;
  if (Number(item.nextDueKm || 0) > 0 && Number(item.currentOdometer || item.lastOdometer || 0) > 0) {
    kmLeft = Number(item.nextDueKm) - Number(item.currentOdometer || item.lastOdometer);
  }

  if ((daysLeft !== null && daysLeft < 0) || (kmLeft !== null && kmLeft <= 0)) {
    return {
      code: 'overdue',
      label: daysLeft !== null && daysLeft < 0 ? `Terlewat ${Math.abs(daysLeft)} hari` : 'Target KM Tercapai',
      tagClass: 'tag-danger',
      daysLeft,
      kmLeft
    };
  }
  if ((daysLeft !== null && daysLeft <= 14) || (kmLeft !== null && kmLeft <= 500)) {
    return {
      code: 'urgent',
      label: daysLeft !== null && daysLeft <= 14 ? `${daysLeft} hari lagi` : `Sisa ${kmLeft} km`,
      tagClass: 'tag-warn',
      daysLeft,
      kmLeft
    };
  }
  if ((daysLeft !== null && daysLeft <= 30) || (kmLeft !== null && kmLeft <= 1000)) {
    return {
      code: 'soon',
      label: daysLeft !== null && daysLeft <= 30 ? `${daysLeft} hari lagi` : `Sisa ${kmLeft} km`,
      tagClass: 'tag-accent',
      daysLeft,
      kmLeft
    };
  }
  if (daysLeft !== null) {
    return {
      code: 'ok',
      label: `${daysLeft} hari lagi`,
      tagClass: 'tag-safe',
      daysLeft,
      kmLeft
    };
  }
  if (kmLeft !== null) {
    return {
      code: 'ok',
      label: `Sisa ${kmLeft.toLocaleString('id-ID')} km`,
      tagClass: 'tag-safe',
      daysLeft,
      kmLeft
    };
  }
  return {
    code: 'unscheduled',
    label: 'Belum dijadwalkan',
    tagClass: 'tag-neutral',
    daysLeft: null,
    kmLeft: null
  };
}

export function formatScheduleLabel(item) {
  if (item.scheduleType === 'annual_month' && item.annualMonth) {
    const mName = MONTH_NAMES_ID[Number(item.annualMonth)] || `Bulan ${item.annualMonth}`;
    return `Tahunan (Tiap ${mName})`;
  }
  const parts = [];
  if (Number(item.intervalMonths || 0) > 0) parts.push(`Tiap ${item.intervalMonths} bulan`);
  if (Number(item.intervalKm || 0) > 0) parts.push(`Tiap ${Number(item.intervalKm).toLocaleString('id-ID')} km`);
  return parts.length > 0 ? parts.join(' / ') : 'Sesuai kebutuhan';
}

export function getDefaultMaintenanceTemplates() {
  const todayIso = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const base = [
    {
      id: 'mnt-servis-motor',
      title: 'Servis Motor Berkala',
      assetType: 'motor',
      scheduleType: 'interval_months',
      intervalMonths: 2,
      intervalKm: 2000,
      annualMonth: 0,
      annualDay: 15,
      lastDoneDate: todayIso,
      lastOdometer: 0,
      currentOdometer: 0,
      lastCost: 0,
      notes: 'Ganti oli mesin, cek rem, tekanan ban & filter udara.',
      history: [],
      updatedAt: now
    },
    {
      id: 'mnt-servis-mobil',
      title: 'Servis Mobil Berkala (5.000 km)',
      assetType: 'mobil',
      scheduleType: 'interval_km',
      intervalMonths: 6,
      intervalKm: 5000,
      annualMonth: 0,
      annualDay: 15,
      lastDoneDate: todayIso,
      lastOdometer: 0,
      currentOdometer: 0,
      lastCost: 0,
      notes: 'Ganti oli mesin & filter oli setiap 5.000 km jalan.',
      history: [],
      updatedAt: now
    },
    {
      id: 'mnt-pajak-mobil',
      title: 'Pajak STNK Mobil',
      assetType: 'mobil',
      scheduleType: 'annual_month',
      intervalMonths: 12,
      intervalKm: 0,
      annualMonth: 2,
      annualDay: 20,
      lastDoneDate: todayIso,
      lastOdometer: 0,
      currentOdometer: 0,
      lastCost: 0,
      notes: 'Bayar pajak mobil rutin setiap bulan Februari / Maret.',
      history: [],
      updatedAt: now
    },
    {
      id: 'mnt-servis-ac',
      title: 'Servis & Cuci AC Rumah',
      assetType: 'rumah',
      scheduleType: 'interval_months',
      intervalMonths: 3,
      intervalKm: 0,
      annualMonth: 0,
      annualDay: 15,
      lastDoneDate: todayIso,
      lastOdometer: 0,
      currentOdometer: 0,
      lastCost: 0,
      notes: 'Cuci AC indoor/outdoor rutin setiap 3 bulan sekali.',
      history: [],
      updatedAt: now
    }
  ];

  return base.map((item) => {
    const next = computeNextSchedule(item);
    return { ...item, ...next };
  });
}

export function buildMaintenanceSummaryText(items = []) {
  if (items.length === 0) {
    return 'Belum ada jadwal perawatan kendaraan atau rumah di RUMAHKU.';
  }
  const lines = ['Checklist Perawatan Kendaraan & Rumah RUMAHKU:'];
  const sorted = [...items].sort((a, b) => (a.nextDueDate || '9999').localeCompare(b.nextDueDate || '9999'));
  for (const item of sorted) {
    const st = computeMaintenanceStatus(item);
    const nextInfo = [];
    if (item.nextDueDate) nextInfo.push(`Jadwal: ${formatDateId(item.nextDueDate)}`);
    if (Number(item.nextDueKm || 0) > 0) nextInfo.push(`Target: ${Number(item.nextDueKm).toLocaleString('id-ID')} km`);
    lines.push(
      `- ${item.title} [${st.label}] (${formatScheduleLabel(item)})${nextInfo.length ? ` | ${nextInfo.join(', ')}` : ''}`
    );
  }
  return lines.join('\n');
}

export async function syncMaintenanceToGoogleSheet(accessToken, sheetIdInput, items = []) {
  let spreadsheetId = parseGoogleSheetId(sheetIdInput);
  if (!spreadsheetId) {
    const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        properties: { title: 'RUMAHKU - Keuangan, Kesehatan & Perawatan' },
        sheets: [
          { properties: { title: 'Perawatan & Kendaraan', gridProperties: { frozenRowCount: 1 } } }
        ]
      })
    });
    if (!createRes.ok) throw new Error('Gagal membuat Google Sheet Perawatan.');
    const created = await createRes.json();
    spreadsheetId = created.spreadsheetId;
  }

  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetUrl,sheets(properties(sheetId,title))`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!metaRes.ok) throw new Error('Gagal mengakses Google Sheet untuk tab Perawatan.');
  const meta = await metaRes.json();
  const sheetMap = new Map(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));

  if (!sheetMap.has('Perawatan & Kendaraan')) {
    const addRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: { title: 'Perawatan & Kendaraan', gridProperties: { frozenRowCount: 1 } }
              }
            }
          ]
        })
      }
    );
    if (addRes.ok) {
      const added = await addRes.json();
      const props = added.replies?.[0]?.addSheet?.properties;
      if (props) sheetMap.set(props.title, props.sheetId);
    }
  }

  const rows = [
    [
      'Nama Perawatan',
      'Jenis Aset',
      'Jadwal Rutin',
      'Terakhir Dikerjakan',
      'Jadwal Berikutnya',
      'KM Terakhir',
      'Target KM',
      'Status',
      'Biaya Terakhir (Rp)',
      'Catatan & Rekomendasi'
    ]
  ];

  const sorted = [...items].sort((a, b) => (a.nextDueDate || '9999').localeCompare(b.nextDueDate || '9999'));
  for (const item of sorted) {
    const st = computeMaintenanceStatus(item);
    const tips = buildSmartRecommendation(item);
    rows.push([
      item.title || '',
      ASSET_TYPE_LABELS[item.assetType] || item.assetType || 'Lainnya',
      formatScheduleLabel(item),
      item.lastDoneDate || '',
      item.nextDueDate || '',
      Number(item.lastOdometer || 0) || '',
      Number(item.nextDueKm || 0) || '',
      st.label,
      Number(item.lastCost || 0) || '',
      [item.notes, tips[0]].filter(Boolean).join(' | ')
    ]);
  }

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent('Perawatan & Kendaraan!A1:J500')}:clear`,
    { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` } }
  );

  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent('Perawatan & Kendaraan!A1')}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ values: rows })
    }
  );
  if (!updateRes.ok) throw new Error('Gagal menulis tab Perawatan & Kendaraan di Google Sheet.');

  const sid = sheetMap.get('Perawatan & Kendaraan');
  if (typeof sid === 'number') {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 10 },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.71, green: 0.29, blue: 0.17 },
                  textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } }
                }
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)'
            }
          },
          {
            autoResizeDimensions: {
              dimensions: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: 10 }
            }
          }
        ]
      })
    }).catch(() => {});
  }

  return {
    spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`
  };
}
