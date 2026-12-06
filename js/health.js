import { parseGoogleSheetId } from './integrations.js';
import { formatDateId } from './utils.js';

const FOOD_CALORIE_TABLE = [
  ['nasi goreng', 520],
  ['nasi uduk', 460],
  ['nasi padang', 650],
  ['nasi kuning', 480],
  ['nasi tim', 320],
  ['nasi putih', 200],
  ['bubur ayam', 340],
  ['bubur', 260],
  ['soto ayam', 350],
  ['soto', 380],
  ['bakso', 390],
  ['mie ayam', 450],
  ['mi instan', 380],
  ['indomie', 380],
  ['ayam goreng', 290],
  ['ayam penyet', 320],
  ['ayam dada', 260],
  ['ayam bakar', 260],
  ['siomay', 280],
  ['batagor', 320],
  ['sup ayam', 240],
  ['sayur sop', 180],
  ['sayur bayam', 110],
  ['capcay', 210],
  ['gado-gado', 380],
  ['pecel', 340],
  ['pepes ikan', 220],
  ['ikan bakar', 250],
  ['ikan goreng', 290],
  ['rendang', 420],
  ['telur dadar', 160],
  ['telur rebus', 80],
  ['telur', 110],
  ['tahu', 90],
  ['tempe', 150],
  ['roti', 180],
  ['oatmeal', 220],
  ['pisang', 105],
  ['apel', 95],
  ['alpukat', 230],
  ['pepaya', 70],
  ['susu', 150],
  ['yogurt', 130],
  ['kopi susu', 180],
  ['kopi', 40],
  ['teh manis', 90],
  ['gorengan', 160],
  ['martabak', 420],
  ['sate ayam', 360]
];

const GERD_TRIGGER_KEYWORDS = [
  'pedas',
  'sambal',
  'cabai',
  'cabe',
  'seblak',
  'geprek',
  'penyet',
  'kopi',
  'espresso',
  'soda',
  'cola',
  'asam',
  'cuka',
  'pempek',
  'tomat',
  'jeruk',
  'santan',
  'rendang',
  'gulai',
  'gorengan',
  'cokelat',
  'coklat',
  'mi instan',
  'indomie'
];

const GERD_FRIENDLY_IDEAS = [
  { name: 'Sup ayam bening wortel kentang + nasi hangat', slot: 'Makan Siang / Malam', note: 'Hangat, ringan di lambung, cocok untuk anak & Bu Istri.' },
  { name: 'Pepes ikan kembung kemangi + sayur bayam bening', slot: 'Makan Siang', note: 'Tanpa minyak goreng berlebih dan rendah asam.' },
  { name: 'Oatmeal hangat dengan potongan pisang & madu', slot: 'Sarapan', note: 'Membantu melapisi lambung di pagi hari.' },
  { name: 'Nasi tim ayam jamur + tahu kukus', slot: 'Sarapan / Malam', note: 'Tekstur lembut, ramah GERD dan disukai anak.' },
  { name: 'Capcay kuah bening (brokoli, wortel, bakso/ayam)', slot: 'Makan Siang / Malam', note: 'Kaya serat tanpa santan dan cabai.' },
  { name: 'Telur rebus/orak-arik lembut + roti gandum panggang', slot: 'Sarapan', note: 'Praktis 10 menit, tinggi protein.' },
  { name: 'Tumis buncis tahu tempe kecap manis + nasi putih', slot: 'Makan Siang', note: 'Menu rumahan seimbang tanpa bumbu pedas.' },
  { name: 'Ikan kukus jahe ringan + labu siam rebus', slot: 'Makan Malam', note: 'Jahe tipis membantu meredakan kembung.' },
  { name: 'Buah pepaya matang atau pisang ambon', slot: 'Camilan', note: 'Camilan sela untuk mencegah perut kosong terlalu lama.' }
];

export function estimateIndonesianCalories(menuText) {
  const lower = String(menuText || '').toLowerCase();
  const explicitMatch = lower.match(/(\d{2,4})\s*(?:kkal|kcal|kal|kalori)\b/);
  if (explicitMatch) {
    return { calories: Number(explicitMatch[1]), isEstimated: false };
  }

  let total = 0;
  const matchedKeys = [];
  for (const [keyword, kcal] of FOOD_CALORIE_TABLE) {
    if (lower.includes(keyword) && !matchedKeys.some((k) => k.includes(keyword) || keyword.includes(k))) {
      total += kcal;
      matchedKeys.push(keyword);
    }
  }
  if (total > 0) {
    return { calories: Math.min(total, 1800), isEstimated: true };
  }
  return { calories: 300, isEstimated: true };
}

export function detectGerdTriggers(menuText) {
  const lower = String(menuText || '').toLowerCase();
  return GERD_TRIGGER_KEYWORDS.filter((kw) => lower.includes(kw));
}

export function guessMealSlotByHour(hour = new Date().getHours()) {
  if (hour < 10) return 'Sarapan';
  if (hour < 15) return 'Makan Siang';
  if (hour < 18) return 'Camilan';
  return 'Makan Malam';
}

export function analyzeDailyMeals(meals = [], familyMembers = [], dateIso = new Date().toISOString().slice(0, 10)) {
  const todayMeals = meals.filter((m) => m.date === dateIso);
  const nowHour = new Date().getHours();
  const isToday = dateIso === new Date().toISOString().slice(0, 10);

  const perMember = familyMembers.map((member) => {
    const list = todayMeals
      .filter((m) => m.memberId === member.id || m.memberId === 'all')
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const totalCalories = list.reduce((sum, x) => sum + Number(x.calories || 0), 0);
    const slots = new Set(list.map((m) => m.slot));
    const lastMeal = list[list.length - 1] || null;
    const isGerdPriority = /istri|gerd|lambung/i.test(`${member.name} ${member.role} ${member.emergencyNote || ''}`);

    const alerts = [];
    if (isToday) {
      if (nowHour >= 9 && !slots.has('Sarapan') && list.length === 0) {
        alerts.push(isGerdPriority ? 'Belum sarapan (prioritas GERD, segera makan ringan)' : 'Belum tercatat sarapan hari ini');
      } else if (nowHour >= 14 && !slots.has('Makan Siang')) {
        alerts.push(isGerdPriority ? 'Belum makan siang (jaga lambung agar tidak kosong)' : 'Belum tercatat makan siang');
      } else if (nowHour >= 20 && !slots.has('Makan Malam')) {
        alerts.push(isGerdPriority ? 'Belum makan malam (makan porsi ringan sebelum tidur)' : 'Belum tercatat makan malam');
      }
    }

    const gerdWarnings = list
      .filter((m) => Array.isArray(m.gerdTriggers) && m.gerdTriggers.length > 0)
      .map((m) => `${m.menu} (${m.gerdTriggers.join(', ')})`);

    return {
      member,
      meals: list,
      totalCalories,
      slots: Array.from(slots),
      lastMealTime: lastMeal?.time || '',
      isGerdPriority,
      alerts,
      gerdWarnings
    };
  });

  return {
    dateIso,
    todayMeals,
    perMember,
    anyMissedAlerts: perMember.filter((x) => x.alerts.length > 0)
  };
}

export function suggestMealVariety(meals = []) {
  const cutoff = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
  const recent = meals.filter((m) => (m.date || '') >= cutoff);
  const freq = new Map();

  for (const item of recent) {
    const normalized = String(item.menu || '')
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalized) continue;
    freq.set(normalized, (freq.get(normalized) || 0) + 1);
  }

  const repeatedMenus = Array.from(freq.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count }));

  const recentText = recent.map((m) => (m.menu || '').toLowerCase()).join(' ');
  const freshIdeas = GERD_FRIENDLY_IDEAS.filter((idea) => {
    const firstWord = idea.name.toLowerCase().split(' ')[0];
    return !recentText.includes(firstWord);
  });

  return {
    repeatedMenus,
    suggestions: (freshIdeas.length >= 3 ? freshIdeas : GERD_FRIENDLY_IDEAS).slice(0, 4)
  };
}

export function analyzeMonthlyHealth(healthLogs = [], familyMembers = [], monthStr = new Date().toISOString().slice(0, 7)) {
  const monthLogs = healthLogs
    .filter((h) => (h.date || '').startsWith(monthStr))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const perMember = familyMembers.map((member) => {
    const items = monthLogs.filter((h) => h.memberId === member.id);
    const sickCount = items.filter((h) => h.kind === 'sakit' || h.kind === 'gerd').length;
    const gerdCount = items.filter((h) => h.kind === 'gerd').length;
    const recoveringCount = items.filter((h) => h.status === 'pemulihan').length;
    return { member, items, sickCount, gerdCount, recoveringCount };
  });

  const recoveringNow = healthLogs.filter((h) => h.status === 'pemulihan');

  return {
    monthStr,
    monthLogs,
    perMember,
    recoveringNow,
    totalSickEvents: monthLogs.filter((h) => h.kind === 'sakit' || h.kind === 'gerd').length
  };
}

export function buildMealsSummaryText(mealAnalysis, variety) {
  const lines = [`Rekap Makan & Kalori RUMAHKU (${formatDateId(mealAnalysis.dateIso)})`];
  for (const row of mealAnalysis.perMember) {
    const menus = row.meals.map((m) => `${m.slot}: ${m.menu} (~${m.calories} kkal)`).join('; ');
    lines.push(
      `- ${row.member.name}: ${row.totalCalories} kkal${menus ? ` | ${menus}` : ' | Belum ada catatan makan'}`
    );
    if (row.alerts.length > 0) {
      lines.push(`  Pengingat: ${row.alerts.join(', ')}`);
    }
    if (row.isGerdPriority && row.gerdWarnings.length > 0) {
      lines.push(`  Catatan GERD: ${row.gerdWarnings.join('; ')}`);
    }
  }
  if (variety.repeatedMenus.length > 0) {
    lines.push(
      `Menu sering diulang 5 hari terakhir: ${variety.repeatedMenus.map((r) => `${r.name} (${r.count}x)`).join(', ')}`
    );
  }
  lines.push('Rekomendasi menu ramah GERD:');
  for (const s of variety.suggestions.slice(0, 3)) {
    lines.push(`- ${s.name} (${s.slot})`);
  }
  return lines.join('\n');
}

export function buildHealthSummaryText(healthAnalysis) {
  const lines = [`Rekap Kesehatan RUMAHKU (${healthAnalysis.monthStr})`];
  if (healthAnalysis.monthLogs.length === 0) {
    lines.push('Alhamdulillah, belum ada catatan sakit atau keluhan di bulan ini.');
    return lines.join('\n');
  }
  for (const row of healthAnalysis.perMember) {
    lines.push(
      `- ${row.member.name}: ${row.sickCount} keluhan/sakit${row.gerdCount > 0 ? ` (${row.gerdCount}x GERD)` : ''}${row.recoveringCount > 0 ? `, ${row.recoveringCount} masih pemulihan` : ''}`
    );
  }
  if (healthAnalysis.recoveringNow.length > 0) {
    lines.push('Sedang dalam pemulihan:');
    for (const h of healthAnalysis.recoveringNow) {
      lines.push(`- ${h.title} (${formatDateId(h.date)})${h.medicine ? ` · Obat: ${h.medicine}` : ''}`);
    }
  }
  return lines.join('\n');
}

export async function syncHealthAndMealsToGoogleSheet(
  accessToken,
  sheetIdInput,
  meals,
  healthLogs,
  familyMembers
) {
  let spreadsheetId = parseGoogleSheetId(sheetIdInput);
  if (!spreadsheetId) {
    const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        properties: { title: 'RUMAHKU - Keuangan & Kesehatan Rumah' },
        sheets: [
          { properties: { title: 'Makan & Kalori', gridProperties: { frozenRowCount: 1 } } },
          { properties: { title: 'Kesehatan', gridProperties: { frozenRowCount: 1 } } }
        ]
      })
    });
    if (!createRes.ok) throw new Error('Gagal membuat Google Sheet Kesehatan.');
    const created = await createRes.json();
    spreadsheetId = created.spreadsheetId;
  }

  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetUrl,sheets(properties(sheetId,title))`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!metaRes.ok) throw new Error('Gagal mengakses Google Sheet untuk tab Makan & Kesehatan.');
  const meta = await metaRes.json();
  const sheetMap = new Map(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));

  const addReqs = [];
  if (!sheetMap.has('Makan & Kalori')) {
    addReqs.push({ addSheet: { properties: { title: 'Makan & Kalori', gridProperties: { frozenRowCount: 1 } } } });
  }
  if (!sheetMap.has('Kesehatan')) {
    addReqs.push({ addSheet: { properties: { title: 'Kesehatan', gridProperties: { frozenRowCount: 1 } } } });
  }
  if (addReqs.length > 0) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests: addReqs })
    });
    const refreshed = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets(properties(sheetId,title))`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const refreshedData = await refreshed.json();
    sheetMap.clear();
    refreshedData.sheets.forEach((s) => sheetMap.set(s.properties.title, s.properties.sheetId));
  }

  const memberMap = new Map(familyMembers.map((m) => [m.id, m.name]));
  const sortedMeals = [...meals].sort((a, b) =>
    `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`)
  );
  const sortedHealth = [...healthLogs].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const mealValues = [
    ['Tanggal', 'Jam', 'Waktu Makan', 'Anggota', 'Menu Makanan', 'Kalori (kkal)', 'Catatan GERD'],
    ...sortedMeals.map((m) => [
      m.date || '',
      m.time || '',
      m.slot || 'Makan',
      memberMap.get(m.memberId) || 'Bersama',
      m.menu || '',
      Number(m.calories || 0),
      m.gerdTriggers?.length ? `Pemicu: ${m.gerdTriggers.join(', ')}` : 'Aman'
    ])
  ];

  const healthValues = [
    ['Tanggal', 'Bulan', 'Anggota', 'Jenis', 'Keluhan / Catatan', 'Tingkat', 'Status', 'Obat / Tindakan'],
    ...sortedHealth.map((h) => [
      h.date || '',
      (h.date || '').slice(0, 7),
      memberMap.get(h.memberId) || 'Bersama',
      h.kind || 'sakit',
      h.title || '',
      h.severity || 'ringan',
      h.status === 'sembuh' ? 'Sembuh' : 'Pemulihan',
      h.medicine || ''
    ])
  ];

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ ranges: ["'Makan & Kalori'!A:G", 'Kesehatan!A:H'] })
    }
  );

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: "'Makan & Kalori'!A1", values: mealValues },
          { range: 'Kesehatan!A1', values: healthValues }
        ]
      })
    }
  );

  const fmtReqs = [];
  const styleTab = (sid, colCount) => {
    fmtReqs.push(
      {
        updateSheetProperties: {
          properties: { sheetId: sid, gridProperties: { frozenRowCount: 1 } },
          fields: 'gridProperties.frozenRowCount'
        }
      },
      {
        repeatCell: {
          range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: colCount },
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
          dimensions: { sheetId: sid, dimension: 'COLUMNS', startIndex: 0, endIndex: colCount }
        }
      }
    );
  };

  if (sheetMap.has('Makan & Kalori')) styleTab(sheetMap.get('Makan & Kalori'), 7);
  if (sheetMap.has('Kesehatan')) styleTab(sheetMap.get('Kesehatan'), 8);

  if (fmtReqs.length > 0) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests: fmtReqs })
    });
  }

  return {
    spreadsheetId,
    mealsCount: sortedMeals.length,
    healthCount: sortedHealth.length
  };
}
