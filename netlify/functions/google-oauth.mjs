import crypto from 'node:crypto';
import {
  buildGoogleAuthUrl,
  exchangeCodeForTokens,
  getEnv,
  getGoogleConfig,
  isGoogleConfigured,
  testGoogleConnection
} from '../lib/google-cloud.mjs';

function parseCookie(req, name) {
  const cookieHeader = req.headers.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

function getOrigin(req) {
  const url = new URL(req.url);
  return (getEnv('URL') || url.origin).replace(/\/+$/, '');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default async (req) => {
  const url = new URL(req.url);
  const action = (url.searchParams.get('action') || '').trim().toLowerCase();

  try {
    // 1. OAuth Callback from Google
    if (url.searchParams.has('code') || url.searchParams.has('error')) {
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      const state = url.searchParams.get('state') || '';
      const savedState = parseCookie(req, 'rumahku_google_oauth_state') || '';

      if (error) {
        return new Response(
          `<html><body style="font-family:system-ui,sans-serif;padding:32px;max-width:600px;margin:auto"><h2>Otorisasi Google Dibatalkan</h2><p>${escapeHtml(error)}</p><a href="/">Kembali ke RUMAHKU</a></body></html>`,
          { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }

      if (!code || (savedState && state !== savedState)) {
        return new Response(
          `<html><body style="font-family:system-ui,sans-serif;padding:32px;max-width:600px;margin:auto"><h2>OAuth State Tidak Valid</h2><p>Silakan ulangi otorisasi dari menu Integrasi & PIN di RUMAHKU.</p><a href="/">Kembali ke RUMAHKU</a></body></html>`,
          { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }

      const redirectUri = `${getOrigin(req)}/api/google-oauth`;
      const tokens = await exchangeCodeForTokens(code, redirectUri);
      const refreshToken = tokens.refresh_token || '';

      const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Google OAuth2 Berhasil — RUMAHKU</title>
<style>
  body{font-family:system-ui,-apple-system,sans-serif;background:#f6f2ec;color:#241e19;padding:32px 16px;margin:0}
  .card{max-width:640px;margin:auto;background:#fff;border:1px solid #e5dcd1;border-radius:18px;padding:24px;box-shadow:0 12px 32px rgba(36,30,25,.08)}
  code{display:block;background:#241e19;color:#f7d694;padding:12px;border-radius:10px;word-break:break-all;font-size:13px;margin:14px 0}
  button,a.btn{display:inline-block;background:#b54a2b;color:#fff;border:none;padding:10px 16px;border-radius:10px;font-weight:600;text-decoration:none;cursor:pointer;font-size:14px;margin-right:8px}
  a.btn-dark{background:#241e19}
</style>
</head><body><div class="card">
<h2>✅ Otorisasi Google Cloud 24/7 Berhasil!</h2>
<p>Salin <b>Refresh Token</b> di bawah lalu simpan ke <b>Netlify Dashboard → Environment Variables</b> dengan key <code>GOOGLE_REFRESH_TOKEN</code>, lalu lakukan <b>Redeploy</b>:</p>
<code id="rt">${escapeHtml(refreshToken || '(Google tidak mengirim refresh_token baru — hapus akses app di myaccount.google.com/permissions lalu ulangi)')}</code>
<button onclick="navigator.clipboard.writeText(document.getElementById('rt').textContent);this.textContent='Tersalin!'">Salin Refresh Token</button>
<a class="btn btn-dark" href="/">Kembali ke RUMAHKU</a>
</div></body></html>`;

      return new Response(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': 'rumahku_google_oauth_state=; Path=/; HttpOnly; Max-Age=0'
        }
      });
    }

    // 2. Start OAuth flow
    if (action === 'start') {
      const state = crypto.randomBytes(16).toString('hex');
      const redirectUri = `${getOrigin(req)}/api/google-oauth`;
      const authUrl = buildGoogleAuthUrl(redirectUri, state);
      const isHttps = url.protocol === 'https:';
      return new Response(null, {
        status: 302,
        headers: {
          Location: authUrl,
          'Set-Cookie': `rumahku_google_oauth_state=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${isHttps ? '; Secure' : ''}`
        }
      });
    }

    // 3. Test connection
    if (action === 'test') {
      const result = await testGoogleConnection();
      return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
    }

    // 4. Default: status check
    const cfg = getGoogleConfig();
    return Response.json(
      {
        ok: true,
        googleConfigured: isGoogleConfigured(),
        hasClientId: Boolean(cfg.clientId),
        hasClientSecret: Boolean(cfg.clientSecret),
        hasRefreshToken: Boolean(cfg.refreshToken),
        spreadsheetId: cfg.spreadsheetId || '',
        geminiConfigured: Boolean(getEnv('GEMINI_API_KEY')),
        redirectUri: `${getOrigin(req)}/api/google-oauth`
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: err?.message || 'Gagal memproses Google OAuth2.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
};

export const config = {
  path: '/api/google-oauth',
  method: ['GET']
};
