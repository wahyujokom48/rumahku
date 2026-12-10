const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/spreadsheets'
].join(' ');

export const SHEETS = {
  SYNC_STATE: 'RUMAHKU_Sync',
  FINANCES: 'Transaksi',
  MEALS: 'Makan',
  HEALTH: 'Kesehatan',
  WORKOUTS: 'Olahraga',
  MAINTENANCE: 'Perawatan',
  DOCUMENTS: 'Dokumen',
  NOTES: 'Catatan'
};

const SHEET_HEADERS = {
  [SHEETS.SYNC_STATE]: ['Key', 'Revision', 'UpdatedAt', 'ChunkIndex', 'Payload'],
  [SHEETS.FINANCES]: ['ID', 'Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Kantong', 'Nominal (IDR)', 'UpdatedAt'],
  [SHEETS.MEALS]: ['ID', 'Tanggal', 'Waktu', 'Anggota', 'Slot', 'Menu', 'Kalori', 'Pemicu GERD', 'UpdatedAt'],
  [SHEETS.HEALTH]: ['ID', 'Tanggal', 'Anggota', 'Judul', 'Status', 'Gejala/Catatan', 'UpdatedAt'],
  [SHEETS.WORKOUTS]: ['ID', 'Tanggal', 'Anggota', 'Aktivitas', 'Tipe', 'Durasi (mnt)', 'Jarak (km)', 'Kalori', 'UpdatedAt'],
  [SHEETS.MAINTENANCE]: ['ID', 'Aset', 'Judul', 'Terakhir', 'Berikutnya', 'Odometer', 'Biaya (IDR)', 'Catatan', 'UpdatedAt'],
  [SHEETS.DOCUMENTS]: ['ID', 'Ruangan', 'Judul', 'Nomor', 'Tipe', 'Link Drive', 'Catatan', 'UpdatedAt'],
  [SHEETS.NOTES]: ['ID', 'Kategori', 'Judul', 'Isi', 'UpdatedAt']
};

const DEFAULT_SPREADSHEET_NAME = 'RUMAHKU_Database';
const DEFAULT_DRIVE_FOLDER_NAME = 'RUMAHKU';
const CHUNK_SIZE = 42000;

let cachedAccessToken = null;
let cachedAutoSpreadsheetId = null;
let initPromise = null;

export function getEnv(name, fallback = '') {
  try {
    if (typeof Netlify !== 'undefined' && Netlify?.env?.get) {
      const val = Netlify.env.get(name);
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  } catch {
    // Fallback to process.env below.
  }
  const val = process.env?.[name];
  if (val !== undefined && val !== null && String(val).trim() !== '') {
    return String(val).trim();
  }
  return fallback;
}

export function getGoogleConfig() {
  return {
    clientId: getEnv('GOOGLE_CLIENT_ID'),
    clientSecret: getEnv('GOOGLE_CLIENT_SECRET'),
    refreshToken: getEnv('GOOGLE_REFRESH_TOKEN'),
    spreadsheetId: getEnv('GOOGLE_SPREADSHEET_ID'),
    driveFolderId: getEnv('GOOGLE_DRIVE_FOLDER_ID')
  };
}

export function isGoogleConfigured() {
  const cfg = getGoogleConfig();
  return Boolean(cfg.clientId && cfg.clientSecret && cfg.refreshToken);
}

export function buildGoogleAuthUrl(redirectUri, state) {
  const clientId = getEnv('GOOGLE_CLIENT_ID');
  if (!clientId) {
    throw new Error('GOOGLE_CLIENT_ID belum diatur di Environment Variables Netlify.');
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    state
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeCodeForTokens(code, redirectUri) {
  const clientId = getEnv('GOOGLE_CLIENT_ID');
  const clientSecret = getEnv('GOOGLE_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET belum diatur.');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth error ${res.status}`);
  }

  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000
  };

  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || '',
    expires_in: data.expires_in || 3600
  };
}

export async function getAccessToken() {
  const cfg = getGoogleConfig();
  if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
    throw new Error(
      'Google OAuth2 belum lengkap. Pastikan GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, dan GOOGLE_REFRESH_TOKEN sudah diisi.'
    );
  }
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAt) {
    return cachedAccessToken.token;
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: cfg.refreshToken,
      grant_type: 'refresh_token'
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal memperbarui Google Access Token (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000
  };
  return data.access_token;
}

async function findOrCreateDriveFolder(token, name, parentId = '') {
  const safeName = String(name || 'Umum').replace(/'/g, "\\'");
  let q = `mimeType='application/vnd.google-apps.folder' and name='${safeName}' and trashed=false`;
  if (parentId) q += ` and '${parentId}' in parents`;

  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (searchRes.ok) {
    const data = await searchRes.json();
    if (data.files?.[0]?.id) return data.files[0].id;
  }

  const metadata = {
    name: String(name || 'Umum'),
    mimeType: 'application/vnd.google-apps.folder'
  };
  if (parentId) metadata.parents = [parentId];

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(metadata)
  });
  if (!createRes.ok) {
    throw new Error(`Gagal membuat folder Drive "${name}" (${createRes.status})`);
  }
  const created = await createRes.json();
  return created.id;
}

export async function resolveSpreadsheetId() {
  const configured = getGoogleConfig().spreadsheetId;
  if (configured) return configured;
  if (cachedAutoSpreadsheetId) return cachedAutoSpreadsheetId;

  const token = await getAccessToken();
  const q = `mimeType='application/vnd.google-apps.spreadsheet' and name='${DEFAULT_SPREADSHEET_NAME}' and trashed=false`;
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&orderBy=createdTime&pageSize=1`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (searchRes.ok) {
    const searchData = await searchRes.json();
    if (searchData.files?.[0]?.id) {
      cachedAutoSpreadsheetId = searchData.files[0].id;
      return cachedAutoSpreadsheetId;
    }
  }

  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      properties: { title: DEFAULT_SPREADSHEET_NAME },
      sheets: Object.keys(SHEET_HEADERS).map((title) => ({ properties: { title } }))
    })
  });
  if (!createRes.ok) {
    throw new Error(`Gagal membuat Google Spreadsheet (${createRes.status}): ${await createRes.text()}`);
  }
  const created = await createRes.json();
  cachedAutoSpreadsheetId = created.spreadsheetId;

  try {
    const cfg = getGoogleConfig();
    const rootId = cfg.driveFolderId || (await findOrCreateDriveFolder(token, DEFAULT_DRIVE_FOLDER_NAME));
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${cachedAutoSpreadsheetId}?addParents=${encodeURIComponent(rootId)}&fields=id`,
      { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } }
    );
  } catch {
    // Non-fatal
  }

  return cachedAutoSpreadsheetId;
}

export async function ensureSheetsInitialized() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const token = await getAccessToken();
    const spreadsheetId = await resolveSpreadsheetId();

    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title)`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!metaRes.ok) {
      throw new Error(`Gagal membaca Spreadsheet (${metaRes.status})`);
    }
    const meta = await metaRes.json();
    const existingTitles = new Set((meta.sheets || []).map((s) => s.properties?.title).filter(Boolean));
    const missing = Object.keys(SHEET_HEADERS).filter((t) => !existingTitles.has(t));

    if (missing.length > 0) {
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          requests: missing.map((title) => ({ addSheet: { properties: { title } } }))
        })
      });
    }

    const headerRanges = Object.keys(SHEET_HEADERS).map((t) => `'${t}'!A1:J1`);
    const q = headerRanges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
    const checkRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${q}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );

    const updates = [];
    if (checkRes.ok) {
      const checkData = await checkRes.json();
      Object.keys(SHEET_HEADERS).forEach((title, idx) => {
        const existing = checkData.valueRanges?.[idx]?.values;
        if (!existing || existing.length === 0 || !existing[0]?.length) {
          updates.push({
            range: `'${title}'!A1`,
            values: [SHEET_HEADERS[title]]
          });
        }
      });
    }

    if (updates.length > 0) {
      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ valueInputOption: 'RAW', data: updates })
      });
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export async function readCatalogFromGoogleSheets() {
  if (!isGoogleConfigured()) return null;
  await ensureSheetsInitialized();
  const token = await getAccessToken();
  const spreadsheetId = await resolveSpreadsheetId();

  const range = encodeURIComponent(`'${SHEETS.SYNC_STATE}'!A2:E100`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) return null;
  const data = await res.json();
  const rows = (data.values || []).filter((r) => r[0] === 'catalog');
  if (rows.length === 0) return null;

  rows.sort((a, b) => Number(a[3] || 0) - Number(b[3] || 0));
  const jsonStr = rows.map((r) => r[4] || '').join('');
  if (!jsonStr) return null;

  try {
    const parsed = JSON.parse(jsonStr);
    return parsed?.app === 'RUMAHKU' ? parsed : null;
  } catch {
    return null;
  }
}

export async function writeCatalogToGoogleSheets(catalog) {
  if (!isGoogleConfigured() || !catalog) return false;
  await ensureSheetsInitialized();
  const token = await getAccessToken();
  const spreadsheetId = await resolveSpreadsheetId();

  const jsonStr = JSON.stringify(catalog);
  const chunks = [];
  for (let i = 0; i < jsonStr.length; i += CHUNK_SIZE) {
    chunks.push(jsonStr.slice(i, i + CHUNK_SIZE));
  }
  const syncRows = [
    SHEET_HEADERS[SHEETS.SYNC_STATE],
    ...chunks.map((chunk, idx) => [
      'catalog',
      String(catalog.revision || 1),
      String(catalog.updatedAt || new Date().toISOString()),
      String(idx),
      chunk
    ])
  ];

  // Also build human-readable tabs for easy viewing in Google Sheets
  const memberMap = new Map((catalog.familyMembers || []).map((m) => [m.id, m.name]));
  const roomMap = new Map((catalog.rooms || []).map((r) => [r.id, r.name]));

  const financeRows = [
    SHEET_HEADERS[SHEETS.FINANCES],
    ...(catalog.finances || [])
      .slice()
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .map((f) => [
        f.id || '',
        f.date || '',
        f.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
        f.category || 'Lainnya',
        f.title || '',
        !f.memberId || f.memberId === 'all' ? 'Kas Bersama' : `Kantong ${memberMap.get(f.memberId) || f.memberId}`,
        Number(f.amount || 0),
        f.updatedAt || ''
      ])
  ];

  const mealRows = [
    SHEET_HEADERS[SHEETS.MEALS],
    ...(catalog.meals || [])
      .slice()
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .map((m) => [
        m.id || '',
        m.date || '',
        m.time || '',
        memberMap.get(m.memberId) || 'Keluarga',
        m.slot || '',
        m.menu || '',
        Number(m.calories || 0),
        Array.isArray(m.gerdTriggers) ? m.gerdTriggers.join(', ') : '',
        m.updatedAt || ''
      ])
  ];

  const healthRows = [
    SHEET_HEADERS[SHEETS.HEALTH],
    ...(catalog.healthLogs || []).map((h) => [
      h.id || '',
      h.date || '',
      memberMap.get(h.memberId) || 'Keluarga',
      h.title || '',
      h.status || '',
      h.notes || h.symptoms || '',
      h.updatedAt || ''
    ])
  ];

  const workoutRows = [
    SHEET_HEADERS[SHEETS.WORKOUTS],
    ...(catalog.workouts || []).map((w) => [
      w.id || '',
      w.date || '',
      memberMap.get(w.memberId) || 'Keluarga',
      w.title || '',
      w.workoutType || '',
      Number(w.durationMinutes || 0),
      Number(w.distanceKm || 0),
      Number(w.calories || 0),
      w.updatedAt || ''
    ])
  ];

  const maintenanceRows = [
    SHEET_HEADERS[SHEETS.MAINTENANCE],
    ...(catalog.maintenance || []).map((m) => [
      m.id || '',
      m.assetType || '',
      m.title || '',
      m.lastDoneDate || '',
      m.nextDueDate || '',
      Number(m.currentOdometer || m.lastOdometer || 0),
      Number(m.lastCost || 0),
      m.notes || '',
      m.updatedAt || ''
    ])
  ];

  const docRows = [
    SHEET_HEADERS[SHEETS.DOCUMENTS],
    ...(catalog.documents || []).map((d) => [
      d.id || '',
      roomMap.get(d.roomId) || d.roomId || '',
      d.title || '',
      d.docNumber || '',
      d.docType || '',
      d.driveWebViewLink || d.driveUrl || '',
      d.notes || '',
      d.updatedAt || ''
    ])
  ];

  const noteRows = [
    SHEET_HEADERS[SHEETS.NOTES],
    ...(catalog.notes || []).map((n) => [
      n.id || '',
      n.category || '',
      n.title || '',
      n.body || '',
      n.updatedAt || ''
    ])
  ];

  const clearRanges = Object.values(SHEETS).map((s) => `'${s}'!A:J`);
  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ ranges: clearRanges })
  });

  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: `'${SHEETS.SYNC_STATE}'!A1`, values: syncRows },
          { range: `'${SHEETS.FINANCES}'!A1`, values: financeRows },
          { range: `'${SHEETS.MEALS}'!A1`, values: mealRows },
          { range: `'${SHEETS.HEALTH}'!A1`, values: healthRows },
          { range: `'${SHEETS.WORKOUTS}'!A1`, values: workoutRows },
          { range: `'${SHEETS.MAINTENANCE}'!A1`, values: maintenanceRows },
          { range: `'${SHEETS.DOCUMENTS}'!A1`, values: docRows },
          { range: `'${SHEETS.NOTES}'!A1`, values: noteRows }
        ]
      })
    }
  );

  return updateRes.ok;
}

export async function uploadFileToGoogleDrive({
  subfolder = 'Dokumen',
  dateStr,
  filename,
  buffer,
  mimeType = 'application/octet-stream'
}) {
  if (!isGoogleConfigured()) return null;
  const token = await getAccessToken();
  const cfg = getGoogleConfig();

  const rootId = cfg.driveFolderId || (await findOrCreateDriveFolder(token, DEFAULT_DRIVE_FOLDER_NAME));
  const subId = await findOrCreateDriveFolder(token, subfolder, rootId);
  const dateFolderId = dateStr ? await findOrCreateDriveFolder(token, dateStr, subId) : subId;

  const boundary = `rumahku_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const metadata = JSON.stringify({
    name: filename,
    parents: [dateFolderId]
  });

  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`
  );
  const epilogue = encoder.encode(`\r\n--${boundary}--`);

  const fileBytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const body = new Uint8Array(preamble.length + fileBytes.length + epilogue.length);
  body.set(preamble, 0);
  body.set(fileBytes, preamble.length);
  body.set(epilogue, preamble.length + fileBytes.length);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,webContentLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body
    }
  );

  if (!uploadRes.ok) {
    throw new Error(`Upload Google Drive gagal (${uploadRes.status})`);
  }

  const uploaded = await uploadRes.json();
  return {
    fileId: uploaded.id,
    name: uploaded.name || filename,
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`
  };
}

export async function testGoogleConnection() {
  if (!isGoogleConfigured()) {
    return {
      ok: false,
      configured: false,
      message: 'Environment Variables Google OAuth2 (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN) belum lengkap.'
    };
  }

  await ensureSheetsInitialized();
  const spreadsheetId = await resolveSpreadsheetId();
  return {
    ok: true,
    configured: true,
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    message: 'Google Sheets & Google Drive 24/7 terhubung dan siap sinkron antar perangkat!'
  };
}
