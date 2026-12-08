const DRIVE_SCOPE =
  'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/spreadsheets';
const CATALOG_FILENAME = 'rumahku-catalog.json';

let gisLoaderPromise = null;

export function parseDriveLink(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) {
    return { valid: false, reason: 'Tautan kosong.' };
  }

  let url;
  try {
    url = new URL(input);
  } catch {
    return { valid: false, reason: 'Format URL tidak valid.' };
  }

  if (!['drive.google.com', 'docs.google.com'].includes(url.hostname)) {
    return { valid: false, reason: 'Gunakan URL dari drive.google.com atau docs.google.com.' };
  }

  const folderMatch = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) {
    const fileId = folderMatch[1];
    return {
      valid: true,
      kind: 'folder',
      fileId,
      openUrl: `https://drive.google.com/drive/folders/${fileId}`,
      previewUrl: null
    };
  }

  const fileMatch = url.pathname.match(/\/d\/([a-zA-Z0-9_-]+)/);
  const queryId = url.searchParams.get('id');
  const fileId = fileMatch?.[1] || queryId;

  if (!fileId) {
    return { valid: false, reason: 'ID file Google Drive tidak ditemukan di URL.' };
  }

  const isDocs = url.hostname === 'docs.google.com';
  const previewUrl = isDocs
    ? `${url.origin}${url.pathname.replace(/\/(edit|view).*$/, '')}/preview`
    : `https://drive.google.com/file/d/${fileId}/preview`;

  return {
    valid: true,
    kind: 'file',
    fileId,
    openUrl: input,
    previewUrl
  };
}

// Load Google Identity Services lazily on user interaction to avoid blocking initial render.
function loadGoogleIdentityScript() {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoaderPromise) return gisLoaderPromise;

  gisLoaderPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoaderPromise = null;
      reject(new Error('Gagal memuat Google Identity Services. Periksa koneksi internet Anda.'));
    };
    document.head.appendChild(script);
  });

  return gisLoaderPromise;
}

export async function connectGoogleDrive(clientId, options = {}) {
  const trimmedId = String(clientId || '').trim();
  if (!trimmedId) {
    throw new Error('Masukkan Google OAuth Client ID terlebih dahulu.');
  }

  await loadGoogleIdentityScript();

  const silent = Boolean(options.silent);
  const hint = String(options.hint || '').trim();

  const tokenData = await new Promise((resolve, reject) => {
    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: trimmedId,
      scope: DRIVE_SCOPE,
      hint: hint || undefined,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || response.error));
          return;
        }
        resolve(response);
      },
      error_callback: (err) => {
        reject(new Error(err?.message || 'Otorisasi Google Drive dibatalkan.'));
      }
    });
    tokenClient.requestAccessToken({ prompt: silent ? '' : 'consent' });
  });

  const aboutRes = await fetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)',
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    }
  );

  if (!aboutRes.ok) {
    throw new Error('Terhubung ke Google, tetapi gagal membaca info akun Drive.');
  }

  const about = await aboutRes.json();
  return {
    accessToken: tokenData.access_token,
    expiresAt: Date.now() + Number(tokenData.expires_in || 3500) * 1000,
    user: about.user || {}
  };
}

export async function ensureVaultFolder(accessToken, folderName = 'RUMAHKU - Dokumen Pribadi') {
  const safeName = folderName.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name='${safeName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (!listRes.ok) {
    throw new Error('Gagal memeriksa folder RUMAHKU di Google Drive.');
  }
  const listData = await listRes.json();
  if (listData.files?.length > 0) {
    return listData.files[0].id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder'
    })
  });

  if (!createRes.ok) {
    throw new Error('Gagal membuat folder RUMAHKU di Google Drive.');
  }
  const created = await createRes.json();
  return created.id;
}

export async function uploadFileToDrive(accessToken, folderId, blob, fileName, mimeType) {
  const metadata = {
    name: fileName,
    parents: folderId ? [folderId] : undefined
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', blob, fileName);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,mimeType,size',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal mengunggah ke Google Drive (${res.status}): ${errText.slice(0, 120)}`);
  }

  return res.json();
}

export async function downloadDriveFileBlob(accessToken, fileId) {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (!res.ok) {
    throw new Error('Gagal mengunduh file dari Google Drive.');
  }
  return res.blob();
}

async function findCatalogFileId(accessToken, folderId) {
  const q = encodeURIComponent(
    `name='${CATALOG_FILENAME}' and '${folderId}' in parents and trashed=false`
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,modifiedTime)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (!res.ok) return null;
  const data = await res.json();
  return data.files?.[0]?.id || null;
}

export async function syncCatalogToDrive(accessToken, folderId, catalogObject) {
  const existingId = await findCatalogFileId(accessToken, folderId);
  const jsonBlob = new Blob([JSON.stringify(catalogObject, null, 2)], {
    type: 'application/json'
  });

  if (existingId) {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name: CATALOG_FILENAME })], { type: 'application/json' }));
    form.append('file', jsonBlob, CATALOG_FILENAME);
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart&fields=id,modifiedTime`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form
      }
    );
    if (!res.ok) throw new Error('Gagal memperbarui katalog RUMAHKU di Google Drive.');
    return res.json();
  }

  return uploadFileToDrive(accessToken, folderId, jsonBlob, CATALOG_FILENAME, 'application/json');
}

export async function restoreCatalogFromDrive(accessToken, folderId) {
  const fileId = await findCatalogFileId(accessToken, folderId);
  if (!fileId) {
    throw new Error('File rumahku-catalog.json belum ditemukan di folder Google Drive Anda.');
  }
  const blob = await downloadDriveFileBlob(accessToken, fileId);
  const text = await blob.text();
  return JSON.parse(text);
}

// Merge two RUMAHKU catalogs by record ID, keeping whichever record has the newer updatedAt timestamp.
export function smartMergeCatalogs(localCatalog, remoteCatalog) {
  const storeKeys = [
    'rooms',
    'documents',
    'familyMembers',
    'finances',
    'trips',
    'goals',
    'notes',
    'memories',
    'bundles',
    'bills',
    'meals',
    'healthLogs',
    'maintenance',
    'workouts'
  ];
  const merged = {
    app: 'RUMAHKU',
    schemaVersion: 6,
    exportedAt: new Date().toISOString(),
    settings: { ...(remoteCatalog?.settings || {}), ...(localCatalog?.settings || {}) },
    files: localCatalog?.files || []
  };

  for (const key of storeKeys) {
    const map = new Map();
    for (const item of remoteCatalog?.[key] || []) {
      if (item?.id) map.set(item.id, item);
    }
    for (const item of localCatalog?.[key] || []) {
      if (!item?.id) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const localTime = item.updatedAt || '';
        const remoteTime = existing.updatedAt || '';
        if (localTime >= remoteTime) {
          map.set(item.id, item);
        }
      }
    }
    merged[key] = Array.from(map.values());
  }

  return merged;
}
