import { parseTelegramMessageIntents, extractIndonesianAmount } from '../../js/integrations.js';
import {
  estimateIndonesianCalories,
  detectGerdTriggers,
  guessMealSlotByHour
} from '../../js/health.js';
import { estimateWorkoutCalories } from '../../js/workout.js';
import { getLocalDateIso, getLocalHour, getLocalTimeHm } from '../../js/utils.js';
import { getEnv } from './google-cloud.mjs';

const FINANCE_CATEGORIES = [
  'Dapur & Harian',
  'Makan & Minum',
  'Tagihan Rumah',
  'Anak & Pendidikan',
  'Kesehatan',
  'Transportasi',
  'Jalan-Jalan',
  'Tabungan & Goals',
  'Gaji & Usaha',
  'Lainnya'
];

const CLASSIFIER_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      description: 'Daftar 1 atau lebih aksi/intent yang terdeteksi dari pesan bebas pengguna.',
      items: {
        type: 'OBJECT',
        properties: {
          kind: {
            type: 'STRING',
            enum: [
              'add_finance',
              'transfer_pocket',
              'add_meal',
              'add_workout',
              'add_health',
              'log_maintenance',
              'update_body_metrics',
              'add_note',
              'add_memory',
              'add_trip',
              'add_goal',
              'query_daily_summary',
              'query_rekap',
              'query_meals',
              'query_meal_suggest',
              'query_health',
              'query_workouts',
              'query_maintenance',
              'query_bills',
              'query_search',
              'query_help',
              'undo_last',
              'edit_last',
              'unrecognized'
            ]
          },
          title: { type: 'STRING', description: 'Judul/keterangan singkat dan bersih.' },
          finance_type: { type: 'STRING', enum: ['expense', 'income', ''] },
          amount: { type: 'NUMBER', description: 'Nominal IDR (mis. 50000 untuk 50rb). 0 jika tidak ada.' },
          category: { type: 'STRING', description: 'Kategori keuangan atau catatan.' },
          member_role: {
            type: 'STRING',
            enum: ['husband', 'wife', 'child', 'all', ''],
            description: 'Siapa pemilik/kantong: husband (Pak Suami), wife (Bu Istri), child (Anak), all (Kas Bersama), atau kosong untuk default pengirim.'
          },
          from_role: { type: 'STRING', enum: ['husband', 'wife', 'child', 'all', ''] },
          to_role: { type: 'STRING', enum: ['husband', 'wife', 'child', 'all', ''] },
          meal_slot: { type: 'STRING', enum: ['Sarapan', 'Makan Siang', 'Makan Malam', 'Camilan', ''] },
          calories: { type: 'NUMBER', description: 'Estimasi kalori (kkal), 0 jika tidak disebut.' },
          workout_type: { type: 'STRING', description: 'lari, jalan, sepeda, senam, gym, renang, lainnya' },
          duration_minutes: { type: 'NUMBER' },
          distance_km: { type: 'NUMBER' },
          health_status: { type: 'STRING', enum: ['pemulihan', 'sembuh', ''] },
          asset_type: { type: 'STRING', enum: ['motor', 'mobil', 'rumah', 'elektronik', ''] },
          odometer: { type: 'NUMBER' },
          weight_kg: { type: 'NUMBER' },
          height_cm: { type: 'NUMBER' },
          date_iso: { type: 'STRING', description: 'YYYY-MM-DD jika disebut tanggal spesifik, kosong jika hari ini.' },
          notes: { type: 'STRING', description: 'Catatan tambahan / isi catatan / keyword pencarian / teks edit.' }
        },
        required: ['kind', 'title']
      }
    }
  },
  required: ['items']
};

const EDIT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING', description: 'Judul/menu baru jika diubah, kosong jika tidak diubah.' },
    amount: { type: 'NUMBER', description: 'Nominal baru (IDR) jika diubah, 0 jika tidak diubah.' },
    finance_type: { type: 'STRING', enum: ['expense', 'income', ''] },
    category: { type: 'STRING', description: 'Kategori baru jika diubah, kosong jika tidak.' },
    member_role: { type: 'STRING', enum: ['husband', 'wife', 'child', 'all', ''] },
    meal_slot: { type: 'STRING', enum: ['Sarapan', 'Makan Siang', 'Makan Malam', 'Camilan', ''] },
    calories: { type: 'NUMBER', description: 'Kalori baru jika diubah, 0 jika tidak.' },
    duration_minutes: { type: 'NUMBER' },
    distance_km: { type: 'NUMBER' },
    health_status: { type: 'STRING', enum: ['pemulihan', 'sembuh', ''] },
    notes: { type: 'STRING', description: 'Catatan/isi baru jika diubah, kosong jika tidak.' },
    date_iso: { type: 'STRING', description: 'YYYY-MM-DD jika tanggal diubah, kosong jika tidak.' }
  }
};

function resolveMemberIdByRole(role, familyMembers = [], fallback = 'all') {
  if (!role) return fallback;
  if (role === 'all') return 'all';
  if (role === 'husband') {
    const found = familyMembers.find((m) => /saya|suami|kepala/i.test(`${m.id} ${m.name} ${m.role}`));
    return found?.id || 'member-saya';
  }
  if (role === 'wife') {
    const found = familyMembers.find((m) => /istri|pasangan|ibu/i.test(`${m.id} ${m.name} ${m.role}`));
    return found?.id || 'member-istri';
  }
  if (role === 'child') {
    const found = familyMembers.find((m) => /anak|buah hati/i.test(`${m.id} ${m.name} ${m.role}`));
    return found?.id || 'member-anak';
  }
  return fallback;
}

async function callGeminiStructured(apiKey, systemInstruction, userPrompt, schema) {
  const model = getEnv('GEMINI_MODEL', 'gemini-2.5-flash');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: schema
        }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;
    return JSON.parse(rawText);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapAiItemToIntent(item, ctx) {
  const { chatId, senderId, senderName, senderPocket, familyMembers, todayIso, timeHm, hour } = ctx;
  const base = { chatId, senderId, senderName, senderPocket };
  const dateIso = item.date_iso && /^\d{4}-\d{2}-\d{2}$/.test(item.date_iso) ? item.date_iso : todayIso;
  const defaultMember = senderPocket && senderPocket !== 'all' ? senderPocket : familyMembers[0]?.id || 'member-saya';
  const resolvedMember = resolveMemberIdByRole(item.member_role, familyMembers, defaultMember);

  switch (item.kind) {
    case 'add_finance': {
      const amount = Math.round(Number(item.amount || 0));
      if (amount <= 0) return null;
      const finType = item.finance_type === 'income' ? 'income' : 'expense';
      const cat = FINANCE_CATEGORIES.includes(item.category)
        ? item.category
        : finType === 'income'
          ? 'Gaji & Usaha'
          : 'Dapur & Harian';
      const pocketId = resolveMemberIdByRole(item.member_role, familyMembers, senderPocket || 'all');
      return {
        ...base,
        kind: 'add_finance',
        finance: {
          type: finType,
          amount,
          title: (item.title || 'Transaksi').trim(),
          category: cat,
          memberId: pocketId,
          date: dateIso,
          notes: (item.notes || '').trim()
        }
      };
    }

    case 'transfer_pocket': {
      const amount = Math.round(Number(item.amount || 0));
      if (amount <= 0) return null;
      return {
        ...base,
        kind: 'transfer_pocket',
        transfer: {
          amount,
          fromId: resolveMemberIdByRole(item.from_role, familyMembers, senderPocket || 'all'),
          toId: resolveMemberIdByRole(item.to_role, familyMembers, 'all'),
          date: dateIso,
          notes: (item.title || item.notes || 'Transfer kantong').trim()
        }
      };
    }

    case 'add_meal': {
      const menu = (item.title || 'Makan').trim();
      const slot = item.meal_slot || guessMealSlotByHour(hour);
      const est = estimateIndonesianCalories(menu);
      const calories = Number(item.calories || 0) > 0 ? Math.round(Number(item.calories)) : est.calories;
      const gerdTriggers = detectGerdTriggers(menu);
      const expenseAmount = Math.round(Number(item.amount || 0));
      return {
        ...base,
        kind: 'add_meal',
        expenseAmount: expenseAmount > 0 ? expenseAmount : 0,
        meal: {
          memberId: resolvedMember,
          date: dateIso,
          time: timeHm,
          slot,
          menu,
          calories,
          gerdTriggers,
          notes: (item.notes || '').trim()
        }
      };
    }

    case 'add_workout': {
      const duration = Math.max(5, Math.round(Number(item.duration_minutes || 30)));
      const dist = Number(item.distance_km || 0);
      const wType = (item.workout_type || 'lainnya').toLowerCase();
      const calories =
        Number(item.calories || 0) > 0
          ? Math.round(Number(item.calories))
          : estimateWorkoutCalories(wType, duration, dist);
      return {
        ...base,
        kind: 'add_workout',
        workout: {
          memberId: resolvedMember,
          date: dateIso,
          title: (item.title || 'Aktivitas Olahraga').trim(),
          workoutType: wType,
          durationMinutes: duration,
          distanceKm: dist,
          calories,
          notes: (item.notes || '').trim()
        }
      };
    }

    case 'add_health':
      return {
        ...base,
        kind: 'add_health',
        health: {
          memberId: resolvedMember,
          date: dateIso,
          title: (item.title || 'Catatan Kesehatan').trim(),
          status: item.health_status === 'sembuh' ? 'sembuh' : 'pemulihan',
          notes: (item.notes || '').trim()
        }
      };

    case 'log_maintenance':
      return {
        ...base,
        kind: 'log_maintenance',
        maintenance: {
          title: (item.title || 'Perawatan Aset').trim(),
          assetType: item.asset_type || 'rumah',
          date: dateIso,
          cost: Math.round(Number(item.amount || 0)),
          odometer: Math.round(Number(item.odometer || 0)),
          notes: (item.notes || '').trim()
        }
      };

    case 'update_body_metrics': {
      const w = Number(item.weight_kg || 0);
      const h = Number(item.height_cm || 0);
      if (!w && !h) return null;
      return {
        ...base,
        kind: 'update_body_metrics',
        metrics: {
          memberId: resolvedMember,
          weightKg: w > 0 ? w : null,
          heightCm: h > 0 ? h : null
        }
      };
    }

    case 'add_note':
      return {
        ...base,
        kind: 'add_note',
        note: {
          title: (item.title || 'Catatan').trim(),
          body: (item.notes || item.title || '').trim(),
          category: (item.category || 'Umum').trim(),
          date: dateIso
        }
      };

    case 'add_memory':
      return {
        ...base,
        kind: 'add_memory',
        memory: {
          title: (item.title || 'Kenangan Keluarga').trim(),
          story: (item.notes || '').trim(),
          date: dateIso
        }
      };

    case 'add_trip':
      return {
        ...base,
        kind: 'add_trip',
        trip: {
          title: (item.title || 'Rencana Jalan-Jalan').trim(),
          targetDate: dateIso,
          budget: Math.round(Number(item.amount || 0)),
          notes: (item.notes || '').trim()
        }
      };

    case 'add_goal':
      return {
        ...base,
        kind: 'add_goal',
        goal: {
          title: (item.title || 'Target Keluarga').trim(),
          targetAmount: Math.round(Number(item.amount || 0)),
          currentAmount: 0,
          notes: (item.notes || '').trim()
        }
      };

    case 'query_search':
      return { ...base, kind: 'query_search', keyword: (item.notes || item.title || '').trim() };

    case 'query_daily_summary':
    case 'query_rekap':
    case 'query_meals':
    case 'query_meal_suggest':
    case 'query_health':
    case 'query_workouts':
    case 'query_maintenance':
    case 'query_bills':
    case 'query_help':
    case 'undo_last':
      return { ...base, kind: item.kind };

    case 'edit_last':
      return {
        ...base,
        kind: 'edit_last',
        edit: { rawBody: (item.notes || item.title || '').trim() }
      };

    default:
      return null;
  }
}

/**
 * Hybrid Classifier:
 * 1. Explicit slash commands & media attachments use deterministic rule parser directly (fast & exact).
 * 2. Free text uses Gemini AI structured output (if GEMINI_API_KEY configured) so natural Bahasa Indonesia
 *    prompts & multi-activity messages are understood accurately, with seamless fallback to rule-based parser.
 */
export async function classifyTelegramMessage(msg, stateContext, options = {}) {
  const text = String(msg?.text || msg?.caption || '').trim();
  const hasMedia = Boolean(msg?.photo?.length || msg?.document);

  // Fast deterministic path for media, slash commands, or very short explicit identity commands
  if (hasMedia || text.startsWith('/') || /^(saya\s+(suami|istri)|siapa\s+saya|batal|undo)$/i.test(text)) {
    const intents = parseTelegramMessageIntents(msg, stateContext);
    return { intents, source: 'rule-based' };
  }

  const apiKey = getEnv('GEMINI_API_KEY') || String(options.geminiApiKey || '').trim();
  if (!apiKey || text.length < 3) {
    const intents = parseTelegramMessageIntents(msg, stateContext);
    return { intents, source: 'rule-based' };
  }

  const chatId = String(msg.chat?.id || '').trim();
  const senderId = String(msg.from?.id || '').trim();
  const senderName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim();
  const settings = stateContext?.settings || {};
  let senderPocket = 'all';
  if (senderId && settings.tgHusbandUserId && senderId === String(settings.tgHusbandUserId)) {
    senderPocket = 'member-saya';
  } else if (senderId && settings.tgWifeUserId && senderId === String(settings.tgWifeUserId)) {
    senderPocket = 'member-istri';
  }

  const familyMembers = stateContext?.familyMembers || [];
  const todayIso = getLocalDateIso();
  const timeHm = getLocalTimeHm();
  const hour = getLocalHour();

  const systemInstruction = [
    'Anda adalah asisten AI pribadi keluarga "RUMAHKU" yang sangat cerdas memahami bahasa Indonesia santai sehari-hari.',
    `Tanggal hari ini (WIB): ${todayIso}, pukul ${timeHm}.`,
    `Pengirim pesan saat ini: ${senderName || 'Anggota Keluarga'} (default peran: ${senderPocket === 'member-saya' ? 'husband' : senderPocket === 'member-istri' ? 'wife' : 'all'}).`,
    'Tugas Anda: klasifikasikan pesan bebas pengguna menjadi 1 atau beberapa aksi terstruktur.',
    'Aturan penting:',
    '- Jika 1 pesan berisi beberapa hal (misal: "tadi sarapan bubur 15rb terus beli bensin 50rb"), keluarkan beberapa objek di array items.',
    '- Untuk makan yang juga menyebut harga (mis. "makan siang ayam bakar 35rb"), cukup 1 item kind="add_meal" dengan amount=35000 (sistem otomatis mencatat pengeluarannya).',
    '- Konversi nominal Indonesia: 50rb/50k -> 50000, 1.5jt/1,5 juta -> 1500000.',
    '- Jika menanyakan rekap/laporan/status, gunakan intent query_* yang sesuai.',
    '- Jika hanya sapaan ("halo", "tes", "p") atau tidak jelas, gunakan kind="unrecognized".',
    `- Kategori keuangan yang valid: ${FINANCE_CATEGORIES.join(', ')}.`
  ].join('\n');

  const aiResult = await callGeminiStructured(apiKey, systemInstruction, text, CLASSIFIER_SCHEMA);
  if (aiResult && Array.isArray(aiResult.items) && aiResult.items.length > 0) {
    const mapped = aiResult.items
      .map((it) =>
        mapAiItemToIntent(it, {
          chatId,
          senderId,
          senderName,
          senderPocket,
          familyMembers,
          todayIso,
          timeHm,
          hour
        })
      )
      .filter(Boolean);

    if (mapped.length > 0) {
      return { intents: mapped, source: 'gemini' };
    }
  }

  // Fallback to existing deterministic parser
  const intents = parseTelegramMessageIntents(msg, stateContext);
  return { intents, source: 'rule-based' };
}

/**
 * Parse free-text edit instruction (used when user clicks "Edit" button or replies to a bot card).
 */
export async function parseEditInstruction(rawText, storeName, currentItem, familyMembers = [], geminiApiKey = '') {
  const text = String(rawText || '').trim();
  const apiKey = getEnv('GEMINI_API_KEY') || String(geminiApiKey || '').trim();

  if (apiKey && text.length >= 2) {
    const systemInstruction = [
      'Anda membantu mengedit 1 data catatan keluarga RUMAHKU berdasarkan koreksi teks bebas dari pengguna.',
      `Jenis data saat ini: ${storeName}.`,
      `Data saat ini (JSON): ${JSON.stringify(currentItem || {})}`,
      'Isi HANYA field yang ingin diubah pengguna. Biarkan kosong ("") atau 0 untuk field yang tidak diubah.',
      'Konversi nominal bahasa Indonesia (mis. 35rb -> 35000, 1,2jt -> 1200000).'
    ].join('\n');

    const aiPatch = await callGeminiStructured(apiKey, systemInstruction, text, EDIT_SCHEMA);
    if (aiPatch && typeof aiPatch === 'object') {
      return {
        source: 'gemini',
        title: (aiPatch.title || '').trim(),
        amount: Math.round(Number(aiPatch.amount || 0)),
        financeType: aiPatch.finance_type || '',
        category: (aiPatch.category || '').trim(),
        memberId: aiPatch.member_role ? resolveMemberIdByRole(aiPatch.member_role, familyMembers, '') : '',
        mealSlot: aiPatch.meal_slot || '',
        calories: Math.round(Number(aiPatch.calories || 0)),
        durationMinutes: Math.round(Number(aiPatch.duration_minutes || 0)),
        distanceKm: Number(aiPatch.distance_km || 0),
        healthStatus: aiPatch.health_status || '',
        notes: (aiPatch.notes || '').trim(),
        dateIso: aiPatch.date_iso && /^\d{4}-\d{2}-\d{2}$/.test(aiPatch.date_iso) ? aiPatch.date_iso : ''
      };
    }
  }

  // Deterministic rule-based fallback for edit instructions
  const lower = text.toLowerCase();
  const patch = {
    source: 'rule-based',
    title: '',
    amount: 0,
    financeType: '',
    category: '',
    memberId: '',
    mealSlot: '',
    calories: 0,
    durationMinutes: 0,
    distanceKm: 0,
    healthStatus: '',
    notes: '',
    dateIso: ''
  };

  if (/\b(pemasukan|masuk|income)\b/i.test(lower)) patch.financeType = 'income';
  else if (/\b(pengeluaran|keluar|expense)\b/i.test(lower)) patch.financeType = 'expense';

  if (/\b(istri|bu istri|mama|bunda)\b/i.test(lower)) patch.memberId = resolveMemberIdByRole('wife', familyMembers, 'member-istri');
  else if (/\b(suami|pak suami|ayah|papa)\b/i.test(lower)) patch.memberId = resolveMemberIdByRole('husband', familyMembers, 'member-saya');
  else if (/\b(anak)\b/i.test(lower)) patch.memberId = resolveMemberIdByRole('child', familyMembers, 'member-anak');
  else if (/\b(bersama|kas bersama|kas rumah)\b/i.test(lower)) patch.memberId = 'all';

  if (/\bsarapan\b/i.test(lower)) patch.mealSlot = 'Sarapan';
  else if (/\b(makan siang|siang)\b/i.test(lower)) patch.mealSlot = 'Makan Siang';
  else if (/\b(makan malam|malam)\b/i.test(lower)) patch.mealSlot = 'Makan Malam';
  else if (/\b(camilan|cemilan|snack)\b/i.test(lower)) patch.mealSlot = 'Camilan';

  if (/\bsembuh\b/i.test(lower)) patch.healthStatus = 'sembuh';
  else if (/\b(pemulihan|sakit|belum sembuh)\b/i.test(lower)) patch.healthStatus = 'pemulihan';

  const calMatch = lower.match(/(\d{2,4})\s*(?:kkal|kalori|kcal)\b/i);
  if (calMatch) patch.calories = Number(calMatch[1]);

  const durMatch = lower.match(/(\d{1,3})\s*(?:menit|mnt)\b/i);
  if (durMatch) patch.durationMinutes = Number(durMatch[1]);

  const distMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*km\b/i);
  if (distMatch) patch.distanceKm = Number(distMatch[1].replace(',', '.'));

  const amt = extractIndonesianAmount(text);
  if (amt && amt.amount > 0) patch.amount = amt.amount;

  // Clean leftover text as potential new title/menu
  const cleanedTitle = (amt ? amt.strippedText : text)
    .replace(/\b(ubah|ganti|revisi|koreksi|edit|jadi|menjadi|nominal|harga|jumlah|kantong|pemilik|bu\s+istri|pak\s+suami|istri|suami|kas\s+bersama|pemasukan|pengeluaran|sarapan|makan\s+siang|makan\s+malam|camilan|sembuh|pemulihan)\b/gi, ' ')
    .replace(/\b\d{2,4}\s*(?:kkal|kalori|kcal)\b/gi, ' ')
    .replace(/\b\d{1,3}\s*(?:menit|mnt)\b/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*km\b/gi, ' ')
    .replace(/[:\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanedTitle.length >= 2) {
    patch.title = cleanedTitle.charAt(0).toUpperCase() + cleanedTitle.slice(1);
  }

  return patch;
}
