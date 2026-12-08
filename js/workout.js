import { formatDateId } from './utils.js';
import { parseGoogleSheetId } from './integrations.js';
import { parseIndonesianDateText } from './maintenance.js';

export const WORKOUT_TYPES = [
  { id: 'lari', label: 'Lari / Jogging', kcalPerMin: 9.5 },
  { id: 'jalan', label: 'Jalan Kaki', kcalPerMin: 4.5 },
  { id: 'sepeda', label: 'Sepeda / Gowes', kcalPerMin: 7.5 },
  { id: 'gym', label: 'Gym / Angkat Beban', kcalPerMin: 6.0 },
  { id: 'renang', label: 'Renang', kcalPerMin: 8.5 },
  { id: 'raket_tim', label: 'Badminton / Futsal / Tim', kcalPerMin: 7.5 },
  { id: 'yoga', label: 'Yoga / Stretching', kcalPerMin: 3.5 },
  { id: 'senam', label: 'Senam / HIIT / Kardio', kcalPerMin: 8.0 },
  { id: 'lainnya', label: 'Olahraga Lainnya', kcalPerMin: 5.5 }
];

export const WORKOUT_TYPE_LABELS = Object.fromEntries(
  WORKOUT_TYPES.map((t) => [t.id, t.label])
);

export function detectWorkoutType(text) {
  const lower = String(text || '').toLowerCase();
  if (/\b(lari|jogging|joging|running|run|treadmill|sprint|marathon|maraton|fun\s*run)\b/.test(lower)) {
    return 'lari';
  }
  if (/\b(jalan\s*kaki|jalan\s*pagi|jalan\s*sore|jalan\s*sehat|walking|walk|hiking|trekking|naik\s*gunung)\b/.test(lower)) {
    return 'jalan';
  }
  if (/\b(sepeda|gowes|cycling|bike|biking|sepedaan)\b/.test(lower)) {
    return 'sepeda';
  }
  if (/\b(gym|fitness|fitnes|angkat\s*beban|barbel|dumbbell|kalistenik|calisthenics|push\s*up|pull\s*up|sit\s*up|plank|squat|bench\s*press|deadlift|weight)\b/.test(lower)) {
    return 'gym';
  }
  if (/\b(renang|berenang|swimming|swim)\b/.test(lower)) {
    return 'renang';
  }
  if (/\b(badminton|bulutangkis|bulu\s*tangkis|futsal|sepak\s*bola|basket|tenis|tennis|padel|voli|pingpong|tenis\s*meja)\b/.test(lower)) {
    return 'raket_tim';
  }
  if (/\b(yoga|pilates|stretching|peregangan|meditasi)\b/.test(lower)) {
    return 'yoga';
  }
  if (/\b(senam|zumba|aerobik|aerobic|hiit|cardio|kardio|skipping|lompat\s*tali|pound\s*fit)\b/.test(lower)) {
    return 'senam';
  }
  return 'lainnya';
}

export function estimateWorkoutCalories(workoutType, durationMinutes = 30, distanceKm = 0) {
  const typeObj = WORKOUT_TYPES.find((t) => t.id === workoutType) || WORKOUT_TYPES[WORKOUT_TYPES.length - 1];
  const mins = Number(durationMinutes || 0);
  const dist = Number(distanceKm || 0);
  if (mins > 0) {
    return Math.round(mins * typeObj.kcalPerMin);
  }
  if (dist > 0) {
    if (workoutType === 'lari') return Math.round(dist * 65);
    if (workoutType === 'jalan') return Math.round(dist * 50);
    if (workoutType === 'sepeda') return Math.round(dist * 30);
    return Math.round(dist * 55);
  }
  return Math.round(30 * typeObj.kcalPerMin);
}

export function parseWorkoutText(rawText, fallbackDateIso = new Date().toISOString().slice(0, 10)) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const workoutType = detectWorkoutType(lower);

  // Extract duration (e.g., "1 jam 30 menit", "1.5 jam", "45 menit", "30 mnt")
  let durationMinutes = 0;
  const hourMinMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*jam(?:\s*(\d+)\s*(?:menit|mnt|min))?/);
  if (hourMinMatch) {
    durationMinutes += Math.round(parseFloat(hourMinMatch[1].replace(',', '.')) * 60);
    if (hourMinMatch[2]) durationMinutes += Number(hourMinMatch[2]);
  } else {
    const minMatch = lower.match(/(\d+)\s*(?:menit|mnt|min)\b/);
    if (minMatch) durationMinutes = Number(minMatch[1]);
  }

  // Extract distance (e.g., "5 km", "3.5km", "5k", "10k")
  let distanceKm = 0;
  const kmMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*km\b/);
  if (kmMatch) {
    distanceKm = Number(kmMatch[1].replace(',', '.'));
  } else if (workoutType === 'lari' || workoutType === 'jalan' || workoutType === 'sepeda') {
    const kRunMatch = lower.match(/\b(\d+(?:[.,]\d+)?)\s*k\b/);
    if (kRunMatch) {
      const val = Number(kRunMatch[1].replace(',', '.'));
      if (val > 0 && val <= 200) distanceKm = val;
    }
  }

  if (!durationMinutes && distanceKm > 0) {
    if (workoutType === 'jalan') durationMinutes = Math.max(10, Math.round(distanceKm * 12));
    else if (workoutType === 'lari') durationMinutes = Math.max(10, Math.round(distanceKm * 7));
    else if (workoutType === 'sepeda') durationMinutes = Math.max(10, Math.round(distanceKm * 4));
    else durationMinutes = Math.max(15, Math.round(distanceKm * 10));
  }

  // Extract explicit calories (e.g., "350 kkal", "400 kalori", "280 cal")
  let calories = 0;
  let isEstimated = true;
  const calMatch = lower.match(/(\d{2,4})\s*(?:kkal|kcal|kalori|kal|cal)\b/);
  if (calMatch) {
    calories = Number(calMatch[1]);
    isEstimated = false;
  } else {
    calories = estimateWorkoutCalories(workoutType, durationMinutes || 30, distanceKm);
  }

  const parsedDate = parseIndonesianDateText(text) || fallbackDateIso;

  // Build clean activity title
  let cleanTitle = text
    .replace(/^\/?(?:olahraga|workout|latihan|exercise|sport)\s*:?\s*/i, '')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanTitle) {
    cleanTitle = WORKOUT_TYPE_LABELS[workoutType] || 'Olahraga';
  }
  if (cleanTitle.length > 80) {
    cleanTitle = `${cleanTitle.slice(0, 77)}...`;
  }
  cleanTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);

  return {
    date: parsedDate,
    workoutType,
    title: cleanTitle,
    durationMinutes: durationMinutes || (distanceKm > 0 ? Math.round(distanceKm * (workoutType === 'sepeda' ? 4 : 8)) : 30),
    distanceKm: Number(distanceKm.toFixed(2)),
    calories,
    isEstimated,
    notes: text
  };
}

export function analyzeWorkouts(workouts = [], familyMembers = [], monthStr = new Date().toISOString().slice(0, 7)) {
  const monthItems = workouts
    .filter((w) => (w.date || '').startsWith(monthStr))
    .sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`));

  const totalSessions = monthItems.length;
  const totalMinutes = monthItems.reduce((sum, w) => sum + Number(w.durationMinutes || 0), 0);
  const totalDistanceKm = Number(
    monthItems.reduce((sum, w) => sum + Number(w.distanceKm || 0), 0).toFixed(2)
  );
  const totalCalories = monthItems.reduce((sum, w) => sum + Number(w.calories || 0), 0);
  const photoCount = monthItems.filter((w) => Boolean(w.photoId || w.driveUrl)).length;

  // Sessions in the last 7 days
  const cutoff7 = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const last7DaysItems = workouts.filter((w) => (w.date || '') >= cutoff7);
  const activeDaysLast7 = new Set(last7DaysItems.map((w) => w.date)).size;

  const perMember = familyMembers.map((member) => {
    const list = monthItems.filter((w) => w.memberId === member.id || w.memberId === 'all');
    return {
      member,
      sessions: list.length,
      minutes: list.reduce((s, x) => s + Number(x.durationMinutes || 0), 0),
      distanceKm: Number(list.reduce((s, x) => s + Number(x.distanceKm || 0), 0).toFixed(2)),
      calories: list.reduce((s, x) => s + Number(x.calories || 0), 0)
    };
  });

  return {
    monthStr,
    monthItems,
    totalSessions,
    totalMinutes,
    totalDistanceKm,
    totalCalories,
    photoCount,
    activeDaysLast7,
    perMember
  };
}

export function buildWorkoutSummaryText(analysis) {
  const lines = [`Rekap Olahraga RUMAHKU (${analysis.monthStr})`];
  if (analysis.totalSessions === 0) {
    lines.push('Belum ada aktivitas olahraga yang tercatat di bulan ini.');
    lines.push('Kirim pesan seperti "lari pagi 30 menit 4km" atau kirim foto olahraga dengan caption jenis olahraganya.');
    return lines.join('\n');
  }

  lines.push(
    `Total bulan ini: ${analysis.totalSessions} sesi · ${analysis.totalMinutes} menit${analysis.totalDistanceKm > 0 ? ` · ${analysis.totalDistanceKm} km` : ''} · ~${analysis.totalCalories.toLocaleString('id-ID')} kkal`
  );
  lines.push(`Aktif 7 hari terakhir: ${analysis.activeDaysLast7} hari`);

  const activeMembers = analysis.perMember.filter((m) => m.sessions > 0);
  if (activeMembers.length > 0) {
    lines.push('Per anggota:');
    for (const row of activeMembers) {
      lines.push(
        `- ${row.member.name}: ${row.sessions} sesi (${row.minutes} mnt${row.distanceKm > 0 ? `, ${row.distanceKm} km` : ''}, ~${row.calories} kkal)`
      );
    }
  }

  const latest = analysis.monthItems.slice(0, 3);
  if (latest.length > 0) {
    lines.push('Aktivitas terakhir:');
    for (const item of latest) {
      const distPart = Number(item.distanceKm || 0) > 0 ? ` · ${item.distanceKm} km` : '';
      lines.push(
        `- ${formatDateId(item.date)}: ${item.title} (${item.durationMinutes || 0} mnt${distPart})`
      );
    }
  }

  return lines.join('\n');
}

export async function syncWorkoutsToGoogleSheet(accessToken, sheetIdInput, workouts, familyMembers) {
  let spreadsheetId = parseGoogleSheetId(sheetIdInput);
  if (!spreadsheetId) {
    const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        properties: { title: 'RUMAHKU - Keuangan, Kesehatan & Olahraga' },
        sheets: [
          { properties: { title: 'Olahraga', gridProperties: { frozenRowCount: 1 } } }
        ]
      })
    });
    if (!createRes.ok) throw new Error('Gagal membuat Google Sheet Olahraga.');
    const created = await createRes.json();
    spreadsheetId = created.spreadsheetId;
  }

  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetUrl,sheets(properties(sheetId,title))`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!metaRes.ok) throw new Error('Gagal mengakses Google Sheet untuk tab Olahraga.');
  const meta = await metaRes.json();
  const sheetMap = new Map(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));

  if (!sheetMap.has('Olahraga')) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        requests: [
          { addSheet: { properties: { title: 'Olahraga', gridProperties: { frozenRowCount: 1 } } } }
        ]
      })
    });
    const refreshed = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets(properties(sheetId,title))`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const refreshedData = await refreshed.json();
    sheetMap.clear();
    refreshedData.sheets.forEach((s) => sheetMap.set(s.properties.title, s.properties.sheetId));
  }

  const memberMap = new Map((familyMembers || []).map((m) => [m.id, m.name]));
  const sorted = [...(workouts || [])].sort((a, b) =>
    `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`)
  );

  const values = [
    [
      'Tanggal',
      'Jam',
      'Bulan',
      'Anggota',
      'Jenis Olahraga',
      'Aktivitas',
      'Durasi (menit)',
      'Jarak (km)',
      'Kalori (kkal)',
      'Link Foto Drive',
      'Catatan'
    ],
    ...sorted.map((w) => [
      w.date || '',
      w.time || '',
      (w.date || '').slice(0, 7),
      memberMap.get(w.memberId) || 'Bersama',
      WORKOUT_TYPE_LABELS[w.workoutType] || 'Olahraga Lainnya',
      w.title || '',
      Number(w.durationMinutes || 0),
      Number(w.distanceKm || 0),
      Number(w.calories || 0),
      w.driveUrl || '',
      w.notes || ''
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
      body: JSON.stringify({ ranges: ['Olahraga!A:K'] })
    }
  );

  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [{ range: 'Olahraga!A1', values }]
      })
    }
  );
  if (!updateRes.ok) {
    throw new Error('Gagal menulis data olahraga ke Google Sheet.');
  }

  const sheetId = sheetMap.get('Olahraga');
  if (sheetId !== undefined) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        requests: [
          {
            updateSheetProperties: {
              properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
              fields: 'gridProperties.frozenRowCount'
            }
          },
          {
            repeatCell: {
              range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 11 },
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
              dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 11 }
            }
          }
        ]
      })
    });
  }

  return {
    spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    count: sorted.length
  };
}
