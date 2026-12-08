import {
  sendTelegramMessage,
  parseTelegramMessageIntents,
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

const EDIT_HINT_FOOTER = '\n\n(Tersimpan di RUMAHKU. Balas "batal" untuk menghapus atau "ubah ..." jika ada yang keliru.)';

function getMemberName(familyMembers, memberId) {
  if (!memberId || memberId === 'all') return 'Kas Bersama';
  const found = (familyMembers || []).find((m) => m.id === memberId);
  return found?.name || 'Keluarga';
}

function getRoomName(rooms, roomId) {
  const found = (rooms || []).find((r) => r.id === roomId);
  return found?.name || 'Rak Arsip';
}

function buildReplyForIntent(intent, snapshot) {
  const familyMembers = snapshot.familyMembers || [];
  const rooms = snapshot.rooms || [];

  if (intent.kind === 'claim_identity') {
    if (!intent.senderId) {
      return 'Maaf, Telegram tidak menyertakan User ID pengirim (kirim dari chat pribadi atau grup, bukan channel).';
    }
    if (intent.role === 'husband') {
      return `Siap, Pak Suami! Akun Telegram Anda${intent.senderName ? ` (${intent.senderName})` : ''} dengan ID ${intent.senderId} sudah terdaftar sebagai Pak Suami.\nMulai sekarang, catatan keuangan, makan, kesehatan, dan dokumen dari akun ini otomatis masuk ke profil & Kantong Pak Suami.`;
    }
    return `Siap, Bu Istri! Akun Telegram Anda${intent.senderName ? ` (${intent.senderName})` : ''} dengan ID ${intent.senderId} sudah terdaftar sebagai Bu Istri.\nMulai sekarang, catatan makan (prioritas GERD), kesehatan, dokumen, dan keuangan dari akun ini otomatis masuk ke profil & Kantong Bu Istri.`;
  }

  if (intent.kind === 'query_identity') {
    const label =
      intent.senderPocket && intent.senderPocket !== 'all'
        ? getMemberName(familyMembers, intent.senderPocket)
        : 'Belum terdaftar (default: Kas Bersama)';
    return `Identitas Telegram Anda:\n- Nama: ${intent.senderName || '-'}\n- User ID: ${intent.senderId || '-'}\n- Terdaftar sebagai: ${label}\n\nKetik "saya suami" atau "saya istri" jika ingin mendaftarkan/mengubah identitas.`;
  }

  if (intent.kind === 'query_help') {
    return buildTelegramHelpReply();
  }

  if (intent.kind === 'query_rekap') {
    const monthStr = getLocalDateIso().slice(0, 7);
    const analysis = analyzeFinances(snapshot.finances, snapshot.bills, snapshot.goals, monthStr);
    const pockets = computePocketBalances(snapshot.finances, familyMembers, monthStr);
    return buildFinanceSummaryText(analysis, snapshot.goals, pockets);
  }

  if (intent.kind === 'query_daily_summary') {
    const todayIso = getLocalDateIso();
    return buildDailyFullSummaryText({
      dateIso: todayIso,
      meals: snapshot.meals,
      workouts: snapshot.workouts,
      finances: snapshot.finances,
      healthLogs: snapshot.healthLogs,
      familyMembers
    });
  }

  if (intent.kind === 'query_meals') {
    const todayIso = getLocalDateIso();
    const mealAnalysis = analyzeDailyMeals(snapshot.meals, familyMembers, todayIso, snapshot.workouts || []);
    const variety = suggestMealVariety(snapshot.meals);
    return buildMealsSummaryText(mealAnalysis, variety);
  }

  if (intent.kind === 'query_meal_suggest') {
    const variety = suggestMealVariety(snapshot.meals);
    const lines = ['Rekomendasi Menu Ramah GERD & Keluarga:'];
    if (variety.repeatedMenus.length > 0) {
      lines.push(
        `Menu yang sering diulang 5 hari terakhir: ${variety.repeatedMenus.map((r) => `${r.name} (${r.count}x)`).join(', ')}`
      );
    }
    variety.suggestions.forEach((s) => {
      lines.push(`- ${s.name} (${s.slot}): ${s.note}`);
    });
    return lines.join('\n');
  }

  if (intent.kind === 'query_health') {
    const monthStr = getLocalDateIso().slice(0, 7);
    const healthAnalysis = analyzeMonthlyHealth(snapshot.healthLogs, familyMembers, monthStr);
    return buildHealthSummaryText(healthAnalysis);
  }

  if (intent.kind === 'query_maintenance') {
    return buildMaintenanceSummaryText(snapshot.maintenance);
  }

  if (intent.kind === 'query_workouts') {
    const monthStr = getLocalDateIso().slice(0, 7);
    const analysis = analyzeWorkouts(snapshot.workouts, familyMembers, monthStr);
    return buildWorkoutSummaryText(analysis);
  }

  if (intent.kind === 'query_bills') {
    const curMonth = getLocalDateIso().slice(0, 7);
    const curYear = curMonth.slice(0, 4);
    if (!snapshot.bills || snapshot.bills.length === 0) {
      return 'Belum ada tagihan rutin yang tersinkron di RUMAHKU.';
    }
    const lines = snapshot.bills.map((b) => {
      const paid = b.frequency === 'yearly' ? b.lastPaidYear === curYear : b.lastPaidMonth === curMonth;
      return `- ${b.title} (${formatCurrencyIdr(b.amount)}): ${paid ? 'Lunas' : 'Belum Lunas'}`;
    });
    return `Status Tagihan Rutin (${curMonth}):\n${lines.join('\n')}`;
  }

  if (intent.kind === 'query_search') {
    const kw = intent.keyword.toLowerCase();
    const docHits = (snapshot.documents || []).filter((d) =>
      [d.title, d.docNumber, d.docType, d.notes].filter(Boolean).join(' ').toLowerCase().includes(kw)
    );
    const noteHits = (snapshot.notes || []).filter((n) =>
      [n.title, n.body, n.category].filter(Boolean).join(' ').toLowerCase().includes(kw)
    );
    if (docHits.length === 0 && noteHits.length === 0) {
      return `Tidak ditemukan dokumen atau catatan untuk "${intent.keyword}".`;
    }
    const lines = [];
    docHits.slice(0, 5).forEach((d) => {
      const rm = getRoomName(rooms, d.roomId);
      const link = d.driveUrl ? ` (${d.driveUrl})` : '';
      lines.push(`- [Dokumen - ${rm}] ${d.title}${d.docNumber ? ` · No: ${d.docNumber}` : ''}${link}`);
    });
    noteHits.slice(0, 3).forEach((n) => {
      lines.push(`- [Catatan] ${n.title}: ${String(n.body || '').slice(0, 80)}`);
    });
    return `Hasil pencarian "${intent.keyword}":\n${lines.join('\n')}`;
  }

  if (intent.kind === 'transfer_pocket') {
    const tr = intent.transfer;
    const fromLabel = tr.fromId === 'all' ? 'Kas Bersama' : `Kantong ${getMemberName(familyMembers, tr.fromId)}`;
    const toLabel = tr.toId === 'all' ? 'Kas Bersama' : `Kantong ${getMemberName(familyMembers, tr.toId)}`;
    return `Transfer ${formatCurrencyIdr(tr.amount)} dari ${fromLabel} ke ${toLabel} diterima & akan langsung masuk ke dashboard RUMAHKU.`;
  }

  if (intent.kind === 'upload_document') {
    const c = intent.classification;
    const roomName = getRoomName(rooms, c.roomId);
    return `Dokumen "${c.title}" diterima untuk ruangan ${roomName}. Berkas akan otomatis diunduh ke RUMAHKU & Google Drive saat dashboard dibuka.`;
  }

  if (intent.kind === 'upload_workout') {
    const c = intent.classification;
    const w = c.workout || {};
    const memberName = getMemberName(familyMembers, c.memberId);
    const duration = Number(w.durationMinutes || 30);
    const dist = Number(w.distanceKm || 0);
    const calories = Number(w.calories || estimateWorkoutCalories(w.workoutType || 'lainnya', duration, dist));
    const distPart = dist > 0 ? ` · ${dist} km` : '';
    return `Olahraga & foto diterima: ${memberName} - ${w.title || 'Aktivitas Olahraga'} (${duration} mnt${distPart}, ~${calories} kkal). Akan otomatis tersinkron ke RUMAHKU saat dashboard dibuka.`;
  }

  if (intent.kind === 'upload_memory') {
    const c = intent.classification;
    return `Core Memory "${c.title}" diterima. Foto akan otomatis tersimpan ke RUMAHKU & Google Drive saat dashboard dibuka.`;
  }

  if (intent.kind === 'add_finance') {
    const f = intent.finance;
    const labelJenis = f.type === 'income' ? 'Pemasukan' : 'Pengeluaran';
    const pocketName =
      !f.memberId || f.memberId === 'all'
        ? 'Kas Bersama'
        : `Kantong ${getMemberName(familyMembers, f.memberId)}`;
    return `Tercatat: ${labelJenis} ${formatCurrencyIdr(f.amount)} untuk "${f.title}" (${f.category} · ${pocketName}).`;
  }

  if (intent.kind === 'add_note') {
    return `Catatan "${intent.note.title}" diterima & akan masuk ke Catatan Rumah.`;
  }

  if (intent.kind === 'add_memory') {
    return `Core Memory "${intent.memory.title}" diterima & akan masuk ke RUMAHKU.`;
  }

  if (intent.kind === 'add_trip') {
    return `Rencana Jalan-Jalan "${intent.trip.title}" diterima & akan masuk ke RUMAHKU.`;
  }

  if (intent.kind === 'add_meal') {
    const meal = intent.meal;
    const memberName = getMemberName(familyMembers, meal.memberId);
    let financeLine = '';
    if (Number(intent.expenseAmount || 0) > 0) {
      const partsText =
        Array.isArray(intent.expenseParts) && intent.expenseParts.length > 1
          ? ` (${intent.expenseParts.map((v) => formatCurrencyIdr(v)).join(' + ')})`
          : '';
      const pocketLabel = meal.memberId && meal.memberId !== 'all' ? `Kantong ${memberName}` : 'Kas Bersama';
      financeLine = `\nPengeluaran dicatat: ${formatCurrencyIdr(intent.expenseAmount)}${partsText} dari ${pocketLabel}.`;
    }
    const triggerNote =
      Array.isArray(meal.gerdTriggers) && meal.gerdTriggers.length > 0
        ? `\nCatatan GERD: terdeteksi pemicu (${meal.gerdTriggers.join(', ')}). Perbanyak air hangat dan jaga porsi.`
        : '';
    return `Makan dicatat: ${memberName} (${meal.slot}) ${meal.menu} (~${meal.calories} kkal).${financeLine}${triggerNote}`;
  }

  if (intent.kind === 'add_health') {
    const h = intent.health;
    const memberName = getMemberName(familyMembers, h.memberId);
    return `Catatan kesehatan disimpan: ${memberName} - ${h.title} (${h.status === 'sembuh' ? 'Sembuh' : 'Pemulihan'}). Semoga lekas membaik.`;
  }

  if (intent.kind === 'log_maintenance') {
    const m = intent.maintenance;
    const baseRecord = {
      title: m.title,
      assetType: m.assetType,
      scheduleType: m.scheduleType || 'interval_months',
      intervalMonths: m.intervalMonths || 0,
      intervalKm: m.intervalKm || 0,
      annualMonth: m.annualMonth || 0,
      annualDay: m.annualDay || 20,
      lastDoneDate: m.date,
      lastOdometer: m.odometer || 0,
      currentOdometer: m.odometer || 0,
      lastCost: m.cost || 0,
      notes: m.notes
    };
    const next = computeNextSchedule(baseRecord);
    const savedRecord = { ...baseRecord, ...next };
    const tips = buildSmartRecommendation(savedRecord);
    const replyLines = [
      `Perawatan dicatat: ${savedRecord.title} (${formatDateId(m.date)})`,
      savedRecord.nextDueDate ? `Jadwal berikutnya: ${formatDateId(savedRecord.nextDueDate)}` : '',
      Number(savedRecord.nextDueKm || 0) > 0
        ? `Target KM berikutnya: ${Number(savedRecord.nextDueKm).toLocaleString('id-ID')} km`
        : '',
      m.cost > 0 ? `Biaya ${formatCurrencyIdr(m.cost)} juga dicatat ke Keuangan Rumah.` : '',
      'Rekomendasi:',
      ...tips.slice(0, 3).map((t) => `- ${t}`)
    ].filter(Boolean);
    return replyLines.join('\n');
  }

  if (intent.kind === 'add_workout') {
    const w = intent.workout;
    const memberName = getMemberName(familyMembers, w.memberId);
    const duration = Number(w.durationMinutes || 30);
    const dist = Number(w.distanceKm || 0);
    const calories = Number(w.calories || estimateWorkoutCalories(w.workoutType || 'lainnya', duration, dist));
    const distPart = dist > 0 ? ` · ${dist} km` : '';
    return `Olahraga dicatat: ${memberName} - ${w.title || 'Aktivitas Olahraga'} (${duration} mnt${distPart}, ~${calories} kkal). Tetap semangat!`;
  }

  if (intent.kind === 'add_goal') {
    return `Goal "${intent.goal.title}" diterima & akan masuk ke RUMAHKU.`;
  }

  if (intent.kind === 'update_body_metrics') {
    const m = intent.metrics;
    const target = familyMembers.find((fm) => fm.id === m.memberId) || familyMembers[0];
    const updatedMember = {
      ...(target || { id: m.memberId, name: 'Anggota' }),
      weightKg: m.weightKg || target?.weightKg || null,
      heightCm: m.heightCm || target?.heightCm || null
    };
    const profile = computeMemberCalorieProfile(updatedMember);
    const base = `Profil tubuh ${updatedMember.name} diperbarui: ${updatedMember.weightKg ? `BB ${updatedMember.weightKg} kg` : ''}${updatedMember.weightKg && updatedMember.heightCm ? ' · ' : ''}${updatedMember.heightCm ? `TB ${updatedMember.heightCm} cm` : ''}.`;
    if (profile) {
      return `${base}\n- IMT: ${profile.bmi} (${profile.bmiCategory})\n- Target kalori optimal: ${profile.targetCalories.toLocaleString('id-ID')} kkal/hari (TDEE ${profile.tdee.toLocaleString('id-ID')} kkal)\n- Kebutuhan air: ~${profile.waterGlasses} gelas/hari`;
    }
    return `${base}\nLengkapi berat & tinggi badan (misal: "bb 65 tb 170") untuk menghitung IMT & target kalori harian.`;
  }

  if (intent.kind === 'undo_last') {
    const last = snapshot?.lastActions?.[intent.chatId];
    if (!last) {
      return 'Belum ada catatan terakhir yang bisa dibatalkan. Anda juga bisa mengedit atau menghapus langsung di dashboard RUMAHKU.';
    }
    return `Siap, catatan terakhir (${last.summary}) dibatalkan dan dihapus dari RUMAHKU.`;
  }

  if (intent.kind === 'edit_last') {
    const last = snapshot?.lastActions?.[intent.chatId];
    if (!last || !intent.edit?.rawBody) {
      return [
        'Untuk mengubah catatan terakhir, kirim perintah seperti:',
        '- "ubah jadi nasi goreng 450 kkal" (ubah menu/kalori makan terakhir)',
        '- "ubah 35rb" atau "ubah jadi bensin 35rb" (ubah nominal/judul pengeluaran terakhir)',
        '- "ubah jadi bu istri" (ubah pemilik catatan terakhir)',
        'Atau ketik "batal" untuk menghapus catatan terakhir lalu kirim ulang.'
      ].join('\n');
    }
    return `Catatan terakhir berhasil dikoreksi: ${last.summary}`;
  }

  if (intent.kind === 'unrecognized') {
    const snippet = String(intent.rawText || '').slice(0, 50);
    return [
      `Pesan "${snippet}" belum tercatat otomatis karena formatnya belum saya kenali.`,
      '',
      'Contoh yang langsung saya catat:',
      '- Makan: "sarapan bubur ayam" atau "istri makan siang sup ayam"',
      '- Keuangan: "beli bensin 50rb" atau "gaji masuk 7jt"',
      '- Olahraga: "lari 30 menit 4km"',
      '- Berat/Tinggi: "bb istri 55 tb 158"',
      '- Rekap: "rekap harian" / "cek makan" / "rekap bulan ini"',
      '- Koreksi: "batal" (hapus terakhir) atau "ubah jadi ..."',
      '',
      'Ketik "panduan" untuk melihat daftar lengkap perintah.'
    ].join('\n');
  }

  return '';
}

function applyIntentToSnapshot(snapshot, intent, updateId) {
  const next = {
    ...snapshot,
    familyMembers: [...(snapshot.familyMembers || [])],
    meals: [...(snapshot.meals || [])],
    finances: [...(snapshot.finances || [])],
    workouts: [...(snapshot.workouts || [])],
    healthLogs: [...(snapshot.healthLogs || [])],
    lastActions: { ...(snapshot.lastActions || {}) }
  };
  const chatId = intent.chatId || 'default';
  const nowIso = new Date().toISOString();

  if (intent.kind === 'add_meal') {
    const rec = { id: `tg-meal-${updateId}`, ...intent.meal, updatedAt: nowIso };
    next.meals.push(rec);
    const name = getMemberName(next.familyMembers, rec.memberId);
    next.lastActions[chatId] = { store: 'meals', id: rec.id, summary: `Makan ${name} (${rec.slot}): ${rec.menu} (~${rec.calories} kkal)` };
    if (Number(intent.expenseAmount || 0) > 0) {
      const finRec = {
        id: `tg-fin-meal-${updateId}`,
        type: 'expense',
        amount: Number(intent.expenseAmount),
        title: `${rec.slot}: ${rec.menu}`,
        category: 'Makan & Minum',
        memberId: rec.memberId || 'all',
        date: rec.date,
        updatedAt: nowIso
      };
      next.finances.push(finRec);
      next.lastActions[chatId].linkedFinanceId = finRec.id;
    }
    return { nextSnapshot: next, changed: true };
  }

  if (intent.kind === 'add_finance') {
    const rec = { id: `tg-fin-${updateId}`, ...intent.finance, updatedAt: nowIso };
    next.finances.push(rec);
    next.lastActions[chatId] = { store: 'finances', id: rec.id, summary: `${rec.title} (${formatCurrencyIdr(rec.amount)})` };
    return { nextSnapshot: next, changed: true };
  }

  if (intent.kind === 'add_workout') {
    const w = intent.workout;
    const duration = Number(w.durationMinutes || 30);
    const dist = Number(w.distanceKm || 0);
    const calories = Number(w.calories || estimateWorkoutCalories(w.workoutType || 'lainnya', duration, dist));
    const rec = { id: `tg-wrk-${updateId}`, ...w, durationMinutes: duration, distanceKm: dist, calories, updatedAt: nowIso };
    next.workouts.push(rec);
    next.lastActions[chatId] = { store: 'workouts', id: rec.id, summary: `Olahraga: ${rec.title || 'Olahraga'} (${duration} mnt)` };
    return { nextSnapshot: next, changed: true };
  }

  if (intent.kind === 'add_health') {
    const rec = { id: `tg-hlt-${updateId}`, ...intent.health, updatedAt: nowIso };
    next.healthLogs.push(rec);
    next.lastActions[chatId] = { store: 'healthLogs', id: rec.id, summary: `Kesehatan: ${rec.title}` };
    return { nextSnapshot: next, changed: true };
  }

  if (intent.kind === 'update_body_metrics') {
    const m = intent.metrics;
    const idx = next.familyMembers.findIndex((fm) => fm.id === m.memberId);
    if (idx >= 0) {
      next.familyMembers[idx] = {
        ...next.familyMembers[idx],
        weightKg: m.weightKg || next.familyMembers[idx].weightKg || null,
        heightCm: m.heightCm || next.familyMembers[idx].heightCm || null,
        updatedAt: nowIso
      };
      return { nextSnapshot: next, changed: true };
    }
    return { nextSnapshot: next, changed: false };
  }

  if (intent.kind === 'undo_last') {
    const last = next.lastActions[chatId];
    if (!last) return { nextSnapshot: next, changed: false };
    if (Array.isArray(next[last.store])) {
      next[last.store] = next[last.store].filter((item) => item.id !== last.id);
    }
    if (last.linkedFinanceId) {
      next.finances = next.finances.filter((item) => item.id !== last.linkedFinanceId);
    }
    delete next.lastActions[chatId];
    return { nextSnapshot: next, changed: true };
  }

  if (intent.kind === 'edit_last') {
    const last = next.lastActions[chatId];
    const ed = intent.edit || {};
    if (!last || !ed.rawBody || !Array.isArray(next[last.store])) {
      return { nextSnapshot: next, changed: false };
    }
    const idx = next[last.store].findIndex((item) => item.id === last.id);
    if (idx < 0) return { nextSnapshot: next, changed: false };
    const item = { ...next[last.store][idx], updatedAt: nowIso };
    if (last.store === 'meals') {
      if (ed.newText) {
        item.menu = ed.newText.charAt(0).toUpperCase() + ed.newText.slice(1);
        item.gerdTriggers = detectGerdTriggers(item.menu);
        if (!ed.calories) item.calories = estimateIndonesianCalories(item.menu).calories;
      }
      if (ed.calories > 0) item.calories = ed.calories;
      if (ed.slot) item.slot = ed.slot;
      if (ed.memberId) item.memberId = ed.memberId;
      next[last.store][idx] = item;
      const name = getMemberName(next.familyMembers, item.memberId);
      next.lastActions[chatId] = { ...last, summary: `Makan ${name} (${item.slot}): ${item.menu} (~${item.calories} kkal)` };
      return { nextSnapshot: next, changed: true };
    }
    if (last.store === 'finances') {
      if (ed.amount > 0) item.amount = ed.amount;
      if (ed.newText) item.title = ed.newText.charAt(0).toUpperCase() + ed.newText.slice(1);
      if (ed.memberId) item.memberId = ed.memberId;
      next[last.store][idx] = item;
      next.lastActions[chatId] = { ...last, summary: `${item.title} (${formatCurrencyIdr(item.amount)})` };
      return { nextSnapshot: next, changed: true };
    }
    if (ed.newText) item.title = ed.newText.charAt(0).toUpperCase() + ed.newText.slice(1);
    if (ed.memberId) item.memberId = ed.memberId;
    next[last.store][idx] = item;
    next.lastActions[chatId] = { ...last, summary: item.title || last.summary };
    return { nextSnapshot: next, changed: true };
  }

  return { nextSnapshot: next, changed: false };
}

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ ok: false, error: 'Method not allowed.' }, { status: 405 });
  }

  try {
    const store = getTelegramStore();
    const config = await getWebhookConfig(store);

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
    const msg = update?.message || update?.channel_post;
    if (!update || !msg) {
      return Response.json({ ok: true, ignored: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const snapshot = await getSnapshot(store);
    const stateContext = {
      ...snapshot,
      settings: {
        tgHusbandUserId: config.tgHusbandUserId,
        tgWifeUserId: config.tgWifeUserId
      }
    };

    const intents = parseTelegramMessageIntents(msg, stateContext);
    if (intents.length === 0) {
      return Response.json({ ok: true, ignored: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const allowedSet = new Set(
      [
        ...(config.allowedChatIds || []),
        config.tgHusbandUserId,
        config.tgWifeUserId
      ].filter(Boolean)
    );
    const incomingChatId = String(msg.chat?.id || '').trim();
    const isAllowed =
      allowedSet.size === 0 ||
      allowedSet.has(incomingChatId) ||
      intents.some((it) => it.kind === 'claim_identity' || it.kind === 'query_help');

    if (!isAllowed) {
      return Response.json({ ok: true, ignored: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const hasMutating = intents.some((it) => MUTATING_KINDS.has(it.kind));
    let workingSnapshot = snapshot;

    if (hasMutating) {
      const { modified } = await enqueueInboxUpdate(store, update, true);
      if (!modified) {
        return Response.json({ ok: true, duplicate: true }, { headers: { 'Cache-Control': 'no-store' } });
      }
    }

    const replyParts = [];
    let snapshotDirty = false;
    for (let idx = 0; idx < intents.length; idx += 1) {
      const intent = intents[idx];
      const isMutating = MUTATING_KINDS.has(intent.kind);
      const replyBeforeMutate = intent.kind === 'undo_last' ? buildReplyForIntent(intent, workingSnapshot) : '';

      if (isMutating) {
        const suffixId = intents.length > 1 ? `${update.update_id}-${idx + 1}` : update.update_id;
        const applied = applyIntentToSnapshot(workingSnapshot, intent, suffixId);
        if (applied.changed) {
          workingSnapshot = applied.nextSnapshot;
          snapshotDirty = true;
        }

        if (intent.kind === 'claim_identity' && intent.senderId) {
          const nextAllowed = Array.from(new Set([...(config.allowedChatIds || []), intent.senderId, incomingChatId].filter(Boolean)));
          await saveWebhookConfig(store, {
            ...config,
            allowedChatIds: nextAllowed,
            tgHusbandUserId:
              intent.role === 'husband'
                ? intent.senderId
                : config.tgHusbandUserId === intent.senderId
                ? ''
                : config.tgHusbandUserId,
            tgWifeUserId:
              intent.role === 'wife'
                ? intent.senderId
                : config.tgWifeUserId === intent.senderId
                ? ''
                : config.tgWifeUserId
          });
        }
      }

      const part = replyBeforeMutate || buildReplyForIntent(intent, workingSnapshot);
      if (part) replyParts.push(part);
    }

    if (snapshotDirty) {
      workingSnapshot = await saveSnapshot(store, workingSnapshot);
    }

    const replyChatId = intents[0]?.chatId || config.allowedChatIds?.[0] || '';
    const baseReplyText =
      replyParts.length > 1
        ? `Tercatat ${replyParts.length} aktivitas sekaligus:\n${replyParts.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
        : replyParts[0] || '';
    const shouldAppendEditHint =
      hasMutating &&
      intents.some(
        (it) =>
          MUTATING_KINDS.has(it.kind) &&
          !['claim_identity', 'undo_last', 'edit_last', 'update_body_metrics'].includes(it.kind)
      );
    const replyText = baseReplyText
      ? `${baseReplyText}${shouldAppendEditHint ? EDIT_HINT_FOOTER : ''}`
      : '';
    if (replyChatId && replyText) {
      try {
        await sendTelegramMessage(config.botToken, replyChatId, replyText);
      } catch {
        // Keep webhook 200 OK so Telegram does not retry and duplicate inbox records.
      }
    }

    return Response.json(
      { ok: true, kind: intents.length > 1 ? 'multi' : intents[0].kind, count: intents.length, queued: hasMutating },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: err?.message || 'Gagal memproses webhook Telegram.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
};

export const config = {
  path: '/api/telegram-webhook',
  method: ['POST']
};
