const COOKIE_NAME = 'rumahku_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const textEncoder = new TextEncoder();

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseConfiguredUsers() {
  const users = new Map();

  const listRaw = (Netlify.env.get('RUMAHKU_USERS') || '').trim();
  if (listRaw) {
    for (const entry of listRaw.split(/[\n,;]+/)) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      const sep = trimmed.indexOf(':');
      if (sep <= 0) continue;
      const username = trimmed.slice(0, sep).trim().toLowerCase();
      const password = trimmed.slice(sep + 1).trim();
      if (username && password) {
        users.set(username, password);
      }
    }
  }

  for (let i = 1; i <= 5; i += 1) {
    const u = (Netlify.env.get(`RUMAHKU_USER_${i}`) || '').trim().toLowerCase();
    const p = (Netlify.env.get(`RUMAHKU_PASS_${i}`) || '').trim();
    if (u && p) {
      users.set(u, p);
    }
  }

  return users;
}

async function getSigningKey(users) {
  const explicitSecret = (Netlify.env.get('RUMAHKU_AUTH_SECRET') || '').trim();
  const fallbackSeed = Array.from(users.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([u, p]) => `${u}:${p}`)
    .join('|');
  const secretMaterial = explicitSecret || `rumahku-edge-auth:${fallbackSeed}`;
  const hash = await crypto.subtle.digest('SHA-256', textEncoder.encode(secretMaterial));
  return crypto.subtle.importKey('raw', hash, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function timingSafeStringEqual(a, b) {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', textEncoder.encode(String(a))),
    crypto.subtle.digest('SHA-256', textEncoder.encode(String(b)))
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i += 1) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

async function createSessionToken(username, key) {
  const payload = {
    u: username,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const payloadPart = toBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const sigBuf = await crypto.subtle.sign('HMAC', key, textEncoder.encode(payloadPart));
  const sigPart = toBase64Url(new Uint8Array(sigBuf));
  return `${payloadPart}.${sigPart}`;
}

async function verifySessionToken(token, key, users) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadPart, sigPart] = parts;

  try {
    const sigBytes = fromBase64Url(sigPart);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, textEncoder.encode(payloadPart));
    if (!valid) return null;

    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadPart)));
    if (!payload?.u || !payload?.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!users.has(String(payload.u).toLowerCase())) return null;
    return String(payload.u).toLowerCase();
  } catch {
    return null;
  }
}

function sanitizeNextPath(rawNext) {
  const value = String(rawNext || '/').trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/__auth')) {
    return '/';
  }
  return value;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderLoginPage({ errorMessage = '', nextPath = '/', unconfigured = false } = {}) {
  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>Masuk — RUMAHKU</title>
  <link rel="icon" href="/icons/rumahku-icon.svg" type="image/svg+xml">
  <style>
    :root {
      --bg: #f6f2ec;
      --card: #ffffff;
      --ink: #241e19;
      --muted: #6c6258;
      --accent: #b54a2b;
      --accent-hover: #993c21;
      --border: #e5dcd1;
      --danger-bg: #fdeceb;
      --danger-ink: #9c2b23;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 20px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top, #fbf8f4 0%, var(--bg) 100%);
      color: var(--ink);
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 28px 24px;
      box-shadow: 0 18px 40px rgba(36, 30, 25, 0.08);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 18px;
    }
    .brand img {
      width: 42px;
      height: 42px;
      border-radius: 12px;
    }
    h1 {
      margin: 0;
      font-size: 1.35rem;
      letter-spacing: -0.02em;
    }
    .sub {
      margin: 4px 0 0;
      font-size: 0.9rem;
      color: var(--muted);
    }
    .alert {
      background: var(--danger-bg);
      color: var(--danger-ink);
      border-radius: 12px;
      padding: 12px 14px;
      font-size: 0.88rem;
      line-height: 1.45;
      margin-bottom: 16px;
    }
    form {
      display: grid;
      gap: 14px;
    }
    label {
      display: grid;
      gap: 6px;
      font-size: 0.88rem;
      font-weight: 600;
    }
    input[type="text"],
    input[type="password"] {
      width: 100%;
      min-height: 46px;
      padding: 10px 14px;
      border: 1px solid var(--border);
      border-radius: 12px;
      font-size: 1rem;
      color: var(--ink);
      background: #fffdfb;
      outline: none;
    }
    input:focus {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px rgba(181, 74, 43, 0.14);
    }
    button {
      min-height: 48px;
      border: 0;
      border-radius: 12px;
      background: var(--accent);
      color: #fff;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
      margin-top: 4px;
    }
    button:hover {
      background: var(--accent-hover);
    }
    .foot {
      margin: 18px 0 0;
      font-size: 0.8rem;
      color: var(--muted);
      text-align: center;
      line-height: 1.45;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      background: #f2ece4;
      padding: 2px 5px;
      border-radius: 6px;
      font-size: 0.82em;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <img src="/icons/rumahku-icon.svg" alt="RUMAHKU">
      <div>
        <h1>RUMAHKU</h1>
        <p class="sub">Akses privat khusus keluarga</p>
      </div>
    </div>
    ${
      unconfigured
        ? `<div class="alert" role="alert">
            Gerbang login belum dikonfigurasi. Tambahkan Environment Variable <code>RUMAHKU_USERS</code> (format: <code>suami:sandi1,istri:sandi2</code>) di Netlify Dashboard lalu lakukan redeploy.
          </div>`
        : `${errorMessage ? `<div class="alert" role="alert">${escapeHtml(errorMessage)}</div>` : ''}
          <form method="POST" action="/__auth/login" autocomplete="on">
            <input type="hidden" name="next" value="${escapeHtml(nextPath)}">
            <label>
              Username
              <input type="text" name="username" autocomplete="username" required autofocus placeholder="Contoh: suami atau istri">
            </label>
            <label>
              Kata Sandi
              <input type="password" name="password" autocomplete="current-password" required placeholder="Masukkan kata sandi keluarga">
            </label>
            <button type="submit">Masuk ke RUMAHKU</button>
          </form>
          <p class="foot">Sesi masuk berlaku selama 30 hari di perangkat ini.</p>`
    }
  </main>
</body>
</html>`;

  return new Response(html, {
    status: errorMessage || unconfigured ? 401 : 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });
}

export default async (request, context) => {
  const url = new URL(request.url);
  const users = parseConfiguredUsers();

  if (url.pathname === '/__auth/logout') {
    context.cookies.delete({ name: COOKIE_NAME, path: '/' });
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/',
        'Cache-Control': 'no-store'
      }
    });
  }

  if (users.size === 0) {
    return renderLoginPage({ unconfigured: true });
  }

  const key = await getSigningKey(users);

  if (url.pathname === '/__auth/login') {
    if (request.method !== 'POST') {
      return Response.redirect(new URL('/', request.url), 303);
    }

    const form = await request.formData();
    const username = String(form.get('username') || '').trim().toLowerCase();
    const password = String(form.get('password') || '').trim();
    const nextPath = sanitizeNextPath(form.get('next'));

    const expectedPassword = users.get(username);
    const isMatch = expectedPassword ? await timingSafeStringEqual(password, expectedPassword) : false;

    if (!isMatch) {
      return renderLoginPage({
        errorMessage: 'Username atau kata sandi salah. Silakan coba lagi.',
        nextPath
      });
    }

    const token = await createSessionToken(username, key);
    context.cookies.set({
      name: COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: url.protocol === 'https:',
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_TTL_SECONDS
    });

    return new Response(null, {
      status: 303,
      headers: {
        Location: nextPath,
        'Cache-Control': 'no-store'
      }
    });
  }

  const sessionToken = context.cookies.get(COOKIE_NAME);
  const authedUser = await verifySessionToken(sessionToken, key, users);
  if (authedUser) {
    return;
  }

  const accept = request.headers.get('accept') || '';
  const isApiOrAsset =
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/js/') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css') ||
    !accept.includes('text/html');

  if (isApiOrAsset && url.pathname !== '/' && url.pathname !== '/index.html') {
    return Response.json(
      { ok: false, error: 'Sesi login diperlukan untuk mengakses RUMAHKU.' },
      {
        status: 401,
        headers: { 'Cache-Control': 'no-store' }
      }
    );
  }

  return renderLoginPage({
    nextPath: sanitizeNextPath(`${url.pathname}${url.search}`)
  });
};

export const config = {
  path: '/*',
  excludedPath: ['/icons/*', '/manifest.webmanifest', '/api/telegram-webhook', '/api/google-oauth']
};
