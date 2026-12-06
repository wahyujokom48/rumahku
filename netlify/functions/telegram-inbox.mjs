import {
  getTelegramStore,
  getWebhookConfig,
  listInboxUpdates,
  ackInboxUpdates,
  saveSnapshot
} from '../lib/telegram-store.mjs';

export default async (req) => {
  try {
    const store = getTelegramStore();

    if (req.method === 'GET') {
      const [config, entries] = await Promise.all([
        getWebhookConfig(store),
        listInboxUpdates(store)
      ]);

      return Response.json(
        {
          ok: true,
          webhookActive: Boolean(config.enabled && config.botToken && config.secretToken),
          webhookUrl: config.webhookUrl || '',
          pendingCount: entries.length,
          entries
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (req.method === 'POST') {
      const payload = await req.json().catch(() => ({}));
      const action = String(payload?.action || '').trim();

      if (action === 'ack') {
        const updateIds = Array.isArray(payload?.updateIds) ? payload.updateIds : [];
        const deleted = await ackInboxUpdates(store, updateIds);
        return Response.json(
          { ok: true, deleted },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (action === 'sync_snapshot') {
        const saved = await saveSnapshot(store, payload?.snapshot || {});
        return Response.json(
          { ok: true, updatedAt: saved.updatedAt },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      return Response.json(
        { ok: false, error: 'Action tidak dikenal.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return Response.json(
      { ok: false, error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: err?.message || 'Gagal mengakses inbox Telegram.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
};

export const config = {
  path: '/api/telegram-inbox',
  method: ['GET', 'POST']
};
