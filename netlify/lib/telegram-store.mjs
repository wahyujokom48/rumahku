import { getStore } from '@netlify/blobs';

const CONFIG_KEY = 'config';
const SNAPSHOT_KEY = 'snapshot';
const INBOX_PREFIX = 'inbox/';

export const DEFAULT_FAMILY_MEMBERS = [
  { id: 'member-saya', name: 'Pak Suami', role: 'Kepala Keluarga' },
  { id: 'member-istri', name: 'Bu Istri', role: 'Pasangan' },
  { id: 'member-anak', name: 'Anak', role: 'Buah Hati' }
];

export const DEFAULT_ROOMS = [
  { id: 'meja-kerja', name: 'Meja Kerja' },
  { id: 'lemari-properti', name: 'Lemari Properti' },
  { id: 'kotak-medis', name: 'Kotak Medis' },
  { id: 'laci-keuangan', name: 'Laci Keuangan' },
  { id: 'rak-arsip', name: 'Rak Arsip' }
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

export function getTelegramStore() {
  const ctx = getEnv('CONTEXT') || 'production';
  const safeCtx = ctx.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 24);
  const name = safeCtx === 'production' ? 'rumahku-telegram' : `rumahku-telegram-${safeCtx}`;
  return getStore({ name, consistency: 'strong' });
}

export async function getWebhookConfig(store) {
  const saved = (await store.get(CONFIG_KEY, { type: 'json' })) || {};
  const envToken = getEnv('TELEGRAM_BOT_TOKEN');
  const envSecret = getEnv('TELEGRAM_WEBHOOK_SECRET');
  const envAllowedRaw = getEnv('TELEGRAM_ALLOWED_CHAT_IDS');
  const envHusbandId = getEnv('TELEGRAM_HUSBAND_USER_ID');
  const envWifeId = getEnv('TELEGRAM_WIFE_USER_ID');

  const envAllowed = envAllowedRaw
    ? envAllowedRaw.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  const savedAllowed = Array.isArray(saved.allowedChatIds)
    ? saved.allowedChatIds.map((s) => String(s).trim()).filter(Boolean)
    : [];

  const mergedAllowed = Array.from(new Set([...savedAllowed, ...envAllowed]));

  return {
    enabled: Boolean(saved.enabled || (envToken && envSecret)),
    botToken: envToken || String(saved.botToken || '').trim(),
    secretToken: envSecret || String(saved.secretToken || '').trim(),
    allowedChatIds: mergedAllowed,
    tgHusbandUserId: envHusbandId || String(saved.tgHusbandUserId || '').trim(),
    tgWifeUserId: envWifeId || String(saved.tgWifeUserId || '').trim(),
    webhookUrl: String(saved.webhookUrl || '').trim(),
    updatedAt: saved.updatedAt || null
  };
}

export async function saveWebhookConfig(store, nextConfig) {
  const payload = {
    enabled: Boolean(nextConfig.enabled),
    botToken: String(nextConfig.botToken || '').trim(),
    secretToken: String(nextConfig.secretToken || '').trim(),
    allowedChatIds: Array.from(
      new Set((nextConfig.allowedChatIds || []).map((s) => String(s).trim()).filter(Boolean))
    ),
    tgHusbandUserId: String(nextConfig.tgHusbandUserId || '').trim(),
    tgWifeUserId: String(nextConfig.tgWifeUserId || '').trim(),
    webhookUrl: String(nextConfig.webhookUrl || '').trim(),
    updatedAt: new Date().toISOString()
  };
  await store.setJSON(CONFIG_KEY, payload);
  return payload;
}

export async function getSnapshot(store) {
  const snap = (await store.get(SNAPSHOT_KEY, { type: 'json' })) || null;
  return {
    familyMembers:
      Array.isArray(snap?.familyMembers) && snap.familyMembers.length > 0
        ? snap.familyMembers
        : DEFAULT_FAMILY_MEMBERS,
    rooms:
      Array.isArray(snap?.rooms) && snap.rooms.length > 0
        ? snap.rooms
        : DEFAULT_ROOMS,
    finances: Array.isArray(snap?.finances) ? snap.finances : [],
    bills: Array.isArray(snap?.bills) ? snap.bills : [],
    goals: Array.isArray(snap?.goals) ? snap.goals : [],
    meals: Array.isArray(snap?.meals) ? snap.meals : [],
    healthLogs: Array.isArray(snap?.healthLogs) ? snap.healthLogs : [],
    maintenance: Array.isArray(snap?.maintenance) ? snap.maintenance : [],
    workouts: Array.isArray(snap?.workouts) ? snap.workouts : [],
    documents: Array.isArray(snap?.documents) ? snap.documents : [],
    notes: Array.isArray(snap?.notes) ? snap.notes : [],
    lastActions: snap?.lastActions && typeof snap.lastActions === 'object' ? snap.lastActions : {},
    pendingEdits: snap?.pendingEdits && typeof snap.pendingEdits === 'object' ? snap.pendingEdits : {},
    messageItemMap: snap?.messageItemMap && typeof snap.messageItemMap === 'object' ? snap.messageItemMap : {},
    updatedAt: snap?.updatedAt || null
  };
}

export async function saveSnapshot(store, snapshot) {
  const compactDocs = Array.isArray(snapshot?.documents)
    ? snapshot.documents.map((d) => ({
        id: d.id,
        title: d.title || '',
        roomId: d.roomId || 'rak-arsip',
        docNumber: d.docNumber || '',
        docType: d.docType || '',
        notes: d.notes || '',
        driveUrl: d.driveUrl || ''
      }))
    : [];

  const payload = {
    familyMembers: Array.isArray(snapshot?.familyMembers) ? snapshot.familyMembers : DEFAULT_FAMILY_MEMBERS,
    rooms: Array.isArray(snapshot?.rooms) ? snapshot.rooms : DEFAULT_ROOMS,
    finances: Array.isArray(snapshot?.finances) ? snapshot.finances.slice(-500) : [],
    bills: Array.isArray(snapshot?.bills) ? snapshot.bills : [],
    goals: Array.isArray(snapshot?.goals) ? snapshot.goals : [],
    meals: Array.isArray(snapshot?.meals) ? snapshot.meals.slice(-200) : [],
    healthLogs: Array.isArray(snapshot?.healthLogs) ? snapshot.healthLogs.slice(-200) : [],
    maintenance: Array.isArray(snapshot?.maintenance) ? snapshot.maintenance : [],
    workouts: Array.isArray(snapshot?.workouts) ? snapshot.workouts.slice(-200) : [],
    documents: compactDocs.slice(-300),
    notes: Array.isArray(snapshot?.notes)
      ? snapshot.notes.slice(-200).map((n) => ({
          id: n.id,
          title: n.title || '',
          body: String(n.body || '').slice(0, 200),
          category: n.category || ''
        }))
      : [],
    lastActions: snapshot?.lastActions && typeof snapshot.lastActions === 'object' ? snapshot.lastActions : {},
    pendingEdits: snapshot?.pendingEdits && typeof snapshot.pendingEdits === 'object' ? snapshot.pendingEdits : {},
    messageItemMap: (() => {
      const raw = snapshot?.messageItemMap && typeof snapshot.messageItemMap === 'object' ? snapshot.messageItemMap : {};
      const entries = Object.entries(raw);
      if (entries.length <= 80) return raw;
      return Object.fromEntries(entries.slice(-80));
    })(),
    updatedAt: new Date().toISOString()
  };

  await store.setJSON(SNAPSHOT_KEY, payload);
  return payload;
}

export function inboxKeyForUpdateId(updateId) {
  const num = Number(updateId);
  if (!Number.isFinite(num) || num < 0) return '';
  return `${INBOX_PREFIX}${String(Math.floor(num)).padStart(15, '0')}`;
}

export async function enqueueInboxUpdate(store, update, replied = true) {
  const key = inboxKeyForUpdateId(update?.update_id);
  if (!key) return { modified: false, key: '' };

  const entry = {
    update_id: Number(update.update_id),
    receivedAt: new Date().toISOString(),
    replied: Boolean(replied),
    update
  };

  const res = await store.setJSON(key, entry, { onlyIfNew: true });
  return { modified: Boolean(res?.modified), key };
}

export async function listInboxUpdates(store) {
  const { blobs } = await store.list({ prefix: INBOX_PREFIX });
  if (!blobs || blobs.length === 0) return [];

  const sortedKeys = blobs.map((b) => b.key).sort();
  const entries = await Promise.all(
    sortedKeys.map(async (key) => {
      const data = await store.get(key, { type: 'json' });
      return data;
    })
  );

  return entries
    .filter((e) => e && e.update)
    .sort((a, b) => Number(a.update_id || 0) - Number(b.update_id || 0));
}

export async function ackInboxUpdates(store, updateIds = []) {
  const keys = updateIds
    .map((id) => inboxKeyForUpdateId(id))
    .filter(Boolean);
  await Promise.all(keys.map((key) => store.delete(key)));
  return keys.length;
}

export function generateSecretToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a || ''))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b || '')))
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i += 1) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}
