import { getIcon } from './icons.js';
import { maskDocumentNumber } from './crypto.js';
import { analyzeDailyMeals, analyzeMonthlyHealth, computeMemberCalorieProfile } from './health.js';
import { computeMaintenanceStatus } from './maintenance.js';
import { analyzeWorkouts } from './workout.js';
import {
  escapeHtml,
  formatDateId,
  formatCurrencyIdr,
  getExpiryStatus,
  getLocalDateIso
} from './utils.js';

export function getRoomById(state, roomId) {
  return (
    state.rooms.find((r) => r.id === roomId) ||
    state.rooms[0] || {
      id: 'rak-arsip',
      name: 'Rak Arsip Umum',
      subtitle: '',
      icon: 'shelf'
    }
  );
}

export function getMemberName(state, memberId) {
  if (!memberId || memberId === 'all') return 'Bersama';
  const found = state.familyMembers.find((m) => m.id === memberId);
  return found ? found.name : 'Bersama';
}

export function getStorageBadge(doc) {
  if (doc.isEncrypted) {
    return { label: doc.driveFileId ? 'Terenkripsi + Drive' : 'Terenkripsi AES', cls: 'tag-warn' };
  }
  if (doc.driveFileId && doc.hasLocalFile) {
    return { label: 'Lokal + Google Drive', cls: 'tag-safe' };
  }
  if (doc.storageMode === 'drive_upload' || doc.driveFileId) {
    return { label: 'Google Drive', cls: 'tag-accent' };
  }
  if (doc.storageMode === 'drive_link' || doc.driveUrl) {
    return { label: 'Tautan Drive', cls: 'tag-accent' };
  }
  if (doc.hasLocalFile) {
    return { label: 'File Lokal', cls: 'tag-neutral' };
  }
  return { label: 'Catatan Metadata', cls: 'tag-neutral' };
}

function getFilteredDocuments(state, roomId = null) {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.documents.filter((doc) => {
    if (!state.showPrivate && doc.isPrivate) return false;
    if (roomId && doc.roomId !== roomId) return false;
    if (state.filterOwner !== 'all' && (doc.ownerId || 'all') !== state.filterOwner) return false;
    if (state.filterStorage === 'local' && !doc.hasLocalFile) return false;
    if (state.filterStorage === 'encrypted' && !doc.isEncrypted) return false;
    if (
      state.filterStorage === 'drive' &&
      !doc.driveFileId &&
      !doc.driveUrl &&
      doc.storageMode !== 'drive_link' &&
      doc.storageMode !== 'drive_upload'
    ) {
      return false;
    }
    if (state.filterExpiry !== 'all') {
      const exp = getExpiryStatus(doc.expiryDate);
      if (state.filterExpiry === 'expiring' && !['expired', 'urgent', 'soon'].includes(exp.code)) {
        return false;
      }
      if (state.filterExpiry === 'expired' && exp.code !== 'expired') {
        return false;
      }
    }
    if (!q) return true;
    const haystack = [
      doc.title,
      doc.docType,
      doc.docNumber,
      doc.notes,
      doc.fileName,
      getMemberName(state, doc.ownerId),
      ...(Array.isArray(doc.tags) ? doc.tags : [])
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  filtered.sort((a, b) => {
    if (state.sortBy === 'expiry') {
      if (!a.expiryDate && !b.expiryDate) return a.title.localeCompare(b.title);
      if (!a.expiryDate) return 1;
      if (!b.expiryDate) return -1;
      return a.expiryDate.localeCompare(b.expiryDate);
    }
    if (state.sortBy === 'title') {
      return a.title.localeCompare(b.title, 'id');
    }
    if (state.sortBy === 'newest') {
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    }
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  return filtered;
}

function renderDocumentCard(state, doc, showRoomName = false) {
  const expiry = getExpiryStatus(doc.expiryDate);
  const storage = getStorageBadge(doc);
  const room = getRoomById(state, doc.roomId);
  const ownerName = getMemberName(state, doc.ownerId);
  const displayNumber = doc.docNumber
    ? state.maskNumbers
      ? maskDocumentNumber(doc.docNumber)
      : doc.docNumber
    : '';
  const preview = state.docPreviewMap?.[doc.id] || null;
  let thumbHtml = '';
  if (!doc.isEncrypted) {
    if (preview?.isImage) {
      thumbHtml = `
        <button type="button" class="doc-card-thumb" data-action="inspect-doc" data-doc-id="${escapeHtml(doc.id)}" aria-label="Lihat pratinjau penuh ${escapeHtml(doc.title)}">
          <img src="${preview.url}" alt="Pratinjau ${escapeHtml(doc.title)}" loading="lazy">
          <span class="doc-thumb-pill">Lihat Penuh</span>
        </button>
      `;
    } else if (preview?.isPdf) {
      thumbHtml = `
        <button type="button" class="doc-card-thumb" data-action="inspect-doc" data-doc-id="${escapeHtml(doc.id)}" aria-label="Lihat pratinjau PDF ${escapeHtml(doc.title)}">
          <iframe src="${preview.url}#toolbar=0&navpanes=0&scrollbar=0&view=FitH" title="Pratinjau PDF ${escapeHtml(doc.title)}" tabindex="-1"></iframe>
          <span class="doc-thumb-pill">PDF · Klik untuk Baca</span>
        </button>
      `;
    } else if (doc.driveFileId) {
      thumbHtml = `
        <button type="button" class="doc-card-thumb" data-action="inspect-doc" data-doc-id="${escapeHtml(doc.id)}" aria-label="Lihat pratinjau Google Drive ${escapeHtml(doc.title)}">
          <img src="https://drive.google.com/thumbnail?id=${encodeURIComponent(doc.driveFileId)}&sz=w600" alt="Pratinjau ${escapeHtml(doc.title)}" loading="lazy" onerror="this.style.display='none'">
          <span class="doc-thumb-pill">Pratinjau Drive</span>
        </button>
      `;
    }
  }

  return `
    <article class="doc-card">
      ${thumbHtml}
      <div class="doc-card-head">
        <button
          type="button"
          class="doc-card-title-btn"
          data-action="inspect-doc"
          data-doc-id="${escapeHtml(doc.id)}"
        >
          ${escapeHtml(doc.title)}
        </button>
        ${doc.pinned ? `<span class="status-tag tag-accent">${getIcon('pin', 13)} Disematkan</span>` : ''}
      </div>

      <div class="doc-badges">
        ${showRoomName ? `<span class="status-tag tag-neutral">${escapeHtml(room.name)}</span>` : ''}
        <span class="status-tag tag-neutral">${escapeHtml(ownerName)}</span>
        ${doc.isPrivate ? `<span class="status-tag tag-warn">Khusus Pribadi</span>` : ''}
        <span class="status-tag ${storage.cls}">${escapeHtml(storage.label)}</span>
        ${doc.expiryDate ? `<span class="status-tag ${expiry.tagClass}">${escapeHtml(expiry.label)}</span>` : ''}
      </div>

      ${
        displayNumber
          ? `<div class="doc-number-line">
               <span>No: ${escapeHtml(displayNumber)}</span>
               <button
                 type="button"
                 class="text-action-btn"
                 data-action="copy-number"
                 data-doc-id="${escapeHtml(doc.id)}"
                 aria-label="Salin nomor ${escapeHtml(doc.title)}"
               >
                 Salin
               </button>
             </div>`
          : ''
      }

      ${doc.notes ? `<p class="section-sub">${escapeHtml(doc.notes.slice(0, 110))}${doc.notes.length > 110 ? '...' : ''}</p>` : ''}

      <div class="doc-card-foot">
        <span class="section-sub">
          ${doc.fileName ? escapeHtml(doc.fileName) : doc.driveUrl ? 'Tautan Google Drive' : 'Metadata'}
        </span>
        <button
          type="button"
          class="btn btn-secondary btn-compact"
          data-action="inspect-doc"
          data-doc-id="${escapeHtml(doc.id)}"
        >
          Lihat Pratinjau
        </button>
      </div>
    </article>
  `;
}

export function renderBerandaView(state) {
  const focusMember = state.homeMemberFilter || 'all';
  const matchMember = (ownerId) => focusMember === 'all' || ownerId === focusMember;

  const visibleDocs = state.documents.filter(
    (d) => (state.showPrivate || !d.isPrivate) && matchMember(d.ownerId || 'all')
  );
  const totalDocs = visibleDocs.length;

  const urgentDocs = visibleDocs
    .filter((doc) => {
      const s = getExpiryStatus(doc.expiryDate);
      return s.code === 'expired' || s.code === 'urgent' || s.code === 'soon';
    })
    .sort((a, b) => (a.expiryDate || '').localeCompare(b.expiryDate || ''));

  const todayIso = getLocalDateIso();
  const currentMonth = todayIso.slice(0, 7);
  const currentYear = currentMonth.slice(0, 4);
  const todayMmDd = todayIso.slice(5, 10);

  const monthEntries = state.finances.filter(
    (f) => (f.date || '').startsWith(currentMonth) && matchMember(f.memberId || 'all')
  );
  const monthIncome = monthEntries.filter((f) => f.type === 'income').reduce((s, x) => s + Number(x.amount || 0), 0);
  const monthExpense = monthEntries.filter((f) => f.type === 'expense').reduce((s, x) => s + Number(x.amount || 0), 0);

  const unpaidBills = state.bills.filter((b) =>
    b.frequency === 'yearly' ? b.lastPaidYear !== currentYear : b.lastPaidMonth !== currentMonth
  );

  const upcomingTrip = [...state.trips]
    .filter((t) => t.status !== 'selesai')
    .sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999'))[0];

  const onThisDayMemory = state.memories.find(
    (m) =>
      m.date &&
      m.date.slice(5, 10) === todayMmDd &&
      m.date.slice(0, 4) !== currentYear &&
      matchMember(m.memberId || 'all')
  );

  const activeGoalsCount = state.goals.filter((g) => matchMember(g.memberId || 'all')).length;
  const memoriesCount = state.memories.filter((m) => matchMember(m.memberId || 'all')).length;
  const notesCount = state.notes.filter(
    (n) => (state.showPrivate || !n.isPrivate) && matchMember(n.memberId || 'all')
  ).length;

  const mealAnalysis = analyzeDailyMeals(state.meals || [], state.familyMembers, todayIso, state.workouts || []);
  const healthAnalysis = analyzeMonthlyHealth(state.healthLogs || [], state.familyMembers, currentMonth);
  const workoutAnalysis = analyzeWorkouts(
    (state.workouts || []).filter((w) => matchMember(w.memberId || 'all')),
    state.familyMembers,
    currentMonth
  );
  const gerdPriorityAlert = mealAnalysis.anyMissedAlerts.find((r) => r.isGerdPriority) || mealAnalysis.anyMissedAlerts[0] || null;

  const todayFinances = state.finances.filter((f) => f.date === todayIso && matchMember(f.memberId || 'all'));
  const todayExpense = todayFinances.filter((f) => f.type === 'expense').reduce((s, x) => s + Number(x.amount || 0), 0);
  const todayWorkouts = (state.workouts || []).filter((w) => w.date === todayIso && matchMember(w.memberId || 'all'));
  const todayWorkoutMinutes = todayWorkouts.reduce((s, w) => s + Number(w.durationMinutes || 0), 0);
  const lastSyncLabel = state.cloudSync?.lastSyncedAt
    ? new Date(state.cloudSync.lastSyncedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    : '';

  const urgentMaintenance = (state.maintenance || []).filter((item) => {
    const st = computeMaintenanceStatus(item);
    return st.code === 'overdue' || st.code === 'urgent';
  });

  const urgentSection =
    urgentDocs.length > 0 || unpaidBills.length > 0 || gerdPriorityAlert || healthAnalysis.recoveringNow.length > 0 || urgentMaintenance.length > 0
      ? `
      <section class="section-block" aria-labelledby="heading-urgent">
        <div class="section-head">
          <div>
            <h2 id="heading-urgent">Perlu Perhatian Rumah</h2>
            <p class="section-sub">Pengingat makan &amp; GERD, kesehatan keluarga, servis kendaraan/AC, tagihan rutin, dan dokumen mendekati habis.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${gerdPriorityAlert ? `<a href="#kesehatan" class="btn btn-ghost btn-compact">Cek Makan &amp; GERD</a>` : ''}
            ${urgentMaintenance.length > 0 ? `<a href="#perawatan" class="btn btn-ghost btn-compact">Cek ${urgentMaintenance.length} Perawatan</a>` : ''}
            ${unpaidBills.length > 0 ? `<a href="#keuangan" class="btn btn-ghost btn-compact">Cek ${unpaidBills.length} Tagihan</a>` : ''}
            ${urgentDocs.length > 0 ? `<a href="#kadaluarsa" class="btn btn-ghost btn-compact">Lihat Jadwal</a>` : ''}
          </div>
        </div>
        <div class="alert-list">
          ${urgentMaintenance
            .slice(0, 2)
            .map((m) => {
              const st = computeMaintenanceStatus(m);
              return `
                <div class="alert-row">
                  <div class="alert-row-info">
                    <span class="alert-row-title">Perawatan: ${escapeHtml(m.title)}</span>
                    <span class="alert-row-meta">${escapeHtml(st.label)}${m.nextDueDate ? ` · Jadwal ${formatDateId(m.nextDueDate)}` : ''}</span>
                  </div>
                  <a href="#perawatan" class="btn btn-secondary btn-compact">Buka Checklist</a>
                </div>
              `;
            })
            .join('')}
          ${
            gerdPriorityAlert
              ? `
              <div class="alert-row">
                <div class="alert-row-info">
                  <span class="alert-row-title">Pengingat Makan: ${escapeHtml(gerdPriorityAlert.member.name)}</span>
                  <span class="alert-row-meta">${escapeHtml(gerdPriorityAlert.alerts[0])}</span>
                </div>
                <a href="#kesehatan" class="btn btn-secondary btn-compact">Catat Makan</a>
              </div>
            `
              : ''
          }
          ${healthAnalysis.recoveringNow
            .slice(0, 2)
            .map(
              (h) => `
              <div class="alert-row">
                <div class="alert-row-info">
                  <span class="alert-row-title">Pemulihan: ${escapeHtml(getMemberName(state, h.memberId))} (${escapeHtml(h.title)})</span>
                  <span class="alert-row-meta">${formatDateId(h.date)}${h.medicine ? ` · Obat: ${escapeHtml(h.medicine)}` : ''}</span>
                </div>
                <a href="#kesehatan" class="btn btn-secondary btn-compact">Pantau</a>
              </div>
            `
            )
            .join('')}
          ${unpaidBills
            .slice(0, 2)
            .map(
              (b) => `
              <div class="alert-row">
                <div class="alert-row-info">
                  <span class="alert-row-title">Tagihan: ${escapeHtml(b.title)}</span>
                  <span class="alert-row-meta">Perkiraan ${formatCurrencyIdr(b.amount)} · Jatuh tempo tgl ${escapeHtml(b.dueDay || '-')}</span>
                </div>
                <a href="#keuangan" class="btn btn-secondary btn-compact">Tandai Lunas</a>
              </div>
            `
            )
            .join('')}
          ${urgentDocs
            .slice(0, 4)
            .map((doc) => {
              const st = getExpiryStatus(doc.expiryDate);
              const rm = getRoomById(state, doc.roomId);
              return `
                <div class="alert-row">
                  <div class="alert-row-info">
                    <span class="alert-row-title">${escapeHtml(doc.title)}</span>
                    <span class="alert-row-meta">${escapeHtml(rm.name)} · ${escapeHtml(getMemberName(state, doc.ownerId))} · Berakhir ${formatDateId(doc.expiryDate)}</span>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
                    <button type="button" class="btn btn-secondary btn-compact" data-action="inspect-doc" data-doc-id="${escapeHtml(doc.id)}">
                      Periksa
                    </button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>
    `
      : '';

  const emptyHallBanner =
    state.documents.length === 0 && state.finances.length === 0 && state.memories.length === 0
      ? `
      <section class="state-card" aria-label="Rumah masih kosong">
        <p class="state-title">Rumah Anda siap diisi</p>
        <p class="state-desc">
          Mulai simpan dokumen keluarga, catat keuangan rumah tangga, tagihan rutin, rencana jalan-jalan, atau core memory. Anda juga bisa memuat contoh tata letak terlebih dahulu.
        </p>
        <div class="state-actions">
          <button type="button" class="btn btn-primary" data-action="open-add-modal">
            Simpan Dokumen Pertama
          </button>
          <button type="button" class="btn btn-secondary" data-action="seed-demo-docs">
            Muat Contoh Tata Letak
          </button>
        </div>
      </section>
    `
      : '';

  return `
    <section class="hall-welcome" aria-labelledby="hall-heading">
      <div class="hall-welcome-copy">
        <p class="hall-greeting">Selamat datang di rumah kita</p>
        <h1 id="hall-heading">Pegangan dokumen, keuangan, rencana &amp; kenangan keluarga</h1>
        <p class="hall-summary">
          Dirancang untuk ${state.familyMembers.map((m) => escapeHtml(m.name)).join(', ')}: simpan arsip penting, pantau kas &amp; analisis pengeluaran, susun rencana jalan-jalan, dan jaga core memory.
        </p>
        <div class="hall-actions">
          <button type="button" class="btn btn-primary" data-action="open-add-modal">
            ${getIcon('plus', 18)}
            <span>Simpan Dokumen Baru</span>
          </button>
          <a href="#keluarga" class="btn btn-secondary">
            ${getIcon('shield', 18)}
            <span>Keluarga &amp; Mode Siaga</span>
          </a>
          <button
            type="button"
            class="btn btn-ghost"
            data-action="toggle-private-mode"
            aria-pressed="${state.showPrivate}"
          >
            ${getIcon(state.showPrivate ? 'unlock' : 'lock', 17)}
            <span>${state.showPrivate ? 'Mode Pribadi Aktif' : 'Tampilkan Item Pribadi'}</span>
          </button>
        </div>
      </div>

      <div class="hall-quick-search">
        <label for="hall-search-input" style="font-weight:600;font-size:0.9rem;">Cari lintas seluruh rumah (Dokumen, Catatan, Keuangan, Trip)</label>
        <form id="hall-search-form" class="search-input-wrap">
          <span class="search-icon">${getIcon('search', 18)}</span>
          <input
            id="hall-search-input"
            type="search"
            placeholder="Ketik KTP, Wi-Fi, Bandung, atau nama..."
          >
        </form>
        <div class="hall-meta-strip">
          <span><strong>${totalDocs}</strong> dokumen</span>
          <span><strong>${state.rooms.length}</strong> ruangan</span>
          <span><strong>${unpaidBills.length}</strong> tagihan belum lunas</span>
        </div>
      </div>
    </section>

    <div class="pill-filter-bar" role="group" aria-label="Fokus penghuni rumah">
      <button type="button" class="pill-btn" data-action="set-home-member" data-member-id="all" aria-pressed="${focusMember === 'all'}">
        Semua Penghuni
      </button>
      ${state.familyMembers
        .map(
          (m) => `
          <button type="button" class="pill-btn" data-action="set-home-member" data-member-id="${escapeHtml(m.id)}" aria-pressed="${focusMember === m.id}">
            ${escapeHtml(m.name)}
          </button>
        `
        )
        .join('')}
    </div>

    ${
      onThisDayMemory
        ? `
        <section class="section-block">
          <div class="panel-card" style="border-color:var(--accent);background:var(--accent-tint);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div>
                <p class="hall-greeting" style="color:var(--accent-tint-ink);">Hari Ini di Tahun ${escapeHtml(onThisDayMemory.date.slice(0, 4))}</p>
                <h3>${escapeHtml(onThisDayMemory.title)}</h3>
                <p class="section-sub">${escapeHtml(onThisDayMemory.story.slice(0, 140))}${onThisDayMemory.story.length > 140 ? '...' : ''}</p>
              </div>
              <a href="#catatan" class="btn btn-primary btn-compact">Buka Kenangan</a>
            </div>
          </div>
        </section>
      `
        : ''
    }

    <section class="section-block" aria-labelledby="heading-daily-recap">
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
          <div>
            <h2 id="heading-daily-recap" style="font-size:1.08rem;">Rekap Hari Ini · ${formatDateId(todayIso)}</h2>
            <p class="section-sub">
              ${
                state.cloudSync?.available === true
                  ? `Sinkron otomatis antar perangkat aktif${lastSyncLabel ? ` · pembaruan terakhir ${lastSyncLabel}` : ''}`
                  : 'Ringkasan langsung makan, target kalori, olahraga, dan pengeluaran hari ini.'
              }
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-ghost btn-compact" data-action="sync-cloud-now">
              ${getIcon('cloud', 15)} Sinkron Sekarang
            </button>
            <button type="button" class="btn btn-secondary btn-compact" data-action="send-daily-summary-telegram">
              Kirim Rekap Harian
            </button>
          </div>
        </div>
        <div class="summary-strip" style="margin-top:12px;">
          ${mealAnalysis.perMember
            .filter((row) => matchMember(row.member.id))
            .map((row) => {
              const targetPart = row.targetCalories > 0
                ? ` / ${row.targetCalories.toLocaleString('id-ID')} kkal (${row.caloriePct}%)`
                : ' kkal';
              return `
                <div class="summary-tile">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <span class="summary-label">${escapeHtml(row.member.name)}</span>
                    <button type="button" class="text-action-btn" data-action="edit-family" data-family-id="${escapeHtml(row.member.id)}" style="font-size:0.75rem;">
                      ${row.targetCalories > 0 ? `${row.calorieProfile.weightKg}kg/${row.calorieProfile.heightCm}cm` : 'Atur BB/TB'}
                    </button>
                  </div>
                  <span class="summary-value" style="font-size:1.05rem;">~${row.totalCalories.toLocaleString('id-ID')}${targetPart}</span>
                  <span class="field-hint">${row.meals.length}x makan${row.lastMealTime ? ` · terakhir ${escapeHtml(row.lastMealTime)}` : ' · belum makan'}</span>
                </div>
              `;
            })
            .join('')}
          <div class="summary-tile">
            <span class="summary-label">Aktivitas &amp; Kas Hari Ini</span>
            <span class="summary-value" style="font-size:1.05rem;">${todayWorkouts.length > 0 ? `${todayWorkoutMinutes} mnt olahraga` : 'Belum olahraga'}</span>
            <span class="field-hint">Pengeluaran hari ini: ${formatCurrencyIdr(todayExpense)} (${todayFinances.length} transaksi)</span>
          </div>
        </div>
      </div>
    </section>

    <section class="section-block" aria-labelledby="heading-life-hub">
      <div class="section-head">
        <div>
          <h2 id="heading-life-hub">Aktivitas Kehidupan Rumah</h2>
          <p class="section-sub">Ringkasan nyata dari catatan keuangan, rencana liburan, target, dan kenangan rumah Anda.</p>
        </div>
      </div>
      <div class="rooms-floorplan">
        <a href="#keuangan" class="room-door-card">
          <div class="room-door-top">
            <span class="room-door-icon">${getIcon('wallet', 22)}</span>
            <span class="room-door-count">${monthEntries.length} catatan bulan ini</span>
          </div>
          <div>
            <h3 class="room-door-title">Keuangan &amp; Tagihan</h3>
            <p class="room-door-desc">${monthEntries.length > 0 ? `Saldo bulan ini: ${formatCurrencyIdr(monthIncome - monthExpense)}` : 'Belum ada transaksi bulan ini'}</p>
          </div>
          <div class="room-door-footer">
            <span>Keluar: ${formatCurrencyIdr(monthExpense)}</span>
            <span>Buka kas</span>
          </div>
        </a>

        <a href="#kesehatan" class="room-door-card">
          <div class="room-door-top">
            <span class="room-door-icon">${getIcon('medical', 22)}</span>
            <span class="room-door-count">${mealAnalysis.todayMeals.length} makan hari ini</span>
          </div>
          <div>
            <h3 class="room-door-title">Makan, GERD &amp; Kesehatan</h3>
            <p class="room-door-desc">${healthAnalysis.totalSickEvents > 0 ? `${healthAnalysis.totalSickEvents} catatan keluhan bulan ini` : 'Keluarga sehat bulan ini · pantau kalori &amp; jadwal makan'}</p>
          </div>
          <div class="room-door-footer">
            <span>${gerdPriorityAlert ? 'Ada pengingat makan' : 'Jadwal makan terpantau'}</span>
            <span>Buka pantauan</span>
          </div>
        </a>

        <a href="#olahraga" class="room-door-card">
          <div class="room-door-top">
            <span class="room-door-icon">${getIcon('workout', 22)}</span>
            <span class="room-door-count">${workoutAnalysis.totalSessions} sesi bulan ini</span>
          </div>
          <div>
            <h3 class="room-door-title">Aktivitas Olahraga</h3>
            <p class="room-door-desc">${workoutAnalysis.totalSessions > 0 ? `${workoutAnalysis.totalMinutes} menit${workoutAnalysis.totalDistanceKm > 0 ? ` · ${workoutAnalysis.totalDistanceKm} km` : ''} · ~${workoutAnalysis.totalCalories.toLocaleString('id-ID')} kkal` : 'Catat lari, gym, gowes &amp; foto olahraga ke Drive &amp; Sheet'}</p>
          </div>
          <div class="room-door-footer">
            <span>Aktif 7 hari: ${workoutAnalysis.activeDaysLast7} hari</span>
            <span>Buka olahraga</span>
          </div>
        </a>

        <a href="#perawatan" class="room-door-card">
          <div class="room-door-top">
            <span class="room-door-icon">${getIcon('checklist', 22)}</span>
            <span class="room-door-count">${(state.maintenance || []).length} jadwal</span>
          </div>
          <div>
            <h3 class="room-door-title">Perawatan &amp; Kendaraan</h3>
            <p class="room-door-desc">${urgentMaintenance.length > 0 ? `${urgentMaintenance.length} jadwal mendekati jatuh tempo` : 'Servis motor, mobil 5.000 km, pajak STNK &amp; cuci AC'}</p>
          </div>
          <div class="room-door-footer">
            <span>${urgentMaintenance.length > 0 ? 'Perlu perhatian' : 'Jadwal terpantau'}</span>
            <span>Buka checklist</span>
          </div>
        </a>

        <a href="#jalan" class="room-door-card">
          <div class="room-door-top">
            <span class="room-door-icon">${getIcon('compass', 22)}</span>
            <span class="room-door-count">${state.trips.length} rencana</span>
          </div>
          <div>
            <h3 class="room-door-title">Rencana Jalan-Jalan</h3>
            <p class="room-door-desc">${upcomingTrip ? `Berikutnya: ${escapeHtml(upcomingTrip.title)}` : 'Belum ada jadwal liburan aktif'}</p>
          </div>
          <div class="room-door-footer">
            <span>${upcomingTrip?.startDate ? formatDateId(upcomingTrip.startDate) : 'Buat rencana keluarga'}</span>
            <span>Lihat trip</span>
          </div>
        </a>

        <a href="#catatan" class="room-door-card">
          <div class="room-door-top">
            <span class="room-door-icon">${getIcon('heart', 22)}</span>
            <span class="room-door-count">${memoriesCount} kenangan · ${notesCount} catatan</span>
          </div>
          <div>
            <h3 class="room-door-title">Catatan &amp; Core Memory</h3>
            <p class="room-door-desc">Simpan momen berharga keluarga, foto kenangan, dan catatan rumah tangga apapun.</p>
          </div>
          <div class="room-door-footer">
            <span>Goals aktif: ${activeGoalsCount}</span>
            <span>Buka arsip</span>
          </div>
        </a>
      </div>
    </section>

    ${emptyHallBanner}
    ${urgentSection}

    <section class="section-block" aria-labelledby="heading-rooms">
      <div class="section-head">
        <div>
          <h2 id="heading-rooms">Denah Ruangan Dokumen RUMAHKU</h2>
          <p class="section-sub">Pilih pintu ruangan untuk melihat dokumen yang tersimpan di dalamnya.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-compact" data-action="open-add-room">
          + Tambah Ruangan
        </button>
      </div>
      <div class="rooms-floorplan">
        ${state.rooms
          .map((room) => {
            const roomDocs = visibleDocs.filter((d) => d.roomId === room.id);
            const roomAlerts = roomDocs.filter((d) => {
              const s = getExpiryStatus(d.expiryDate);
              return s.code === 'expired' || s.code === 'urgent' || s.code === 'soon';
            }).length;
            const latestDoc = roomDocs[0];
            return `
              <a href="#ruangan:${encodeURIComponent(room.id)}" class="room-door-card">
                <div class="room-door-top">
                  <span class="room-door-icon">${getIcon(room.icon || 'custom', 22)}</span>
                  <span class="room-door-count">${roomDocs.length} berkas</span>
                </div>
                <div>
                  <h3 class="room-door-title">${escapeHtml(room.name)}</h3>
                  <p class="room-door-desc">${escapeHtml(room.subtitle || 'Ruangan dokumen pribadi')}</p>
                </div>
                <div class="room-door-footer">
                  <span>${latestDoc ? `Terbaru: ${escapeHtml(latestDoc.title)}` : 'Ruangan belum terisi'}</span>
                  ${
                    roomAlerts > 0
                      ? `<span class="status-tag tag-warn">${roomAlerts} perhatian</span>`
                      : '<span>Masuk</span>'
                  }
                </div>
              </a>
            `;
          })
          .join('')}
      </div>
    </section>
  `;
}

export function renderRoomOrAllView(state, roomId = null) {
  const isSingleRoom = Boolean(roomId);
  const room = isSingleRoom ? getRoomById(state, roomId) : null;
  const docs = getFilteredDocuments(state, roomId);
  const hiddenPrivateCount = state.showPrivate
    ? 0
    : state.documents.filter((d) => d.isPrivate && (!roomId || d.roomId === roomId)).length;
  const isCustomRoom =
    isSingleRoom &&
    room &&
    !['meja-kerja', 'laci-keuangan', 'lemari-properti', 'kotak-medis', 'rak-arsip'].includes(room.id);

  let emptyBlock = '';
  if (docs.length === 0) {
    const hasFilter =
      state.searchQuery.trim() ||
      state.filterStorage !== 'all' ||
      state.filterExpiry !== 'all' ||
      state.filterOwner !== 'all';
    emptyBlock = `
      <div class="state-card">
        <p class="state-title">${hasFilter ? 'Tidak ada barang yang cocok dengan filter' : isSingleRoom ? `${escapeHtml(room.name)} masih kosong` : 'Belum ada dokumen tersimpan'}</p>
        <p class="state-desc">
          ${
            hasFilter
              ? 'Ubah kata kunci pencarian atau setel ulang filter untuk melihat semua dokumen di ruangan ini.'
              : 'Tambahkan berkas PDF, foto kamera, file terenkripsi, atau tautan Google Drive ke ruangan ini.'
          }
        </p>
        <div class="state-actions">
          ${
            hasFilter
              ? `<button type="button" class="btn btn-secondary" data-action="reset-filters">Setel Ulang Filter</button>`
              : `<button type="button" class="btn btn-primary" data-action="open-add-modal" data-room-id="${escapeHtml(roomId || '')}">Simpan ke Ruangan Ini</button>`
          }
        </div>
      </div>
    `;
  }

  return `
    <section class="room-hero">
      <div class="room-hero-left">
        <span class="room-door-icon">${getIcon(room ? room.icon : 'file', 24)}</span>
        <div>
          <h1>${escapeHtml(room ? room.name : 'Semua Dokumen Rumah')}</h1>
          <p class="section-sub">${escapeHtml(room ? room.subtitle || 'Koleksi dokumen pribadi' : `Menampilkan ${docs.length} dokumen`)}</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${
          isSingleRoom && room
            ? `<button type="button" class="btn btn-secondary btn-compact" data-action="edit-room" data-room-id="${escapeHtml(room.id)}">${getIcon('edit', 16)}<span>Ubah Ruangan</span></button>`
            : ''
        }
        ${
          isCustomRoom
            ? `<button type="button" class="btn btn-danger btn-compact" data-action="delete-room" data-room-id="${escapeHtml(room.id)}">Hapus Ruangan</button>`
            : ''
        }
        <button type="button" class="btn btn-primary" data-action="open-add-modal" data-room-id="${escapeHtml(roomId || '')}">
          ${getIcon('plus', 18)}
          <span>Simpan di Sini</span>
        </button>
      </div>
    </section>

    ${
      hiddenPrivateCount > 0
        ? `<div class="alert-row" style="margin-top:12px;">
             <span class="section-sub">${hiddenPrivateCount} dokumen bertanda <strong>Khusus Pribadi</strong> disembunyikan.</span>
             <button type="button" class="btn btn-ghost btn-compact" data-action="toggle-private-mode">Tampilkan Item Pribadi</button>
           </div>`
        : ''
    }

    <div class="toolbar" role="search" aria-label="Cari dan saring dokumen">
      <div class="search-input-wrap">
        <span class="search-icon">${getIcon('search', 18)}</span>
        <label for="room-search-input" class="sr-only">Cari dokumen</label>
        <input
          id="room-search-input"
          type="search"
          placeholder="Cari nama, nomor, catatan, atau tag..."
          value="${escapeHtml(state.searchQuery)}"
        >
      </div>

      <label for="filter-owner" class="sr-only">Filter anggota keluarga</label>
      <select id="filter-owner">
        <option value="all" ${state.filterOwner === 'all' ? 'selected' : ''}>Semua Anggota</option>
        ${state.familyMembers
          .map(
            (m) =>
              `<option value="${escapeHtml(m.id)}" ${state.filterOwner === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
          )
          .join('')}
      </select>

      <label for="filter-storage" class="sr-only">Filter penyimpanan</label>
      <select id="filter-storage">
        <option value="all" ${state.filterStorage === 'all' ? 'selected' : ''}>Semua Sumber</option>
        <option value="local" ${state.filterStorage === 'local' ? 'selected' : ''}>Ada File Lokal</option>
        <option value="drive" ${state.filterStorage === 'drive' ? 'selected' : ''}>Terhubung Google Drive</option>
        <option value="encrypted" ${state.filterStorage === 'encrypted' ? 'selected' : ''}>Terenkripsi AES</option>
      </select>

      <label for="filter-expiry" class="sr-only">Filter masa berlaku</label>
      <select id="filter-expiry">
        <option value="all" ${state.filterExpiry === 'all' ? 'selected' : ''}>Semua Status Berlaku</option>
        <option value="expiring" ${state.filterExpiry === 'expiring' ? 'selected' : ''}>Kadaluarsa / &lt;= 90 Hari</option>
        <option value="expired" ${state.filterExpiry === 'expired' ? 'selected' : ''}>Sudah Kadaluarsa</option>
      </select>

      <label for="sort-docs" class="sr-only">Urutkan dokumen</label>
      <select id="sort-docs">
        <option value="pinned" ${state.sortBy === 'pinned' ? 'selected' : ''}>Disematkan &amp; Terbaru</option>
        <option value="expiry" ${state.sortBy === 'expiry' ? 'selected' : ''}>Masa Berlaku Terdekat</option>
        <option value="title" ${state.sortBy === 'title' ? 'selected' : ''}>Nama A-Z</option>
        <option value="newest" ${state.sortBy === 'newest' ? 'selected' : ''}>Terakhir Diperbarui</option>
      </select>
    </div>

    ${
      docs.length > 0
        ? `<div class="docs-grid">${docs.map((d) => renderDocumentCard(state, d, !isSingleRoom)).join('')}</div>`
        : emptyBlock
    }
  `;
}

export function renderBundelView(state) {
  return `
    <section class="room-hero">
      <div>
        <h1>Bundel Keperluan &amp; Checklist</h1>
        <p class="section-sub">Kumpulkan dokumen lintas ruangan untuk satu keperluan (mis. perpanjang paspor, daftar sekolah anak, klaim asuransi).</p>
      </div>
      <button type="button" class="btn btn-primary" data-action="open-bundle-modal">
        ${getIcon('plus', 18)}
        <span>Buat Bundel Baru</span>
      </button>
    </section>

    ${
      state.bundles.length === 0
        ? `
        <div class="state-card">
          <p class="state-title">Belum ada bundel keperluan</p>
          <p class="state-desc">Buat checklist keperluan tanpa harus menggandakan file yang sudah tersimpan di ruangan.</p>
          <button type="button" class="btn btn-primary" data-action="open-bundle-modal">Buat Bundel Pertama</button>
        </div>
      `
        : `<div class="docs-grid">
            ${state.bundles
              .map((bundle) => {
                const linkedDocs = (bundle.docIds || [])
                  .map((id) => state.documents.find((d) => d.id === id))
                  .filter(Boolean);
                const extras = Array.isArray(bundle.extraItems) ? bundle.extraItems : [];
                const doneCount = extras.filter((x) => x.done).length;
                const totalItems = linkedDocs.length + extras.length;
                const readyItems = linkedDocs.length + doneCount;
                const pct = totalItems > 0 ? Math.round((readyItems / totalItems) * 100) : 0;

                return `
                  <article class="doc-card">
                    <div class="doc-card-head">
                      <h3>${escapeHtml(bundle.title)}</h3>
                      <span class="status-tag tag-accent">${pct}% siap</span>
                    </div>
                    ${bundle.description ? `<p class="section-sub">${escapeHtml(bundle.description)}</p>` : ''}
                    <div class="progress-track" aria-label="Kesiapan bundel ${pct} persen">
                      <div class="progress-fill" style="width:${pct}%"></div>
                    </div>

                    ${
                      linkedDocs.length > 0
                        ? `<div style="display:grid;gap:6px;">
                             <p class="meta-label">Dokumen Terkait (${linkedDocs.length})</p>
                             ${linkedDocs
                               .map(
                                 (d) => `
                                 <button type="button" class="text-action-btn" style="text-align:left;justify-content:flex-start;" data-action="inspect-doc" data-doc-id="${escapeHtml(d.id)}">
                                   ${getIcon('file', 14)} ${escapeHtml(d.title)} (${escapeHtml(getRoomById(state, d.roomId).name)})
                                 </button>
                               `
                               )
                               .join('')}
                           </div>`
                        : ''
                    }

                    ${
                      extras.length > 0
                        ? `<div style="display:grid;gap:4px;">
                             <p class="meta-label">Checklist Persiapan</p>
                             ${extras
                               .map(
                                 (item, idx) => `
                                 <label class="checklist-item-row">
                                   <input type="checkbox" data-action="toggle-bundle-item" data-bundle-id="${escapeHtml(bundle.id)}" data-item-index="${idx}" ${item.done ? 'checked' : ''}>
                                   <span class="${item.done ? 'checklist-item-done' : ''}">${escapeHtml(item.text)}</span>
                                 </label>
                               `
                               )
                               .join('')}
                           </div>`
                        : ''
                    }

                    <div class="doc-card-foot">
                      <button type="button" class="btn btn-secondary btn-compact" data-action="edit-bundle" data-bundle-id="${escapeHtml(bundle.id)}">Ubah</button>
                      <button type="button" class="btn btn-danger btn-compact" data-action="delete-bundle" data-bundle-id="${escapeHtml(bundle.id)}">Hapus</button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`
    }
  `;
}

export function renderKadaluarsaView(state) {
  const withDates = state.documents
    .filter((d) => Boolean(d.expiryDate) && (state.showPrivate || !d.isPrivate))
    .map((d) => ({ doc: d, status: getExpiryStatus(d.expiryDate) }))
    .sort((a, b) => (a.doc.expiryDate || '').localeCompare(b.doc.expiryDate || ''));

  const groups = [
    { key: 'expired', title: 'Sudah Kadaluarsa', items: withDates.filter((x) => x.status.code === 'expired') },
    { key: 'urgent', title: 'Segera Habis (30 Hari Ke Depan)', items: withDates.filter((x) => x.status.code === 'urgent') },
    { key: 'soon', title: 'Perlu Persiapan (31 sampai 90 Hari)', items: withDates.filter((x) => x.status.code === 'soon') },
    { key: 'active', title: 'Masih Berlaku Lama (> 90 Hari)', items: withDates.filter((x) => x.status.code === 'active') }
  ];

  const nonEmptyGroups = groups.filter((g) => g.items.length > 0);

  return `
    <section class="room-hero">
      <div>
        <h1>Jadwal &amp; Masa Berlaku Dokumen</h1>
        <p class="section-sub">Pantau masa berlaku dan ekspor pengingat (.ics) ke kalender ponsel atau Google Calendar.</p>
      </div>
      <button type="button" class="btn btn-primary" data-action="open-add-modal">
        ${getIcon('plus', 18)}
        <span>Tambah Pengingat Dokumen</span>
      </button>
    </section>

    ${
      nonEmptyGroups.length === 0
        ? `
        <div class="state-card">
          <p class="state-title">Belum ada dokumen dengan tanggal masa berlaku</p>
          <p class="state-desc">Tambahkan tanggal kadaluarsa saat menyimpan Paspor, SIM, STNK, atau kontrak agar muncul otomatis di jadwal ini.</p>
          <button type="button" class="btn btn-primary" data-action="open-add-modal">Simpan Dokumen Berbatas Waktu</button>
        </div>
      `
        : nonEmptyGroups
            .map(
              (group) => `
          <section class="section-block">
            <div class="section-head">
              <h2>${escapeHtml(group.title)}</h2>
              <span class="room-door-count">${group.items.length} dokumen</span>
            </div>
            <div class="alert-list">
              ${group.items
                .map(({ doc, status }) => {
                  const room = getRoomById(state, doc.roomId);
                  return `
                    <div class="alert-row">
                      <div class="alert-row-info">
                        <span class="alert-row-title">${escapeHtml(doc.title)}</span>
                        <span class="alert-row-meta">${escapeHtml(room.name)} · ${escapeHtml(getMemberName(state, doc.ownerId))} · Berakhir ${formatDateId(doc.expiryDate)}</span>
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <span class="status-tag ${status.tagClass}">${escapeHtml(status.label)}</span>
                        <button type="button" class="btn btn-ghost btn-compact" data-action="export-doc-ics" data-doc-id="${escapeHtml(doc.id)}">
                          ${getIcon('calendar', 15)} .ics
                        </button>
                        <button type="button" class="btn btn-secondary btn-compact" data-action="inspect-doc" data-doc-id="${escapeHtml(doc.id)}">
                          Detail
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
            )
            .join('')
    }
  `;
}

export function renderKeluargaSiagaView(state) {
  const siagaDocs = state.documents.filter(
    (d) => (state.showPrivate || !d.isPrivate) && (d.pinned || d.docType === 'Identitas' || d.docType === 'Kesehatan')
  );

  return `
    <section class="room-hero no-print">
      <div>
        <h1>Anggota Keluarga &amp; Kartu Siaga</h1>
        <p class="section-sub">Kelola profil penghuni rumah (Saya, Istri, Anak) dan cetak ringkasan darurat satu halaman.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary" data-action="print-siaga">
          ${getIcon('print', 18)}
          <span>Cetak Kartu Siaga</span>
        </button>
        <button type="button" class="btn btn-primary" data-action="open-family-modal">
          ${getIcon('plus', 18)}
          <span>Tambah Anggota</span>
        </button>
      </div>
    </section>

    <section class="section-block no-print">
      <div class="section-head">
        <h2>Penghuni Rumah</h2>
        <span class="section-sub">${state.familyMembers.length} anggota terdaftar</span>
      </div>
      <div class="rooms-floorplan">
        ${state.familyMembers
          .map((member) => {
            const docCount = state.documents.filter((d) => d.ownerId === member.id).length;
            const calProfile = computeMemberCalorieProfile(member);
            return `
              <article class="doc-card">
                <div class="doc-card-head">
                  <h3>${escapeHtml(member.name)}</h3>
                  <span class="status-tag tag-accent">${escapeHtml(member.role || 'Keluarga')}</span>
                </div>
                <div class="doc-badges">
                  ${member.bloodType ? `<span class="status-tag tag-danger">Gol. Darah ${escapeHtml(member.bloodType)}</span>` : ''}
                  ${member.birthdate ? `<span class="status-tag tag-neutral">Lahir ${formatDateId(member.birthdate)}</span>` : ''}
                  ${
                    calProfile
                      ? `<span class="status-tag ${calProfile.bmiTagClass}">${calProfile.weightKg} kg / ${calProfile.heightCm} cm · IMT ${calProfile.bmi}</span>
                         <span class="status-tag tag-accent">Target ${calProfile.targetCalories.toLocaleString('id-ID')} kkal/hari</span>`
                      : ''
                  }
                  <span class="status-tag tag-neutral">${docCount} dokumen</span>
                </div>
                ${
                  calProfile
                    ? `<p class="field-hint" style="margin:0;">BMR ${calProfile.bmr.toLocaleString('id-ID')} · TDEE ${calProfile.tdee.toLocaleString('id-ID')} kkal · Air ~${calProfile.waterGlasses} gelas/hari (${escapeHtml(calProfile.goalLabel)})</p>`
                    : ''
                }
                ${member.emergencyNote ? `<p class="section-sub">${escapeHtml(member.emergencyNote)}</p>` : '<p class="section-sub">Belum ada catatan medis/darurat.</p>'}
                <div class="doc-card-foot">
                  <button type="button" class="btn btn-secondary btn-compact" data-action="edit-family" data-family-id="${escapeHtml(member.id)}">Ubah Profil</button>
                  ${
                    state.familyMembers.length > 1
                      ? `<button type="button" class="btn btn-danger btn-compact" data-action="delete-family" data-family-id="${escapeHtml(member.id)}">Hapus</button>`
                      : ''
                  }
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    </section>

    <section class="emergency-sheet" aria-labelledby="siaga-heading">
      <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--border-subtle);padding-bottom:10px;">
        <div>
          <h2 id="siaga-heading">Kartu Darurat Rumah (Mode Siaga)</h2>
          <p class="section-sub">Ringkasan identitas, informasi medis, dan nomor penting keluarga untuk dicetak atau disimpan offline.</p>
        </div>
        <span class="status-tag tag-neutral">Dicetak dari RUMAHKU</span>
      </div>

      <div>
        <h3>Profil &amp; Catatan Medis Keluarga</h3>
        <div class="alert-list" style="margin-top:8px;">
          ${state.familyMembers
            .map(
              (m) => `
              <div class="alert-row">
                <div class="alert-row-info">
                  <span class="alert-row-title">${escapeHtml(m.name)} (${escapeHtml(m.role || 'Keluarga')})</span>
                  <span class="alert-row-meta">
                    ${m.birthdate ? `Lahir: ${formatDateId(m.birthdate)} · ` : ''}
                    ${m.bloodType ? `Gol. Darah: ${escapeHtml(m.bloodType)} · ` : ''}
                    ${m.emergencyNote ? escapeHtml(m.emergencyNote) : 'Tidak ada catatan darurat'}
                  </span>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </div>

      <div>
        <h3>Nomor Identitas &amp; Kesehatan Terdaftar</h3>
        ${
          siagaDocs.length === 0
            ? `<p class="section-sub" style="margin-top:6px;">Belum ada dokumen berkategori Identitas, Kesehatan, atau yang disematkan.</p>`
            : `<div class="alert-list" style="margin-top:8px;">
                ${siagaDocs
                  .map(
                    (d) => `
                    <div class="alert-row">
                      <div class="alert-row-info">
                        <span class="alert-row-title">${escapeHtml(d.title)} (${escapeHtml(getMemberName(state, d.ownerId))})</span>
                        <span class="alert-row-meta">
                          Nomor: ${escapeHtml(d.docNumber ? (state.maskNumbers ? maskDocumentNumber(d.docNumber) : d.docNumber) : 'Tidak dicatat')}
                          ${d.expiryDate ? ` · Berlaku s/d ${formatDateId(d.expiryDate)}` : ''}
                        </span>
                      </div>
                      <span class="status-tag tag-neutral">${escapeHtml(d.docType || 'Dokumen')}</span>
                    </div>
                  `
                  )
                  .join('')}
              </div>`
        }
      </div>
    </section>
  `;
}

export function renderPengaturanView(state) {
  const hasPin = Boolean(state.settings.pinHash);
  const isConnected = state.driveSession.connected && Date.now() < state.driveSession.expiresAt;
  const originUrl = window.location.origin;
  const sheetId = state.settings.financeSheetId || '';

  return `
    <section class="room-hero">
      <div>
        <h1>Integrasi Google Drive, Sheets, Telegram &amp; PIN</h1>
        <p class="section-sub">Kelola Google Drive, format otomatis Google Sheet Keuangan, Bot Telegram, AI advisor opsional, cadangan JSON, dan ruangan.</p>
      </div>
    </section>

    <div class="settings-stack">
      <section class="panel-card" aria-labelledby="drive-settings-heading">
        <div>
          <h2 id="drive-settings-heading">Google Drive &amp; Google Sheets Keuangan</h2>
          <p class="panel-desc">
            Satu koneksi OAuth Google memberi izin akses ke folder <strong>RUMAHKU</strong> di Google Drive dan pembuatan/perapian otomatis Google Sheet Keuangan keluarga.
          </p>
        </div>

        <details class="guide-details">
          <summary>Panduan singkat membuat Google OAuth Client ID (Gratis, ~2 menit)</summary>
          <ol>
            <li>Buka Google Cloud Console, buat atau pilih proyek, lalu aktifkan <strong>Google Drive API</strong> dan <strong>Google Sheets API</strong>.</li>
            <li>Di menu <strong>OAuth consent screen</strong>, pilih External (Testing), lalu tambahkan email Google Anda dan Istri ke Test Users.</li>
            <li>Di menu <strong>Credentials &gt; Create Credentials &gt; OAuth client ID</strong>, pilih <strong>Web application</strong>.</li>
            <li>Pada <strong>Authorized JavaScript origins</strong>, tambahkan origin aplikasi ini: <span class="mono-chip">${escapeHtml(originUrl)}</span></li>
            <li>Salin Client ID berakhiran <span class="mono-chip">.apps.googleusercontent.com</span> lalu tempel di kolom di bawah.</li>
          </ol>
        </details>

        <form id="drive-settings-form" class="form-grid-2">
          <div class="field">
            <label for="setting-drive-client-id">Google OAuth Client ID</label>
            <input
              id="setting-drive-client-id"
              type="text"
              placeholder="123456789-xxxx.apps.googleusercontent.com"
              value="${escapeHtml(state.settings.driveClientId || '')}"
            >
          </div>
          <div class="field">
            <label for="setting-drive-folder">Nama Folder di Google Drive</label>
            <input
              id="setting-drive-folder"
              type="text"
              value="${escapeHtml(state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi')}"
            >
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="setting-finance-sheet">Link atau ID Google Sheet Keuangan (Opsional: kosongkan untuk dibuat otomatis)</label>
            <input
              id="setting-finance-sheet"
              type="text"
              placeholder="https://docs.google.com/spreadsheets/d/.../edit"
              value="${escapeHtml(sheetId)}"
            >
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label class="checkbox-label">
              <input type="checkbox" id="setting-auto-sync-drive" ${state.settings.autoSyncDrive ? 'checked' : ''}>
              <span>Gabungkan katalog otomatis dengan Google Drive setelah terhubung (mode multi-perangkat)</span>
            </label>
          </div>
          <div style="grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
            <button type="submit" class="btn btn-secondary">Simpan Konfigurasi Google</button>
            <button type="button" class="btn btn-primary" id="btn-connect-drive">
              ${getIcon('cloud', 18)}
              <span>${isConnected ? 'Perbarui Koneksi Google' : 'Hubungkan Akun Google'}</span>
            </button>
            ${
              isConnected
                ? `<button type="button" class="btn btn-secondary" id="btn-smart-merge-drive">Sinkron &amp; Gabungkan Data</button>
                   <button type="button" class="btn btn-ghost" id="btn-sync-drive-now">Unggah Katalog</button>
                   <button type="button" class="btn btn-ghost" id="btn-restore-drive-now">Pulihkan dari Drive</button>`
                : ''
            }
          </div>
        </form>

        <p class="field-hint">
          Status saat ini: <strong>${isConnected ? `Terhubung sebagai ${escapeHtml(state.driveSession.user?.emailAddress || 'Akun Google')}` : 'Belum terhubung (mode lokal & tautan manual)'}</strong>
          ${state.settings.lastDriveSyncAt ? ` · Sinkronisasi terakhir: ${new Date(state.settings.lastDriveSyncAt).toLocaleString('id-ID')}` : ''}
        </p>

        <div class="field" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border-subtle);gap:8px;">
          <strong style="font-size:0.95rem;">Sinkronisasi Cloud 24/7 Antar Perangkat (Google Sheets &amp; Drive Server-Side)</strong>
          <p class="field-hint" style="margin:0;">
            Dengan alur OAuth2 Server-Side (sama seperti WorkLog Assistant), semua perangkat (HP Suami, HP Istri, Laptop) dan Bot Telegram langsung membaca &amp; menulis ke Google Sheets + Google Drive yang sama secara otomatis 24/7 tanpa token kedaluwarsa.
          </p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="button" class="btn btn-primary" id="btn-connect-google-cloud-247">Hubungkan Google Cloud 24/7</button>
            <button type="button" class="btn btn-secondary" id="btn-test-google-cloud-247">Test Koneksi &amp; Sinkron Sekarang</button>
          </div>
          <p id="google-cloud-247-feedback" class="field-hint" style="margin:0;" aria-live="polite"></p>
        </div>
      </section>

      <section class="panel-card" aria-labelledby="telegram-ai-heading">
        <div>
          <h2 id="telegram-ai-heading">Bot Telegram Keluarga &amp; Gemini AI (Opsional)</h2>
          <p class="panel-desc">
            Gunakan chat santai di Bot Telegram untuk mencatat pengeluaran (<code>"beli bensin 50rb"</code>), mengunggah foto/PDF dokumen (caption <code>"Kartu Keluarga"</code>), menyimpan Core Memory, atau meminta rekap (<code>"rekap hari ini"</code>) langsung dari Telegram.
          </p>
        </div>

        <details class="guide-details">
          <summary>Panduan lengkap perintah santai Bot Telegram &amp; alur otomatis ke Drive/Sheet</summary>
          <ol>
            <li>Buat bot di <strong>@BotFather</strong> dan dapatkan Token + Chat/Group ID.</li>
            <li>Catat pengeluaran/pemasukan santai: <span class="mono-chip">beli bensin 50rb</span>, <span class="mono-chip">bayar listrik 350rb</span>, atau <span class="mono-chip">gaji masuk 7jt</span>.</li>
            <li>Upload foto/PDF dokumen: kirim file dengan caption <span class="mono-chip">Kartu Keluarga</span> atau <span class="mono-chip">STNK motor</span>. Bot otomatis memilihkan ruangan &amp; mengunggahnya ke Google Drive (jika Google terhubung).</li>
            <li>Simpan kenangan/catatan/rencana: kirim foto ber-caption <span class="mono-chip">kenangan: liburan keluarga</span>, atau teks <span class="mono-chip">catatan: Wi-Fi | sandi123</span>, <span class="mono-chip">rencana jalan ke Bandung 2026-12-20 3jt</span>, <span class="mono-chip">target dana anak 20jt</span>.</li>
            <li>Minta laporan langsung di Telegram: ketik <span class="mono-chip">rekap hari ini</span>, <span class="mono-chip">rekap bulan ini</span>, <span class="mono-chip">tagihan</span>, <span class="mono-chip">cari paspor</span>, atau <span class="mono-chip">bantuan</span>.</li>
          </ol>
        </details>

        <form id="telegram-ai-form" class="form-grid-2">
          <div class="field">
            <label for="setting-tg-token">Telegram Bot Token</label>
            <input
              id="setting-tg-token"
              type="password"
              autocomplete="off"
              placeholder="123456:ABC-DEF..."
              value="${escapeHtml(state.settings.telegramBotToken || '')}"
            >
          </div>
          <div class="field">
            <label for="setting-tg-chat-id">Telegram Chat / Group ID</label>
            <input
              id="setting-tg-chat-id"
              type="text"
              placeholder="Contoh: 123456789 atau -100..."
              value="${escapeHtml(state.settings.telegramChatId || '')}"
            >
          </div>
          <div class="field">
            <label for="setting-tg-husband-id">Telegram User ID Pak Suami (Opsional)</label>
            <input
              id="setting-tg-husband-id"
              type="text"
              placeholder="Cek angka ID di @userinfobot"
              value="${escapeHtml(state.settings.tgHusbandUserId || '')}"
            >
          </div>
          <div class="field">
            <label for="setting-tg-wife-id">Telegram User ID Bu Istri (Opsional)</label>
            <input
              id="setting-tg-wife-id"
              type="text"
              placeholder="Cek angka ID di @userinfobot"
              value="${escapeHtml(state.settings.tgWifeUserId || '')}"
            >
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="setting-gemini-key">Gemini API Key (Opsional, untuk Analisis &amp; Saran AI mendalam)</label>
            <input
              id="setting-gemini-key"
              type="password"
              autocomplete="off"
              placeholder="AIzaSy..."
              value="${escapeHtml(state.settings.geminiApiKey || '')}"
            >
          </div>
          <div class="field" style="grid-column:1 / -1;gap:6px;">
            <label class="checkbox-label">
              <input type="checkbox" id="setting-tg-auto-poll" ${state.settings.tgAutoPoll ? 'checked' : ''}>
              <span>Aktifkan Bot Telegram Otomatis saat RUMAHKU dibuka (cek &amp; balas pesan tiap 12 detik)</span>
            </label>
            <label class="checkbox-label">
              <input type="checkbox" id="setting-tg-auto-drive" ${state.settings.tgAutoDrive !== false ? 'checked' : ''}>
              <span>Otomatis unggah file/foto dari Telegram ke Google Drive (saat Google terhubung)</span>
            </label>
            <label class="checkbox-label">
              <input type="checkbox" id="setting-tg-auto-sheet" ${state.settings.tgAutoSheet !== false ? 'checked' : ''}>
              <span>Otomatis rapikan &amp; sinkronkan catatan Telegram ke Google Sheet (saat Google terhubung)</span>
            </label>
          </div>

          <div class="field" style="grid-column:1 / -1;margin-top:8px;padding-top:12px;border-top:1px solid var(--border-subtle);gap:10px;">
            <strong style="font-size:0.95rem;">Pengingat Otomatis Terjadwal ke Telegram</strong>
            <p class="field-hint" style="margin:0;">Bot akan mengecek otomatis tiap menit dan mengirim pengingat ke HP Bu Istri &amp; Pak Suami tanpa perlu ditanya (maks. 1x per jadwal per hari).</p>

            <label class="checkbox-label">
              <input type="checkbox" id="setting-rem-meal-enabled" ${state.settings.remMealEnabled !== false ? 'checked' : ''}>
              <span>Pengingat jadwal makan &amp; anti-GERD Bu Istri (bila belum tercatat)</span>
            </label>
            <div class="form-grid-3" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;">
              <div class="field">
                <label for="setting-rem-breakfast">Jam Sarapan</label>
                <input id="setting-rem-breakfast" type="time" value="${escapeHtml(state.settings.remBreakfastTime || '08:30')}">
              </div>
              <div class="field">
                <label for="setting-rem-lunch">Jam Makan Siang</label>
                <input id="setting-rem-lunch" type="time" value="${escapeHtml(state.settings.remLunchTime || '13:00')}">
              </div>
              <div class="field">
                <label for="setting-rem-dinner">Jam Makan Malam</label>
                <input id="setting-rem-dinner" type="time" value="${escapeHtml(state.settings.remDinnerTime || '19:30')}">
              </div>
            </div>

            <div class="form-grid-2">
              <div class="field">
                <label class="checkbox-label">
                  <input type="checkbox" id="setting-rem-workout-enabled" ${state.settings.remWorkoutEnabled !== false ? 'checked' : ''}>
                  <span>Pengingat aktivitas / olahraga (bila belum aktif 2 hari)</span>
                </label>
                <input id="setting-rem-workout-time" type="time" value="${escapeHtml(state.settings.remWorkoutTime || '17:00')}" aria-label="Jam pengingat olahraga">
              </div>
              <div class="field">
                <label class="checkbox-label">
                  <input type="checkbox" id="setting-rem-daily-summary-enabled" ${state.settings.remDailySummaryEnabled !== false ? 'checked' : ''}>
                  <span>Rekap harian lengkap (makan, kalori, olahraga &amp; kas)</span>
                </label>
                <input id="setting-rem-daily-summary-time" type="time" value="${escapeHtml(state.settings.remDailySummaryTime || '21:00')}" aria-label="Jam rekap harian lengkap">
              </div>
            </div>

            <div class="form-grid-2">
              <div class="field">
                <label class="checkbox-label">
                  <input type="checkbox" id="setting-rem-finance-enabled" ${state.settings.remFinanceEnabled !== false ? 'checked' : ''}>
                  <span>Rekap keuangan harian otomatis</span>
                </label>
                <input id="setting-rem-finance-time" type="time" value="${escapeHtml(state.settings.remFinanceTime || '20:30')}" aria-label="Jam rekap keuangan harian">
              </div>
              <div class="field">
                <label class="checkbox-label">
                  <input type="checkbox" id="setting-rem-digest-enabled" ${state.settings.remDigestEnabled !== false ? 'checked' : ''}>
                  <span>Pengingat pagi H-7 (servis, pajak, tagihan &amp; dokumen)</span>
                </label>
                <input id="setting-rem-digest-time" type="time" value="${escapeHtml(state.settings.remDigestTime || '08:00')}" aria-label="Jam pengingat pagi H-7">
              </div>
            </div>
          </div>

          <div class="field" style="grid-column:1 / -1;margin-top:8px;padding-top:12px;border-top:1px solid var(--border-subtle);gap:10px;">
            <strong style="font-size:0.95rem;">Webhook 24/7 (Netlify)</strong>
            <p class="field-hint" style="margin:0;">
              Status: <strong>${state.settings.tgWebhookEnabled ? 'Aktif (Balas Otomatis 24/7)' : 'Nonaktif (Mode Polling)'}</strong>.
              Saat Webhook 24/7 aktif di Netlify, bot langsung membalas chat kapan saja meski dashboard ditutup. Catatan yang masuk disimpan di antrean server lalu otomatis tersinkron saat dashboard dibuka.
            </p>
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              <button type="button" class="btn btn-primary" id="btn-enable-tg-webhook">Aktifkan Webhook 24/7</button>
              <button type="button" class="btn btn-secondary" id="btn-check-tg-webhook">Cek Status Webhook</button>
              <button type="button" class="btn btn-ghost" id="btn-disable-tg-webhook">Nonaktifkan Webhook</button>
            </div>
            <p id="tg-webhook-feedback" class="field-hint" style="margin:0;" aria-live="polite"></p>
          </div>

          <div style="grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:10px;">
            <button type="submit" class="btn btn-primary">Simpan Telegram &amp; Pengingat</button>
            <button type="button" class="btn btn-secondary" id="btn-test-telegram">Uji Kirim Pesan Telegram</button>
            <button type="button" class="btn btn-secondary" id="btn-run-auto-reminders-now">Cek &amp; Kirim Pengingat Sekarang</button>
            <button type="button" class="btn btn-ghost" id="btn-pull-telegram-settings">Tarik &amp; Proses Telegram Sekarang</button>
          </div>
        </form>
      </section>

      <section class="panel-card" aria-labelledby="pin-settings-heading">
        <div>
          <h2 id="pin-settings-heading">Kunci Pintu Rumah (PIN Lokal)</h2>
          <p class="panel-desc">
            PIN di-hash secara lokal di peramban Anda menggunakan PBKDF2-SHA256. ${hasPin ? 'Kunci PIN saat ini AKTIF.' : 'Saat ini pintu terbuka tanpa PIN.'}
          </p>
        </div>

        <form id="pin-settings-form" class="form-grid-2">
          ${
            hasPin
              ? `<div class="field">
                   <label for="pin-current">PIN Saat Ini</label>
                   <input id="pin-current" type="password" inputmode="numeric" maxlength="8" placeholder="PIN lama">
                 </div>`
              : ''
          }
          <div class="field">
            <label for="pin-new">${hasPin ? 'PIN Baru (4-8 digit)' : 'Buat PIN Baru (4-8 digit)'}</label>
            <input id="pin-new" type="password" inputmode="numeric" maxlength="8" placeholder="Contoh: 2580">
          </div>
          <div class="field">
            <label for="pin-autolock">Kunci Otomatis Jika Tidak Aktif</label>
            <select id="pin-autolock">
              <option value="0" ${Number(state.settings.autoLockMinutes) === 0 ? 'selected' : ''}>Tidak otomatis</option>
              <option value="1" ${Number(state.settings.autoLockMinutes) === 1 ? 'selected' : ''}>Setelah 1 menit</option>
              <option value="5" ${Number(state.settings.autoLockMinutes) === 5 ? 'selected' : ''}>Setelah 5 menit</option>
              <option value="15" ${Number(state.settings.autoLockMinutes) === 15 ? 'selected' : ''}>Setelah 15 menit</option>
            </select>
          </div>
          <div class="field field-checkbox-wrap">
            <label class="checkbox-label">
              <input type="checkbox" id="setting-privacy-mask" ${state.settings.privacyMaskDefault !== false ? 'checked' : ''}>
              <span>Sensor nomor dokumen secara bawaan</span>
            </label>
          </div>
          <div style="grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:10px;">
            <button type="submit" class="btn btn-primary">${hasPin ? 'Simpan PIN & Keamanan' : 'Aktifkan Kunci PIN'}</button>
            ${
              hasPin
                ? `<button type="button" class="btn btn-danger" id="btn-remove-pin">Nonaktifkan PIN</button>`
                : ''
            }
            ${
              !['localhost', '127.0.0.1'].includes(window.location.hostname)
                ? `<a href="/__auth/logout" class="btn btn-ghost">Keluar Sesi Web</a>`
                : ''
            }
          </div>
        </form>
      </section>

      <section class="panel-card" aria-labelledby="backup-settings-heading">
        <div>
          <h2 id="backup-settings-heading">Cadangan &amp; Pemulihan Data Rumah (JSON)</h2>
          <p class="panel-desc">
            Mencakup seluruh ruangan, dokumen, profil keluarga, keuangan, tagihan rutin, rencana jalan-jalan, goals, catatan, dan core memory.
          </p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
          <button type="button" class="btn btn-secondary" id="btn-export-catalog">
            ${getIcon('download', 18)}
            <span>Ekspor Katalog (Ringan)</span>
          </button>
          <button type="button" class="btn btn-secondary" id="btn-export-full">
            ${getIcon('download', 18)}
            <span>Ekspor Lengkap + File &amp; Foto Lokal</span>
          </button>
          <label class="btn btn-ghost" for="input-import-vault">
            ${getIcon('upload', 18)}
            <span>Impor File Cadangan (.json)</span>
          </label>
          <input id="input-import-vault" type="file" accept=".json,application/json" class="sr-only">
        </div>
      </section>

      <section class="panel-card" aria-labelledby="rooms-settings-heading">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
          <div>
            <h2 id="rooms-settings-heading">Kelola Ruangan Rumah</h2>
            <p class="panel-desc">Ubah nama, deskripsi, ikon, atau urutan ruangan di denah rumah Anda.</p>
          </div>
          <button type="button" class="btn btn-primary btn-compact" data-action="open-add-room">
            ${getIcon('plus', 16)}
            <span>Tambah Ruangan</span>
          </button>
        </div>
        <div class="alert-list">
          ${state.rooms
            .map((room, idx) => {
              const count = state.documents.filter((d) => d.roomId === room.id).length;
              const isCustom = ![
                'meja-kerja',
                'laci-keuangan',
                'lemari-properti',
                'kotak-medis',
                'rak-arsip'
              ].includes(room.id);
              return `
                <div class="alert-row">
                  <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                    <span class="room-door-icon">${getIcon(room.icon || 'custom', 20)}</span>
                    <div class="alert-row-info">
                      <span class="alert-row-title">${escapeHtml(room.name)}</span>
                      <span class="alert-row-meta">${escapeHtml(room.subtitle || 'Ruangan dokumen pribadi')} · ${count} berkas</span>
                    </div>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                    <button
                      type="button"
                      class="btn btn-ghost btn-compact"
                      data-action="move-room-up"
                      data-room-id="${escapeHtml(room.id)}"
                      ${idx === 0 ? 'disabled' : ''}
                      aria-label="Naikkan urutan ${escapeHtml(room.name)}"
                    >Naik</button>
                    <button
                      type="button"
                      class="btn btn-ghost btn-compact"
                      data-action="move-room-down"
                      data-room-id="${escapeHtml(room.id)}"
                      ${idx === state.rooms.length - 1 ? 'disabled' : ''}
                      aria-label="Turunkan urutan ${escapeHtml(room.name)}"
                    >Turun</button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-compact"
                      data-action="edit-room"
                      data-room-id="${escapeHtml(room.id)}"
                    >${getIcon('edit', 16)} Ubah</button>
                    ${
                      isCustom
                        ? `<button type="button" class="btn btn-danger btn-compact" data-action="delete-room" data-room-id="${escapeHtml(room.id)}">Hapus</button>`
                        : ''
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>
    </div>
  `;
}
