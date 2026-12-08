import { formatCurrencyIdr, formatDateId, getLocalDateIso, getLocalTimeHm, getLocalHour } from './utils.js';
import {
  estimateIndonesianCalories,
  detectGerdTriggers,
  guessMealSlotByHour
} from './health.js';
import {
  parseIndonesianDateText,
  parseKmIntervalFromText,
  parseOdometerFromText,
  parseIntervalMonthsFromText,
  parseAnnualMonthFromText
} from './maintenance.js';
import { parseWorkoutText } from './workout.js';

export function parseGoogleSheetId(rawInput) {
  const text = String(rawInput || '').trim();
  if (!text) return '';
  const match = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(text)) return text;
  return '';
}

export async function syncFinancesToGoogleSheet(accessToken, sheetIdInput, finances, familyMembers) {
  let spreadsheetId = parseGoogleSheetId(sheetIdInput);
  let createdNew = false;

  if (!spreadsheetId) {
    const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        properties: { title: 'RUMAHKU - Keuangan Rumah' },
        sheets: [
          { properties: { title: 'Transaksi', gridProperties: { frozenRowCount: 1 } } },
          { properties: { title: 'Ringkasan', gridProperties: { frozenRowCount: 1 } } }
        ]
      })
    });
    if (!createRes.ok) {
      const errTxt = await createRes.text();
      throw new Error(`Gagal membuat Google Sheet (${createRes.status}): ${errTxt.slice(0, 120)}`);
    }
    const created = await createRes.json();
    spreadsheetId = created.spreadsheetId;
    createdNew = true;
  }

  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetUrl,sheets(properties(sheetId,title))`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!metaRes.ok) {
    throw new Error('Gagal mengakses Google Sheet. Pastikan akun Google Anda memiliki akses edit.');
  }
  const meta = await metaRes.json();
  const sheetMap = new Map(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));

  const addSheetRequests = [];
  if (!sheetMap.has('Transaksi')) {
    addSheetRequests.push({ addSheet: { properties: { title: 'Transaksi', gridProperties: { frozenRowCount: 1 } } } });
  }
  if (!sheetMap.has('Ringkasan')) {
    addSheetRequests.push({ addSheet: { properties: { title: 'Ringkasan', gridProperties: { frozenRowCount: 1 } } } });
  }
  if (addSheetRequests.length > 0) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests: addSheetRequests })
    });
    const refreshed = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets(properties(sheetId,title))`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const refreshedData = await refreshed.json();
    sheetMap.clear();
    refreshedData.sheets.forEach((s) => sheetMap.set(s.properties.title, s.properties.sheetId));
  }

  const memberMap = new Map(familyMembers.map((m) => [m.id, `Kantong ${m.name}`]));
  const sorted = [...finances].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const transaksiValues = [
    ['Tanggal', 'Bulan', 'Jenis', 'Kategori', 'Keterangan', 'Kantong', 'Nominal (IDR)'],
    ...sorted.map((item) => [
      item.date || '',
      (item.date || '').slice(0, 7),
      item.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
      item.category || 'Lainnya',
      item.title || '',
      memberMap.get(item.memberId) || 'Kas Bersama',
      Number(item.amount || 0)
    ])
  ];

  const categories = [
    'Dapur & Harian',
    'Tagihan Rumah',
    'Anak & Pendidikan',
    'Kesehatan',
    'Transportasi',
    'Jalan-Jalan',
    'Tabungan & Goals',
    'Gaji & Usaha',
    'Lainnya'
  ];

  const pocketLabels = ['Kas Bersama', ...familyMembers.map((m) => `Kantong ${m.name}`)];
  const maxRows = Math.max(categories.length, pocketLabels.length);

  const ringkasanValues = [
    ['Metrik Kas Rumah', 'Nilai (IDR)', 'Kategori Pengeluaran', 'Total (IDR)', 'Kantong Kas', 'Saldo Kantong (IDR)']
  ];

  for (let i = 0; i < maxRows; i += 1) {
    const metricLabel = i === 0 ? 'Total Pemasukan' : i === 1 ? 'Total Pengeluaran' : i === 2 ? 'Selisih Kas' : '';
    const metricFormula =
      i === 0
        ? '=SUMIF(Transaksi!C2:C,"Pemasukan",Transaksi!G2:G)'
        : i === 1
        ? '=SUMIF(Transaksi!C2:C,"Pengeluaran",Transaksi!G2:G)'
        : i === 2
        ? '=B2-B3'
        : '';
    const cat = categories[i] || '';
    const catFormula = cat
      ? `=SUMIFS(Transaksi!G2:G,Transaksi!C2:C,"Pengeluaran",Transaksi!D2:D,"${cat}")`
      : '';
    const pocket = pocketLabels[i] || '';
    const rowNum = i + 2;
    const pocketFormula = pocket
      ? `=SUMIFS(Transaksi!G2:G,Transaksi!C2:C,"Pemasukan",Transaksi!F2:F,E${rowNum})-SUMIFS(Transaksi!G2:G,Transaksi!C2:C,"Pengeluaran",Transaksi!F2:F,E${rowNum})`
      : '';
    ringkasanValues.push([metricLabel, metricFormula, cat, catFormula, pocket, pocketFormula]);
  }

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ ranges: ['Transaksi!A:G', 'Ringkasan!A:F'] })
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
        data: [
          { range: 'Transaksi!A1', values: transaksiValues },
          { range: 'Ringkasan!A1', values: ringkasanValues }
        ]
      })
    }
  );
  if (!updateRes.ok) {
    throw new Error('Gagal menulis data transaksi ke Google Sheet.');
  }

  const transaksiSheetId = sheetMap.get('Transaksi');
  const ringkasanSheetId = sheetMap.get('Ringkasan');
  const formatRequests = [];

  const addHeaderFormat = (sid, colCount) => {
    formatRequests.push(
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

  if (transaksiSheetId !== undefined) {
    addHeaderFormat(transaksiSheetId, 7);
    formatRequests.push(
      {
        repeatCell: {
          range: { sheetId: transaksiSheetId, startRowIndex: 1, startColumnIndex: 6, endColumnIndex: 7 },
          cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"Rp "#,##0' } } },
          fields: 'userEnteredFormat.numberFormat'
        }
      },
      {
        setBasicFilter: {
          filter: {
            range: {
              sheetId: transaksiSheetId,
              startRowIndex: 0,
              endRowIndex: Math.max(2, transaksiValues.length),
              startColumnIndex: 0,
              endColumnIndex: 7
            }
          }
        }
      }
    );
  }

  if (ringkasanSheetId !== undefined) {
    addHeaderFormat(ringkasanSheetId, 6);
    formatRequests.push(
      {
        repeatCell: {
          range: { sheetId: ringkasanSheetId, startRowIndex: 1, startColumnIndex: 1, endColumnIndex: 2 },
          cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"Rp "#,##0' } } },
          fields: 'userEnteredFormat.numberFormat'
        }
      },
      {
        repeatCell: {
          range: { sheetId: ringkasanSheetId, startRowIndex: 1, startColumnIndex: 3, endColumnIndex: 4 },
          cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"Rp "#,##0' } } },
          fields: 'userEnteredFormat.numberFormat'
        }
      },
      {
        repeatCell: {
          range: { sheetId: ringkasanSheetId, startRowIndex: 1, startColumnIndex: 5, endColumnIndex: 6 },
          cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"Rp "#,##0' } } },
          fields: 'userEnteredFormat.numberFormat'
        }
      }
    );
  }

  if (formatRequests.length > 0) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests: formatRequests })
    });
  }

  return {
    spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    createdNew,
    rowCount: sorted.length
  };
}

export async function sendTelegramMessage(botToken, chatId, text) {
  const token = String(botToken || '').trim();
  const target = String(chatId || '').trim();
  if (!token || !target) {
    throw new Error('Isi Telegram Bot Token dan Chat ID di menu Pengaturan terlebih dahulu.');
  }

  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: target, text })
  });

  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.description || 'Gagal mengirim pesan ke Telegram.');
  }
  return data.result;
}

export async function downloadTelegramFile(botToken, fileId, fallbackName = 'telegram-file') {
  const token = String(botToken || '').trim();
  if (!token || !fileId) {
    throw new Error('Token atau fileId Telegram tidak lengkap.');
  }

  // Prefer the local Python proxy (/api/telegram-file) to avoid Telegram file-CDN CORS blocks.
  try {
    const proxyRes = await fetch('/api/telegram-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botToken: token, fileId })
    });
    if (proxyRes.ok) {
      const blob = await proxyRes.blob();
      const headerName = proxyRes.headers.get('X-Telegram-Filename');
      return {
        blob,
        fileName: headerName || fallbackName,
        mimeType: blob.type || 'application/octet-stream'
      };
    }
  } catch {
    // Fall through to direct fetch when hosted without local Python proxy.
  }

  const metaRes = await fetch(
    `https://api.telegram.org/bot${encodeURIComponent(token)}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  const meta = await metaRes.json();
  if (!metaRes.ok || !meta.ok || !meta.result?.file_path) {
    throw new Error('Gagal mengunduh file Telegram. Jalankan RUMAHKU lewat server.py agar pengunduhan file bebas hambatan CORS.');
  }

  const fileUrl = `https://api.telegram.org/file/bot${encodeURIComponent(token)}/${meta.result.file_path}`;
  const fileRes = await fetch(fileUrl);
  if (!fileRes.ok) {
    throw new Error('Gagal mengambil isi berkas dari server Telegram.');
  }
  const blob = await fileRes.blob();
  const base = meta.result.file_path.split('/').pop() || fallbackName;
  return {
    blob,
    fileName: base,
    mimeType: blob.type || 'application/octet-stream'
  };
}

export function extractIndonesianAmount(text) {
  const withoutDates = String(text || '').replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  const pattern = /([+-]?)\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)?\b/gi;
  let match;
  const amounts = [];
  let firstSign = '';
  const ranges = [];

  while ((match = pattern.exec(withoutDates)) !== null) {
    const sign = match[1] || '';
    const numStr = match[2];
    const unit = (match[3] || '').toLowerCase();

    // Skip small bare numbers like "2" or year-like numbers "2026" unless paired with currency/unit.
    const hasRp = /rp/i.test(match[0]);
    const cleanDigits = numStr.replace(/[.,]/g, '');
    if (!unit && !hasRp) {
      if (cleanDigits.length <= 3) continue;
      if (/^20[2-3]\d$/.test(cleanDigits)) continue;
    }

    let value;
    if (unit === 'jt' || unit === 'juta') {
      value = Math.round(parseFloat(numStr.replace(',', '.')) * 1000000);
    } else if (unit === 'rb' || unit === 'ribu' || unit === 'k') {
      value = Math.round(parseFloat(numStr.replace(',', '.')) * 1000);
    } else {
      value = Number(numStr.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'));
    }

    if (Number.isFinite(value) && value > 0) {
      if (amounts.length === 0) firstSign = sign;
      amounts.push(value);
      ranges.push([match.index, match.index + match[0].length]);
    }
  }

  if (amounts.length === 0) return null;

  let stripped = withoutDates;
  for (let i = ranges.length - 1; i >= 0; i -= 1) {
    const [start, end] = ranges[i];
    stripped = `${stripped.slice(0, start)} ${stripped.slice(end)}`;
  }
  stripped = stripped.replace(/\s+/g, ' ').trim();
  const totalAmount = amounts.reduce((sum, v) => sum + v, 0);
  return { amount: totalAmount, amounts, sign: firstSign, strippedText: stripped };
}

function detectMemberId(text, familyMembers = [], fallbackMemberId = 'all') {
  const lower = String(text || '').toLowerCase();
  if (/\b(kas bersama|kantong bersama|kas rumah|bersama)\b/i.test(lower)) {
    return 'all';
  }
  for (const m of familyMembers) {
    const mName = (m.name || '').toLowerCase();
    if (mName && lower.includes(mName)) return m.id;
  }
  if (/\b(istri|bu istri|mama|bunda|ibu)\b/i.test(lower)) {
    const istri = familyMembers.find((m) => /istri|pasangan|ibu/i.test(`${m.name} ${m.role}`));
    if (istri) return istri.id;
  }
  if (/\b(anak|adek|kakak|sekolah)\b/i.test(lower)) {
    const anak = familyMembers.find((m) => /anak|buah hati/i.test(`${m.name} ${m.role}`));
    if (anak) return anak.id;
  }
  if (/\b(pak suami|suami|ayah|papa)\b/i.test(lower)) {
    const saya = familyMembers.find((m) => /saya|suami|kepala/i.test(`${m.id} ${m.name} ${m.role}`));
    if (saya) return saya.id;
  }
  if (/\b(saya|aku)\b/i.test(lower)) {
    if (fallbackMemberId && fallbackMemberId !== 'all') return fallbackMemberId;
    const saya = familyMembers.find((m) => /saya|suami|kepala/i.test(`${m.id} ${m.name} ${m.role}`));
    if (saya) return saya.id;
  }
  return fallbackMemberId || 'all';
}

function detectSenderPocket(msg, settings = {}, familyMembers = []) {
  const senderId = msg?.from?.id ? String(msg.from.id) : '';
  if (!senderId) return 'all';
  if (settings.tgHusbandUserId && senderId === String(settings.tgHusbandUserId).trim()) {
    const husband = familyMembers.find((m) => m.id === 'member-saya') || familyMembers[0];
    return husband?.id || 'member-saya';
  }
  if (settings.tgWifeUserId && senderId === String(settings.tgWifeUserId).trim()) {
    const wife = familyMembers.find((m) => m.id === 'member-istri') || familyMembers[1];
    return wife?.id || 'member-istri';
  }
  return 'all';
}

function detectExpenseCategory(text, isIncome = false) {
  const lower = String(text || '').toLowerCase();
  if (isIncome) {
    if (/\b(usaha|proyek|bonus|gaji|fee|jualan)\b/.test(lower)) return 'Gaji & Usaha';
    return 'Gaji & Usaha';
  }
  if (/\b(bensin|bbm|pertalite|pertamax|solar|parkir|tol|ojol|gojek|grab|servis|oli|bengkel|stnk|bensin)\b/.test(lower)) {
    return 'Transportasi';
  }
  if (/\b(listrik|pln|token|air|pdam|wifi|internet|indihome|pulsa|kuota|iuran|ipl|kontrakan|sewa)\b/.test(lower)) {
    return 'Tagihan Rumah';
  }
  if (/\b(anak|sekolah|spp|les|susu|popok|pampers|mainan|buku)\b/.test(lower)) {
    return 'Anak & Pendidikan';
  }
  if (/\b(dokter|obat|apotek|klinik|rs|rumah sakit|vitamin|bpjs|lab|periksa)\b/.test(lower)) {
    return 'Kesehatan';
  }
  if (/\b(jalan|liburan|hotel|tiket|wisata|rekreasi|kereta|pesawat)\b/.test(lower)) {
    return 'Jalan-Jalan';
  }
  if (/\b(tabung|tabungan|emas|reksadana|investasi|goal)\b/.test(lower)) {
    return 'Tabungan & Goals';
  }
  return 'Dapur & Harian';
}

export function classifyAttachmentFromText(caption, fileName, rooms = [], familyMembers = [], senderPocket = 'all') {
  const combined = `${caption || ''} ${fileName || ''}`.trim();
  const lower = combined.toLowerCase();

  const isExplicitMemory = /^(memori|memory|kenangan|momen)\s*:?/i.test(String(caption || '').trim());
  const isExplicitDoc = /^(dokumen|doc|simpan|upload)\s*:?/i.test(String(caption || '').trim());
  const hasWorkoutCue =
    /\b(olahraga|workout|latihan|exercise|lari|jogging|joging|running|treadmill|jalan\s*pagi|jalan\s*sore|jalan\s*kaki|jalan\s*sehat|sepeda|gowes|cycling|gym|fitness|fitnes|angkat\s*beban|kalistenik|push\s*up|plank|renang|berenang|badminton|bulutangkis|futsal|basket|tenis|padel|yoga|pilates|senam|zumba|hiit|kardio|cardio|skipping|strava|garmin)\b/i.test(
      lower
    );

  if (hasWorkoutCue && !isExplicitMemory && !isExplicitDoc) {
    const parsedWorkout = parseWorkoutText(caption || fileName || 'Olahraga');
    return {
      target: 'workout',
      memberId: detectMemberId(combined, familyMembers, senderPocket),
      workout: parsedWorkout
    };
  }

  if (/\b(memori|memory|kenangan|momen|album)\b/.test(lower)) {
    const cleanTitle =
      String(caption || '')
        .replace(/^(memori|memory|kenangan|momen)\s*:?\s*/i, '')
        .trim() || fileName || 'Kenangan Keluarga';
    return {
      target: 'memory',
      title: cleanTitle,
      story: caption || `Foto kenangan diunggah via Telegram (${fileName || 'foto'}).`,
      memberId: detectMemberId(combined, familyMembers, senderPocket)
    };
  }

  let roomId = 'rak-arsip';
  let docType = 'Arsip Umum';

  if (/\b(ktp|kk|kartu keluarga|paspor|passport|sim|akta|ijazah|npwp|nik|buku nikah|surat nikah)\b/.test(lower)) {
    roomId = 'meja-kerja';
    docType = 'Identitas';
  } else if (/\b(stnk|bpkb|sertifikat|rumah|tanah|kontrak|sewa|garansi|pbb|shm)\b/.test(lower)) {
    roomId = 'lemari-properti';
    docType = 'Properti & Kendaraan';
  } else if (/\b(bpjs|lab|dokter|resep|vaksin|sakit|klinik|medis|kesehatan|rumah sakit)\b/.test(lower)) {
    roomId = 'kotak-medis';
    docType = 'Kesehatan';
  } else if (/\b(pajak|spt|polis|asuransi|rekening|gaji|struk|nota|invoice|kwitansi|keuangan)\b/.test(lower)) {
    roomId = 'laci-keuangan';
    docType = 'Keuangan & Pajak';
  } else {
    const customMatch = rooms.find((r) => r.name && lower.includes(r.name.toLowerCase()));
    if (customMatch) roomId = customMatch.id;
  }

  const roomExists = rooms.some((r) => r.id === roomId);
  if (!roomExists && rooms[0]) roomId = rooms[0].id;

  const cleanTitle =
    String(caption || '')
      .replace(/^(dokumen|doc|simpan|upload)\s*:?\s*/i, '')
      .trim() ||
    (fileName ? fileName.replace(/\.[^.]+$/, '') : 'Dokumen dari Telegram');

  return {
    target: 'document',
    title: cleanTitle,
    roomId,
    docType,
    ownerId: detectMemberId(combined, familyMembers, senderPocket),
    notes: caption ? `Diunggah via Bot Telegram: ${caption}` : 'Diunggah via Bot Telegram.'
  };
}

export function parseTelegramMessageIntent(msg, stateContext) {
  const rawText = (msg.text || msg.caption || '').trim();
  const msgDateObj = msg.date ? new Date(msg.date * 1000) : new Date();
  const dateIso = getLocalDateIso(msgDateObj);
  const chatId = msg.chat?.id ? String(msg.chat.id) : '';
  const rooms = stateContext?.rooms || [];
  const familyMembers = stateContext?.familyMembers || [];
  const senderPocket = detectSenderPocket(msg, stateContext?.settings || {}, familyMembers);

  // 1. Photo or Document attachment uploaded in Telegram
  const largestPhoto = Array.isArray(msg.photo) && msg.photo.length > 0
    ? msg.photo[msg.photo.length - 1]
    : null;
  const docAttachment = msg.document || null;

  if (docAttachment || largestPhoto) {
    const fileId = docAttachment ? docAttachment.file_id : largestPhoto.file_id;
    const fileName = docAttachment?.file_name || `foto-telegram-${dateIso}.jpg`;
    const mimeType = docAttachment?.mime_type || 'image/jpeg';
    const timeStr = getLocalTimeHm(msgDateObj);
    const classification = classifyAttachmentFromText(rawText, fileName, rooms, familyMembers, senderPocket);
    return {
      kind:
        classification.target === 'workout'
          ? 'upload_workout'
          : classification.target === 'memory'
          ? 'upload_memory'
          : 'upload_document',
      chatId,
      dateIso,
      timeStr,
      fileId,
      fileName,
      mimeType,
      classification
    };
  }

  if (!rawText) return null;
  const lower = rawText.toLowerCase();
  const senderId = msg?.from?.id ? String(msg.from.id) : '';
  const senderName = [msg?.from?.first_name, msg?.from?.last_name].filter(Boolean).join(' ').trim();

  // 1b. Self-registration & identity check ("saya suami", "saya istri", "siapa saya")
  if (
    /^\/?suami$/i.test(lower) ||
    /^\/?(?:saya|aku|ini|daftar|set|klaim|akui)\s+(?:adalah\s+)?(?:pak\s+)?(?:suami|ayah|papa)\b/i.test(lower)
  ) {
    return { kind: 'claim_identity', role: 'husband', senderId, senderName, chatId };
  }

  if (
    /^\/?istri$/i.test(lower) ||
    /^\/?(?:saya|aku|ini|daftar|set|klaim|akui)\s+(?:adalah\s+)?(?:bu\s+)?(?:istri|bunda|mama|ibu)\b/i.test(lower)
  ) {
    return { kind: 'claim_identity', role: 'wife', senderId, senderName, chatId };
  }

  if (/^\/?(?:siapa\s+saya|cek\s+(?:akun|identitas|profil)|profil|id\s+saya)\b/i.test(lower)) {
    return { kind: 'query_identity', senderId, senderName, senderPocket, chatId };
  }

  // 2. Interactive queries that the Bot answers back in Telegram
  if (/^\/?(?:batal|batalkan|undo|hapus\s+terakhir|hapus\s+catatan\s+terakhir|ga\s*jadi|gak\s*jadi|salah\s+catat)\b/i.test(lower)) {
    return { kind: 'undo_last', chatId, senderPocket };
  }

  const editMatch = rawText.match(/^\/?(?:ubah|edit|koreksi|ganti|revisi)\s*:?\s*(.*)$/i);
  if (editMatch) {
    const body = (editMatch[1] || '').trim();
    const amt = body ? extractIndonesianAmount(body) : null;
    const calMatch = body.match(/(\d{2,4})\s*(?:kkal|kcal|kal|kalori)\b/i);
    let slot = '';
    if (/\b(sarapan|makan\s+pagi)\b/i.test(body)) slot = 'Sarapan';
    else if (/\bmakan\s+siang\b/i.test(body)) slot = 'Makan Siang';
    else if (/\bmakan\s+malam\b/i.test(body)) slot = 'Makan Malam';
    else if (/\b(ngemil|camilan|snack)\b/i.test(body)) slot = 'Camilan';

    const hasExplicitMember = /\b(pak\s+suami|bu\s+istri|suami|istri|anak|ayah|bunda|mama|papa|ibu|bersama)\b/i.test(body);
    const memberId = hasExplicitMember ? detectMemberId(body, familyMembers, '') : '';
    const cleanedText = (amt ? amt.strippedText : body)
      .replace(/^(?:jadi|menjadi|ke|menu|nominal|harga|catatan|makan|pengeluaran)\s+/i, '')
      .replace(/\b\d{2,4}\s*(?:kkal|kcal|kal|kalori)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      kind: 'edit_last',
      chatId,
      senderPocket,
      edit: {
        rawBody: body,
        amount: amt?.amount || 0,
        calories: calMatch ? Number(calMatch[1]) : 0,
        slot,
        memberId,
        newText: cleanedText
      }
    };
  }

  // Body metrics update ("bb istri 55 tb 158", "berat badan saya sekarang 70 kg tinggi 172 cm", "istri 55kg 158cm")
  const weightMatch =
    lower.match(/\b(?:bb|berat(?:\s+badan)?)\b[^0-9\n]{0,25}?(\d{2,3}(?:[.,]\d)?)\s*(?:kg)?\b/i) ||
    lower.match(/\b(\d{2,3}(?:[.,]\d)?)\s*kg\b/i);
  const heightMatch =
    lower.match(/\b(?:tb|tinggi(?:\s+badan)?)\b[^0-9\n]{0,25}?(\d{2,3}(?:[.,]\d)?)\s*(?:cm)?\b/i) ||
    lower.match(/\b(\d{2,3}(?:[.,]\d)?)\s*cm\b/i);
  const looksLikeShoppingWeight = /\b(beli|bayar|beras|gula|telur|ayam|daging|buah|sayur|paket|ongkir|laundry|londri)\b/i.test(lower);
  if ((weightMatch || heightMatch) && !looksLikeShoppingWeight) {
    const weightKg = weightMatch ? Number(weightMatch[1].replace(',', '.')) : 0;
    const heightCm = heightMatch ? Number(heightMatch[1].replace(',', '.')) : 0;
    const validWeight = weightKg >= 5 && weightKg <= 250 ? weightKg : 0;
    const validHeight = heightCm >= 50 && heightCm <= 230 ? heightCm : 0;
    if (validWeight > 0 || validHeight > 0) {
      const targetMemberId = detectMemberId(rawText, familyMembers, senderPocket);
      return {
        kind: 'update_body_metrics',
        chatId,
        metrics: {
          memberId: targetMemberId && targetMemberId !== 'all' ? targetMemberId : (familyMembers[0]?.id || 'member-saya'),
          weightKg: validWeight || null,
          heightCm: validHeight || null
        }
      };
    }
  }

  if (/^\/?(?:rekap\s+harian|ringkasan\s+hari\s+ini|laporan\s+harian|rekap\s+lengkap)\b/i.test(lower)) {
    return { kind: 'query_daily_summary', chatId };
  }

  if (/^\/?(?:cek\s+makan|rekap\s+makan|kalori(\s+hari\s+ini)?)\b/i.test(lower)) {
    return { kind: 'query_meals', chatId };
  }

  if (/^\/?(?:saran\s+makan|rekomendasi\s+makan|menu\s+hari\s+ini|masak\s+apa)\b/i.test(lower)) {
    return { kind: 'query_meal_suggest', chatId };
  }

  if (/^\/?(?:rekap\s+kesehatan|cek\s+kesehatan|cek\s+sakit|riwayat\s+sakit)\b/i.test(lower)) {
    return { kind: 'query_health', chatId };
  }

  if (/^\/?(?:cek\s+(?:servis|service|perawatan|pajak|ac|oli|kendaraan)|jadwal\s+(?:servis|service|perawatan)|rekap\s+perawatan)\b/i.test(lower)) {
    return { kind: 'query_maintenance', chatId };
  }

  if (/^\/?(?:cek\s+olahraga|rekap\s+olahraga|riwayat\s+olahraga|laporan\s+olahraga|olahraga\s+bulan\s+ini)\b/i.test(lower)) {
    return { kind: 'query_workouts', chatId };
  }

  if (/^\/?(?:start|help|bantuan|menu|panduan|fitur|cara\s+pakai|halo|hai|hi)\b/i.test(lower)) {
    return { kind: 'query_help', chatId };
  }

  if (/^\/?(rekap|laporan)\b/i.test(lower) || (/^(cek\s+)?pengeluaran(\s+hari\s+ini|\s+bulan\s+ini)?$/i.test(lower))) {
    return {
      kind: 'query_rekap',
      scope: /hari\s*ini|harian/i.test(lower) ? 'daily' : 'monthly',
      chatId
    };
  }

  if (/^\/?(cek\s+)?tagihan\b/i.test(lower)) {
    return { kind: 'query_bills', chatId };
  }

  const searchMatch = rawText.match(/^\/?(?:cari|cek\s+dokumen|temukan)\s+(.+)$/i);
  if (searchMatch) {
    return { kind: 'query_search', keyword: searchMatch[1].trim(), chatId };
  }

  // 2a. Health & GERD Log ("sakit: anak demam obat parasetamol", "bu istri kumat gerd")
  const hasMoneyAmt = Boolean(extractIndonesianAmount(rawText));
  const isHealthIntent =
    /^\/?(?:sakit|keluhan|kesehatan|kontrol|periksa|kumat)\b/i.test(lower) ||
    (!hasMoneyAmt && /\b(demam|gerd|asam lambung|maag|mual|batuk|pilek|flu|pusing|diare|alergi|imunisasi|vaksin|kontrol dokter)\b/i.test(lower));

  if (isHealthIntent && !/\b(beli|bayar|transfer)\b/i.test(lower)) {
    const medMatch = rawText.match(/\bobat\s+([^,.]+)/i);
    const kind = /\b(gerd|asam lambung|maag|mual)\b/i.test(lower)
      ? 'gerd'
      : /\b(kontrol|dokter|imunisasi|vaksin|lab|periksa)\b/i.test(lower)
      ? 'kontrol'
      : 'sakit';
    const cleanTitle = rawText.replace(/^\/?(?:sakit|keluhan|kesehatan)\s*:?\s*/i, '').trim();
    return {
      kind: 'add_health',
      chatId,
      health: {
        date: dateIso,
        memberId: detectMemberId(rawText, familyMembers, senderPocket),
        kind,
        title: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1),
        severity: /\b(parah|tinggi|dokter|igd|rs|39|40)\b/i.test(lower) ? 'perlu_dokter' : 'ringan',
        status: 'pemulihan',
        medicine: medMatch ? medMatch[1].trim() : ''
      }
    };
  }

  // 2a-2. Daily Meal & Calorie Log (also logs expense automatically if prices are mentioned, e.g. "makan ayam penyet 14 rb dan siomay 5rb")
  const hasMealCue = /\b(sarapan|makan\s+pagi|makan\s+siang|makan\s+malam|ngemil|camilan|snack|makan|minum|ngopi|ngeteh)\b/i.test(lower);
  const isTransferOrBill = /\b(transfer|kirim|setor|gaji|tagihan|listrik|wifi|bensin)\b/i.test(lower);
  if (hasMealCue && !isTransferOrBill && !/^\/?catat\b/i.test(lower)) {
    let slot = guessMealSlotByHour(getLocalHour(msgDateObj));
    if (/\b(sarapan|makan\s+pagi|pagi)\b/i.test(lower)) slot = 'Sarapan';
    else if (/\b(makan\s+siang|siang)\b/i.test(lower)) slot = 'Makan Siang';
    else if (/\b(makan\s+malam|malam)\b/i.test(lower)) slot = 'Makan Malam';
    else if (/\b(ngemil|camilan|snack|sore|minum|ngopi|ngeteh)\b/i.test(lower)) slot = 'Camilan';

    const moneyResult = extractIndonesianAmount(rawText);
    const baseTextForMenu = moneyResult ? moneyResult.strippedText : rawText;

    const menuClean = baseTextForMenu
      .replace(/\b(pak\s+suami|bu\s+istri|suami|istri|anak|saya|aku|hari\s+ini|sudah|barusan|tadi|lagi|beli|jajan|habis|pagi|siang|sore|malam|kemudian|lalu|terus|trus|dan)\b/gi, '')
      .replace(/\b(sarapan|makan\s+pagi|makan\s+siang|makan\s+malam|ngemil|camilan|snack|makan|minum)\b/gi, '')
      .replace(/\b\d{2,4}\s*(?:kkal|kcal|kal|kalori)\b/gi, '')
      .replace(/\s+/g, ' ')
      .replace(/^[,.\-\s]+|[,.\-\s]+$/g, '')
      .trim() || rawText;

    const est = estimateIndonesianCalories(menuClean);
    const triggers = detectGerdTriggers(menuClean);
    const timeStr = getLocalTimeHm(msgDateObj);

    return {
      kind: 'add_meal',
      chatId,
      expenseAmount: moneyResult?.amount || 0,
      expenseParts: moneyResult?.amounts || [],
      meal: {
        date: dateIso,
        time: timeStr,
        slot,
        memberId: detectMemberId(rawText, familyMembers, senderPocket),
        menu: menuClean.charAt(0).toUpperCase() + menuClean.slice(1),
        calories: est.calories,
        isEstimated: est.isEstimated,
        gerdTriggers: triggers
      }
    };
  }

  // 2a-3. Vehicle & Home Maintenance Log / Schedule ("tanggal 10 Desember 2026 saya servis motor ganti oli", "bayar pajak mobil tiap bulan 2/3", "servis AC 3 bulan sekali", "servis mobil tiap 5k km")
  const isMaintenanceIntent =
    /\b(servis|service|ganti\s+oli|cuci\s+ac|pajak\s+(?:mobil|motor|stnk)|stnk\s+(?:mobil|motor)|tune\s*up|spooring|balancing|ganti\s+(?:ban|aki|kampas|busi|filter)|perawatan\s+(?:mobil|motor|rumah|ac))\b/i.test(
      lower
    );
  if (isMaintenanceIntent && !/^\/?catat\b/i.test(lower)) {
    const parsedDate = parseIndonesianDateText(rawText) || dateIso;
    const intervalKm = parseKmIntervalFromText(rawText);
    const intervalMonths = parseIntervalMonthsFromText(rawText);
    const annualMonth = parseAnnualMonthFromText(rawText);
    const odometer = parseOdometerFromText(rawText);

    const textForMoney = rawText
      .replace(/\b20\d{2}\b/g, ' ')
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:k|rb|ribu)?\s*km\b/gi, ' ')
      .replace(/(?:tiap|setiap|per)\s+\d+\s*bulan\b/gi, ' ')
      .replace(/\b\d+\s*bulan\s*sekali\b/gi, ' ')
      .replace(/(?:tiap|setiap)\s+bulan\s+\d{1,2}(?:\s*\/\s*\d{1,2})?/gi, ' ')
      .replace(/(?:tanggal|tgl\.?)\s*\d{1,2}\b/gi, ' ');
    const costMatch = extractIndonesianAmount(textForMoney);
    const cost = costMatch && costMatch.amount >= 5000 ? costMatch.amount : 0;

    let assetType = 'lainnya';
    if (/\bmotor\b/i.test(lower)) assetType = 'motor';
    else if (/\bmobil\b/i.test(lower)) assetType = 'mobil';
    else if (/\b(ac|rumah|toren|pompa)\b/i.test(lower)) assetType = 'rumah';

    const isPajak = /\b(pajak|stnk)\b/i.test(lower);
    const isAc = /\bac\b/i.test(lower);
    let title = 'Perawatan Kendaraan / Rumah';
    if (isPajak && assetType === 'mobil') title = 'Pajak STNK Mobil';
    else if (isPajak && assetType === 'motor') title = 'Pajak STNK Motor';
    else if (isAc) title = 'Servis & Cuci AC Rumah';
    else if (assetType === 'motor') title = 'Servis Motor Berkala';
    else if (assetType === 'mobil') title = 'Servis Mobil Berkala';

    let scheduleType = 'interval_months';
    if (annualMonth > 0 || isPajak) scheduleType = 'annual_month';
    else if (intervalKm > 0) scheduleType = 'interval_km';

    return {
      kind: 'log_maintenance',
      chatId,
      maintenance: {
        title,
        assetType,
        scheduleType,
        intervalMonths: intervalMonths || (isAc ? 3 : assetType === 'motor' ? 2 : assetType === 'mobil' ? 6 : 3),
        intervalKm: intervalKm || (assetType === 'mobil' && !isPajak ? 5000 : assetType === 'motor' && !isPajak ? 2000 : 0),
        annualMonth: annualMonth || (isPajak ? 2 : 0),
        annualDay: 20,
        date: parsedDate,
        odometer,
        cost,
        notes: rawText,
        memberId: senderPocket
      }
    };
  }

  // 2a-4. Workout / Exercise Activity Log ("olahraga lari 30 menit 5km", "gym 1 jam 350 kkal", "bu istri yoga 30 menit")
  const hasExplicitWorkoutPrefix = /^\/?(?:olahraga|workout|latihan|exercise)\b/i.test(lower);
  const hasWorkoutKeyword =
    /\b(olahraga|workout|lari|jogging|joging|running|treadmill|jalan\s*pagi|jalan\s*sore|jalan\s*kaki|jalan\s*sehat|sepeda|gowes|cycling|gym|fitness|fitnes|angkat\s*beban|kalistenik|push\s*up|plank|renang|berenang|badminton|bulutangkis|futsal|basket|tenis|padel|yoga|pilates|senam|zumba|hiit|kardio|cardio|skipping)\b/i.test(
      lower
    );
  const looksLikeFinanceOrMaintenance =
    /\b(beli|bayar|transfer|sewa|servis|service|ganti\s+oli|pajak|stnk)\b/i.test(lower);

  if (
    (hasExplicitWorkoutPrefix || (hasWorkoutKeyword && !looksLikeFinanceOrMaintenance)) &&
    !/^\/?catat\b/i.test(lower)
  ) {
    const parsedWorkout = parseWorkoutText(rawText, dateIso);
    const timeStr = getLocalTimeHm(msgDateObj);
    return {
      kind: 'add_workout',
      chatId,
      workout: {
        ...parsedWorkout,
        time: timeStr,
        memberId: detectMemberId(rawText, familyMembers, senderPocket)
      }
    };
  }

  // 2b. Transfer antar kantong ("transfer ke istri 1jt", "setor ke kas bersama 2jt")
  const transferMatch = rawText.match(/^\/?(?:transfer|kirim|setor)\s+ke\s+(.+)$/i);
  if (transferMatch) {
    const amt = extractIndonesianAmount(transferMatch[1]);
    if (amt) {
      const toId = detectMemberId(amt.strippedText, familyMembers, 'all');
      const fromId = senderPocket !== toId ? senderPocket : 'all';
      return {
        kind: 'transfer_pocket',
        chatId,
        transfer: {
          fromId,
          toId,
          amount: amt.amount,
          date: dateIso,
          note: rawText
        }
      };
    }
  }

  // 3. Trip planner
  if (/^\/?(?:rencana\s+jalan|jalan-jalan|jalan|liburan|trip)\s*:?\s+(.+)$/i.test(rawText)) {
    const body = rawText.replace(/^\/?(?:rencana\s+jalan|jalan-jalan|jalan|liburan|trip)\s*:?\s+/i, '').trim();
    const dateMatch = body.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const amt = extractIndonesianAmount(body);
    const title = (amt ? amt.strippedText : body).replace(/\b\d{4}-\d{2}-\d{2}\b/g, '').trim() || 'Rencana Liburan';
    return {
      kind: 'add_trip',
      chatId,
      trip: {
        title,
        startDate: dateMatch?.[1] || '',
        budget: amt?.amount || 0,
        notes: `Dicatat via Telegram: ${rawText}`
      }
    };
  }

  // 4. Goals
  if (/^\/?(?:goal|target|nabung)\s*:?\s+(.+)$/i.test(rawText)) {
    const body = rawText.replace(/^\/?(?:goal|target|nabung)\s*:?\s+/i, '').trim();
    const amt = extractIndonesianAmount(body);
    const title = (amt ? amt.strippedText : body) || 'Target Rumah';
    return {
      kind: 'add_goal',
      chatId,
      goal: {
        title,
        target: amt?.amount || 100,
        unit: amt?.amount ? 'idr' : 'percent',
        memberId: detectMemberId(body, familyMembers)
      }
    };
  }

  // 5. Core Memory (text-only)
  if (/^\/?(?:memori|memory|kenangan|momen)\s*:?\s+(.+)$/i.test(rawText)) {
    const body = rawText.replace(/^\/?(?:memori|memory|kenangan|momen)\s*:?\s+/i, '').trim();
    const parts = body.split('|');
    const title = parts[0].trim().slice(0, 80);
    const story = parts[1]?.trim() || body;
    return {
      kind: 'add_memory',
      chatId,
      memory: {
        title,
        date: dateIso,
        story,
        memberId: detectMemberId(body, familyMembers)
      }
    };
  }

  // 6. Notes (/catatan or "catatan ...")
  const explicitNoteMatch = rawText.match(/^\/?(?:catatan|note)\s*:?\s+(.+)$/is);
  if (explicitNoteMatch) {
    const body = explicitNoteMatch[1].trim();
    const parts = body.split('|');
    const title = parts[0].trim().slice(0, 70);
    const noteBody = parts[1]?.trim() || body;
    return {
      kind: 'add_note',
      chatId,
      note: {
        title,
        body: noteBody,
        category: 'Telegram',
        memberId: detectMemberId(body, familyMembers)
      }
    };
  }

  // 7. Finance transaction (explicit /catat OR relaxed Indonesian natural phrase with amount)
  const isExplicitCatat = /^\/catat\b/i.test(rawText);
  const cleanedForFin = rawText.replace(/^\/catat\s*/i, '').trim();
  const amtInfo = extractIndonesianAmount(cleanedForFin);

  const hasFinanceVerb = /\b(beli|bayar|jajan|makan|minum|bensin|bbm|parkir|tol|belanja|ongkir|listrik|pln|air|pdam|wifi|pulsa|kuota|spp|obat|dokter|gaji|terima|dapat|masuk|bonus|jual|keluar|pengeluaran|pemasukan|transfer|isi|servis|kas)\b/i.test(
    cleanedForFin
  );

  if (amtInfo && (isExplicitCatat || amtInfo.sign === '+' || amtInfo.sign === '-' || hasFinanceVerb)) {
    let textTitle = amtInfo.strippedText;
    let category = null;
    const tagMatch = textTitle.match(/#([^\n#]+)$/);
    if (tagMatch) {
      category = tagMatch[1].trim();
      textTitle = textTitle.slice(0, tagMatch.index).trim();
    }
    const isIncome =
      amtInfo.sign === '+' ||
      (/\b(gaji|terima|dapat|masuk|bonus|pemasukan|income|jual)\b/i.test(cleanedForFin) &&
        amtInfo.sign !== '-');

    const finalCategory = category || detectExpenseCategory(textTitle || cleanedForFin, isIncome);
    const title = textTitle.replace(/^[+-]\s*/, '').trim() || finalCategory;
    return {
      kind: 'add_finance',
      chatId,
      finance: {
        type: isIncome ? 'income' : 'expense',
        amount: amtInfo.amount,
        title: title.charAt(0).toUpperCase() + title.slice(1),
        category: finalCategory,
        memberId: detectMemberId(cleanedForFin, familyMembers, senderPocket),
        date: dateIso
      }
    };
  }

  return {
    kind: 'unrecognized',
    chatId,
    rawText,
    isPrivateChat: msg.chat?.type === 'private'
  };
}

const SINGLE_MESSAGE_PREFIX_RE =
  /^\/?(?:catatan|note|memori|memory|kenangan|momen|rencana\s+jalan|jalan-jalan|liburan|trip|goal|target|nabung|ubah|edit|koreksi|ganti|revisi|batal|batalkan|undo|rekap|cek|cari|panduan|bantuan|start|help|saya\s+(?:suami|istri)|siapa\s+saya|transfer|kirim|setor)\b/i;

const ACTIVITY_VERB_LOOKAHEAD =
  '(?:pagi|siang|sore|malam|sarapan|makan|minum|ngopi|ngeteh|ngemil|camilan|olahraga|workout|lari|jogging|joging|jalan|sepeda|gowes|gym|fitness|renang|badminton|futsal|yoga|senam|padel|beli|bayar|servis|service|sakit|kumat)';

function splitCompoundTelegramClauses(rawText) {
  const text = String(rawText || '').trim();
  if (!text || SINGLE_MESSAGE_PREFIX_RE.test(text)) return [text];

  const separatorRe = new RegExp(
    `(?:\\r?\\n+|\\s*;\\s*|(?:\\s*,\\s*|\\s+)(?:kemudian|lalu|terus|trus|setelah\\s+itu|habis\\s+itu|lanjut|selanjutnya)\\s+|\\s*,\\s*(?:dan\\s+)?(?=${ACTIVITY_VERB_LOOKAHEAD}\\b)|\\s+dan\\s+(?=${ACTIVITY_VERB_LOOKAHEAD}\\b))`,
    'i'
  );

  const parts = text
    .split(separatorRe)
    .map((p) => p.replace(/^[,.\-\s]+|[,.\-\s]+$/g, '').trim())
    .filter((p) => p.length >= 3);

  return parts.length >= 2 ? parts : [text];
}

export function parseTelegramMessageIntents(msg, stateContext) {
  if (!msg) return [];
  const hasAttachment = Boolean(msg.document || (Array.isArray(msg.photo) && msg.photo.length > 0));
  const rawText = (msg.text || msg.caption || '').trim();

  if (hasAttachment || !rawText) {
    const single = parseTelegramMessageIntent(msg, stateContext);
    return single ? [single] : [];
  }

  const clauses = splitCompoundTelegramClauses(rawText);
  if (clauses.length <= 1) {
    const single = parseTelegramMessageIntent(msg, stateContext);
    return single ? [single] : [];
  }

  const familyMembers = stateContext?.familyMembers || [];
  const senderPocket = detectSenderPocket(msg, stateContext?.settings || {}, familyMembers);
  const topLevelMember = detectMemberId(rawText, familyMembers, senderPocket);
  const parsedIntents = [];

  for (const clause of clauses) {
    const subMsg = { ...msg, text: clause, caption: '' };
    const intent = parseTelegramMessageIntent(subMsg, stateContext);
    if (!intent || intent.kind === 'unrecognized') continue;

    // Inherit top-level explicit member (e.g. "bu istri pagi jalan 2km, lalu minum teh") if clause didn't mention another member.
    const hasExplicitMemberInClause = /\b(pak\s+suami|bu\s+istri|suami|istri|anak|ayah|bunda|mama|papa|ibu|bersama)\b/i.test(clause);
    if (!hasExplicitMemberInClause && topLevelMember && topLevelMember !== senderPocket) {
      if (intent.meal) intent.meal.memberId = topLevelMember;
      if (intent.workout) intent.workout.memberId = topLevelMember;
      if (intent.finance) intent.finance.memberId = topLevelMember;
      if (intent.health) intent.health.memberId = topLevelMember;
    }

    parsedIntents.push(intent);
  }

  if (parsedIntents.length >= 2) {
    return parsedIntents;
  }

  const fallbackSingle = parseTelegramMessageIntent(msg, stateContext);
  return fallbackSingle ? [fallbackSingle] : [];
}

export async function fetchTelegramUpdatesRaw(botToken, lastUpdateId = 0) {
  const token = String(botToken || '').trim();
  if (!token) {
    throw new Error('Telegram Bot Token belum diisi.');
  }
  const offsetParam = lastUpdateId ? `?offset=${Number(lastUpdateId) + 1}` : '';
  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates${offsetParam}`);
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.description || 'Gagal mengambil pesan dari bot Telegram.');
  }
  return data.result || [];
}

export function buildTelegramHelpReply() {
  return [
    'Selamat datang di Asisten Bot RUMAHKU!',
    'Semua catatan di bawah ini otomatis masuk ke aplikasi RUMAHKU, Google Drive, dan dirapikan ke Google Sheets.',
    '',
    '1. DAFTAR IDENTITAS (Cukup sekali per HP)',
    '- "saya suami" (daftarkan HP Pak Suami)',
    '- "saya istri" (daftarkan HP Bu Istri)',
    '- "siapa saya" (cek akun yang terdaftar)',
    '',
    '2. KEUANGAN RUMAH & 3 KANTONG',
    '- "beli bensin 50rb" (masuk Kantong pengirim)',
    '- "beli bensin 50rb dan parkir 5rb" (otomatis dijumlah Rp 55.000)',
    '- "bayar listrik 350rb kas bersama"',
    '- "gaji masuk 8jt"',
    '- "transfer ke bu istri 1.5jt"',
    '- "rekap bulan ini" atau "tagihan"',
    '',
    '3. MAKAN, KALORI & PENGINGAT GERD',
    '- "sarapan bubur ayam"',
    '- "makan ayam penyet 14rb dan siomay 5rb" (catat makan + kalori + pengeluaran sekaligus)',
    '- "bu istri makan siang sup ayam"',
    '- "anak makan nasi tim"',
    '- "cek makan" (cek kalori & pengingat GERD hari ini)',
    '- "saran makan" (rekomendasi menu ramah GERD)',
    '',
    '4. KESEHATAN BULANAN KELUARGA',
    '- "bu istri kumat gerd minum antasida"',
    '- "anak demam 38C obat paracetamol"',
    '- "rekap kesehatan" (cek riwayat sakit bulan ini)',
    '',
    '5. PERAWATAN KENDARAAN & RUMAH',
    '- "tanggal 10 Desember 2026 saya servis motor ganti oli"',
    '- "bayar pajak mobil tiap bulan 2/3"',
    '- "servis AC 3 bulan sekali"',
    '- "servis mobil tiap 5k km jalan"',
    '- "cek servis" (cek jadwal berikutnya & rekomendasi)',
    '',
    '6. AKTIVITAS OLAHRAGA & FOTO',
    '- "lari pagi 30 menit 5km" atau "gym 1 jam 350 kkal"',
    '- "bu istri yoga 30 menit" atau "gowes 12 km"',
    '- Kirim foto olahraga + caption "olahraga lari 5km 30 menit" (otomatis masuk Aktivitas Olahraga, Google Drive & Google Sheets)',
    '- "rekap olahraga" atau "cek olahraga" (cek total sesi, durasi & kalori bulan ini)',
    '',
    '7. DOKUMEN, CORE MEMORY & PENCARIAN',
    '- Kirim foto/PDF + caption "Kartu Keluarga" atau "STNK Mobil" (otomatis masuk Ruangan & Google Drive)',
    '- Kirim foto + caption "kenangan: liburan pantai" (masuk Core Memory)',
    '- "cari paspor" atau "cari STNK"',
    '',
    '8. JALAN-JALAN, GOALS, PROFIL TUBUH & KOREKSI',
    '- "rencana jalan ke Bandung 2026-12-20 3jt"',
    '- "goal dana darurat 20jt"',
    '- "catatan: ukuran sepatu anak 28"',
    '- "rekap harian" (ringkasan makan, kalori, olahraga & keuangan hari ini)',
    '- "bb istri 55 tb 158" (hitung IMT & target kalori harian optimal)',
    '- "batal" (hapus catatan terakhir jika salah kirim)',
    '- "ubah jadi nasi goreng 450 kkal" / "ubah 35rb" (koreksi catatan terakhir)',
    '',
    'Ketik "panduan" atau "/start" kapan saja untuk melihat daftar ini lagi.'
  ].join('\n');
}

export function analyzeFinances(finances, bills, goals, monthStr) {
  const todayIso = getLocalDateIso();
  const targetMonth = monthStr || todayIso.slice(0, 7);
  const now = new Date();
  const [yr, mo] = targetMonth.split('-').map(Number);
  const daysInMonth = yr && mo ? new Date(yr, mo, 0).getDate() : 30;
  const isCurrentMonth = targetMonth === todayIso.slice(0, 7);
  const elapsedDays = isCurrentMonth ? Math.max(1, now.getDate()) : daysInMonth;
  const remainingDays = isCurrentMonth ? Math.max(0, daysInMonth - now.getDate()) : 0;

  const monthItems = finances.filter((f) => (f.date || '').startsWith(targetMonth));
  const todayItems = finances.filter((f) => f.date === todayIso);

  const monthIncome = monthItems
    .filter((f) => f.type === 'income')
    .reduce((s, x) => s + Number(x.amount || 0), 0);
  const monthExpense = monthItems
    .filter((f) => f.type === 'expense')
    .reduce((s, x) => s + Number(x.amount || 0), 0);
  const monthBalance = monthIncome - monthExpense;
  const todayExpense = todayItems
    .filter((f) => f.type === 'expense')
    .reduce((s, x) => s + Number(x.amount || 0), 0);
  const dailyAvg = Math.round(monthExpense / elapsedDays);

  let prevMonthDeltaPct = null;
  if (yr && mo) {
    const prevDate = new Date(yr, mo - 2, 1);
    const prevStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const prevExpense = finances
      .filter((f) => (f.date || '').startsWith(prevStr) && f.type === 'expense')
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    if (prevExpense > 0) {
      prevMonthDeltaPct = Math.round(((monthExpense - prevExpense) / prevExpense) * 100);
    }
  }

  const byCat = {};
  for (const item of monthItems.filter((f) => f.type === 'expense')) {
    const c = item.category || 'Lainnya';
    byCat[c] = (byCat[c] || 0) + Number(item.amount || 0);
  }
  const topCategories = Object.entries(byCat)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, amount]) => ({
      name,
      amount,
      pct: monthExpense > 0 ? Math.round((amount / monthExpense) * 100) : 0
    }));

  const unpaidBills = (bills || []).filter((b) => {
    if (b.frequency === 'yearly') return b.lastPaidYear !== targetMonth.slice(0, 4);
    return b.lastPaidMonth !== targetMonth;
  });
  const unpaidBillsTotal = unpaidBills.reduce((s, b) => s + Number(b.amount || 0), 0);

  const recommendations = [];
  if (monthItems.length === 0) {
    recommendations.push('Belum ada transaksi pada bulan ini. Mulai catat pemasukan dan pengeluaran agar analisis dapat dihitung.');
  } else {
    if (monthIncome > 0) {
      const spendRatio = Math.round((monthExpense / monthIncome) * 100);
      const saveRate = Math.max(0, 100 - spendRatio);
      if (spendRatio >= 90) {
        recommendations.push(
          `Pengeluaran sudah mencapai ${spendRatio}% dari pemasukan bulan ini. Tahan belanja non-pokok agar kas rumah tidak defisit.`
        );
      } else if (spendRatio >= 70) {
        recommendations.push(
          `Rasio pengeluaran ${spendRatio}% dari pemasukan (sisa potensi tabungan ${saveRate}%). Jaga batas pengeluaran harian sekitar ${formatCurrencyIdr(
            remainingDays > 0 ? Math.max(0, Math.floor((monthBalance - unpaidBillsTotal) / remainingDays)) : dailyAvg
          )}.`
        );
      } else {
        recommendations.push(
          `Arus kas sehat: baru terpakai ${spendRatio}% dari pemasukan. Sisa surplus ${formatCurrencyIdr(
            monthBalance
          )} bisa diarahkan ke Goals Keluarga.`
        );
      }
    }
    if (topCategories[0]) {
      recommendations.push(
        `Pos terbesar bulan ini ada di "${topCategories[0].name}" sebesar ${formatCurrencyIdr(
          topCategories[0].amount
        )} (${topCategories[0].pct}% dari total pengeluaran).`
      );
    }
    if (prevMonthDeltaPct !== null) {
      if (prevMonthDeltaPct > 15) {
        recommendations.push(`Pengeluaran bulan ini naik ${prevMonthDeltaPct}% dibanding bulan lalu. Periksa transaksi terbesar untuk mencari pos yang bisa ditekan.`);
      } else if (prevMonthDeltaPct < -10) {
        recommendations.push(`Pengeluaran bulan ini lebih hemat ${Math.abs(prevMonthDeltaPct)}% dibanding bulan lalu.`);
      }
    }
    if (unpaidBills.length > 0) {
      recommendations.push(
        `Masih ada ${unpaidBills.length} tagihan rutin belum ditandai lunas bulan ini (perkiraan ${formatCurrencyIdr(
          unpaidBillsTotal
        )}). Sisihkan dana ini sebelum mengalokasikan pos lain.`
      );
    }
    if (todayExpense > dailyAvg * 1.5 && dailyAvg > 0) {
      recommendations.push(
        `Pengeluaran hari ini (${formatCurrencyIdr(todayExpense)}) lebih tinggi dari rata-rata harian bulan ini (${formatCurrencyIdr(dailyAvg)}).`
      );
    }
  }

  return {
    targetMonth,
    todayIso,
    todayExpense,
    monthIncome,
    monthExpense,
    monthBalance,
    dailyAvg,
    remainingDays,
    prevMonthDeltaPct,
    topCategories,
    unpaidBills,
    unpaidBillsTotal,
    recommendations,
    txCount: monthItems.length,
    goalsCount: (goals || []).length
  };
}

export function computePocketBalances(finances = [], familyMembers = [], monthStr = '') {
  const pockets = [
    { id: 'all', label: 'Kas Bersama', role: 'Rumah Tangga' },
    ...familyMembers.map((m) => ({
      id: m.id,
      label: `Kantong ${m.name}`,
      role: m.role || 'Keluarga'
    }))
  ];

  return pockets.map((p) => {
    const allItems = finances.filter((f) => (f.memberId || 'all') === p.id);
    const totalIncome = allItems
      .filter((f) => f.type === 'income')
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    const totalExpense = allItems
      .filter((f) => f.type === 'expense')
      .reduce((s, x) => s + Number(x.amount || 0), 0);

    const monthItems = monthStr
      ? allItems.filter((f) => (f.date || '').startsWith(monthStr))
      : allItems;
    const monthIncome = monthItems
      .filter((f) => f.type === 'income')
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    const monthExpense = monthItems
      .filter((f) => f.type === 'expense')
      .reduce((s, x) => s + Number(x.amount || 0), 0);

    return {
      ...p,
      balance: totalIncome - totalExpense,
      monthIncome,
      monthExpense,
      count: monthItems.length
    };
  });
}

export function buildFinanceSummaryText(analysis, goals = [], pocketBalances = []) {
  const lines = [
    `Rekap Keuangan RUMAHKU (${analysis.targetMonth})`,
    `Hari ini (${formatDateId(analysis.todayIso)}): ${formatCurrencyIdr(analysis.todayExpense)}`,
    `Pemasukan bulan ini: ${formatCurrencyIdr(analysis.monthIncome)}`,
    `Pengeluaran bulan ini: ${formatCurrencyIdr(analysis.monthExpense)}`,
    `Selisih kas: ${formatCurrencyIdr(analysis.monthBalance)}`,
    `Rata-rata harian: ${formatCurrencyIdr(analysis.dailyAvg)}`
  ];

  if (pocketBalances.length > 0) {
    lines.push('Saldo per Kantong:');
    for (const p of pocketBalances) {
      lines.push(`- ${p.label}: ${formatCurrencyIdr(p.balance)} (bulan ini -${formatCurrencyIdr(p.monthExpense)})`);
    }
  }

  if (analysis.topCategories.length > 0) {
    lines.push('Kategori terbesar:');
    for (const c of analysis.topCategories) {
      lines.push(`- ${c.name}: ${formatCurrencyIdr(c.amount)} (${c.pct}%)`);
    }
  }

  if (analysis.unpaidBills.length > 0) {
    lines.push(
      `Tagihan rutin belum lunas: ${analysis.unpaidBills.length} item (${formatCurrencyIdr(
        analysis.unpaidBillsTotal
      )})`
    );
  }

  if (goals.length > 0) {
    const activeGoal = goals[0];
    lines.push(`Goal utama: ${activeGoal.title} (${activeGoal.current}/${activeGoal.target})`);
  }

  if (analysis.recommendations.length > 0) {
    lines.push('Saran:');
    for (const r of analysis.recommendations) {
      lines.push(`- ${r}`);
    }
  }

  return lines.join('\n');
}

export async function requestGeminiFinanceAdvice(apiKey, analysis, goals) {
  const key = String(apiKey || '').trim();
  if (!key) {
    throw new Error('Masukkan Gemini API Key di menu Pengaturan untuk menggunakan analisis Gemini AI.');
  }

  const contextText = buildFinanceSummaryText(analysis, goals);
  const prompt = [
    'Anda adalah penasihat keuangan keluarga Indonesia yang praktis dan jujur.',
    'Berdasarkan data keuangan nyata di bawah ini, berikan 4 poin saran konkret dalam bahasa Indonesia (tanpa karakter em dash):',
    '1. Evaluasi arus kas saat ini.',
    '2. Cara mengoptimalkan pos pengeluaran terbesar.',
    '3. Strategi aman untuk tagihan rutin dan target tabungan keluarga.',
    '4. Satu langkah praktis minggu ini untuk Saya, Istri, dan Anak.',
    '',
    contextText
  ].join('\n');

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    }
  );

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message || 'Gagal meminta saran dari Gemini API.');
  }
  const reply = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!reply) {
    throw new Error('Gemini API tidak mengembalikan teks saran.');
  }
  return reply.trim();
}
