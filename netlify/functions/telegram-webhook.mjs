import {
  sendTelegramMessage,
  parseTelegramMessageIntent,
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
  buildDailyFullSummaryText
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
  'add_goal'
]);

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

  return '';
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

    const intent = parseTelegramMessageIntent(msg, stateContext);
    if (!intent) {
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
      intent.kind === 'claim_identity' ||
      intent.kind === 'query_help';

    if (!isAllowed) {
      return Response.json({ ok: true, ignored: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const isMutating = MUTATING_KINDS.has(intent.kind);
    if (isMutating) {
      const { modified } = await enqueueInboxUpdate(store, update, true);
      if (!modified) {
        return Response.json({ ok: true, duplicate: true }, { headers: { 'Cache-Control': 'no-store' } });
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

    const replyChatId = intent.chatId || config.allowedChatIds?.[0] || '';
    const replyText = buildReplyForIntent(intent, snapshot);
    if (replyChatId && replyText) {
      try {
        await sendTelegramMessage(config.botToken, replyChatId, replyText);
      } catch {
        // Keep webhook 200 OK so Telegram does not retry and duplicate inbox records.
      }
    }

    return Response.json(
      { ok: true, kind: intent.kind, queued: isMutating },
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
