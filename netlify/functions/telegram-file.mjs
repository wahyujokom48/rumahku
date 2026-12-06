const TOKEN_RE = /^\d+:[A-Za-z0-9_-]{20,}$/;
const FILE_ID_RE = /^[A-Za-z0-9_-]{10,}$/;

const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  json: 'application/json',
  csv: 'text/csv; charset=utf-8',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

function inferContentType(headerType, filePath) {
  if (headerType && headerType !== 'application/octet-stream') {
    return headerType;
  }
  const ext = String(filePath || '').split('.').pop()?.toLowerCase() || '';
  return MIME_BY_EXT[ext] || headerType || 'application/octet-stream';
}

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ ok: false, error: 'Method not allowed.' }, { status: 405 });
  }

  try {
    const payload = await req.json();
    const botToken = String(payload?.botToken || '').trim();
    const fileId = String(payload?.fileId || '').trim();

    if (!TOKEN_RE.test(botToken) || !FILE_ID_RE.test(fileId)) {
      return Response.json(
        { ok: false, error: 'Token atau fileId Telegram tidak valid.' },
        { status: 400 }
      );
    }

    const metaUrl = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getFile?file_id=${encodeURIComponent(fileId)}`;
    const metaRes = await fetch(metaUrl);
    const metaJson = await metaRes.json().catch(() => null);

    if (!metaRes.ok || !metaJson?.ok || !metaJson?.result?.file_path) {
      return Response.json(
        { ok: false, error: 'Gagal mendapatkan lokasi file dari Telegram.' },
        { status: 400 }
      );
    }

    const filePath = String(metaJson.result.file_path).replace(/^\/+/, '');
    if (filePath.includes('..')) {
      return Response.json({ ok: false, error: 'Path file tidak valid.' }, { status: 400 });
    }

    const downloadUrl = `https://api.telegram.org/file/bot${encodeURIComponent(botToken)}/${filePath}`;
    const fileRes = await fetch(downloadUrl);
    if (!fileRes.ok) {
      return Response.json(
        { ok: false, error: `HTTP ${fileRes.status} dari Telegram.` },
        { status: fileRes.status }
      );
    }

    const data = await fileRes.arrayBuffer();
    const contentType = inferContentType(fileRes.headers.get('content-type'), filePath);
    const filename = filePath.split('/').pop() || 'telegram-file';

    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Telegram-Filename': filename,
        'Cache-Control': 'no-store'
      }
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: err?.message || 'Gagal mengunduh file dari Telegram.' },
      { status: 500 }
    );
  }
};

export const config = {
  path: '/api/telegram-file',
  method: ['POST']
};
