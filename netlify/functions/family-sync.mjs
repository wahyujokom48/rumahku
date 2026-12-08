import {
  getFamilySyncStore,
  getCloudCatalog,
  saveCloudCatalog,
  mergeFamilyCatalogs
} from '../lib/family-sync-store.mjs';
import { getTelegramStore, saveSnapshot } from '../lib/telegram-store.mjs';

export default async (req) => {
  try {
    const store = getFamilySyncStore();

    if (req.method === 'GET') {
      const url = new URL(req.url);
      const sinceParam = url.searchParams.get('since');
      const sinceRev = sinceParam !== null ? Number(sinceParam) : null;
      const existing = await getCloudCatalog(store);

      if (!existing) {
        return Response.json(
          {
            ok: true,
            initialized: false,
            changed: false,
            revision: 0,
            updatedAt: null,
            catalog: null
          },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const currentRev = Number(existing.revision || 0);
      if (Number.isFinite(sinceRev) && sinceRev > 0 && sinceRev === currentRev) {
        return Response.json(
          {
            ok: true,
            initialized: true,
            changed: false,
            revision: currentRev,
            updatedAt: existing.updatedAt || null
          },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      return Response.json(
        {
          ok: true,
          initialized: true,
          changed: true,
          revision: currentRev,
          updatedAt: existing.updatedAt || null,
          catalog: existing
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (req.method === 'POST') {
      const payload = await req.json().catch(() => null);
      const incomingCatalog = payload?.catalog;
      if (!incomingCatalog || incomingCatalog.app !== 'RUMAHKU') {
        return Response.json(
          { ok: false, error: 'Payload katalog sinkronisasi tidak valid.' },
          { status: 400, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const existing = await getCloudCatalog(store);
      const merged = mergeFamilyCatalogs(existing, incomingCatalog, payload?.tombstones || {});
      await saveCloudCatalog(store, merged);

      // Keep Telegram webhook query snapshot up to date with the latest merged family data.
      try {
        await saveSnapshot(getTelegramStore(), merged);
      } catch {
        // Non-fatal: family sync succeeded even if Telegram snapshot update fails.
      }

      return Response.json(
        {
          ok: true,
          revision: merged.revision,
          updatedAt: merged.updatedAt,
          catalog: merged
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return Response.json(
      { ok: false, error: 'Method not allowed.' },
      { status: 405, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: err?.message || 'Gagal menyinkronkan data keluarga.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
};

export const config = {
  path: '/api/family-sync',
  method: ['GET', 'POST']
};
