export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveDefaultTimeZone() {
  if (typeof window !== 'undefined') return null;
  try {
    if (typeof Netlify !== 'undefined' && Netlify?.env?.get) {
      return (Netlify.env.get('RUMAHKU_TIMEZONE') || '').trim() || 'Asia/Jakarta';
    }
  } catch {
    // Fallback below.
  }
  return (typeof process !== 'undefined' && process?.env?.RUMAHKU_TIMEZONE) || 'Asia/Jakarta';
}

export function getLocalDateIso(dateInput = new Date(), timeZone = resolveDefaultTimeZone()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(d);
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      if (y && m && day) return `${y}-${m}-${day}`;
    } catch {
      // Fallback to local clock below.
    }
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalTimeHm(dateInput = new Date(), timeZone = resolveDefaultTimeZone()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '00:00';
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(d);
      const h = parts.find((p) => p.type === 'hour')?.value;
      const min = parts.find((p) => p.type === 'minute')?.value;
      if (h && min) return `${h === '24' ? '00' : h}:${min}`;
    } catch {
      // Fallback to local clock below.
    }
  }
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

export function getLocalHour(dateInput = new Date(), timeZone = resolveDefaultTimeZone()) {
  const hm = getLocalTimeHm(dateInput, timeZone);
  return Number(hm.slice(0, 2)) || 0;
}

export function formatDateId(isoDate) {
  if (!isoDate) return 'Tidak diatur';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export function formatCurrencyIdr(amount) {
  const num = Number(amount || 0);
  if (Number.isNaN(num)) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(num);
}

export function formatBytes(bytes) {
  if (!bytes || Number.isNaN(Number(bytes))) return '';
  const num = Number(bytes);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function getExpiryStatus(expiryDate) {
  if (!expiryDate) {
    return { code: 'permanent', label: 'Tanpa masa berlaku', tagClass: 'tag-neutral', daysLeft: null };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(`${expiryDate}T00:00:00`);
  if (Number.isNaN(exp.getTime())) {
    return { code: 'permanent', label: 'Tanggal tidak valid', tagClass: 'tag-neutral', daysLeft: null };
  }
  const diffDays = Math.ceil((exp.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) {
    return {
      code: 'expired',
      label: `Kadaluarsa ${Math.abs(diffDays)} hari lalu`,
      tagClass: 'tag-danger',
      daysLeft: diffDays
    };
  }
  if (diffDays <= 30) {
    return {
      code: 'urgent',
      label: diffDays === 0 ? 'Habis hari ini' : `Sisa ${diffDays} hari`,
      tagClass: 'tag-danger',
      daysLeft: diffDays
    };
  }
  if (diffDays <= 90) {
    return {
      code: 'soon',
      label: `Sisa ${diffDays} hari`,
      tagClass: 'tag-warn',
      daysLeft: diffDays
    };
  }
  return {
    code: 'active',
    label: `Berlaku hingga ${formatDateId(expiryDate)}`,
    tagClass: 'tag-safe',
    daysLeft: diffDays
  };
}

export function compressImageFile(file, maxDimension = 1600, quality = 0.82) {
  return new Promise((resolve) => {
    if (!file || !file.type?.startsWith('image/') || file.type === 'image/svg+xml') {
      resolve(file);
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width <= maxDimension && height <= maxDimension && file.size <= 450 * 1024) {
        resolve(file);
        return;
      }

      if (width > height && width > maxDimension) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else if (height > maxDimension) {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, '');
          const compressed = new File([blob], `${baseName}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now()
          });
          resolve(compressed);
        },
        'image/jpeg',
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

function escapeIcsText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toIcsDate(isoDate, addDays = 0) {
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  if (addDays !== 0) date.setDate(date.getDate() + addDays);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function downloadIcsEvent({ title, startDate, endDate, description = '', reminderDays = 30 }) {
  const dtStart = toIcsDate(startDate);
  if (!dtStart) return false;
  const dtEnd = toIcsDate(endDate || startDate, endDate ? 1 : 1);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const uid = `rumahku-${Date.now()}@rumahku.local`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//RUMAHKU//Rumah Dokumen & Keluarga//ID',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${dtStart}`,
    `DTEND;VALUE=DATE:${dtEnd}`,
    `SUMMARY:${escapeIcsText(title)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'BEGIN:VALARM',
    `TRIGGER:-P${Math.max(1, Number(reminderDays || 7))}D`,
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Pengingat RUMAHKU: ${title}`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ];

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'pengingat'}.ics`;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

export function exportFinancesCsv(finances, familyMembers, monthFilter = '') {
  const memberMap = new Map(familyMembers.map((m) => [m.id, m.name]));
  const rows = finances
    .filter((f) => !monthFilter || (f.date || '').startsWith(monthFilter))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const escCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Anggota', 'Nominal (IDR)'].map(escCsv).join(',')
  ];

  for (const item of rows) {
    lines.push(
      [
        item.date || '',
        item.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
        item.category || 'Lainnya',
        item.title || '',
        memberMap.get(item.memberId) || 'Bersama',
        Number(item.amount || 0)
      ]
        .map(escCsv)
        .join(',')
    );
  }

  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rumahku-keuangan-${monthFilter || 'semua'}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
