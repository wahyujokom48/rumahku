import {
  getTelegramStore,
  getWebhookConfig,
  saveWebhookConfig,
  saveSnapshot,
  listInboxUpdates,
  generateSecretToken
} from '../lib/telegram-store.mjs';

const TOKEN_RE = /^\d+:[A-Za-z0-9_-]{20,}$/;

async function callTelegramApi(botToken, method, body = null) {
  const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}`;
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.description || `Telegram API ${method} gagal (${res.status}).`);
  }
  return data.result;
}

export default async (req) => {
  try {
    const store = getTelegramStore();

    if (req.method === 'GET') {
      const [config, entries] = await Promise.all([
        getWebhookConfig(store),
        listInboxUpdates(store)
      ]);

      let telegramInfo = null;
      if (config.botToken && TOKEN_RE.test(config.botToken)) {
        try {
          const info = await callTelegramApi(config.botToken, 'getWebhookInfo');
          telegramInfo = {
            url: info?.url || '',
            pendingUpdateCount: Number(info?.pending_update_count || 0),
            lastErrorDate: info?.last_error_date || null,
            lastErrorMessage: info?.last_error_message || ''
          };
        } catch {
          telegramInfo = null;
        }
      }

      return Response.json(
        {
          ok: true,
          enabled: Boolean(config.enabled && config.botToken && config.secretToken),
          webhookUrl: config.webhookUrl || telegramInfo?.url || '',
          pendingInboxCount: entries.length,
          updatedAt: config.updatedAt,
          telegramInfo
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (req.method === 'POST') {
      const payload = await req.json().catch(() => ({}));
      const action = String(payload?.action || '').trim();
      const existing = await getWebhookConfig(store);
      const botToken = String(payload?.botToken || existing.botToken || '').trim();

      if (!TOKEN_RE.test(botToken)) {
        return Response.json(
          { ok: false, error: 'Telegram Bot Token belum valid. Isi Bot Token terlebih dahulu.' },
          { status: 400, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (action === 'disable') {
        await callTelegramApi(botToken, 'deleteWebhook', { drop_pending_updates: false });
        await saveWebhookConfig(store, {
          ...existing,
          enabled: false,
          botToken,
          webhookUrl: ''
        });
        return Response.json(
          { ok: true, enabled: false, message: 'Webhook 24/7 dinonaktifkan. Anda bisa memakai mode polling kembali.' },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (action === 'enable') {
        const reqUrl = new URL(req.url);
        if (reqUrl.protocol !== 'https:') {
          return Response.json(
            {
              ok: false,
              error: 'Telegram Webhook mewajibkan alamat HTTPS (deploy Netlify). Jalankan dari URL Netlify Anda.'
            },
            { status: 400, headers: { 'Cache-Control': 'no-store' } }
          );
        }

        const webhookUrl = `${reqUrl.origin}/api/telegram-webhook`;
        const secretToken = existing.secretToken || generateSecretToken();
        const allowedChatIds = Array.isArray(payload?.allowedChatIds)
          ? payload.allowedChatIds
          : String(payload?.telegramChatId || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);

        const nextConfig = await saveWebhookConfig(store, {
          enabled: true,
          botToken,
          secretToken,
          allowedChatIds: Array.from(
            new Set([
              ...allowedChatIds,
              String(payload?.tgHusbandUserId || existing.tgHusbandUserId || '').trim(),
              String(payload?.tgWifeUserId || existing.tgWifeUserId || '').trim()
            ].filter(Boolean))
          ),
          tgHusbandUserId: payload?.tgHusbandUserId ?? existing.tgHusbandUserId,
          tgWifeUserId: payload?.tgWifeUserId ?? existing.tgWifeUserId,
          webhookUrl
        });

        if (payload?.snapshot) {
          await saveSnapshot(store, payload.snapshot);
        }

        await callTelegramApi(botToken, 'setWebhook', {
          url: webhookUrl,
          secret_token: nextConfig.secretToken,
          allowed_updates: ['message', 'channel_post', 'callback_query'],
          drop_pending_updates: false
        });

        return Response.json(
          {
            ok: true,
            enabled: true,
            webhookUrl,
            message: 'Webhook Telegram 24/7 berhasil diaktifkan!'
          },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      return Response.json(
        { ok: false, error: 'Action harus "enable" atau "disable".' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return Response.json(
      { ok: false, error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: err?.message || 'Gagal mengatur webhook Telegram.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
};

export const config = {
  path: '/api/telegram-webhook-setup',
  method: ['GET', 'POST']
};
