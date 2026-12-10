import {
  buildTelegramHelpReply,
  analyzeFinances,
  computePocketBalances,
  buildFinanceSummaryText
} from '../../js/integrations.js';
import {
  analyzeDailyMeals,
  suggestMealVariety,
  buildMealsSummaryText,
  analyzeMonthlyHealth,
  buildHealthSummaryText,
  buildDailyFullSummaryText,
  computeMemberCalorieProfile,
  estimateIndonesianCalories,
  detectGerdTriggers
} from '../../js/health.js';
import {
  computeNextSchedule,
  buildSmartRecommendation,
  buildMaintenanceSummaryText
} from '../../js/maintenance.js';
import {
  estimateWorkoutCalories,
  analyzeWorkouts,
  buildWorkoutSummaryText
} from '../../js/workout.js';
import { formatCurrencyIdr, formatDateId, getLocalDateIso } from '../../js/utils.js';
import {
  getTelegramStore,
  getWebhookConfig,
  saveWebhookConfig,
  getSnapshot,
  saveSnapshot,
  enqueueInboxUpdate,
  timingSafeEqualStr
} from '../lib/telegram-store.mjs';
import {
  getFamilySyncStore,
  getCloudCatalog,
  mutateCloudCatalog
} from '../lib/family-sync-store.mjs';
import { isGoogleConfigured, uploadFileToGoogleDrive } from '../lib/google-cloud.mjs';
import { classifyTelegramMessage, parseEditInstruction } from '../lib/telegram-classifier.mjs';

const STORE_TO_CODE = {
  finances: 'fin',
  meals: 'meal',
  workouts: 'wrk',
  healthLogs: 'hlt',
  maintenance: 'mnt',
  notes: 'note',
  memories: 'mem',
  trips: 'trip',
  goals: 'goal',
  documents: 'doc'
};

const CODE_TO_STORE = Object.fromEntries(
  Object.entries(STORE_TO_CODE).map(([store, code]) => [code, store])
);

const MEAL_SLOTS = ['Sarapan', 'Makan Siang', 'Makan Malam', 'Camilan'];

const MUTATING_KINDS = new Set([
  'claim_identity',
  'transfer_pocket',
  'upload_document',
  'upload_workout',
  'upload_memory',
  'add_finance',
  'add_note',
  'add_memory',
  'add_trip',
  'add_meal',
  'add_health',
  'log_maintenance',
  'add_workout',
  'add_goal',
  'update_body_metrics',
  'undo_last',
  'edit_last'
]);

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ----------------- Telegram API Helpers -----------------

async function tgApi(botToken, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    console.error(`Telegram ${method} error (${res.status}):`, data?.description || '');
    return null;
  }
  return data.result;
}

async function sendHtmlMessage(botToken, chatId, htmlText, inlineKeyboard = null) {
  const payload = {
    chat_id: String(chatId),
    text: htmlText,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  return tgApi(botToken, 'sendMessage', payload);
}

async function editHtmlMessage(botToken, chatId, messageId, htmlText, inlineKeyboard = null) {
  const payload = {
    chat_id: String(chatId),
    message_id: Number(messageId),
    text: htmlText,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  return tgApi(botToken, 'editMessageText', payload);
}

async function downloadTelegramMedia(botToken, msg) {
  let fileId = '';
  let fileName = '';
  let mimeType = 'application/octet-stream';

  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    fileId = msg.photo[msg.photo.length - 1].file_id;
    fileName = `foto_${Date.now()}.jpg`;
    mimeType = 'image/jpeg';
  } else if (msg.document?.file_id) {
    fileId = msg.document.file_id;
    fileName = msg.document.file_name || `dokumen_${Date.now()}`;
    mimeType = msg.document.mime_type || 'application/octet-stream';
  }
  if (!fileId) return null;

  const meta = await tgApi(botToken, 'getFile', { file_id: fileId });
  if (!meta?.file_path) return null;
  const fileRes = await fetch(
    `https://api.telegram.org/file/bot${encodeURIComponent(botToken)}/${meta.file_path}`
  );
  if (!fileRes.ok) return null;
  const buffer = new Uint8Array(await fileRes.arrayBuffer());
  return { buffer, fileName, mimeType };
}

// ----------------- Domain Formatters & Keyboards -----------------

function getMemberName(familyMembers, memberId) {
  if (!memberId || memberId === 'all') return 'Kas Bersama';
  const found = (familyMembers || []).find((m) => m.id === memberId);
  return found?.name || 'Keluarga';
}

function getRoomName(rooms, roomId) {
  const found = (rooms || []).find((r) => r.id === roomId);
  return found?.name || 'Rak Arsip';
}

function getSyncBadge() {
  return isGoogleConfigured()
    ? '☁️ <i>Sinkron otomatis ke Google Sheets & semua perangkat</i>'
    : '☁️ <i>Tersinkron ke Cloud RUMAHKU (semua perangkat)</i>';
}

function buildItemButtons(storeName, item) {
  const code = STORE_TO_CODE[storeName];
  if (!code || !item?.id) return [];
  const id = item.id;

  if (storeName === 'finances') {
    const toggleLabel = item.type === 'income' ? '🔄 Jadikan Pengeluaran' : '🔄 Jadikan Pemasukan';
    return [
      [
        { text: '✏️ Edit', callback_data: `ed:${code}:${id}` },
        { text: toggleLabel, callback_data: `ftog:${id}` }
      ],
      [
        { text: '👤 Ganti Kantong', callback_data: `fown:${code}:${id}` },
        { text: '🗑️ Hapus', callback_data: `del:${code}:${id}` }
      ]
    ];
  }

  if (storeName === 'meals') {
    return [
      [
        { text: '✏️ Edit', callback_data: `ed:${code}:${id}` },
        { text: '🍽️ Ganti Slot', callback_data: `mslot:${id}` }
      ],
      [
        { text: '👤 Ganti Pemilik', callback_data: `fown:${code}:${id}` },
        { text: '🗑️ Hapus', callback_data: `del:${code}:${id}` }
      ]
    ];
  }

  if (storeName === 'healthLogs') {
    const row1 = [{ text: '✏️ Edit', callback_data: `ed:${code}:${id}` }];
    if (item.status !== 'sembuh') {
      row1.push({ text: '✅ Tandai Sembuh', callback_data: `hdone:${id}` });
    }
    return [
      row1,
      [
        { text: '👤 Ganti Pemilik', callback_data: `fown:${code}:${id}` },
        { text: '🗑️ Hapus', callback_data: `del:${code}:${id}` }
      ]
    ];
  }

  if (storeName === 'workouts') {
    return [
      [
        { text: '✏️ Edit', callback_data: `ed:${code}:${id}` },
        { text: '👤 Ganti Pemilik', callback_data: `fown:${code}:${id}` }
      ],
      [{ text: '🗑️ Hapus', callback_data: `del:${code}:${id}` }]
    ];
  }

  return [
    [
      { text: '✏️ Edit', callback_data: `ed:${code}:${id}` },
      { text: '🗑️ Hapus', callback_data: `del:${code}:${id}` }
    ]
  ];
}

function buildItemCardHtml(storeName, item, catalog, { sourceBadge = '', extraNote = '', isEdited = false } = {}) {
  const familyMembers = catalog.familyMembers || [];
  const rooms = catalog.rooms || [];
  const tag = isEdited ? '✏️ <b>Berhasil Diperbarui!</b>' : '';
  const src = sourceBadge ? ` <i>[${sourceBadge}]</i>` : '';

  if (storeName === 'finances') {
    const isInc = item.type === 'income';
    const icon = isInc ? '💚' : '💸';
    const label = isInc ? 'Pemasukan' : 'Pengeluaran';
    const pocket = !item.memberId || item.memberId === 'all' ? 'Kas Bersama' : `Kantong ${getMemberName(familyMembers, item.memberId)}`;
    return [
      tag || `${icon} <b>${label} Dicatat!</b>${src}`,
      `📋 <b>Keterangan:</b> ${escapeHtml(item.title)}`,
      `💰 <b>Nominal:</b> ${escapeHtml(formatCurrencyIdr(item.amount))}`,
      `🏷️ <b>Kategori:</b> ${escapeHtml(item.category || 'Lainnya')}`,
      `👛 <b>Kantong:</b> ${escapeHtml(pocket)}`,
      `📅 <b>Tanggal:</b> ${escapeHtml(item.date || getLocalDateIso())}`,
      extraNote,
      '',
      getSyncBadge()
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (storeName === 'meals') {
    const member = getMemberName(familyMembers, item.memberId);
    const gerd =
      Array.isArray(item.gerdTriggers) && item.gerdTriggers.length > 0
        ? `⚠️ <b>Catatan GERD:</b> Pemicu terdeteksi (<i>${escapeHtml(item.gerdTriggers.join(', '))}</i>). Perbanyak air hangat.`
        : '';
    return [
      tag || `🍽️ <b>Makan Dicatat!</b>${src}`,
      `👤 <b>Anggota:</b> ${escapeHtml(member)}`,
      `🕐 <b>Slot:</b> ${escapeHtml(item.slot || 'Makan')}`,
      `🍛 <b>Menu:</b> ${escapeHtml(item.menu)}`,
      `🔥 <b>Estimasi:</b> ~${escapeHtml(String(item.calories || 0))} kkal`,
      gerd,
      extraNote,
      '',
      getSyncBadge()
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (storeName === 'workouts') {
    const member = getMemberName(familyMembers, item.memberId);
    const distPart = Number(item.distanceKm || 0) > 0 ? ` · ${item.distanceKm} km` : '';
    return [
      tag || `🏃 <b>Olahraga Dicatat!</b>${src}`,
      `👤 <b>Anggota:</b> ${escapeHtml(member)}`,
      `🏅 <b>Aktivitas:</b> ${escapeHtml(item.title || 'Olahraga')}`,
      `⏱️ <b>Durasi:</b> ${escapeHtml(String(item.durationMinutes || 30))} mnt${escapeHtml(distPart)}`,
      `🔥 <b>Kalori:</b> ~${escapeHtml(String(item.calories || 0))} kkal`,
      item.driveWebViewLink ? `☁️ <b>Foto Drive:</b> <a href="${escapeHtml(item.driveWebViewLink)}">Buka Foto</a>` : '',
      extraNote,
      '',
      getSyncBadge()
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (storeName === 'healthLogs') {
    const member = getMemberName(familyMembers, item.memberId);
    const statusText = item.status === 'sembuh' ? '✅ Sembuh' : '🩹 Pemulihan';
    return [
      tag || `🩺 <b>Catatan Kesehatan Dicatat!</b>${src}`,
      `👤 <b>Anggota:</b> ${escapeHtml(member)}`,
      `📋 <b>Kondisi:</b> ${escapeHtml(item.title)}`,
      `📌 <b>Status:</b> ${statusText}`,
      item.notes ? `📝 <b>Catatan:</b> ${escapeHtml(item.notes)}` : '',
      extraNote,
      '',
      getSyncBadge()
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (storeName === 'maintenance') {
    return [
      tag || `🔧 <b>Perawatan Dicatat!</b>${src}`,
      `📋 <b>Kegiatan:</b> ${escapeHtml(item.title)}`,
      `📅 <b>Tanggal:</b> ${escapeHtml(formatDateId(item.lastDoneDate || getLocalDateIso()))}`,
      item.nextDueDate ? `⏰ <b>Jadwal Berikutnya:</b> ${escapeHtml(formatDateId(item.nextDueDate))}` : '',
      Number(item.lastCost || 0) > 0 ? `💰 <b>Biaya:</b> ${escapeHtml(formatCurrencyIdr(item.lastCost))}` : '',
      extraNote,
      '',
      getSyncBadge()
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (storeName === 'documents') {
    return [
      tag || `📄 <b>Dokumen Disimpan!</b>${src}`,
      `📋 <b>Judul:</b> ${escapeHtml(item.title)}`,
      `🏠 <b>Ruangan:</b> ${escapeHtml(getRoomName(rooms, item.roomId))}`,
      item.driveWebViewLink ? `☁️ <b>Google Drive:</b> <a href="${escapeHtml(item.driveWebViewLink)}">Buka File</a>` : '',
      extraNote,
      '',
      getSyncBadge()
    ]
      .filter(Boolean)
      .join('\n');
  }

  const labelMap = {
    notes: '📝 Catatan Rumah',
    memories: '💛 Core Memory',
    trips: '✈️ Rencana Jalan-Jalan',
    goals: '🎯 Target Keluarga'
  };
  return [
    tag || `<b>${labelMap[storeName] || '✅ Data'} Dicatat!</b>${src}`,
    `📋 <b>Judul:</b> ${escapeHtml(item.title || '-')}`,
    item.body || item.story || item.notes ? `💬 ${escapeHtml(item.body || item.story || item.notes)}` : '',
    Number(item.budget || item.targetAmount || 0) > 0
      ? `💰 <b>Target/Budget:</b> ${escapeHtml(formatCurrencyIdr(item.budget || item.targetAmount))}`
      : '',
    item.driveWebViewLink ? `☁️ <b>Foto Drive:</b> <a href="${escapeHtml(item.driveWebViewLink)}">Buka Foto</a>` : '',
    extraNote,
    '',
    getSyncBadge()
  ]
    .filter(Boolean)
    .join('\n');
}

function buildInteractiveMenuKeyboard(activeTab = 'daily') {
  const mark = (tab, label) => (activeTab === tab ? `${label} 📍` : label);
  return [
    [
      { text: mark('daily', '📊 Harian'), callback_data: 'tab:daily' },
      { text: mark('finance', '💰 Keuangan'), callback_data: 'tab:finance' },
      { text: mark('meals', '🍽️ Makan'), callback_data: 'tab:meals' }
    ],
    [
      { text: mark('workouts', '🏃 Olahraga'), callback_data: 'tab:workouts' },
      { text: mark('health', '🩺 Kesehatan'), callback_data: 'tab:health' },
      { text: mark('maintenance', '🔧 Perawatan'), callback_data: 'tab:maintenance' }
    ],
    [
      { text: mark('bills', '🧾 Tagihan'), callback_data: 'tab:bills' },
      { text: mark('menu_suggest', '🥗 Saran Menu'), callback_data: 'tab:menu_suggest' },
      { text: mark('help', '📖 Panduan'), callback_data: 'tab:help' }
    ]
  ];
}

function buildTabContentHtml(tab, catalog) {
  const familyMembers = catalog.familyMembers || [];
  const todayIso = getLocalDateIso();
  const monthStr = todayIso.slice(0, 7);

  if (tab === 'daily') {
    const txt = buildDailyFullSummaryText({
      dateIso: todayIso,
      meals: catalog.meals || [],
      workouts: catalog.workouts || [],
      finances: catalog.finances || [],
      healthLogs: catalog.healthLogs || [],
      familyMembers
    });
    return `📊 <b>REKAP HARIAN RUMAHKU</b>\n\n${escapeHtml(txt)}`;
  }

  if (tab === 'finance') {
    const analysis = analyzeFinances(catalog.finances || [], catalog.bills || [], catalog.goals || [], monthStr);
    const pockets = computePocketBalances(catalog.finances || [], familyMembers, monthStr);
    return `💰 <b>REKAP KEUANGAN (${escapeHtml(monthStr)})</b>\n\n${escapeHtml(buildFinanceSummaryText(analysis, catalog.goals || [], pockets))}`;
  }

  if (tab === 'meals') {
    const mealAnalysis = analyzeDailyMeals(catalog.meals || [], familyMembers, todayIso, catalog.workouts || []);
    const variety = suggestMealVariety(catalog.meals || []);
    return `🍽️ <b>REKAP MAKAN HARI INI</b>\n\n${escapeHtml(buildMealsSummaryText(mealAnalysis, variety))}`;
  }

  if (tab === 'menu_suggest') {
    const variety = suggestMealVariety(catalog.meals || []);
    const lines = ['🥗 <b>Rekomendasi Menu Ramah GERD & Keluarga</b>'];
    if (variety.repeatedMenus.length > 0) {
      lines.push(
        `<i>Sering diulang 5 hari terakhir: ${escapeHtml(variety.repeatedMenus.map((r) => `${r.name} (${r.count}x)`).join(', '))}</i>`
      );
    }
    variety.suggestions.forEach((s) => {
      lines.push(`• <b>${escapeHtml(s.name)}</b> (${escapeHtml(s.slot)}): ${escapeHtml(s.note)}`);
    });
    return lines.join('\n');
  }

  if (tab === 'workouts') {
    const analysis = analyzeWorkouts(catalog.workouts || [], familyMembers, monthStr);
    return `🏃 <b>REKAP OLAHRAGA (${escapeHtml(monthStr)})</b>\n\n${escapeHtml(buildWorkoutSummaryText(analysis))}`;
  }

  if (tab === 'health') {
    const analysis = analyzeMonthlyHealth(catalog.healthLogs || [], familyMembers, monthStr);
    return `🩺 <b>REKAP KESEHATAN (${escapeHtml(monthStr)})</b>\n\n${escapeHtml(buildHealthSummaryText(analysis))}`;
  }

  if (tab === 'maintenance') {
    return `🔧 <b>JADWAL PERAWATAN ASET</b>\n\n${escapeHtml(buildMaintenanceSummaryText(catalog.maintenance || []))}`;
  }

  if (tab === 'bills') {
    const curYear = monthStr.slice(0, 4);
    const bills = catalog.bills || [];
    if (bills.length === 0) return '🧾 <b>Tagihan Rutin</b>\n\nBelum ada tagihan rutin yang tercatat di RUMAHKU.';
    const lines = bills.map((b) => {
      const paid = b.frequency === 'yearly' ? b.lastPaidYear === curYear : b.lastPaidMonth === monthStr;
      return `${paid ? '✅' : '⏳'} <b>${escapeHtml(b.title)}</b> (${escapeHtml(formatCurrencyIdr(b.amount))}) — ${paid ? 'Lunas' : 'Belum Lunas'}`;
    });
    return `🧾 <b>STATUS TAGIHAN RUTIN (${escapeHtml(monthStr)})</b>\n\n${lines.join('\n')}`;
  }

  return [
    '🏡 <b>PANDUAN BOT RUMAHKU (INTERAKTIF & BEBAS)</b>',
    '',
    '🧠 <b>Cukup ketik bebas seperti chat harian — bot otomatis mendeteksi:</b>',
    '• <b>Keuangan:</b> <i>"Tadi beli galon sama gas 60rb pakai kantong istri"</i>',
    '• <b>Makan:</b> <i>"Sarapan bubur ayam 15rb"</i> (otomatis hitung kalori + catat pengeluaran)',
    '• <b>Olahraga:</b> <i>"Lari pagi 35 menit 5km"</i>',
    '• <b>Kesehatan:</b> <i>"Istri agak maag hari ini, sudah minum obat"</i>',
    '• <b>Perawatan:</b> <i>"Servis motor ganti oli 120rb km 18500"</i>',
    '• <b>Foto/PDF:</b> Kirim foto struk/dokumen/kenangan dengan caption singkat — langsung masuk Google Drive!',
    '',
    '✏️ <b>Salah deteksi?</b> Klik tombol <b>✏️ Edit</b>, <b>👤 Ganti Pemilik</b>, atau <b>🗑️ Hapus</b> langsung di bawah balasan bot, atau cukup <b>Reply</b> pesan bot dengan koreksinya!',
    '',
    `<i>Pilih tombol di bawah untuk melihat rekap instan:</i>`
  ].join('\n');
}

// ----------------- Mutation & Edit Logic -----------------

function applyPatchToItem(storeName, existingItem, patch, nowIso) {
  const item = { ...existingItem, updatedAt: nowIso };

  if (storeName === 'finances') {
    if (patch.title) item.title = patch.title;
    if (patch.amount > 0) item.amount = patch.amount;
    if (patch.financeType === 'income' || patch.financeType === 'expense') item.type = patch.financeType;
    if (patch.category) item.category = patch.category;
    if (patch.memberId) item.memberId = patch.memberId;
    if (patch.dateIso) item.date = patch.dateIso;
    if (patch.notes) item.notes = patch.notes;
    return item;
  }

  if (storeName === 'meals') {
    if (patch.title) {
      item.menu = patch.title;
      item.gerdTriggers = detectGerdTriggers(item.menu);
      if (!patch.calories) item.calories = estimateIndonesianCalories(item.menu).calories;
    }
    if (patch.calories > 0) item.calories = patch.calories;
    if (patch.mealSlot) item.slot = patch.mealSlot;
    if (patch.memberId) item.memberId = patch.memberId;
    if (patch.dateIso) item.date = patch.dateIso;
    if (patch.notes) item.notes = patch.notes;
    return item;
  }

  if (storeName === 'workouts') {
    if (patch.title) item.title = patch.title;
    if (patch.durationMinutes > 0) item.durationMinutes = patch.durationMinutes;
    if (patch.distanceKm > 0) item.distanceKm = patch.distanceKm;
    if (patch.calories > 0) item.calories = patch.calories;
    else if (patch.durationMinutes > 0 || patch.distanceKm > 0) {
      item.calories = estimateWorkoutCalories(item.workoutType || 'lainnya', item.durationMinutes || 30, item.distanceKm || 0);
    }
    if (patch.memberId) item.memberId = patch.memberId;
    if (patch.dateIso) item.date = patch.dateIso;
    return item;
  }

  if (storeName === 'healthLogs') {
    if (patch.title) item.title = patch.title;
    if (patch.healthStatus) item.status = patch.healthStatus;
    if (patch.memberId) item.memberId = patch.memberId;
    if (patch.notes) item.notes = patch.notes;
    return item;
  }

  if (patch.title) item.title = patch.title;
  if (patch.amount > 0) {
    if (storeName === 'maintenance') item.lastCost = patch.amount;
    else if (storeName === 'trips') item.budget = patch.amount;
    else if (storeName === 'goals') item.targetAmount = patch.amount;
  }
  if (patch.notes) {
    if (storeName === 'notes') item.body = patch.notes;
    else if (storeName === 'memories') item.story = patch.notes;
    else item.notes = patch.notes;
  }
  if (patch.memberId) item.memberId = patch.memberId;
  return item;
}

function addTombstone(catalog, storeName, id, nowIso) {
  if (!catalog.tombstones) catalog.tombstones = {};
  if (!catalog.tombstones[storeName]) catalog.tombstones[storeName] = {};
  catalog.tombstones[storeName][id] = nowIso;
}

// ----------------- Callback Query Handler -----------------

async function handleCallbackQuery(cb, botToken, tgStore) {
  await tgApi(botToken, 'answerCallbackQuery', { callback_query_id: cb.id });
  const data = String(cb.data || '');
  const chatId = String(cb.message?.chat?.id || cb.from?.id || '').trim();
  const msgId = cb.message?.message_id;
  if (!chatId || !msgId) return;

  const snapshot = await getSnapshot(tgStore);
  const syncStore = getFamilySyncStore();
  const catalog = (await getCloudCatalog(syncStore)) || snapshot;

  // 1. Navigation tabs
  if (data.startsWith('tab:')) {
    const tab = data.slice(4);
    await editHtmlMessage(botToken, chatId, msgId, buildTabContentHtml(tab, catalog), buildInteractiveMenuKeyboard(tab));
    return;
  }

  // 2. Cancel pending edit
  if (data === 'ce:cancel') {
    const pending = snapshot.pendingEdits?.[chatId];
    delete snapshot.pendingEdits[chatId];
    await saveSnapshot(tgStore, snapshot);
    if (pending) {
      const item = (catalog[pending.store] || []).find((x) => x.id === pending.id);
      if (item) {
        await editHtmlMessage(
          botToken,
          chatId,
          msgId,
          buildItemCardHtml(pending.store, item, catalog),
          buildItemButtons(pending.store, item)
        );
        return;
      }
    }
    await editHtmlMessage(botToken, chatId, msgId, '❌ Mode edit dibatalkan.');
    return;
  }

  // 3. Enter interactive Edit mode
  if (data.startsWith('ed:')) {
    const [, code, ...idParts] = data.split(':');
    const storeName = CODE_TO_STORE[code];
    const id = idParts.join(':');
    const item = storeName ? (catalog[storeName] || []).find((x) => x.id === id) : null;
    if (!item) {
      await editHtmlMessage(botToken, chatId, msgId, '⚠️ Data sudah tidak ditemukan (mungkin sudah dihapus).');
      return;
    }

    snapshot.pendingEdits[chatId] = { store: storeName, id, messageId: msgId };
    await saveSnapshot(tgStore, snapshot);

    const hintByStore = {
      finances: '<i>Contoh: "45rb kantong istri" • "ganti jadi beli galon 25rb" • "pemasukan"</i>',
      meals: '<i>Contoh: "nasi uduk 420 kkal" • "makan malam" • "punya bu istri"</i>',
      workouts: '<i>Contoh: "45 menit 6km" • "ganti jadi bersepeda" • "pak suami"</i>',
      healthLogs: '<i>Contoh: "sudah sembuh" • "ganti jadi flu ringan"</i>'
    };
    await editHtmlMessage(
      botToken,
      chatId,
      msgId,
      [
        '✏️ <b>MODE EDIT AKTIF</b>',
        `Ketik bebas perubahan yang diinginkan untuk item ini:`,
        hintByStore[storeName] || '<i>Contoh: ketik judul, nominal, atau catatan baru...</i>',
        '',
        '<i>Kirim pesan teks sekarang, atau klik batal di bawah.</i>'
      ].join('\n'),
      [[{ text: '❌ Batal Edit', callback_data: 'ce:cancel' }]]
    );
    return;
  }

  // 4. Delete item
  if (data.startsWith('del:')) {
    const [, code, ...idParts] = data.split(':');
    const storeName = CODE_TO_STORE[code];
    const id = idParts.join(':');
    if (!storeName || !id) return;

    const nowIso = new Date().toISOString();
    const res = await mutateCloudCatalog((working) => {
      const list = working[storeName] || [];
      const found = list.find((x) => x.id === id);
      if (!found) return { changed: false };
      working[storeName] = list.filter((x) => x.id !== id);
      addTombstone(working, storeName, id, nowIso);
      return { changed: true, meta: { title: found.title || found.menu || id } };
    });

    if (res.changed) {
      await saveSnapshot(tgStore, { ...res.catalog, lastActions: snapshot.lastActions, pendingEdits: snapshot.pendingEdits, messageItemMap: snapshot.messageItemMap });
      await editHtmlMessage(
        botToken,
        chatId,
        msgId,
        `🗑️ <b>Dihapus!</b>\n<i>${escapeHtml(res.meta.title)}</i> telah dihapus dari RUMAHKU & disinkronkan ke semua perangkat.`
      );
    } else {
      await editHtmlMessage(botToken, chatId, msgId, '⚠️ Data sudah dihapus sebelumnya.');
    }
    return;
  }

  // 5. Toggle finance type (expense <-> income)
  if (data.startsWith('ftog:')) {
    const id = data.slice(5);
    const nowIso = new Date().toISOString();
    const res = await mutateCloudCatalog((working) => {
      const idx = (working.finances || []).findIndex((x) => x.id === id);
      if (idx < 0) return { changed: false };
      const cur = working.finances[idx];
      const nextType = cur.type === 'income' ? 'expense' : 'income';
      working.finances[idx] = { ...cur, type: nextType, updatedAt: nowIso };
      return { changed: true, meta: { item: working.finances[idx] } };
    });

    if (res.changed) {
      await saveSnapshot(tgStore, { ...res.catalog, lastActions: snapshot.lastActions, pendingEdits: snapshot.pendingEdits, messageItemMap: snapshot.messageItemMap });
      await editHtmlMessage(
        botToken,
        chatId,
        msgId,
        buildItemCardHtml('finances', res.meta.item, res.catalog, { isEdited: true }),
        buildItemButtons('finances', res.meta.item)
      );
    }
    return;
  }

  // 6. Cycle owner / pocket (Pak Suami -> Bu Istri -> Kas Bersama)
  if (data.startsWith('fown:')) {
    const [, code, ...idParts] = data.split(':');
    const storeName = CODE_TO_STORE[code];
    const id = idParts.join(':');
    if (!storeName || !id) return;

    const nowIso = new Date().toISOString();
    const res = await mutateCloudCatalog((working) => {
      const list = working[storeName] || [];
      const idx = list.findIndex((x) => x.id === id);
      if (idx < 0) return { changed: false };

      const memberIds = (working.familyMembers || []).map((m) => m.id);
      const cycle = storeName === 'finances' ? ['all', ...memberIds] : memberIds;
      const curId = list[idx].memberId || cycle[0];
      const nextIdx = (cycle.indexOf(curId) + 1) % cycle.length;
      list[idx] = { ...list[idx], memberId: cycle[nextIdx], updatedAt: nowIso };
      return { changed: true, meta: { item: list[idx] } };
    });

    if (res.changed) {
      await saveSnapshot(tgStore, { ...res.catalog, lastActions: snapshot.lastActions, pendingEdits: snapshot.pendingEdits, messageItemMap: snapshot.messageItemMap });
      await editHtmlMessage(
        botToken,
        chatId,
        msgId,
        buildItemCardHtml(storeName, res.meta.item, res.catalog, { isEdited: true }),
        buildItemButtons(storeName, res.meta.item)
      );
    }
    return;
  }

  // 7. Cycle meal slot
  if (data.startsWith('mslot:')) {
    const id = data.slice(6);
    const nowIso = new Date().toISOString();
    const res = await mutateCloudCatalog((working) => {
      const idx = (working.meals || []).findIndex((x) => x.id === id);
      if (idx < 0) return { changed: false };
      const curSlot = working.meals[idx].slot || 'Sarapan';
      const nextSlot = MEAL_SLOTS[(MEAL_SLOTS.indexOf(curSlot) + 1) % MEAL_SLOTS.length];
      working.meals[idx] = { ...working.meals[idx], slot: nextSlot, updatedAt: nowIso };
      return { changed: true, meta: { item: working.meals[idx] } };
    });

    if (res.changed) {
      await saveSnapshot(tgStore, { ...res.catalog, lastActions: snapshot.lastActions, pendingEdits: snapshot.pendingEdits, messageItemMap: snapshot.messageItemMap });
      await editHtmlMessage(
        botToken,
        chatId,
        msgId,
        buildItemCardHtml('meals', res.meta.item, res.catalog, { isEdited: true }),
        buildItemButtons('meals', res.meta.item)
      );
    }
    return;
  }

  // 8. Mark health record as Sembuh
  if (data.startsWith('hdone:')) {
    const id = data.slice(6);
    const nowIso = new Date().toISOString();
    const res = await mutateCloudCatalog((working) => {
      const idx = (working.healthLogs || []).findIndex((x) => x.id === id);
      if (idx < 0) return { changed: false };
      working.healthLogs[idx] = { ...working.healthLogs[idx], status: 'sembuh', updatedAt: nowIso };
      return { changed: true, meta: { item: working.healthLogs[idx] } };
    });

    if (res.changed) {
      await saveSnapshot(tgStore, { ...res.catalog, lastActions: snapshot.lastActions, pendingEdits: snapshot.pendingEdits, messageItemMap: snapshot.messageItemMap });
      await editHtmlMessage(
        botToken,
        chatId,
        msgId,
        buildItemCardHtml('healthLogs', res.meta.item, res.catalog, { isEdited: true }),
        buildItemButtons('healthLogs', res.meta.item)
      );
    }
    return;
  }
}

// ----------------- Main Webhook Handler -----------------

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ ok: false, error: 'Method not allowed.' }, { status: 405 });
  }

  try {
    const tgStore = getTelegramStore();
    const config = await getWebhookConfig(tgStore);

    if (!config.botToken || !config.secretToken) {
      return Response.json(
        { ok: false, error: 'Webhook Telegram belum diaktifkan.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const headerSecret = req.headers.get('x-telegram-bot-api-secret-token') || '';
    const secretOk = await timingSafeEqualStr(headerSecret, config.secretToken);
    if (!secretOk) {
      return Response.json(
        { ok: false, error: 'Secret token tidak valid.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const update = await req.json().catch(() => null);
    if (!update) {
      return Response.json({ ok: true, ignored: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    // Handle Inline Button Clicks (Callback Queries)
    if (update.callback_query) {
      await handleCallbackQuery(update.callback_query, config.botToken, tgStore);
      return Response.json({ ok: true, kind: 'callback_query' }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const msg = update.message || update.channel_post;
    if (!msg) {
      return Response.json({ ok: true, ignored: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const chatId = String(msg.chat?.id || '').trim();
    const rawText = String(msg.text || msg.caption || '').trim();
    const snapshot = await getSnapshot(tgStore);
    const syncStore = getFamilySyncStore();
    const cloudCatalog = (await getCloudCatalog(syncStore)) || snapshot;

    const allowedSet = new Set(
      [...(config.allowedChatIds || []), config.tgHusbandUserId, config.tgWifeUserId].filter(Boolean)
    );
    const isStartOrClaim = /^(\/start|\/menu|\/help|saya\s+(suami|istri)|panduan|bantuan)/i.test(rawText);
    if (allowedSet.size > 0 && !allowedSet.has(chatId) && !isStartOrClaim) {
      return Response.json({ ok: true, ignored: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    // 1. Handle Interactive Menu Commands (/start, /menu)
    if (/^\/(start|menu)\b/i.test(rawText)) {
      const welcome = [
        `👋 <b>Halo! Selamat datang di Bot RUMAHKU (24/7 Cloud)</b>`,
        '',
        buildTabContentHtml('help', cloudCatalog)
      ].join('\n');
      await sendHtmlMessage(config.botToken, chatId, welcome, buildInteractiveMenuKeyboard('help'));
      return Response.json({ ok: true, kind: 'menu' }, { headers: { 'Cache-Control': 'no-store' } });
    }

    // 2. Handle Active Pending Edit Mode OR Direct Reply to a Bot Confirmation Card
    const replyToId = msg.reply_to_message?.message_id ? String(msg.reply_to_message.message_id) : '';
    const replyTarget = replyToId ? snapshot.messageItemMap?.[replyToId] : null;
    const pendingEdit = snapshot.pendingEdits?.[chatId] || (replyTarget && rawText ? { ...replyTarget, messageId: Number(replyToId) } : null);

    if (pendingEdit && rawText && !rawText.startsWith('/')) {
      const targetList = cloudCatalog[pendingEdit.store] || [];
      const existingItem = targetList.find((x) => x.id === pendingEdit.id);
      if (existingItem) {
        const patch = await parseEditInstruction(
          rawText,
          pendingEdit.store,
          existingItem,
          cloudCatalog.familyMembers || []
        );
        const nowIso = new Date().toISOString();
        const res = await mutateCloudCatalog((working) => {
          const list = working[pendingEdit.store] || [];
          const idx = list.findIndex((x) => x.id === pendingEdit.id);
          if (idx < 0) return { changed: false };
          list[idx] = applyPatchToItem(pendingEdit.store, list[idx], patch, nowIso);
          return { changed: true, meta: { item: list[idx] } };
        });

        delete snapshot.pendingEdits[chatId];
        if (res.changed) {
          const updatedHtml = buildItemCardHtml(pendingEdit.store, res.meta.item, res.catalog, {
            isEdited: true,
            sourceBadge: patch.source === 'gemini' ? '🤖 AI Edit' : '⚡ Smart Edit'
          });
          const buttons = buildItemButtons(pendingEdit.store, res.meta.item);
          if (pendingEdit.messageId) {
            await editHtmlMessage(config.botToken, chatId, pendingEdit.messageId, updatedHtml, buttons);
          }
          const sent = await sendHtmlMessage(config.botToken, chatId, updatedHtml, buttons);
          if (sent?.message_id) {
            snapshot.messageItemMap[String(sent.message_id)] = { store: pendingEdit.store, id: pendingEdit.id };
          }
          await saveSnapshot(tgStore, {
            ...res.catalog,
            lastActions: snapshot.lastActions,
            pendingEdits: snapshot.pendingEdits,
            messageItemMap: snapshot.messageItemMap
          });
        } else {
          await saveSnapshot(tgStore, snapshot);
          await sendHtmlMessage(config.botToken, chatId, '⚠️ Tidak ada perubahan yang terdeteksi. Klik ✏️ Edit lagi untuk mencoba.');
        }
        return Response.json({ ok: true, kind: 'direct_edit' }, { headers: { 'Cache-Control': 'no-store' } });
      }
      delete snapshot.pendingEdits[chatId];
      await saveSnapshot(tgStore, snapshot);
    }

    // 3. Hybrid AI + Rule-Based Classification
    const stateContext = {
      ...cloudCatalog,
      settings: {
        ...(cloudCatalog.settings || {}),
        tgHusbandUserId: config.tgHusbandUserId,
        tgWifeUserId: config.tgWifeUserId
      }
    };

    const { intents, source } = await classifyTelegramMessage(msg, stateContext);
    const sourceBadge = source === 'gemini' ? '🤖 AI' : '⚡ Smart Parser';

    if (!intents || intents.length === 0) {
      await sendHtmlMessage(
        config.botToken,
        chatId,
        `💬 Pesan diterima, tapi belum ada aksi yang terdeteksi.\nCoba tulis bebas seperti: <i>"beli bensin 50rb"</i> atau <i>"sarapan nasi uduk"</i>, atau pilih menu di bawah:`,
        buildInteractiveMenuKeyboard('help')
      );
      return Response.json({ ok: true, kind: 'empty_feedback' }, { headers: { 'Cache-Control': 'no-store' } });
    }

    // 4. Process Intents & Sync Directly to Cloud Catalog (Google Sheets + Blobs)
    const nowIso = new Date().toISOString();
    let latestCatalog = cloudCatalog;
    let snapshotDirty = false;

    for (let idx = 0; idx < intents.length; idx += 1) {
      const intent = intents[idx];
      const suffixId = intents.length > 1 ? `${update.update_id}-${idx + 1}` : String(update.update_id);

      // Interactive Query Intents
      const queryToTab = {
        query_daily_summary: 'daily',
        query_rekap: 'finance',
        query_meals: 'meals',
        query_meal_suggest: 'menu_suggest',
        query_workouts: 'workouts',
        query_health: 'health',
        query_maintenance: 'maintenance',
        query_bills: 'bills',
        query_help: 'help'
      };
      if (queryToTab[intent.kind]) {
        const tab = queryToTab[intent.kind];
        await sendHtmlMessage(config.botToken, chatId, buildTabContentHtml(tab, latestCatalog), buildInteractiveMenuKeyboard(tab));
        continue;
      }

      if (intent.kind === 'query_identity') {
        const label =
          intent.senderPocket && intent.senderPocket !== 'all'
            ? getMemberName(latestCatalog.familyMembers, intent.senderPocket)
            : 'Belum terdaftar (default: Kas Bersama)';
        await sendHtmlMessage(
          config.botToken,
          chatId,
          `👤 <b>Identitas Telegram Anda</b>\n• Nama: ${escapeHtml(intent.senderName || '-')}\n• User ID: <code>${escapeHtml(intent.senderId || '-')}</code>\n• Profil: <b>${escapeHtml(label)}</b>\n\nKetik <code>saya suami</code> atau <code>saya istri</code> untuk mendaftar.`
        );
        continue;
      }

      if (intent.kind === 'query_search') {
        const kw = String(intent.keyword || '').toLowerCase();
        const docHits = (latestCatalog.documents || []).filter((d) =>
          [d.title, d.docNumber, d.docType, d.notes].filter(Boolean).join(' ').toLowerCase().includes(kw)
        );
        const noteHits = (latestCatalog.notes || []).filter((n) =>
          [n.title, n.body, n.category].filter(Boolean).join(' ').toLowerCase().includes(kw)
        );
        if (docHits.length === 0 && noteHits.length === 0) {
          await sendHtmlMessage(config.botToken, chatId, `🔍 Tidak ditemukan dokumen atau catatan untuk "<b>${escapeHtml(intent.keyword)}</b>".`);
        } else {
          const lines = [`🔍 <b>Hasil Pencarian "${escapeHtml(intent.keyword)}":</b>`, ''];
          docHits.slice(0, 6).forEach((d) => {
            const rm = getRoomName(latestCatalog.rooms, d.roomId);
            const link = d.driveWebViewLink || d.driveUrl;
            lines.push(`• 📄 <b>${escapeHtml(d.title)}</b> (${escapeHtml(rm)})${link ? ` — <a href="${escapeHtml(link)}">Buka Drive</a>` : ''}`);
          });
          noteHits.slice(0, 4).forEach((n) => {
            lines.push(`• 📝 <b>${escapeHtml(n.title)}</b>: ${escapeHtml(String(n.body || '').slice(0, 100))}`);
          });
          await sendHtmlMessage(config.botToken, chatId, lines.join('\n'));
        }
        continue;
      }

      if (intent.kind === 'claim_identity') {
        if (!intent.senderId) {
          await sendHtmlMessage(config.botToken, chatId, '⚠️ Telegram tidak menyertakan User ID pengirim.');
          continue;
        }
        const nextAllowed = Array.from(new Set([...(config.allowedChatIds || []), intent.senderId, chatId].filter(Boolean)));
        await saveWebhookConfig(tgStore, {
          ...config,
          allowedChatIds: nextAllowed,
          tgHusbandUserId: intent.role === 'husband' ? intent.senderId : config.tgHusbandUserId === intent.senderId ? '' : config.tgHusbandUserId,
          tgWifeUserId: intent.role === 'wife' ? intent.senderId : config.tgWifeUserId === intent.senderId ? '' : config.tgWifeUserId
        });
        const roleLabel = intent.role === 'husband' ? 'Pak Suami' : 'Bu Istri';
        await sendHtmlMessage(
          config.botToken,
          chatId,
          `✅ <b>Terdaftar sebagai ${roleLabel}!</b>\nCatatan dari akun ini otomatis masuk ke profil & Kantong <b>${roleLabel}</b>.`,
          buildInteractiveMenuKeyboard('daily')
        );
        continue;
      }

      if (intent.kind === 'undo_last') {
        const last = snapshot.lastActions?.[chatId];
        if (!last) {
          await sendHtmlMessage(config.botToken, chatId, '⚠️ Belum ada catatan terakhir yang bisa dibatalkan.');
          continue;
        }
        const res = await mutateCloudCatalog((working) => {
          if (Array.isArray(working[last.store])) {
            working[last.store] = working[last.store].filter((x) => x.id !== last.id);
            addTombstone(working, last.store, last.id, nowIso);
          }
          if (last.linkedFinanceId && Array.isArray(working.finances)) {
            working.finances = working.finances.filter((x) => x.id !== last.linkedFinanceId);
            addTombstone(working, 'finances', last.linkedFinanceId, nowIso);
          }
          return { changed: true };
        });
        latestCatalog = res.catalog;
        delete snapshot.lastActions[chatId];
        snapshotDirty = true;
        await sendHtmlMessage(config.botToken, chatId, `🗑️ <b>Dibatalkan!</b>\n<i>${escapeHtml(last.summary)}</i> telah dihapus dari RUMAHKU.`);
        continue;
      }

      if (intent.kind === 'edit_last') {
        const last = snapshot.lastActions?.[chatId];
        const rawEditBody = intent.edit?.rawBody || rawText;
        if (!last) {
          await sendHtmlMessage(config.botToken, chatId, '⚠️ Belum ada catatan terakhir untuk diedit. Klik tombol <b>✏️ Edit</b> pada pesan mana saja.');
          continue;
        }
        const curItem = (latestCatalog[last.store] || []).find((x) => x.id === last.id);
        if (!curItem) {
          await sendHtmlMessage(config.botToken, chatId, '⚠️ Catatan terakhir sudah tidak ada.');
          continue;
        }
        const patch = await parseEditInstruction(rawEditBody, last.store, curItem, latestCatalog.familyMembers || []);
        const res = await mutateCloudCatalog((working) => {
          const list = working[last.store] || [];
          const i = list.findIndex((x) => x.id === last.id);
          if (i < 0) return { changed: false };
          list[i] = applyPatchToItem(last.store, list[i], patch, nowIso);
          return { changed: true, meta: { item: list[i] } };
        });
        if (res.changed) {
          latestCatalog = res.catalog;
          snapshotDirty = true;
          const sent = await sendHtmlMessage(
            config.botToken,
            chatId,
            buildItemCardHtml(last.store, res.meta.item, latestCatalog, { isEdited: true }),
            buildItemButtons(last.store, res.meta.item)
          );
          if (sent?.message_id) {
            snapshot.messageItemMap[String(sent.message_id)] = { store: last.store, id: last.id };
          }
        }
        continue;
      }

      // Media Uploads -> Direct Upload to Google Drive 24/7!
      if (intent.kind === 'upload_document' || intent.kind === 'upload_workout' || intent.kind === 'upload_memory') {
        let driveInfo = null;
        if (isGoogleConfigured()) {
          const downloaded = await downloadTelegramMedia(config.botToken, msg);
          if (downloaded) {
            const sub = intent.kind === 'upload_workout' ? 'Olahraga' : intent.kind === 'upload_memory' ? 'Kenangan' : 'Dokumen';
            driveInfo = await uploadFileToGoogleDrive({
              subfolder: sub,
              dateStr: getLocalDateIso(),
              filename: downloaded.fileName,
              buffer: downloaded.buffer,
              mimeType: downloaded.mimeType
            }).catch((err) => {
              console.error('Drive upload error:', err?.message || err);
              return null;
            });
          }
        } else {
          // Fallback queue for browser-side Drive sync if server OAuth not configured yet
          await enqueueInboxUpdate(tgStore, update, true);
        }

        const c = intent.classification || {};
        let storeName = 'documents';
        let createdRec = null;

        if (intent.kind === 'upload_workout') {
          storeName = 'workouts';
          const w = c.workout || {};
          const duration = Number(w.durationMinutes || 30);
          const dist = Number(w.distanceKm || 0);
          createdRec = {
            id: `tg-wrk-${suffixId}`,
            memberId: c.memberId || 'member-saya',
            date: getLocalDateIso(),
            title: w.title || 'Aktivitas Olahraga',
            workoutType: w.workoutType || 'lainnya',
            durationMinutes: duration,
            distanceKm: dist,
            calories: Number(w.calories || estimateWorkoutCalories(w.workoutType || 'lainnya', duration, dist)),
            driveFileId: driveInfo?.fileId || '',
            driveWebViewLink: driveInfo?.webViewLink || '',
            updatedAt: nowIso
          };
        } else if (intent.kind === 'upload_memory') {
          storeName = 'memories';
          createdRec = {
            id: `tg-mem-${suffixId}`,
            title: c.title || 'Core Memory',
            story: c.notes || rawText,
            date: getLocalDateIso(),
            driveFileId: driveInfo?.fileId || '',
            driveWebViewLink: driveInfo?.webViewLink || '',
            updatedAt: nowIso
          };
        } else {
          storeName = 'documents';
          createdRec = {
            id: `tg-doc-${suffixId}`,
            title: c.title || 'Dokumen Telegram',
            roomId: c.roomId || 'rak-arsip',
            docType: c.docType || 'Dokumen',
            notes: rawText,
            driveFileId: driveInfo?.fileId || '',
            driveWebViewLink: driveInfo?.webViewLink || '',
            driveUrl: driveInfo?.webViewLink || '',
            updatedAt: nowIso
          };
        }

        const res = await mutateCloudCatalog((working) => {
          working[storeName].push(createdRec);
          return { changed: true };
        });
        latestCatalog = res.catalog;
        snapshot.lastActions[chatId] = { store: storeName, id: createdRec.id, summary: createdRec.title };
        snapshotDirty = true;

        const sent = await sendHtmlMessage(
          config.botToken,
          chatId,
          buildItemCardHtml(storeName, createdRec, latestCatalog, {
            sourceBadge,
            extraNote: driveInfo ? '' : '<i>Tips: Aktifkan Google Cloud 24/7 agar foto langsung tersimpan ke Google Drive.</i>'
          }),
          buildItemButtons(storeName, createdRec)
        );
        if (sent?.message_id) {
          snapshot.messageItemMap[String(sent.message_id)] = { store: storeName, id: createdRec.id };
        }
        continue;
      }

      // Data-creating Intents
      if (intent.kind === 'add_finance') {
        const rec = { id: `tg-fin-${suffixId}`, ...intent.finance, updatedAt: nowIso };
        const res = await mutateCloudCatalog((working) => {
          working.finances.push(rec);
          return { changed: true };
        });
        latestCatalog = res.catalog;
        snapshot.lastActions[chatId] = { store: 'finances', id: rec.id, summary: `${rec.title} (${formatCurrencyIdr(rec.amount)})` };
        snapshotDirty = true;
        const sent = await sendHtmlMessage(
          config.botToken,
          chatId,
          buildItemCardHtml('finances', rec, latestCatalog, { sourceBadge }),
          buildItemButtons('finances', rec)
        );
        if (sent?.message_id) snapshot.messageItemMap[String(sent.message_id)] = { store: 'finances', id: rec.id };
        continue;
      }

      if (intent.kind === 'transfer_pocket') {
        const tr = intent.transfer;
        const outRec = {
          id: `tg-tr-out-${suffixId}`,
          type: 'expense',
          amount: Number(tr.amount),
          title: `Transfer ke ${getMemberName(latestCatalog.familyMembers, tr.toId)}`,
          category: 'Lainnya',
          memberId: tr.fromId,
          date: tr.date || getLocalDateIso(),
          updatedAt: nowIso
        };
        const inRec = {
          id: `tg-tr-in-${suffixId}`,
          type: 'income',
          amount: Number(tr.amount),
          title: `Transfer dari ${getMemberName(latestCatalog.familyMembers, tr.fromId)}`,
          category: 'Lainnya',
          memberId: tr.toId,
          date: tr.date || getLocalDateIso(),
          updatedAt: nowIso
        };
        const res = await mutateCloudCatalog((working) => {
          working.finances.push(outRec, inRec);
          return { changed: true };
        });
        latestCatalog = res.catalog;
        snapshot.lastActions[chatId] = {
          store: 'finances',
          id: outRec.id,
          linkedFinanceId: inRec.id,
          summary: `Transfer ${formatCurrencyIdr(tr.amount)}`
        };
        snapshotDirty = true;
        await sendHtmlMessage(
          config.botToken,
          chatId,
          `🔄 <b>Transfer Kantong Dicatat!</b> <i>[${sourceBadge}]</i>\n💰 ${escapeHtml(formatCurrencyIdr(tr.amount))}\n📤 Dari: <b>${escapeHtml(getMemberName(latestCatalog.familyMembers, tr.fromId))}</b>\n📥 Ke: <b>${escapeHtml(getMemberName(latestCatalog.familyMembers, tr.toId))}</b>\n\n${getSyncBadge()}`
        );
        continue;
      }

      if (intent.kind === 'add_meal') {
        const rec = { id: `tg-meal-${suffixId}`, ...intent.meal, updatedAt: nowIso };
        let linkedFin = null;
        if (Number(intent.expenseAmount || 0) > 0) {
          linkedFin = {
            id: `tg-fin-meal-${suffixId}`,
            type: 'expense',
            amount: Number(intent.expenseAmount),
            title: `${rec.slot}: ${rec.menu}`,
            category: 'Makan & Minum',
            memberId: rec.memberId || 'all',
            date: rec.date || getLocalDateIso(),
            updatedAt: nowIso
          };
        }
        const res = await mutateCloudCatalog((working) => {
          working.meals.push(rec);
          if (linkedFin) working.finances.push(linkedFin);
          return { changed: true };
        });
        latestCatalog = res.catalog;
        snapshot.lastActions[chatId] = {
          store: 'meals',
          id: rec.id,
          linkedFinanceId: linkedFin?.id,
          summary: `Makan (${rec.slot}): ${rec.menu}`
        };
        snapshotDirty = true;

        const extraNote = linkedFin
          ? `💸 <b>Pengeluaran ikut dicatat:</b> ${escapeHtml(formatCurrencyIdr(linkedFin.amount))}`
          : '';
        const sent = await sendHtmlMessage(
          config.botToken,
          chatId,
          buildItemCardHtml('meals', rec, latestCatalog, { sourceBadge, extraNote }),
          buildItemButtons('meals', rec)
        );
        if (sent?.message_id) snapshot.messageItemMap[String(sent.message_id)] = { store: 'meals', id: rec.id };
        continue;
      }

      if (intent.kind === 'add_workout') {
        const w = intent.workout;
        const duration = Number(w.durationMinutes || 30);
        const dist = Number(w.distanceKm || 0);
        const rec = {
          id: `tg-wrk-${suffixId}`,
          ...w,
          durationMinutes: duration,
          distanceKm: dist,
          calories: Number(w.calories || estimateWorkoutCalories(w.workoutType || 'lainnya', duration, dist)),
          updatedAt: nowIso
        };
        const res = await mutateCloudCatalog((working) => {
          working.workouts.push(rec);
          return { changed: true };
        });
        latestCatalog = res.catalog;
        snapshot.lastActions[chatId] = { store: 'workouts', id: rec.id, summary: `Olahraga: ${rec.title}` };
        snapshotDirty = true;
        const sent = await sendHtmlMessage(
          config.botToken,
          chatId,
          buildItemCardHtml('workouts', rec, latestCatalog, { sourceBadge }),
          buildItemButtons('workouts', rec)
        );
        if (sent?.message_id) snapshot.messageItemMap[String(sent.message_id)] = { store: 'workouts', id: rec.id };
        continue;
      }

      if (intent.kind === 'add_health') {
        const rec = { id: `tg-hlt-${suffixId}`, ...intent.health, updatedAt: nowIso };
        const res = await mutateCloudCatalog((working) => {
          working.healthLogs.push(rec);
          return { changed: true };
        });
        latestCatalog = res.catalog;
        snapshot.lastActions[chatId] = { store: 'healthLogs', id: rec.id, summary: `Kesehatan: ${rec.title}` };
        snapshotDirty = true;
        const sent = await sendHtmlMessage(
          config.botToken,
          chatId,
          buildItemCardHtml('healthLogs', rec, latestCatalog, { sourceBadge }),
          buildItemButtons('healthLogs', rec)
        );
        if (sent?.message_id) snapshot.messageItemMap[String(sent.message_id)] = { store: 'healthLogs', id: rec.id };
        continue;
      }

      if (intent.kind === 'log_maintenance') {
        const m = intent.maintenance;
        const baseRecord = {
          id: `tg-mnt-${suffixId}`,
          title: m.title,
          assetType: m.assetType || 'rumah',
          scheduleType: m.scheduleType || 'interval_months',
          intervalMonths: m.intervalMonths || 0,
          intervalKm: m.intervalKm || 0,
          annualMonth: m.annualMonth || 0,
          annualDay: m.annualDay || 20,
          lastDoneDate: m.date || getLocalDateIso(),
          lastOdometer: m.odometer || 0,
          currentOdometer: m.odometer || 0,
          lastCost: m.cost || 0,
          notes: m.notes || '',
          updatedAt: nowIso
        };
        const savedRecord = { ...baseRecord, ...computeNextSchedule(baseRecord) };
        const tips = buildSmartRecommendation(savedRecord).slice(0, 2);
        const res = await mutateCloudCatalog((working) => {
          working.maintenance.push(savedRecord);
          if (Number(m.cost || 0) > 0) {
            working.finances.push({
              id: `tg-fin-mnt-${suffixId}`,
              type: 'expense',
              amount: Number(m.cost),
              title: `Perawatan: ${savedRecord.title}`,
              category: savedRecord.assetType === 'motor' || savedRecord.assetType === 'mobil' ? 'Transportasi' : 'Tagihan Rumah',
              memberId: 'all',
              date: savedRecord.lastDoneDate,
              updatedAt: nowIso
            });
          }
          return { changed: true };
        });
        latestCatalog = res.catalog;
        snapshot.lastActions[chatId] = { store: 'maintenance', id: savedRecord.id, summary: `Perawatan: ${savedRecord.title}` };
        snapshotDirty = true;
        const sent = await sendHtmlMessage(
          config.botToken,
          chatId,
          buildItemCardHtml('maintenance', savedRecord, latestCatalog, {
            sourceBadge,
            extraNote: tips.length ? `💡 <i>${escapeHtml(tips.join(' • '))}</i>` : ''
          }),
          buildItemButtons('maintenance', savedRecord)
        );
        if (sent?.message_id) snapshot.messageItemMap[String(sent.message_id)] = { store: 'maintenance', id: savedRecord.id };
        continue;
      }

      if (intent.kind === 'update_body_metrics') {
        const m = intent.metrics;
        const res = await mutateCloudCatalog((working) => {
          const i = working.familyMembers.findIndex((fm) => fm.id === m.memberId);
          if (i < 0) return { changed: false };
          working.familyMembers[i] = {
            ...working.familyMembers[i],
            weightKg: m.weightKg || working.familyMembers[i].weightKg || null,
            heightCm: m.heightCm || working.familyMembers[i].heightCm || null,
            updatedAt: nowIso
          };
          return { changed: true, meta: { member: working.familyMembers[i] } };
        });
        if (res.changed) {
          latestCatalog = res.catalog;
          snapshotDirty = true;
          const mem = res.meta.member;
          const profile = computeMemberCalorieProfile(mem);
          const lines = [
            `⚖️ <b>Profil Tubuh ${escapeHtml(mem.name)} Diperbarui!</b> <i>[${sourceBadge}]</i>`,
            `• BB: <b>${mem.weightKg || '-'} kg</b> • TB: <b>${mem.heightCm || '-'} cm</b>`
          ];
          if (profile) {
            lines.push(`• IMT: <b>${profile.bmi}</b> (${escapeHtml(profile.bmiCategory)})`);
            lines.push(`• Target kalori: <b>${profile.targetCalories.toLocaleString('id-ID')} kkal/hari</b>`);
          }
          lines.push('', getSyncBadge());
          await sendHtmlMessage(config.botToken, chatId, lines.join('\n'));
        }
        continue;
      }

      // Notes, Memories, Trips, Goals
      const genericMap = {
        add_note: { store: 'notes', payload: intent.note, prefix: 'tg-note' },
        add_memory: { store: 'memories', payload: intent.memory, prefix: 'tg-mem' },
        add_trip: { store: 'trips', payload: intent.trip, prefix: 'tg-trip' },
        add_goal: { store: 'goals', payload: intent.goal, prefix: 'tg-goal' }
      };
      if (genericMap[intent.kind]) {
        const { store: sName, payload, prefix } = genericMap[intent.kind];
        const rec = { id: `${prefix}-${suffixId}`, ...payload, updatedAt: nowIso };
        const res = await mutateCloudCatalog((working) => {
          working[sName].push(rec);
          return { changed: true };
        });
        latestCatalog = res.catalog;
        snapshot.lastActions[chatId] = { store: sName, id: rec.id, summary: rec.title || sName };
        snapshotDirty = true;
        const sent = await sendHtmlMessage(
          config.botToken,
          chatId,
          buildItemCardHtml(sName, rec, latestCatalog, { sourceBadge }),
          buildItemButtons(sName, rec)
        );
        if (sent?.message_id) snapshot.messageItemMap[String(sent.message_id)] = { store: sName, id: rec.id };
        continue;
      }

      // Unrecognized fallback -> always give helpful interactive feedback!
      await sendHtmlMessage(
        config.botToken,
        chatId,
        [
          `🤔 <b>Pesan diterima, tapi saya belum yakin maksudnya:</b>`,
          `<i>"${escapeHtml(rawText.slice(0, 80))}"</i>`,
          '',
          `Coba tambahkan sedikit detail, misalnya:`,
          `• <code>beli bensin 50rb</code> (Keuangan)`,
          `• <code>sarapan bubur ayam</code> (Makan)`,
          `• <code>lari 30 menit 4km</code> (Olahraga)`,
          `• <code>catatan: ...</code> (Catatan Rumah)`,
          '',
          `Atau pilih rekap cepat di bawah:`
        ].join('\n'),
        buildInteractiveMenuKeyboard('help')
      );
    }

    if (snapshotDirty) {
      await saveSnapshot(tgStore, {
        ...latestCatalog,
        lastActions: snapshot.lastActions,
        pendingEdits: snapshot.pendingEdits,
        messageItemMap: snapshot.messageItemMap
      });
    }

    return Response.json(
      { ok: true, count: intents.length, source },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Telegram webhook error:', err);
    return Response.json(
      { ok: true, handled_error: true, message: err?.message || 'Internal error' },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }
};

export const config = {
  path: '/api/telegram-webhook',
  method: ['POST']
};
