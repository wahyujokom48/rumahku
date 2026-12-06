const DB_NAME = 'rumahku_vault_v1';
const DB_VERSION = 6;

export const DEFAULT_ROOMS = [
  {
    id: 'meja-kerja',
    name: 'Meja Kerja',
    subtitle: 'Identitas, paspor, SIM & ijazah',
    icon: 'desk',
    order: 1
  },
  {
    id: 'laci-keuangan',
    name: 'Laci Keuangan',
    subtitle: 'Pajak, polis asuransi & rekening',
    icon: 'safe',
    order: 2
  },
  {
    id: 'lemari-properti',
    name: 'Lemari Properti',
    subtitle: 'Sertifikat rumah, STNK & BPKB',
    icon: 'property',
    order: 3
  },
  {
    id: 'kotak-medis',
    name: 'Kotak Medis',
    subtitle: 'BPJS, hasil lab & riwayat vaksin',
    icon: 'medical',
    order: 4
  },
  {
    id: 'rak-arsip',
    name: 'Rak Arsip Umum',
    subtitle: 'Surat penting, manual & PDF bebas',
    icon: 'shelf',
    order: 5
  }
];

export const DEFAULT_FAMILY = [
  {
    id: 'member-saya',
    name: 'Pak Suami',
    role: 'Suami / Kepala Rumah',
    bloodType: '',
    emergencyNote: '',
    order: 1
  },
  {
    id: 'member-istri',
    name: 'Bu Istri',
    role: 'Istri / Pengelola Rumah',
    bloodType: '',
    emergencyNote: '',
    order: 2
  },
  {
    id: 'member-anak',
    name: 'Anak',
    role: 'Buah Hati',
    bloodType: '',
    emergencyNote: '',
    order: 3
  }
];

let dbPromise = null;

function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('rooms')) {
        db.createObjectStore('rooms', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('documents')) {
        const docStore = db.createObjectStore('documents', { keyPath: 'id' });
        docStore.createIndex('roomId', 'roomId', { unique: false });
        docStore.createIndex('expiryDate', 'expiryDate', { unique: false });
        docStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      // v2 stores for family members, finances, trips, goals, notes, core memories, and bundles
      if (!db.objectStoreNames.contains('familyMembers')) {
        db.createObjectStore('familyMembers', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('finances')) {
        db.createObjectStore('finances', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('trips')) {
        db.createObjectStore('trips', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('goals')) {
        db.createObjectStore('goals', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('notes')) {
        db.createObjectStore('notes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('memories')) {
        db.createObjectStore('memories', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('bundles')) {
        db.createObjectStore('bundles', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('bills')) {
        db.createObjectStore('bills', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meals')) {
        db.createObjectStore('meals', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('healthLogs')) {
        db.createObjectStore('healthLogs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('maintenance')) {
        db.createObjectStore('maintenance', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('workouts')) {
        db.createObjectStore('workouts', { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Gagal membuka database lokal.'));
  });
  return dbPromise;
}

function runTx(storeName, mode, operation) {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let opResult;
        try {
          opResult = operation(store);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = () => resolve(opResult?.result !== undefined ? opResult.result : opResult);
        tx.onerror = () => reject(tx.error || new Error('Transaksi database gagal.'));
        tx.onabort = () => reject(tx.error || new Error('Transaksi database dibatalkan.'));
      })
  );
}

export async function initDb() {
  await openDatabase();
  const [rooms, members] = await Promise.all([getAllRooms(), getAllFamilyMembers()]);
  if (rooms.length === 0) {
    for (const room of DEFAULT_ROOMS) {
      await saveRoom(room);
    }
  }
  if (members.length === 0) {
    for (const member of DEFAULT_FAMILY) {
      await saveRecord('familyMembers', member);
    }
  } else {
    // Upgrade untouched default labels ('Saya'/'Istri') to 'Pak Suami'/'Bu Istri' for pocket clarity.
    for (const m of members) {
      if (m.id === 'member-saya' && m.name === 'Saya' && !m.emergencyNote && !m.bloodType) {
        await saveRecord('familyMembers', { ...m, name: 'Pak Suami', role: 'Suami / Kepala Rumah' });
      } else if (m.id === 'member-istri' && m.name === 'Istri' && !m.emergencyNote && !m.bloodType) {
        await saveRecord('familyMembers', { ...m, name: 'Bu Istri', role: 'Istri / Pengelola Rumah' });
      }
    }
  }
}

export async function getAllRecords(storeName) {
  return runTx(storeName, 'readonly', (store) => store.getAll());
}

export async function saveRecord(storeName, record) {
  await runTx(storeName, 'readwrite', (store) => store.put(record));
  return record;
}

export async function deleteRecord(storeName, id) {
  await runTx(storeName, 'readwrite', (store) => store.delete(id));
}

export async function getAllRooms() {
  const list = await getAllRecords('rooms');
  return list.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}

export async function saveRoom(room) {
  return saveRecord('rooms', room);
}

export async function deleteRoom(roomId) {
  return deleteRecord('rooms', roomId);
}

export async function getAllFamilyMembers() {
  const list = await getAllRecords('familyMembers');
  return list.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
}

export async function getAllDocuments() {
  const list = await getAllRecords('documents');
  return list.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export async function saveDocument(doc) {
  return saveRecord('documents', doc);
}

export async function deleteDocument(docId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['documents', 'files'], 'readwrite');
    tx.objectStore('documents').delete(docId);
    tx.objectStore('files').delete(docId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menghapus dokumen.'));
  });
}

export async function saveFileBlob(docId, fileMeta) {
  await runTx('files', 'readwrite', (store) =>
    store.put({
      id: docId,
      blob: fileMeta.blob,
      fileName: fileMeta.fileName,
      mimeType: fileMeta.mimeType,
      size: fileMeta.size,
      updatedAt: new Date().toISOString()
    })
  );
}

export async function getFileBlob(docId) {
  return runTx('files', 'readonly', (store) => store.get(docId));
}

export async function deleteFileBlob(docId) {
  return deleteRecord('files', docId);
}

export async function getSettings() {
  const rows = await getAllRecords('settings');
  const map = {};
  for (const row of rows) {
    map[row.key] = row.value;
  }
  return map;
}

export async function saveSetting(key, value) {
  await runTx('settings', 'readwrite', (store) => store.put({ key, value }));
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Gagal membaca file lokal.'));
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return res.blob();
}

export async function exportVaultCatalog(includeLocalFiles = false) {
  const [rooms, documents, familyMembers, finances, trips, goals, notes, memories, bundles, bills, meals, healthLogs, maintenance, workouts, settings] =
    await Promise.all([
      getAllRooms(),
      getAllDocuments(),
      getAllFamilyMembers(),
      getAllRecords('finances'),
      getAllRecords('trips'),
      getAllRecords('goals'),
      getAllRecords('notes'),
      getAllRecords('memories'),
      getAllRecords('bundles'),
      getAllRecords('bills'),
      getAllRecords('meals'),
      getAllRecords('healthLogs'),
      getAllRecords('maintenance'),
      getAllRecords('workouts'),
      getSettings()
    ]);

  let files = [];
  if (includeLocalFiles) {
    const rawFiles = await getAllRecords('files');
    files = await Promise.all(
      rawFiles.map(async (entry) => ({
        id: entry.id,
        fileName: entry.fileName,
        mimeType: entry.mimeType,
        size: entry.size,
        dataUrl: await blobToDataUrl(entry.blob)
      }))
    );
  }

  return {
    app: 'RUMAHKU',
    schemaVersion: 6,
    exportedAt: new Date().toISOString(),
    rooms,
    documents,
    familyMembers,
    finances,
    trips,
    goals,
    notes,
    memories,
    bundles,
    bills,
    meals,
    healthLogs,
    maintenance,
    workouts,
    settings: {
      driveFolderName: settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi',
      privacyMaskDefault: Boolean(settings.privacyMaskDefault),
      financeSheetId: settings.financeSheetId || ''
    },
    files
  };
}

export async function importVaultCatalog(payload) {
  if (!payload || payload.app !== 'RUMAHKU' || !Array.isArray(payload.documents)) {
    throw new Error('Format file cadangan RUMAHKU tidak valid.');
  }

  const collections = [
    ['rooms', payload.rooms],
    ['documents', payload.documents],
    ['familyMembers', payload.familyMembers],
    ['finances', payload.finances],
    ['trips', payload.trips],
    ['goals', payload.goals],
    ['notes', payload.notes],
    ['memories', payload.memories],
    ['bundles', payload.bundles],
    ['bills', payload.bills],
    ['meals', payload.meals],
    ['healthLogs', payload.healthLogs],
    ['maintenance', payload.maintenance],
    ['workouts', payload.workouts]
  ];

  for (const [storeName, list] of collections) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item?.id) {
        await saveRecord(storeName, item);
      }
    }
  }

  if (Array.isArray(payload.files)) {
    for (const fileEntry of payload.files) {
      if (fileEntry?.id && fileEntry?.dataUrl) {
        const blob = await dataUrlToBlob(fileEntry.dataUrl);
        await saveFileBlob(fileEntry.id, {
          blob,
          fileName: fileEntry.fileName || 'dokumen',
          mimeType: fileEntry.mimeType || blob.type || 'application/octet-stream',
          size: fileEntry.size || blob.size
        });
      }
    }
  }

  return {
    roomsCount: payload.rooms?.length || 0,
    docsCount: payload.documents.length,
    filesCount: payload.files?.length || 0
  };
}
