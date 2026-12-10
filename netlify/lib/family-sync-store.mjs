import { getStore } from '@netlify/blobs';
import {
  isGoogleConfigured,
  readCatalogFromGoogleSheets,
  writeCatalogToGoogleSheets
} from './google-cloud.mjs';
import { DEFAULT_FAMILY_MEMBERS, DEFAULT_ROOMS } from './telegram-store.mjs';

const CATALOG_KEY = 'catalog';

export const SYNC_STORE_KEYS = [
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

const SHARED_SETTING_KEYS = [
  'driveClientId',
  'driveFolderName',
  'driveFolderId',
  'financeSheetId',
  'autoSyncDrive',
  'tgAutoDrive',
  'tgAutoSheet',
  'tgHusbandUserId',
  'tgWifeUserId',
  'remMealEnabled',
  'remBreakfastTime',
  'remLunchTime',
  'remDinnerTime',
  'remFinanceEnabled',
  'remFinanceTime',
  'remWorkoutEnabled',
  'remWorkoutTime',
  'remDailySummaryEnabled',
  'remDailySummaryTime',
  'remDigestEnabled',
  'remDigestTime'
];

function getEnv(name) {
  try {
    if (typeof Netlify !== 'undefined' && Netlify?.env?.get) {
      return (Netlify.env.get(name) || '').trim();
    }
  } catch {
    // Fallback below for local Node tests.
  }
  return (process.env?.[name] || '').trim();
}

export function getFamilySyncStore() {
  const ctx = getEnv('CONTEXT') || 'production';
  const safeCtx = ctx.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 24);
  const name = safeCtx === 'production' ? 'rumahku-family-sync' : `rumahku-family-sync-${safeCtx}`;
  return getStore({ name, consistency: 'strong' });
}

function mergeTombstones(remoteTombstones = {}, incomingTombstones = {}) {
  const merged = {};
  const cutoffIso = new Date(Date.now() - 90 * 86400000).toISOString();

  for (const storeName of SYNC_STORE_KEYS) {
    const combined = {
      ...(remoteTombstones?.[storeName] || {}),
      ...(incomingTombstones?.[storeName] || {})
    };
    const nextMap = {};
    const entries = Object.entries(combined)
      .filter(([id, ts]) => id && typeof ts === 'string' && ts >= cutoffIso)
      .sort((a, b) => b[1].localeCompare(a[1]))
      .slice(0, 500);

    for (const [id, ts] of entries) {
      const remoteTs = remoteTombstones?.[storeName]?.[id] || '';
      const incomingTs = incomingTombstones?.[storeName]?.[id] || '';
      nextMap[id] = incomingTs > remoteTs ? incomingTs : remoteTs || ts;
    }

    if (Object.keys(nextMap).length > 0) {
      merged[storeName] = nextMap;
    }
  }

  return merged;
}

function mergeSharedSettings(remoteSettings = {}, incomingSettings = {}) {
  const merged = {};
  for (const key of SHARED_SETTING_KEYS) {
    const incomingVal = incomingSettings?.[key];
    const remoteVal = remoteSettings?.[key];
    if (typeof incomingVal === 'boolean') {
      merged[key] = incomingVal;
    } else if (incomingVal !== undefined && incomingVal !== null && String(incomingVal).trim() !== '') {
      merged[key] = incomingVal;
    } else if (remoteVal !== undefined && remoteVal !== null) {
      merged[key] = remoteVal;
    }
  }

  const combinedSent = {
    ...(remoteSettings?.autoReminderSent || {}),
    ...(incomingSettings?.autoReminderSent || {})
  };
  const sentKeys = Object.keys(combinedSent);
  if (sentKeys.length > 60) {
    for (const oldKey of sentKeys.slice(0, sentKeys.length - 60)) {
      delete combinedSent[oldKey];
    }
  }
  merged.autoReminderSent = combinedSent;

  return merged;
}

export function mergeFamilyCatalogs(remoteCatalog, incomingCatalog, incomingTombstones = {}) {
  const mergedTombstones = mergeTombstones(
    remoteCatalog?.tombstones || {},
    {
      ...(incomingCatalog?.tombstones || {}),
      ...(incomingTombstones || {})
    }
  );

  const nowIso = new Date().toISOString();
  const nextRevision = Number(remoteCatalog?.revision || 0) + 1;

  const merged = {
    app: 'RUMAHKU',
    schemaVersion: 6,
    revision: nextRevision,
    updatedAt: nowIso,
    exportedAt: nowIso,
    tombstones: mergedTombstones,
    settings: mergeSharedSettings(remoteCatalog?.settings || {}, incomingCatalog?.settings || {}),
    files: []
  };

  for (const key of SYNC_STORE_KEYS) {
    const map = new Map();
    for (const item of remoteCatalog?.[key] || []) {
      if (item?.id) map.set(item.id, item);
    }

    for (const item of incomingCatalog?.[key] || []) {
      if (!item?.id) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const incomingTime = String(item.updatedAt || '');
        const remoteTime = String(existing.updatedAt || '');
        if (!remoteTime && !incomingTime) {
          map.set(item.id, item);
        } else if (incomingTime >= remoteTime) {
          map.set(item.id, item);
        }
      }
    }

    const storeTombstones = mergedTombstones[key] || {};
    const liveItems = [];
    for (const [id, item] of map.entries()) {
      const deletedAt = storeTombstones[id];
      if (deletedAt && deletedAt >= String(item.updatedAt || '')) {
        continue;
      }
      liveItems.push(item);
    }

    merged[key] = liveItems;
  }

  return merged;
}

function createEmptyCatalog() {
  const nowIso = new Date().toISOString();
  const base = {
    app: 'RUMAHKU',
    schemaVersion: 6,
    revision: 0,
    updatedAt: nowIso,
    exportedAt: nowIso,
    tombstones: {},
    settings: {},
    files: []
  };
  for (const key of SYNC_STORE_KEYS) {
    base[key] = [];
  }
  base.familyMembers = DEFAULT_FAMILY_MEMBERS.map((m) => ({ ...m }));
  base.rooms = DEFAULT_ROOMS.map((r) => ({ ...r }));
  return base;
}

export async function getCloudCatalog(store, { preferRemoteSheets = true } = {}) {
  let blobSaved = null;
  try {
    const saved = await store.get(CATALOG_KEY, { type: 'json' });
    if (saved && saved.app === 'RUMAHKU') blobSaved = saved;
  } catch {
    // Ignore blob error if running outside Netlify Blobs
  }

  if (preferRemoteSheets && isGoogleConfigured()) {
    try {
      const sheetCatalog = await readCatalogFromGoogleSheets();
      if (sheetCatalog && sheetCatalog.app === 'RUMAHKU') {
        const sheetRev = Number(sheetCatalog.revision || 0);
        const blobRev = Number(blobSaved?.revision || 0);
        if (!blobSaved || sheetRev >= blobRev) {
          if (sheetRev > blobRev) {
            store.setJSON(CATALOG_KEY, sheetCatalog).catch(() => {});
          }
          return sheetCatalog;
        }
      }
    } catch (err) {
      console.warn('Google Sheets read fallback to Blobs:', err?.message || err);
    }
  }

  return blobSaved;
}

export async function saveCloudCatalog(store, catalog) {
  try {
    await store.setJSON(CATALOG_KEY, catalog);
  } catch (err) {
    console.warn('Blob save warning:', err?.message || err);
  }

  if (isGoogleConfigured()) {
    try {
      await writeCatalogToGoogleSheets(catalog);
    } catch (err) {
      console.error('Google Sheets sync write error:', err?.message || err);
    }
  }
  return catalog;
}

/**
 * Mutate the shared cloud catalog directly (used by Telegram webhook)
 * so every device gets updates automatically via /api/family-sync & Google Sheets.
 */
export async function mutateCloudCatalog(mutatorFn) {
  const store = getFamilySyncStore();
  const existing = (await getCloudCatalog(store)) || createEmptyCatalog();
  const working = {
    ...existing,
    tombstones: { ...(existing.tombstones || {}) },
    settings: { ...(existing.settings || {}) }
  };
  for (const key of SYNC_STORE_KEYS) {
    working[key] = Array.isArray(existing[key]) ? [...existing[key]] : [];
  }
  if (working.familyMembers.length === 0) {
    working.familyMembers = DEFAULT_FAMILY_MEMBERS.map((m) => ({ ...m }));
  }
  if (working.rooms.length === 0) {
    working.rooms = DEFAULT_ROOMS.map((r) => ({ ...r }));
  }

  const result = await mutatorFn(working);
  if (!result || result.changed === false) {
    return { catalog: existing, changed: false, meta: result?.meta };
  }

  const nowIso = new Date().toISOString();
  const nextCatalog = {
    ...working,
    app: 'RUMAHKU',
    schemaVersion: 6,
    revision: Number(existing.revision || 0) + 1,
    updatedAt: nowIso,
    exportedAt: nowIso
  };
  await saveCloudCatalog(store, nextCatalog);
  return { catalog: nextCatalog, changed: true, meta: result.meta };
}
