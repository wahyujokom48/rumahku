import { getIcon } from './icons.js';
import { getMemberName } from './views-home.js';
import { analyzeFinances, computePocketBalances, parseGoogleSheetId } from './integrations.js';
import { analyzeDailyMeals, suggestMealVariety, analyzeMonthlyHealth } from './health.js';
import {
  ASSET_TYPE_LABELS,
  computeMaintenanceStatus,
  buildSmartRecommendation,
  formatScheduleLabel
} from './maintenance.js';
import {
  WORKOUT_TYPES,
  WORKOUT_TYPE_LABELS,
  analyzeWorkouts
} from './workout.js';
import { escapeHtml, formatDateId, formatCurrencyIdr, getLocalDateIso } from './utils.js';

function getPocketLabel(state, memberId) {
  if (!memberId || memberId === 'all') return 'Kas Bersama';
  return `Kantong ${getMemberName(state, memberId)}`;
}

export function renderKeuanganView(state) {
  const activeTab = state.financeTab || 'transaksi';
  const monthFilter = state.financeMonth || getLocalDateIso().slice(0, 7);
  const memberFilter = state.financeMember || 'all_pockets';
  const currentYear = monthFilter.slice(0, 4);

  const filtered = state.finances
    .filter((item) => {
      if (monthFilter && !(item.date || '').startsWith(monthFilter)) return false;
      if (memberFilter === 'shared' && (item.memberId || 'all') !== 'all') return false;
      if (memberFilter !== 'all_pockets' && memberFilter !== 'shared' && (item.memberId || 'all') !== memberFilter) {
        return false;
      }
      return true;
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const pocketBalances = computePocketBalances(state.finances, state.familyMembers, monthFilter);

  const totalIncome = filtered
    .filter((i) => i.type === 'income')
    .reduce((sum, i) => sum + Number(i.amount || 0), 0);
  const totalExpense = filtered
    .filter((i) => i.type === 'expense')
    .reduce((sum, i) => sum + Number(i.amount || 0), 0);
  const balance = totalIncome - totalExpense;

  const byCategory = {};
  for (const item of filtered.filter((i) => i.type === 'expense')) {
    const cat = item.category || 'Lainnya';
    byCategory[cat] = (byCategory[cat] || 0) + Number(item.amount || 0);
  }
  const categoryRows = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);

  const unpaidBillsCount = state.bills.filter((b) =>
    b.frequency === 'yearly' ? b.lastPaidYear !== currentYear : b.lastPaidMonth !== monthFilter
  ).length;

  const sheetId = parseGoogleSheetId(state.settings.financeSheetId);
  const sheetUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : '';
  const analysis = analyzeFinances(state.finances, state.bills, state.goals, monthFilter);

  return `
    <section class="room-hero">
      <div class="room-hero-left">
        <span class="room-door-icon">${getIcon('wallet', 24)}</span>
        <div>
          <h1>Keuangan Rumah &amp; Tagihan</h1>
          <p class="section-sub">Catat kas harian, pantau tagihan rutin, ekspor/rapikan ke Google Sheet, serta kirim rekap &amp; analisis ke Telegram.</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-compact" data-action="open-transfer-modal">
          <span>Transfer Kantong</span>
        </button>
        <button type="button" class="btn btn-secondary btn-compact" data-action="open-bill-modal">
          ${getIcon('checklist', 16)}
          <span>+ Tagihan Rutin</span>
        </button>
        <button type="button" class="btn btn-primary" data-action="open-finance-modal">
          ${getIcon('plus', 18)}
          <span>Catat Transaksi</span>
        </button>
      </div>
    </section>

    <div class="summary-strip" aria-label="Saldo per kantong keluarga">
      ${pocketBalances
        .filter((p, idx) => idx <= 2 || p.balance !== 0 || p.count > 0)
        .map((p) => {
          const filterVal = p.id === 'all' ? 'shared' : p.id;
          const isSelected = memberFilter === filterVal;
          return `
            <button
              type="button"
              class="summary-tile"
              style="text-align:left;border-color:${isSelected ? 'var(--accent)' : 'var(--border-subtle)'};background:${isSelected ? 'var(--accent-tint)' : 'var(--bg-surface)'};"
              data-action="select-finance-pocket"
              data-pocket-id="${escapeHtml(filterVal)}"
            >
              <span class="summary-tile-label">${escapeHtml(p.label)}</span>
              <span class="summary-tile-val">${formatCurrencyIdr(p.balance)}</span>
              <span class="section-sub" style="font-size:0.78rem;">Bulan ini: +${formatCurrencyIdr(p.monthIncome)} / -${formatCurrencyIdr(p.monthExpense)}</span>
            </button>
          `;
        })
        .join('')}
    </div>

    <div class="tabs-bar" role="tablist" aria-label="Menu keuangan rumah">
      <button type="button" role="tab" class="tab-btn" aria-selected="${activeTab === 'transaksi'}" data-action="switch-finance-tab" data-tab="transaksi">
        Transaksi &amp; Kas (${filtered.length})
      </button>
      <button type="button" role="tab" class="tab-btn" aria-selected="${activeTab === 'analisis'}" data-action="switch-finance-tab" data-tab="analisis">
        Rekap &amp; Analisis
      </button>
      <button type="button" role="tab" class="tab-btn" aria-selected="${activeTab === 'tagihan'}" data-action="switch-finance-tab" data-tab="tagihan">
        Tagihan Rutin (${unpaidBillsCount} belum lunas)
      </button>
    </div>

    <div class="toolbar">
      <div class="field" style="flex:0 1 190px;">
        <label for="finance-month-filter" class="sr-only">Filter bulan</label>
        <input id="finance-month-filter" type="month" value="${escapeHtml(monthFilter)}">
      </div>
      <label for="finance-member-filter" class="sr-only">Filter kantong kas</label>
      <select id="finance-member-filter">
        <option value="all_pockets" ${memberFilter === 'all_pockets' ? 'selected' : ''}>Semua Kantong</option>
        <option value="shared" ${memberFilter === 'shared' ? 'selected' : ''}>Kas Bersama</option>
        ${state.familyMembers
          .map(
            (m) =>
              `<option value="${escapeHtml(m.id)}" ${memberFilter === m.id ? 'selected' : ''}>Kantong ${escapeHtml(m.name)}</option>`
          )
          .join('')}
      </select>
      <button type="button" class="btn btn-secondary btn-compact" data-action="export-finance-csv">
        ${getIcon('download', 16)} Ekspor CSV
      </button>
      <button type="button" class="btn btn-secondary btn-compact" data-action="sync-finance-sheet">
        ${getIcon('cloud', 16)} Sinkron &amp; Rapikan Google Sheet
      </button>
      ${
        sheetUrl
          ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-compact">
               ${getIcon('external', 15)} Buka Sheet
             </a>`
          : ''
      }
    </div>

    ${
      activeTab === 'transaksi'
        ? `
        <div class="summary-strip">
          <div class="summary-tile">
            <span class="summary-tile-label">Pemasukan (${escapeHtml(monthFilter)})</span>
            <span class="summary-tile-val" style="color:var(--safe);">${formatCurrencyIdr(totalIncome)}</span>
          </div>
          <div class="summary-tile">
            <span class="summary-tile-label">Pengeluaran (${escapeHtml(monthFilter)})</span>
            <span class="summary-tile-val" style="color:var(--danger);">${formatCurrencyIdr(totalExpense)}</span>
          </div>
          <div class="summary-tile">
            <span class="summary-tile-label">Selisih Kas Bulan Ini</span>
            <span class="summary-tile-val">${formatCurrencyIdr(balance)}</span>
          </div>
        </div>

        ${
          categoryRows.length > 0
            ? `
            <section class="section-block">
              <div class="section-head">
                <h2>Pengeluaran per Kategori</h2>
              </div>
              <div class="panel-card">
                ${categoryRows
                  .map(([cat, val]) => {
                    const pct = totalExpense > 0 ? Math.round((val / totalExpense) * 100) : 0;
                    return `
                      <div style="display:grid;gap:6px;">
                        <div style="display:flex;justify-content:space-between;font-size:0.88rem;font-weight:600;">
                          <span>${escapeHtml(cat)}</span>
                          <span>${formatCurrencyIdr(val)} (${pct}%)</span>
                        </div>
                        <div class="progress-track">
                          <div class="progress-fill" style="width:${pct}%"></div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </section>
          `
            : ''
        }

        <section class="section-block">
          <div class="section-head">
            <h2>Riwayat Transaksi</h2>
            <span class="room-door-count">${filtered.length} catatan</span>
          </div>
          ${
            filtered.length === 0
              ? `
              <div class="state-card">
                <p class="state-title">Belum ada catatan keuangan di periode ini</p>
                <p class="state-desc">Catat pemasukan gaji, belanja dapur, tagihan rumah, atau tarik catatan dari chat Bot Telegram.</p>
                <div class="state-actions">
                  <button type="button" class="btn btn-primary" data-action="open-finance-modal">Catat Transaksi Pertama</button>
                  <button type="button" class="btn btn-secondary" data-action="pull-telegram-now">Tarik Pesan Telegram</button>
                </div>
              </div>
            `
              : `
              <div class="alert-list">
                ${filtered
                  .map(
                    (item) => `
                    <div class="alert-row">
                      <div class="alert-row-info">
                        <span class="alert-row-title">${escapeHtml(item.title)}</span>
                        <span class="alert-row-meta">${formatDateId(item.date)} · ${escapeHtml(item.category || 'Lainnya')} · <strong>${escapeHtml(getPocketLabel(state, item.memberId))}</strong></span>
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <span class="status-tag ${item.type === 'income' ? 'tag-safe' : 'tag-danger'}">
                          ${item.type === 'income' ? '+' : '-'}${formatCurrencyIdr(item.amount)}
                        </span>
                        <button type="button" class="btn btn-secondary btn-compact" data-action="edit-finance" data-finance-id="${escapeHtml(item.id)}">Ubah</button>
                        <button type="button" class="btn btn-danger btn-compact" data-action="delete-finance" data-finance-id="${escapeHtml(item.id)}">Hapus</button>
                      </div>
                    </div>
                  `
                  )
                  .join('')}
              </div>
            `
          }
        </section>
      `
        : activeTab === 'analisis'
        ? `
        <div class="summary-strip">
          <div class="summary-tile">
            <span class="summary-tile-label">Pengeluaran Hari Ini (${escapeHtml(analysis.todayIso)})</span>
            <span class="summary-tile-val">${formatCurrencyIdr(analysis.todayExpense)}</span>
          </div>
          <div class="summary-tile">
            <span class="summary-tile-label">Rata-Rata Harian Bulan Ini</span>
            <span class="summary-tile-val">${formatCurrencyIdr(analysis.dailyAvg)}</span>
          </div>
          <div class="summary-tile">
            <span class="summary-tile-label">Perbandingan Bulan Lalu</span>
            <span class="summary-tile-val">${
              analysis.prevMonthDeltaPct === null
                ? 'Belum ada data pembanding'
                : `${analysis.prevMonthDeltaPct > 0 ? '+' : ''}${analysis.prevMonthDeltaPct}%`
            }</span>
          </div>
        </div>

        <section class="section-block">
          <div class="panel-card">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
              <div>
                <h2>Ringkasan &amp; Saran Pengeluaran Otomatis</h2>
                <p class="panel-desc">Dihitung langsung dari catatan transaksi nyata Anda bulan ${escapeHtml(analysis.targetMonth)}.</p>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <button type="button" class="btn btn-primary btn-compact" data-action="send-rekap-telegram">
                  Kirim Rekap ke Telegram
                </button>
                <button type="button" class="btn btn-secondary btn-compact" data-action="pull-telegram-now">
                  Tarik Pesan Telegram
                </button>
              </div>
            </div>

            <div class="alert-list">
              ${analysis.recommendations
                .map(
                  (rec) => `
                  <div class="alert-row">
                    <span>${escapeHtml(rec)}</span>
                  </div>
                `
                )
                .join('')}
            </div>

            <div style="border-top:1px solid var(--border-subtle);padding-top:12px;display:grid;gap:10px;">
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
                <div>
                  <h3>Analisis Mendalam AI (Gemini API Opsional)</h3>
                  <p class="section-sub">Gunakan Gemini API Key Anda di Pengaturan, atau salin ringkasan prompt untuk ditempel ke AI pilihan Anda.</p>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                  <button type="button" class="btn btn-secondary btn-compact" data-action="copy-ai-prompt">
                    ${getIcon('copy', 15)} Salin Prompt Rekap
                  </button>
                  <button type="button" class="btn btn-primary btn-compact" data-action="run-gemini-advice">
                    Minta Saran Gemini AI
                  </button>
                </div>
              </div>
              ${
                state.aiFinanceAdvice
                  ? `<div class="ai-advice-box">${escapeHtml(state.aiFinanceAdvice)}</div>`
                  : ''
              }
            </div>
          </div>
        </section>
      `
        : `
        <section class="section-block">
          <div class="section-head">
            <div>
              <h2>Daftar Tagihan Rutin &amp; Servis Rumah</h2>
              <p class="section-sub">Tandai lunas untuk bulan ${escapeHtml(monthFilter)} (atau tahun ${escapeHtml(currentYear)} untuk jadwal tahunan).</p>
            </div>
            <button type="button" class="btn btn-primary btn-compact" data-action="open-bill-modal">
              ${getIcon('plus', 16)} Tambah Tagihan
            </button>
          </div>
          ${
            state.bills.length === 0
              ? `
              <div class="state-card">
                <p class="state-title">Belum ada tagihan rutin yang dicatat</p>
                <p class="state-desc">Tambahkan tagihan bulanan seperti Listrik PLN, Air, Wi-Fi, SPP Anak, atau jadwal servis AC/kendaraan tahunan.</p>
                <button type="button" class="btn btn-primary" data-action="open-bill-modal">Tambah Tagihan Pertama</button>
              </div>
            `
              : `
              <div class="alert-list">
                ${state.bills
                  .map((bill) => {
                    const isPaid =
                      bill.frequency === 'yearly'
                        ? bill.lastPaidYear === currentYear
                        : bill.lastPaidMonth === monthFilter;
                    return `
                      <div class="alert-row">
                        <div class="alert-row-info">
                          <span class="alert-row-title">${escapeHtml(bill.title)}</span>
                          <span class="alert-row-meta">
                            ${formatCurrencyIdr(bill.amount)} · ${bill.frequency === 'yearly' ? 'Tahunan' : 'Bulanan'}
                            ${bill.dueDay ? ` · Jatuh tempo tgl ${escapeHtml(bill.dueDay)}` : ''} · ${escapeHtml(bill.category || 'Tagihan Rumah')}
                          </span>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="status-tag ${isPaid ? 'tag-safe' : 'tag-warn'}">
                            ${isPaid ? 'Lunas Periode Ini' : 'Belum Lunas'}
                          </span>
                          <button
                            type="button"
                            class="btn ${isPaid ? 'btn-ghost' : 'btn-primary'} btn-compact"
                            data-action="toggle-bill-paid"
                            data-bill-id="${escapeHtml(bill.id)}"
                          >
                            ${isPaid ? 'Batalkan Lunas' : 'Tandai Lunas'}
                          </button>
                          <button type="button" class="btn btn-secondary btn-compact" data-action="edit-bill" data-bill-id="${escapeHtml(bill.id)}">Ubah</button>
                          <button type="button" class="btn btn-danger btn-compact" data-action="delete-bill" data-bill-id="${escapeHtml(bill.id)}">Hapus</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
          }
        </section>
      `
    }
  `;
}

export function renderJalanView(state) {
  const sorted = [...state.trips].sort((a, b) =>
    (a.startDate || '9999').localeCompare(b.startDate || '9999')
  );

  return `
    <section class="room-hero">
      <div class="room-hero-left">
        <span class="room-door-icon">${getIcon('compass', 24)}</span>
        <div>
          <h1>Rencana Jalan-Jalan Rumah</h1>
          <p class="section-sub">Rencanakan liburan keluarga, anggaran, daftar barang bawaan, dan ekspor tanggal ke kalender.</p>
        </div>
      </div>
      <button type="button" class="btn btn-primary" data-action="open-trip-modal">
        ${getIcon('plus', 18)}
        <span>Buat Rencana Jalan-Jalan</span>
      </button>
    </section>

    ${
      sorted.length === 0
        ? `
        <div class="state-card">
          <p class="state-title">Belum ada rencana jalan-jalan</p>
          <p class="state-desc">Tambahkan destinasi liburan keluarga, tanggal berangkat, perkiraan biaya, dan checklist perlengkapan anak/keluarga.</p>
          <button type="button" class="btn btn-primary" data-action="open-trip-modal">Buat Rencana Pertama</button>
        </div>
      `
        : `<div class="docs-grid" style="margin-top:16px;">
            ${sorted
              .map((trip) => {
                const statusTag =
                  trip.status === 'selesai'
                    ? { label: 'Selesai', cls: 'tag-safe' }
                    : trip.status === 'siap'
                    ? { label: 'Siap Berangkat', cls: 'tag-accent' }
                    : { label: 'Rencana', cls: 'tag-warn' };
                const packing = Array.isArray(trip.packingList) ? trip.packingList : [];
                return `
                  <article class="doc-card">
                    <div class="doc-card-head">
                      <h3>${escapeHtml(trip.title)}</h3>
                      <span class="status-tag ${statusTag.cls}">${statusTag.label}</span>
                    </div>
                    <div class="doc-badges">
                      ${trip.startDate ? `<span class="status-tag tag-neutral">${formatDateId(trip.startDate)}${trip.endDate ? ` s/d ${formatDateId(trip.endDate)}` : ''}</span>` : ''}
                      ${trip.budget ? `<span class="status-tag tag-neutral">Anggaran: ${formatCurrencyIdr(trip.budget)}</span>` : ''}
                    </div>
                    ${trip.notes ? `<p class="section-sub">${escapeHtml(trip.notes)}</p>` : ''}
                    ${
                      packing.length > 0
                        ? `<div style="display:grid;gap:4px;">
                             <p class="meta-label">Checklist Bawaan (${packing.filter((p) => p.done).length}/${packing.length})</p>
                             ${packing
                               .map(
                                 (item, idx) => `
                                 <label class="checklist-item-row">
                                   <input type="checkbox" data-action="toggle-trip-item" data-trip-id="${escapeHtml(trip.id)}" data-item-index="${idx}" ${item.done ? 'checked' : ''}>
                                   <span class="${item.done ? 'checklist-item-done' : ''}">${escapeHtml(item.text)}</span>
                                 </label>
                               `
                               )
                               .join('')}
                           </div>`
                        : ''
                    }
                    <div class="doc-card-foot">
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        ${
                          trip.startDate
                            ? `<button type="button" class="btn btn-ghost btn-compact" data-action="export-trip-ics" data-trip-id="${escapeHtml(trip.id)}">${getIcon('calendar', 15)} .ics</button>`
                            : ''
                        }
                        <button type="button" class="btn btn-secondary btn-compact" data-action="edit-trip" data-trip-id="${escapeHtml(trip.id)}">Ubah</button>
                      </div>
                      <button type="button" class="btn btn-danger btn-compact" data-action="delete-trip" data-trip-id="${escapeHtml(trip.id)}">Hapus</button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`
    }
  `;
}

export function renderGoalsView(state) {
  const sorted = [...state.goals].sort((a, b) =>
    (a.deadline || '9999').localeCompare(b.deadline || '9999')
  );

  return `
    <section class="room-hero">
      <div class="room-hero-left">
        <span class="room-door-icon">${getIcon('target', 24)}</span>
        <div>
          <h1>Goals &amp; Impian Rumah</h1>
          <p class="section-sub">Pantau target tabungan keluarga, pendidikan anak, renovasi rumah, atau tambah progres langsung dari kartu.</p>
        </div>
      </div>
      <button type="button" class="btn btn-primary" data-action="open-goal-modal">
        ${getIcon('plus', 18)}
        <span>Tambah Goal Baru</span>
      </button>
    </section>

    ${
      sorted.length === 0
        ? `
        <div class="state-card">
          <p class="state-title">Belum ada goal keluarga yang dicatat</p>
          <p class="state-desc">Tetapkan target bersama untuk rumah, tabungan darurat, pendidikan anak, atau rencana jangka panjang.</p>
          <button type="button" class="btn btn-primary" data-action="open-goal-modal">Buat Goal Pertama</button>
        </div>
      `
        : `<div class="docs-grid" style="margin-top:16px;">
            ${sorted
              .map((goal) => {
                const target = Math.max(1, Number(goal.target || 1));
                const current = Math.max(0, Number(goal.current || 0));
                const pct = Math.min(100, Math.round((current / target) * 100));
                const stepAmount = goal.unit === 'idr' ? 100000 : goal.unit === 'percent' ? 10 : 1;
                const stepLabel = goal.unit === 'idr' ? '+Rp 100rb' : goal.unit === 'percent' ? '+10%' : '+1';
                const formatVal = (v) =>
                  goal.unit === 'idr'
                    ? formatCurrencyIdr(v)
                    : goal.unit === 'percent'
                    ? `${v}%`
                    : `${v} langkah`;
                return `
                  <article class="doc-card">
                    <div class="doc-card-head">
                      <h3>${escapeHtml(goal.title)}</h3>
                      <span class="status-tag ${pct >= 100 ? 'tag-safe' : 'tag-accent'}">${pct}%</span>
                    </div>
                    <div class="doc-badges">
                      <span class="status-tag tag-neutral">${escapeHtml(getMemberName(state, goal.memberId))}</span>
                      ${goal.deadline ? `<span class="status-tag tag-neutral">Target ${formatDateId(goal.deadline)}</span>` : ''}
                    </div>
                    <div class="progress-track">
                      <div class="progress-fill" style="width:${pct}%"></div>
                    </div>
                    <p class="section-sub"><strong>${formatVal(current)}</strong> dari ${formatVal(target)}</p>
                    ${goal.notes ? `<p class="section-sub">${escapeHtml(goal.notes)}</p>` : ''}
                    <div class="doc-card-foot">
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary btn-compact" data-action="bump-goal-progress" data-goal-id="${escapeHtml(goal.id)}" data-step="${stepAmount}">
                          ${stepLabel}
                        </button>
                        <button type="button" class="btn btn-secondary btn-compact" data-action="edit-goal" data-goal-id="${escapeHtml(goal.id)}">Ubah</button>
                      </div>
                      <button type="button" class="btn btn-danger btn-compact" data-action="delete-goal" data-goal-id="${escapeHtml(goal.id)}">Hapus</button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`
    }
  `;
}

export function renderCatatanKenanganView(state, memoryPhotoUrls) {
  const activeTab = state.lifeTab === 'notes' ? 'notes' : 'memories';
  const q = (state.lifeSearch || '').trim().toLowerCase();
  const memberFilter = state.lifeMemberFilter || 'all';

  const memories = [...state.memories]
    .filter((m) => {
      if (memberFilter !== 'all' && (m.memberId || 'all') !== memberFilter) return false;
      if (!q) return true;
      return [m.title, m.location, m.story, getMemberName(state, m.memberId)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const notes = [...state.notes]
    .filter((n) => {
      if (!state.showPrivate && n.isPrivate) return false;
      if (memberFilter !== 'all' && (n.memberId || 'all') !== memberFilter) return false;
      if (!q) return true;
      return [n.title, n.category, n.body, getMemberName(state, n.memberId)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });

  // Group Core Memories by year so family milestones read like a chronological album.
  const memoriesByYear = new Map();
  for (const mem of memories) {
    const yr = (mem.date || '').slice(0, 4) || 'Lainnya';
    if (!memoriesByYear.has(yr)) memoriesByYear.set(yr, []);
    memoriesByYear.get(yr).push(mem);
  }

  return `
    <section class="room-hero">
      <div class="room-hero-left">
        <span class="room-door-icon">${getIcon(activeTab === 'memories' ? 'heart' : 'note', 24)}</span>
        <div>
          <h1>Catatan Rumah &amp; Core Memory</h1>
          <p class="section-sub">Simpan kenangan inti berfoto bersama keluarga (dikelompokkan per tahun) serta catatan bebas apa pun.</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary" data-action="open-note-modal">
          ${getIcon('plus', 18)}
          <span>Tulis Catatan</span>
        </button>
        <button type="button" class="btn btn-primary" data-action="open-memory-modal">
          ${getIcon('heart', 18)}
          <span>Simpan Core Memory</span>
        </button>
      </div>
    </section>

    <div class="tabs-bar" role="tablist" aria-label="Pilih arsip kenangan atau catatan">
      <button
        type="button"
        role="tab"
        id="tab-memories"
        class="tab-btn"
        aria-selected="${activeTab === 'memories'}"
        data-action="switch-life-tab"
        data-tab="memories"
      >
        Core Memory (${state.memories.length})
      </button>
      <button
        type="button"
        role="tab"
        id="tab-notes"
        class="tab-btn"
        aria-selected="${activeTab === 'notes'}"
        data-action="switch-life-tab"
        data-tab="notes"
      >
        Catatan Bebas (${notes.length})
      </button>
    </div>

    <div class="toolbar">
      <div class="search-input-wrap">
        <span class="search-icon">${getIcon('search', 18)}</span>
        <label for="life-search-input" class="sr-only">Cari catatan atau kenangan</label>
        <input
          id="life-search-input"
          type="search"
          placeholder="Cari momen, lokasi, judul catatan, atau kata kunci..."
          value="${escapeHtml(state.lifeSearch || '')}"
        >
      </div>
      <label for="life-member-filter" class="sr-only">Filter anggota keluarga</label>
      <select id="life-member-filter">
        <option value="all" ${memberFilter === 'all' ? 'selected' : ''}>Semua Anggota</option>
        ${state.familyMembers
          .map(
            (m) =>
              `<option value="${escapeHtml(m.id)}" ${memberFilter === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
          )
          .join('')}
      </select>
    </div>

    ${
      activeTab === 'memories'
        ? memories.length === 0
          ? `
          <div class="state-card">
            <p class="state-title">Belum ada Core Memory yang tersimpan</p>
            <p class="state-desc">Abadikan momen spesial bersama istri dan anak beserta cerita dan fotonya agar selalu terjaga.</p>
            <button type="button" class="btn btn-primary" data-action="open-memory-modal">Simpan Core Memory Pertama</button>
          </div>
        `
          : Array.from(memoriesByYear.entries())
              .map(
                ([year, list]) => `
              <div class="year-divider">
                <h2>Tahun ${escapeHtml(year)}</h2>
                <span class="room-door-count">${list.length} momen</span>
              </div>
              <div class="docs-grid">
                ${list
                  .map((mem) => {
                    const photoUrl = memoryPhotoUrls[mem.id] || '';
                    return `
                      <article class="memory-card">
                        ${
                          photoUrl
                            ? `<div class="memory-photo-wrap"><img src="${photoUrl}" alt="Foto kenangan ${escapeHtml(mem.title)}"></div>`
                            : ''
                        }
                        <div class="memory-body">
                          <div class="doc-card-head">
                            <h3>${escapeHtml(mem.title)}</h3>
                            <span class="status-tag tag-accent">${formatDateId(mem.date)}</span>
                          </div>
                          <div class="doc-badges">
                            <span class="status-tag tag-neutral">${escapeHtml(getMemberName(state, mem.memberId))}</span>
                            ${mem.location ? `<span class="status-tag tag-neutral">${escapeHtml(mem.location)}</span>` : ''}
                            ${mem.driveFileId ? `<span class="status-tag tag-safe">Foto di Drive</span>` : ''}
                          </div>
                          <p class="section-sub" style="white-space:pre-line;">${escapeHtml(mem.story)}</p>
                          ${
                            mem.driveUrl
                              ? `<a href="${escapeHtml(mem.driveUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-compact">${getIcon('external', 15)} Buka di Google Drive</a>`
                              : ''
                          }
                          <div class="doc-card-foot">
                            <button type="button" class="btn btn-secondary btn-compact" data-action="edit-memory" data-memory-id="${escapeHtml(mem.id)}">Ubah</button>
                            <button type="button" class="btn btn-danger btn-compact" data-action="delete-memory" data-memory-id="${escapeHtml(mem.id)}">Hapus</button>
                          </div>
                        </div>
                      </article>
                    `;
                  })
                  .join('')}
              </div>
            `
              )
              .join('')
        : notes.length === 0
        ? `
        <div class="state-card">
          <p class="state-title">Belum ada catatan rumah</p>
          <p class="state-desc">Catat hal kecil sampai penting: ukuran baju anak, kata sandi Wi-Fi, jadwal imunisasi, atau resep masakan keluarga.</p>
          <button type="button" class="btn btn-primary" data-action="open-note-modal">Tulis Catatan Pertama</button>
        </div>
      `
        : `<div class="docs-grid" style="margin-top:16px;">
            ${notes
              .map(
                (note) => `
                <article class="doc-card">
                  <div class="doc-card-head">
                    <h3>${escapeHtml(note.title)}</h3>
                    ${note.pinned ? `<span class="status-tag tag-accent">${getIcon('pin', 13)} Disematkan</span>` : ''}
                  </div>
                  <div class="doc-badges">
                    ${note.category ? `<span class="status-tag tag-neutral">${escapeHtml(note.category)}</span>` : ''}
                    <span class="status-tag tag-neutral">${escapeHtml(getMemberName(state, note.memberId))}</span>
                    ${note.isPrivate ? `<span class="status-tag tag-warn">Khusus Pribadi</span>` : ''}
                  </div>
                  <p class="section-sub" style="white-space:pre-line;">${escapeHtml(note.body)}</p>
                  <div class="doc-card-foot">
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn btn-ghost btn-compact" data-action="copy-note" data-note-id="${escapeHtml(note.id)}">
                        ${getIcon('copy', 15)} Salin Isi
                      </button>
                      <button type="button" class="btn btn-secondary btn-compact" data-action="edit-note" data-note-id="${escapeHtml(note.id)}">Ubah</button>
                    </div>
                    <button type="button" class="btn btn-danger btn-compact" data-action="delete-note" data-note-id="${escapeHtml(note.id)}">Hapus</button>
                  </div>
                </article>
              `
              )
              .join('')}
          </div>`
    }
  `;
}

const HEALTH_KIND_LABELS = {
  sakit: 'Sakit / Keluhan',
  gerd: 'GERD / Lambung',
  kontrol: 'Kontrol / Imunisasi',
  obat: 'Obat / Vitamin'
};

const HEALTH_SEVERITY_LABELS = {
  ringan: 'Ringan',
  sedang: 'Sedang',
  perlu_dokter: 'Perlu Dokter'
};

export function renderKesehatanMakanView(state) {
  const activeTab = state.healthTab || 'makan';
  const dateIso = state.mealDate || getLocalDateIso();
  const monthStr = state.healthMonth || getLocalDateIso().slice(0, 7);

  const mealAnalysis = analyzeDailyMeals(state.meals, state.familyMembers, dateIso, state.workouts || []);
  const variety = suggestMealVariety(state.meals);
  const healthAnalysis = analyzeMonthlyHealth(state.healthLogs, state.familyMembers, monthStr);

  const sheetId = parseGoogleSheetId(state.settings.financeSheetId);
  const sheetUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : '';
  const gerdAlertsCount = mealAnalysis.anyMissedAlerts.length;

  return `
    <section class="room-hero">
      <div class="room-hero-left">
        <span class="room-door-icon">${getIcon('medical', 24)}</span>
        <div>
          <h1>Makan, Kalori, GERD &amp; Kesehatan</h1>
          <p class="section-sub">Pantau asupan harian keluarga, pengingat jadwal makan prioritas GERD Bu Istri, saran variasi menu, dan riwayat kesehatan bulanan.</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a href="#keluarga" class="btn btn-ghost btn-compact">
          <span>Atur BB/TB &amp; Kalori</span>
        </a>
        <button type="button" class="btn btn-secondary btn-compact" data-action="open-health-modal">
          ${getIcon('medical', 16)}
          <span>+ Catat Kesehatan</span>
        </button>
        <button type="button" class="btn btn-primary" data-action="open-meal-modal">
          ${getIcon('plus', 18)}
          <span>Catat Makan</span>
        </button>
      </div>
    </section>

    <div class="tab-bar" role="tablist" aria-label="Bagian makan dan kesehatan">
      <button type="button" role="tab" class="tab-btn" data-action="set-health-tab" data-tab="makan" aria-selected="${activeTab === 'makan'}">
        Makan, Kalori &amp; GERD (${mealAnalysis.todayMeals.length})
      </button>
      <button type="button" role="tab" class="tab-btn" data-action="set-health-tab" data-tab="sakit" aria-selected="${activeTab === 'sakit'}">
        Kesehatan Bulanan (${healthAnalysis.monthLogs.length})
      </button>
    </div>

    ${
      activeTab === 'makan'
        ? `
        <section class="filter-bar" aria-label="Kontrol catatan makan harian">
          <div class="filter-controls" style="align-items:center;">
            <label for="meal-date-filter" style="font-size:0.84rem;font-weight:600;">Tanggal</label>
            <input type="date" id="meal-date-filter" value="${escapeHtml(dateIso)}" style="width:auto;min-height:44px;">
            <button type="button" class="btn btn-secondary btn-compact" data-action="send-meal-reminder-telegram">
              Kirim Rekap &amp; Pengingat ke Telegram
            </button>
            <button type="button" class="btn btn-secondary btn-compact" data-action="sync-health-sheet">
              ${getIcon('cloud', 16)} Sinkron ke Google Sheet
            </button>
            ${
              sheetUrl
                ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-compact">${getIcon('external', 15)} Buka Sheet</a>`
                : ''
            }
          </div>
        </section>

        <div class="summary-strip" aria-label="Ringkasan kalori per anggota keluarga">
          ${mealAnalysis.perMember
            .map((row) => {
              const hasAlert = row.alerts.length > 0;
              const hasTrigger = row.gerdWarnings.length > 0;
              const profile = row.calorieProfile;
              const pctClamped = Math.min(100, Math.max(0, row.caloriePct || 0));
              const barColor =
                row.caloriePct > 105
                  ? 'var(--danger)'
                  : row.caloriePct >= 55
                  ? 'var(--safe, #2f7d4d)'
                  : 'var(--accent)';
              return `
                <div class="summary-tile" style="${hasAlert && row.isGerdPriority ? 'border-color:var(--danger);' : ''}">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="summary-label">${escapeHtml(row.member.name)}</span>
                    <div style="display:flex;gap:4px;flex-wrap:wrap;">
                      ${profile ? `<span class="status-tag ${profile.bmiTagClass}">IMT ${profile.bmi} (${profile.bmiCategory})</span>` : ''}
                      ${row.isGerdPriority ? `<span class="status-tag tag-warn">Prioritas GERD</span>` : ''}
                    </div>
                  </div>
                  <span class="summary-value">
                    ~${row.totalCalories.toLocaleString('id-ID')}${row.targetCalories > 0 ? ` <small style="font-size:0.75rem;font-weight:500;color:var(--ink-muted);">/ ${row.targetCalories.toLocaleString('id-ID')} kkal</small>` : ' kkal'}
                  </span>
                  ${
                    row.targetCalories > 0
                      ? `<div class="progress-track" style="margin:6px 0 4px;" aria-label="Pemenuhan kalori ${row.caloriePct} persen">
                           <div class="progress-fill" style="width:${pctClamped}%;background:${barColor};"></div>
                         </div>
                         <span class="field-hint">
                           ${row.caloriePct}% target · ${row.remainingCalories >= 0 ? `sisa ${row.remainingCalories.toLocaleString('id-ID')} kkal` : `lebih ${Math.abs(row.remainingCalories).toLocaleString('id-ID')} kkal`}
                           ${row.burnedCalories > 0 ? ` · bakar olahraga ${row.burnedCalories} kkal` : ''}
                           · air ~${profile.waterGlasses} gelas/hari
                           · <button type="button" class="text-action-btn" data-action="edit-family" data-family-id="${escapeHtml(row.member.id)}">Ubah BB/TB</button>
                         </span>`
                      : `<span class="field-hint">
                           ${row.burnedCalories > 0 ? `Bakar olahraga ${row.burnedCalories} kkal · ` : ''}
                           <button type="button" class="text-action-btn" data-action="edit-family" data-family-id="${escapeHtml(row.member.id)}">Isi BB/TB untuk target kalori</button>
                         </span>`
                  }
                  <span class="field-hint">${row.meals.length}x makan${row.lastMealTime ? ` · terakhir ${escapeHtml(row.lastMealTime)}` : ' · belum tercatat'}</span>
                  ${
                    hasAlert
                      ? `<p class="field-hint" style="color:var(--danger);font-weight:600;margin-top:4px;">${escapeHtml(row.alerts[0])}</p>`
                      : ''
                  }
                  ${
                    hasTrigger
                      ? `<p class="field-hint" style="color:var(--warn-ink, var(--accent));margin-top:4px;">Pemicu GERD: ${escapeHtml(row.gerdWarnings.join('; '))}</p>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>

        <section class="panel-card" style="margin-top:16px;" aria-labelledby="heading-meal-variety">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
            <div>
              <h2 id="heading-meal-variety" style="font-size:1.1rem;">Variasi Menu &amp; Saran Ramah GERD</h2>
              <p class="section-sub">
                ${
                  variety.repeatedMenus.length > 0
                    ? `Menu yang sering diulang 5 hari terakhir: ${variety.repeatedMenus.map((r) => `${escapeHtml(r.name)} (${r.count}x)`).join(', ')}. Coba variasi segar di bawah ini.`
                    : 'Ide masakan rumahan hangat yang aman untuk lambung Bu Istri sekaligus cocok untuk Pak Suami dan Anak.'
                }
              </p>
            </div>
            ${gerdAlertsCount > 0 ? `<span class="status-tag tag-danger">${gerdAlertsCount} pengingat jadwal makan</span>` : `<span class="status-tag tag-safe">Jadwal makan terpantau</span>`}
          </div>
          <div class="docs-grid" style="margin-top:12px;">
            ${variety.suggestions
              .map(
                (idea) => `
                <article class="doc-card" style="padding:14px;">
                  <div class="doc-card-head">
                    <h3 style="font-size:0.96rem;">${escapeHtml(idea.name)}</h3>
                    <span class="status-tag tag-neutral">${escapeHtml(idea.slot)}</span>
                  </div>
                  <p class="field-hint">${escapeHtml(idea.note)}</p>
                </article>
              `
              )
              .join('')}
          </div>
        </section>

        <section class="section-block" aria-labelledby="heading-meal-list">
          <div class="section-head">
            <div>
              <h2 id="heading-meal-list">Catatan Makan ${formatDateId(dateIso)}</h2>
              <p class="section-sub">Angka kalori bertanda (~) adalah estimasi makanan Indonesia bila tidak diisi manual. Bisa juga dicatat lewat bot Telegram.</p>
            </div>
          </div>
          ${
            mealAnalysis.todayMeals.length === 0
              ? `
              <div class="state-card">
                <p class="state-title">Belum ada catatan makan untuk ${formatDateId(dateIso)}</p>
                <p class="state-desc">Catat sarapan, makan siang, camilan, atau kirim pesan di Telegram seperti: "Bu Istri sarapan bubur ayam" atau "Anak makan siang sop ayam".</p>
                <button type="button" class="btn btn-primary" data-action="open-meal-modal">Catat Makan Pertama</button>
              </div>
            `
              : `
              <div class="alert-list">
                ${[...mealAnalysis.todayMeals]
                  .sort((a, b) => (b.time || '').localeCompare(a.time || ''))
                  .map((m) => {
                    const triggers = Array.isArray(m.gerdTriggers) ? m.gerdTriggers : [];
                    return `
                      <div class="alert-row">
                        <div class="alert-row-info">
                          <span class="alert-row-title">${escapeHtml(getMemberName(state, m.memberId))}: ${escapeHtml(m.menu)}</span>
                          <span class="alert-row-meta">
                            ${escapeHtml(m.slot || 'Makan')}${m.time ? ` · ${escapeHtml(m.time)}` : ''} · ~${Number(m.calories || 0)} kkal
                            ${triggers.length > 0 ? ` · Pemicu GERD: ${escapeHtml(triggers.join(', '))}` : ''}
                          </span>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          ${triggers.length > 0 ? `<span class="status-tag tag-warn">Perhatian GERD</span>` : `<span class="status-tag tag-safe">Ramah Lambung</span>`}
                          <button type="button" class="btn btn-secondary btn-compact" data-action="edit-meal" data-meal-id="${escapeHtml(m.id)}">Ubah</button>
                          <button type="button" class="btn btn-danger btn-compact" data-action="delete-meal" data-meal-id="${escapeHtml(m.id)}">Hapus</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
          }
        </section>
      `
        : `
        <section class="filter-bar" aria-label="Kontrol pemantauan kesehatan bulanan">
          <div class="filter-controls" style="align-items:center;">
            <label for="health-month-filter" style="font-size:0.84rem;font-weight:600;">Bulan</label>
            <input type="month" id="health-month-filter" value="${escapeHtml(monthStr)}" style="width:auto;min-height:44px;">
            <button type="button" class="btn btn-secondary btn-compact" data-action="send-health-rekap-telegram">
              Kirim Rekap Kesehatan ke Telegram
            </button>
            <button type="button" class="btn btn-secondary btn-compact" data-action="sync-health-sheet">
              ${getIcon('cloud', 16)} Sinkron ke Google Sheet
            </button>
          </div>
        </section>

        <div class="summary-strip" aria-label="Ringkasan kesehatan keluarga bulan ini">
          ${healthAnalysis.perMember
            .map(
              (row) => `
              <div class="summary-tile">
                <span class="summary-label">${escapeHtml(row.member.name)}</span>
                <span class="summary-value">${row.sickCount} kali</span>
                <span class="field-hint">
                  ${row.sickCount === 0 ? 'Sehat bulan ini' : `${row.gerdCount > 0 ? `${row.gerdCount}x GERD · ` : ''}${row.recoveringCount > 0 ? `${row.recoveringCount} pemulihan` : 'Sudah sembuh'}`}
                </span>
              </div>
            `
            )
            .join('')}
        </div>

        <section class="section-block" aria-labelledby="heading-health-list">
          <div class="section-head">
            <div>
              <h2 id="heading-health-list">Riwayat Kesehatan Bulan ${escapeHtml(monthStr)}</h2>
              <p class="section-sub">Pantau sakit, kumat GERD, obat yang diminum, dan jadwal kontrol atau imunisasi anak. Bisa dicatat lewat bot Telegram.</p>
            </div>
          </div>
          ${
            healthAnalysis.monthLogs.length === 0
              ? `
              <div class="state-card">
                <p class="state-title">Belum ada catatan sakit di bulan ${escapeHtml(monthStr)}</p>
                <p class="state-desc">Semoga keluarga sehat selalu. Jika ada keluhan, kumat GERD, atau kontrol dokter, catat di sini atau kirim pesan di Telegram seperti: "Bu Istri kumat GERD minum antasida".</p>
                <button type="button" class="btn btn-primary" data-action="open-health-modal">Catat Kesehatan</button>
              </div>
            `
              : `
              <div class="alert-list">
                ${healthAnalysis.monthLogs
                  .map(
                    (h) => `
                    <div class="alert-row">
                      <div class="alert-row-info">
                        <span class="alert-row-title">${escapeHtml(getMemberName(state, h.memberId))}: ${escapeHtml(h.title)}</span>
                        <span class="alert-row-meta">
                          ${formatDateId(h.date)} · ${escapeHtml(HEALTH_KIND_LABELS[h.kind] || h.kind)} · ${escapeHtml(HEALTH_SEVERITY_LABELS[h.severity] || h.severity || 'Ringan')}
                          ${h.medicine ? ` · Obat/Tindakan: ${escapeHtml(h.medicine)}` : ''}
                        </span>
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <span class="status-tag ${h.status === 'sembuh' ? 'tag-safe' : 'tag-warn'}">${h.status === 'sembuh' ? 'Sembuh' : 'Pemulihan'}</span>
                        <button type="button" class="btn btn-secondary btn-compact" data-action="toggle-health-recovered" data-health-id="${escapeHtml(h.id)}">
                          ${h.status === 'sembuh' ? 'Tandai Pemulihan' : 'Tandai Sembuh'}
                        </button>
                        <button type="button" class="btn btn-ghost btn-compact" data-action="edit-health" data-health-id="${escapeHtml(h.id)}">Ubah</button>
                        <button type="button" class="btn btn-danger btn-compact" data-action="delete-health" data-health-id="${escapeHtml(h.id)}">Hapus</button>
                      </div>
                    </div>
                  `
                  )
                  .join('')}
              </div>
            `
          }
        </section>
      `
    }
  `;
}

export function renderPerawatanView(state) {
  const filterAsset = state.maintenanceAssetFilter || 'all';
  const items = (state.maintenance || [])
    .filter((item) => filterAsset === 'all' || item.assetType === filterAsset)
    .sort((a, b) => (a.nextDueDate || '9999').localeCompare(b.nextDueDate || '9999'));

  const allItems = state.maintenance || [];
  const urgentItems = allItems.filter((item) => {
    const st = computeMaintenanceStatus(item);
    return st.code === 'overdue' || st.code === 'urgent';
  });
  const nearest = [...allItems]
    .filter((i) => i.nextDueDate)
    .sort((a, b) => (a.nextDueDate || '9999').localeCompare(b.nextDueDate || '9999'))[0];

  const sheetId = parseGoogleSheetId(state.settings.financeSheetId);
  const sheetUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : '';

  return `
    <section class="room-hero">
      <div class="room-hero-left">
        <span class="room-door-icon">${getIcon('checklist', 24)}</span>
        <div>
          <h1>Checklist Perawatan Kendaraan &amp; Rumah</h1>
          <p class="section-sub">Pantau servis motor, servis mobil per 5.000 km, pajak STNK tahunan, dan cuci AC tiap 3 bulan dengan rekomendasi otomatis dan integrasi Bot Telegram.</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-compact" data-action="seed-default-maintenance">
          Muat 4 Jadwal Standar
        </button>
        <button type="button" class="btn btn-primary" data-action="open-maintenance-modal">
          ${getIcon('plus', 18)}
          <span>Tambah Jadwal</span>
        </button>
      </div>
    </section>

    <div class="summary-strip" aria-label="Ringkasan jadwal perawatan">
      <div class="summary-tile">
        <span class="summary-label">Total Jadwal Aktif</span>
        <span class="summary-value">${allItems.length} item</span>
        <span class="field-hint">Motor, mobil, pajak &amp; AC rumah</span>
      </div>
      <div class="summary-tile" style="${urgentItems.length > 0 ? 'border-color:var(--danger);' : ''}">
        <span class="summary-label">Perlu Segera Dikerjakan</span>
        <span class="summary-value">${urgentItems.length} item</span>
        <span class="field-hint">${urgentItems.length > 0 ? 'Mendekati jatuh tempo / terlewat' : 'Semua jadwal masih aman'}</span>
      </div>
      <div class="summary-tile">
        <span class="summary-label">Jadwal Terdekat</span>
        <span class="summary-value" style="font-size:1.1rem;">${nearest ? escapeHtml(nearest.title) : 'Belum ada'}</span>
        <span class="field-hint">${nearest?.nextDueDate ? formatDateId(nearest.nextDueDate) : 'Tambahkan jadwal atau chat Bot Telegram'}</span>
      </div>
    </div>

    <section class="filter-bar" aria-label="Filter dan sinkronisasi perawatan">
      <div class="pill-filter-bar" role="group" aria-label="Filter jenis aset" style="margin:0;">
        <button type="button" class="pill-btn" data-action="set-mnt-filter" data-asset="all" aria-pressed="${filterAsset === 'all'}">Semua</button>
        <button type="button" class="pill-btn" data-action="set-mnt-filter" data-asset="motor" aria-pressed="${filterAsset === 'motor'}">Motor</button>
        <button type="button" class="pill-btn" data-action="set-mnt-filter" data-asset="mobil" aria-pressed="${filterAsset === 'mobil'}">Mobil</button>
        <button type="button" class="pill-btn" data-action="set-mnt-filter" data-asset="rumah" aria-pressed="${filterAsset === 'rumah'}">Rumah &amp; AC</button>
      </div>
      <div class="filter-controls">
        <button type="button" class="btn btn-secondary btn-compact" data-action="send-maintenance-telegram">
          Kirim Pengingat ke Telegram
        </button>
        <button type="button" class="btn btn-secondary btn-compact" data-action="sync-maintenance-sheet">
          ${getIcon('cloud', 16)} Sinkron ke Google Sheet
        </button>
        ${
          sheetUrl
            ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-compact">${getIcon('external', 15)} Buka Sheet</a>`
            : ''
        }
      </div>
    </section>

    <section class="panel-card" style="margin-top:14px;">
      <p class="field-hint" style="margin:0;">
        <strong>Tips Bot Telegram:</strong> Anda bisa langsung chat seperti
        <code>tanggal 10 Desember 2026 saya servis motor ganti oli</code>,
        <code>bayar pajak mobil tiap bulan 2/3</code>,
        <code>servis AC 3 bulan sekali</code>, atau
        <code>servis mobil tiap 5k km jalan</code>. Bot otomatis menjadwalkan ulang dan mengirim rekomendasinya.
      </p>
    </section>

    ${
      items.length === 0
        ? `
        <div class="state-card" style="margin-top:16px;">
          <p class="state-title">Belum ada checklist perawatan di kategori ini</p>
          <p class="state-desc">Klik "Muat 4 Jadwal Standar" untuk langsung mengisi Servis Motor, Servis Mobil (5.000 km), Pajak STNK Mobil (Feb/Mar), dan Servis AC (3 bulan sekali), atau tambahkan jadwal sendiri.</p>
          <div class="state-actions">
            <button type="button" class="btn btn-primary" data-action="seed-default-maintenance">Muat 4 Jadwal Standar</button>
            <button type="button" class="btn btn-secondary" data-action="open-maintenance-modal">+ Tambah Jadwal Sendiri</button>
          </div>
        </div>
      `
        : `
        <div class="docs-grid" style="margin-top:16px;">
          ${items
            .map((item) => {
              const st = computeMaintenanceStatus(item);
              const tips = buildSmartRecommendation(item);
              const history = Array.isArray(item.history) ? item.history.slice(0, 3) : [];
              return `
                <article class="doc-card">
                  <div class="doc-card-head">
                    <h3>${escapeHtml(item.title)}</h3>
                    <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
                  </div>
                  <div class="doc-badges">
                    <span class="status-tag tag-neutral">${escapeHtml(ASSET_TYPE_LABELS[item.assetType] || 'Lainnya')}</span>
                    <span class="status-tag tag-neutral">${escapeHtml(formatScheduleLabel(item))}</span>
                    ${Number(item.nextDueKm || 0) > 0 ? `<span class="status-tag tag-accent">Target ${Number(item.nextDueKm).toLocaleString('id-ID')} km</span>` : ''}
                  </div>
                  <div style="font-size:0.86rem;display:grid;gap:4px;margin-top:6px;">
                    <span><strong>Terakhir:</strong> ${item.lastDoneDate ? formatDateId(item.lastDoneDate) : 'Belum tercatat'}${Number(item.lastOdometer || 0) > 0 ? ` · ${Number(item.lastOdometer).toLocaleString('id-ID')} km` : ''}${Number(item.lastCost || 0) > 0 ? ` · ${formatCurrencyIdr(item.lastCost)}` : ''}</span>
                    <span><strong>Jadwal Berikutnya:</strong> ${item.nextDueDate ? formatDateId(item.nextDueDate) : '-'}${Number(item.nextDueKm || 0) > 0 ? ` atau ${Number(item.nextDueKm).toLocaleString('id-ID')} km` : ''}</span>
                  </div>
                  ${item.notes ? `<p class="section-sub" style="margin-top:6px;">Catatan: ${escapeHtml(item.notes)}</p>` : ''}
                  <div class="panel-card" style="padding:10px 12px;margin-top:8px;background:var(--surface-2, var(--canvas));">
                    <p style="font-size:0.8rem;font-weight:700;margin:0 0 4px 0;">Rekomendasi Perawatan:</p>
                    <ul style="margin:0;padding-left:18px;font-size:0.82rem;display:grid;gap:3px;">
                      ${tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
                    </ul>
                  </div>
                  ${
                    history.length > 0
                      ? `
                      <div style="margin-top:8px;font-size:0.8rem;">
                        <strong>Riwayat Terakhir:</strong>
                        ${history
                          .map(
                            (h) =>
                              `<div class="field-hint">${formatDateId(h.date)}${h.odometer ? ` · ${Number(h.odometer).toLocaleString('id-ID')} km` : ''}${h.cost ? ` · ${formatCurrencyIdr(h.cost)}` : ''}${h.note ? ` · ${escapeHtml(h.note)}` : ''}</div>`
                          )
                          .join('')}
                      </div>
                    `
                      : ''
                  }
                  <div class="doc-card-foot" style="margin-top:10px;">
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn btn-primary btn-compact" data-action="open-mnt-done-modal" data-mnt-id="${escapeHtml(item.id)}">
                        ${getIcon('check', 14)} Catat Selesai
                      </button>
                      ${
                        item.nextDueDate
                          ? `<button type="button" class="btn btn-ghost btn-compact" data-action="export-mnt-ics" data-mnt-id="${escapeHtml(item.id)}">${getIcon('calendar', 14)} .ics</button>`
                          : ''
                      }
                      <button type="button" class="btn btn-secondary btn-compact" data-action="edit-maintenance" data-mnt-id="${escapeHtml(item.id)}">Ubah</button>
                    </div>
                    <button type="button" class="btn btn-danger btn-compact" data-action="delete-maintenance" data-mnt-id="${escapeHtml(item.id)}">Hapus</button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `
    }
  `;
}

export function renderOlahragaView(state, workoutPhotoUrls = {}) {
  const monthFilter = state.workoutMonth || new Date().toISOString().slice(0, 7);
  const typeFilter = state.workoutTypeFilter || 'all';
  const memberFilter = state.workoutMemberFilter || 'all';

  const allWorkouts = state.workouts || [];
  const filtered = allWorkouts
    .filter((w) => {
      if (monthFilter && !(w.date || '').startsWith(monthFilter)) return false;
      if (typeFilter !== 'all' && w.workoutType !== typeFilter) return false;
      if (memberFilter !== 'all' && (w.memberId || 'all') !== memberFilter) return false;
      return true;
    })
    .sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`));

  const analysis = analyzeWorkouts(
    allWorkouts.filter((w) => memberFilter === 'all' || (w.memberId || 'all') === memberFilter),
    state.familyMembers,
    monthFilter
  );

  const sheetId = parseGoogleSheetId(state.settings.financeSheetId);
  const sheetUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : '';

  return `
    <section class="room-hero">
      <div class="room-hero-left">
        <span class="room-door-icon">${getIcon('workout', 24)}</span>
        <div>
          <h1>Aktivitas Olahraga Keluarga</h1>
          <p class="section-sub">Catat jadwal lari, jalan kaki, gowes, gym, renang, atau olahraga lainnya beserta foto aktivitas yang otomatis tersambung ke Bot Telegram, Google Drive, dan Google Sheets.</p>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" data-action="open-workout-modal">
          ${getIcon('plus', 18)}
          <span>Catat Olahraga</span>
        </button>
      </div>
    </section>

    <div class="summary-strip" aria-label="Ringkasan aktivitas olahraga bulan ini">
      <div class="summary-tile">
        <span class="summary-label">Total Sesi (${escapeHtml(monthFilter)})</span>
        <span class="summary-value">${analysis.totalSessions} sesi</span>
        <span class="field-hint">Aktif 7 hari terakhir: ${analysis.activeDaysLast7} hari</span>
      </div>
      <div class="summary-tile">
        <span class="summary-label">Total Durasi &amp; Jarak</span>
        <span class="summary-value">${analysis.totalMinutes} menit</span>
        <span class="field-hint">${analysis.totalDistanceKm > 0 ? `Total jarak: ${analysis.totalDistanceKm} km` : 'Tambahkan jarak (km) untuk lari/gowes'}</span>
      </div>
      <div class="summary-tile">
        <span class="summary-label">Estimasi Kalori Terbakar</span>
        <span class="summary-value">${analysis.totalCalories.toLocaleString('id-ID')} kkal</span>
        <span class="field-hint">${analysis.photoCount} foto olahraga terdokumentasi</span>
      </div>
    </div>

    <section class="filter-bar" aria-label="Filter dan sinkronisasi olahraga">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <div class="field" style="flex:0 1 170px;margin:0;">
          <label for="workout-month-filter" class="sr-only">Filter bulan</label>
          <input id="workout-month-filter" type="month" value="${escapeHtml(monthFilter)}">
        </div>
        <label for="workout-member-filter" class="sr-only">Filter anggota keluarga</label>
        <select id="workout-member-filter">
          <option value="all" ${memberFilter === 'all' ? 'selected' : ''}>Semua Anggota</option>
          ${state.familyMembers
            .map(
              (m) =>
                `<option value="${escapeHtml(m.id)}" ${memberFilter === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
            )
            .join('')}
        </select>
        <label for="workout-type-filter" class="sr-only">Filter jenis olahraga</label>
        <select id="workout-type-filter">
          <option value="all" ${typeFilter === 'all' ? 'selected' : ''}>Semua Jenis</option>
          ${WORKOUT_TYPES.map(
            (t) =>
              `<option value="${escapeHtml(t.id)}" ${typeFilter === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`
          ).join('')}
        </select>
      </div>
      <div class="filter-controls">
        <button type="button" class="btn btn-secondary btn-compact" data-action="send-workout-telegram">
          Kirim Rekap ke Telegram
        </button>
        <button type="button" class="btn btn-secondary btn-compact" data-action="sync-workout-sheet">
          ${getIcon('cloud', 16)} Sinkron ke Google Sheet
        </button>
        ${
          sheetUrl
            ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-compact">${getIcon('external', 15)} Buka Sheet</a>`
            : ''
        }
      </div>
    </section>

    <section class="panel-card" style="margin-top:14px;">
      <p class="field-hint" style="margin:0;">
        <strong>Tips Bot Telegram &amp; Foto:</strong> Kirim chat seperti
        <code>lari pagi 30 menit 5km</code>,
        <code>gym 1 jam 350 kkal</code>, atau
        <strong>kirim foto olahraga</strong> dengan caption <code>olahraga gowes 12 km 45 menit</code>.
        Foto otomatis disimpan lokal &amp; diunggah ke Google Drive, lalu baris aktivitasnya dirapikan ke tab <strong>Olahraga</strong> di Google Sheets. Ketik <code>rekap olahraga</code> di Telegram untuk cek laporan bulanan.
      </p>
    </section>

    ${
      filtered.length === 0
        ? `
        <div class="state-card" style="margin-top:16px;">
          <p class="state-title">Belum ada aktivitas olahraga di periode ini</p>
          <p class="state-desc">Catat sesi olahraga pertama Anda di sini, atau kirim pesan &amp; foto olahraga langsung lewat Bot Telegram RUMAHKU.</p>
          <button type="button" class="btn btn-primary" data-action="open-workout-modal">+ Catat Olahraga Pertama</button>
        </div>
      `
        : `
        <div class="docs-grid" style="margin-top:16px;">
          ${filtered
            .map((item) => {
              const photoUrl = workoutPhotoUrls[item.id] || '';
              const typeLabel = WORKOUT_TYPE_LABELS[item.workoutType] || 'Olahraga Lainnya';
              return `
                <article class="memory-card">
                  ${
                    photoUrl
                      ? `<div class="memory-photo-wrap"><img src="${photoUrl}" alt="Foto olahraga ${escapeHtml(item.title)}"></div>`
                      : ''
                  }
                  <div class="memory-body">
                    <div class="doc-card-head">
                      <h3>${escapeHtml(item.title)}</h3>
                      <span class="status-tag tag-accent">${formatDateId(item.date)}${item.time ? ` · ${escapeHtml(item.time)}` : ''}</span>
                    </div>
                    <div class="doc-badges">
                      <span class="status-tag tag-neutral">${escapeHtml(typeLabel)}</span>
                      <span class="status-tag tag-neutral">${escapeHtml(getMemberName(state, item.memberId))}</span>
                      <span class="status-tag tag-safe">${Number(item.durationMinutes || 0)} menit</span>
                      ${Number(item.distanceKm || 0) > 0 ? `<span class="status-tag tag-accent">${Number(item.distanceKm)} km</span>` : ''}
                      <span class="status-tag tag-neutral">~${Number(item.calories || 0)} kkal</span>
                      ${item.driveFileId ? `<span class="status-tag tag-safe">Foto di Drive</span>` : ''}
                    </div>
                    ${item.notes && item.notes !== item.title ? `<p class="section-sub" style="white-space:pre-line;">${escapeHtml(item.notes)}</p>` : ''}
                    ${
                      item.driveUrl
                        ? `<a href="${escapeHtml(item.driveUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-compact">${getIcon('external', 15)} Buka Foto di Google Drive</a>`
                        : ''
                    }
                    <div class="doc-card-foot">
                      <button type="button" class="btn btn-secondary btn-compact" data-action="edit-workout" data-workout-id="${escapeHtml(item.id)}">Ubah</button>
                      <button type="button" class="btn btn-danger btn-compact" data-action="delete-workout" data-workout-id="${escapeHtml(item.id)}">Hapus</button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `
    }
  `;
}
