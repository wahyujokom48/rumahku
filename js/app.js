import {
  initDb,
  getAllRooms,
  saveRoom,
  deleteRoom,
  getAllFamilyMembers,
  getAllRecords,
  saveRecord,
  deleteRecord,
  getAllDocuments,
  saveDocument,
  deleteDocument,
  saveFileBlob,
  getFileBlob,
  getSettings,
  saveSetting,
  exportVaultCatalog,
  importVaultCatalog,
  onDbMutation,
  applyRemoteCloudCatalog
} from './db.js';
import {
  createId,
  generateSalt,
  hashPin,
  verifyPin,
  encryptBlob,
  decryptBlob,
  maskDocumentNumber
} from './crypto.js';
import {
  parseDriveLink,
  connectGoogleDrive,
  ensureVaultFolder,
  uploadFileToDrive,
  downloadDriveFileBlob,
  syncCatalogToDrive,
  restoreCatalogFromDrive,
  smartMergeCatalogs
} from './drive.js';
import {
  parseGoogleSheetId,
  syncFinancesToGoogleSheet,
  sendTelegramMessage,
  downloadTelegramFile,
  parseTelegramMessageIntents,
  fetchTelegramUpdatesRaw,
  buildTelegramHelpReply,
  analyzeFinances,
  computePocketBalances,
  buildFinanceSummaryText,
  requestGeminiFinanceAdvice
} from './integrations.js';
import {
  escapeHtml,
  formatDateId,
  formatCurrencyIdr,
  formatBytes,
  getExpiryStatus,
  compressImageFile,
  downloadIcsEvent,
  exportFinancesCsv,
  getLocalDateIso,
  getLocalTimeHm
} from './utils.js';
import {
  getRoomById,
  getMemberName,
  getStorageBadge,
  renderBerandaView,
  renderRoomOrAllView,
  renderBundelView,
  renderKadaluarsaView,
  renderKeluargaSiagaView,
  renderPengaturanView
} from './views-home.js';
import {
  renderKeuanganView,
  renderJalanView,
  renderGoalsView,
  renderCatatanKenanganView,
  renderKesehatanMakanView,
  renderPerawatanView,
  renderOlahragaView
} from './views-life.js';
import {
  estimateIndonesianCalories,
  detectGerdTriggers,
  guessMealSlotByHour,
  analyzeDailyMeals,
  suggestMealVariety,
  analyzeMonthlyHealth,
  buildMealsSummaryText,
  buildHealthSummaryText,
  buildDailyFullSummaryText,
  computeMemberCalorieProfile,
  syncHealthAndMealsToGoogleSheet
} from './health.js';
import {
  computeNextSchedule,
  computeMaintenanceStatus,
  buildSmartRecommendation,
  getDefaultMaintenanceTemplates,
  buildMaintenanceSummaryText,
  syncMaintenanceToGoogleSheet
} from './maintenance.js';
import {
  WORKOUT_TYPE_LABELS,
  estimateWorkoutCalories,
  analyzeWorkouts,
  buildWorkoutSummaryText,
  syncWorkoutsToGoogleSheet
} from './workout.js';
import { getIcon } from './icons.js';

const state = {
  route: 'beranda',
  activeRoomId: null,
  rooms: [],
  familyMembers: [],
  documents: [],
  finances: [],
  trips: [],
  goals: [],
  notes: [],
  memories: [],
  bundles: [],
  bills: [],
  meals: [],
  healthLogs: [],
  maintenance: [],
  workouts: [],
  settings: {
    theme: 'light',
    privacyMaskDefault: true,
    autoLockMinutes: 5,
    driveClientId: '',
    driveFolderName: 'RUMAHKU - Dokumen Pribadi',
    driveFolderId: '',
    financeSheetId: '',
    autoSyncDrive: false,
    telegramBotToken: '',
    telegramChatId: '',
    tgHusbandUserId: '',
    tgWifeUserId: '',
    telegramLastUpdateId: 0,
    tgAutoPoll: false,
    tgWebhookEnabled: false,
    tgAutoDrive: true,
    tgAutoSheet: true,
    remMealEnabled: true,
    remBreakfastTime: '08:30',
    remLunchTime: '13:00',
    remDinnerTime: '19:30',
    remFinanceEnabled: true,
    remFinanceTime: '20:30',
    remWorkoutEnabled: true,
    remWorkoutTime: '17:00',
    remDailySummaryEnabled: true,
    remDailySummaryTime: '21:00',
    remDigestEnabled: true,
    remDigestTime: '08:00',
    autoReminderSent: {},
    geminiApiKey: '',
    lastDriveSyncAt: ''
  },
  isLocked: false,
  isPullingTelegram: false,
  isSyncingDrive: false,
  tgPollTimerId: null,
  reminderTimerId: null,
  maskNumbers: true,
  showPrivate: true,
  homeMemberFilter: 'all',
  searchQuery: '',
  filterOwner: 'all',
  filterStorage: 'all',
  filterExpiry: 'all',
  sortBy: 'pinned',
  financeTab: 'transaksi',
  financeMonth: getLocalDateIso().slice(0, 7),
  financeMember: 'all_pockets',
  aiFinanceAdvice: '',
  lifeTab: 'memories',
  lifeSearch: '',
  healthTab: 'makan',
  mealDate: getLocalDateIso(),
  healthMonth: getLocalDateIso().slice(0, 7),
  maintenanceAssetFilter: 'all',
  workoutMonth: getLocalDateIso().slice(0, 7),
  workoutTypeFilter: 'all',
  workoutMemberFilter: 'all',
  lifeMemberFilter: 'all',
  cloudSync: {
    available: null,
    syncing: false,
    revision: 0,
    lastSyncedAt: '',
    lastFocusCheckAt: 0,
    timerId: null,
    debounceTimerId: null,
    dirty: false
  },
  driveSession: {
    connected: false,
    accessToken: null,
    expiresAt: 0,
    user: null
  },
  deferredInstallPrompt: null,
  activePreviewUrls: [],
  memoryPhotoUrls: {},
  workoutPhotoUrls: {},
  docPreviewMap: {},
  pendingDocFile: null,
  lastFocusedElement: null,
  pendingDeleteDocId: null,
  idleTimerId: null
};

const els = {};

function showToast(message, onUndo = null) {
  const item = document.createElement('div');
  item.className = 'toast';
  const textSpan = document.createElement('span');
  textSpan.textContent = message;
  item.appendChild(textSpan);

  let timerId;
  if (typeof onUndo === 'function') {
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'toast-undo-btn';
    undoBtn.textContent = 'Urungkan';
    undoBtn.addEventListener('click', async () => {
      clearTimeout(timerId);
      item.remove();
      await onUndo();
    });
    item.appendChild(undoBtn);
  }

  els.toastRegion.appendChild(item);
  timerId = setTimeout(() => item.remove(), typeof onUndo === 'function' ? 6000 : 3600);
}

function announceUrgent(message) {
  els.assertiveAnnouncer.textContent = '';
  requestAnimationFrame(() => {
    els.assertiveAnnouncer.textContent = message;
  });
}

function cacheDomReferences() {
  els.appShell = document.getElementById('app-shell');
  els.sidebar = document.getElementById('home-sidebar');
  els.drawerBackdrop = document.getElementById('drawer-backdrop');
  els.drawerOpenBtn = document.getElementById('drawer-open-btn');
  els.drawerCloseBtn = document.getElementById('drawer-close-btn');
  els.mobileMoreBtn = document.getElementById('mobile-more-btn');
  els.sidebarCollapseBtn = document.getElementById('sidebar-collapse-btn');
  els.sidebarRoomsList = document.getElementById('sidebar-rooms-list');
  els.navCountAll = document.getElementById('nav-count-all');
  els.navCountExpiring = document.getElementById('nav-count-expiring');
  els.driveStatusDot = document.getElementById('drive-status-dot');
  els.driveStatusText = document.getElementById('drive-status-text');

  els.topbarCrumb = document.getElementById('topbar-crumb');
  els.btnGlobalSearch = document.getElementById('btn-global-search');
  els.btnInstallPwa = document.getElementById('btn-install-pwa');
  els.btnPrivateToggle = document.getElementById('btn-private-toggle');
  els.btnMaskToggle = document.getElementById('btn-mask-toggle');
  els.btnThemeToggle = document.getElementById('btn-theme-toggle');
  els.btnLockNow = document.getElementById('btn-lock-now');
  els.btnAddDocTop = document.getElementById('btn-add-doc-top');

  els.viewLoading = document.getElementById('view-loading');
  els.viewError = document.getElementById('view-error');
  els.viewErrorMessage = document.getElementById('view-error-message');
  els.btnRetryInit = document.getElementById('btn-retry-init');
  els.viewContainer = document.getElementById('view-container');

  els.lockScreen = document.getElementById('lock-screen');
  els.lockEmblemSlot = document.getElementById('lock-emblem-slot');
  els.lockForm = document.getElementById('lock-form');
  els.lockPinInput = document.getElementById('lock-pin-input');
  els.lockError = document.getElementById('lock-error');

  els.docModal = document.getElementById('doc-modal');
  els.docModalTitle = document.getElementById('doc-modal-title');
  els.docModalClose = document.getElementById('doc-modal-close');
  els.docModalCancel = document.getElementById('doc-modal-cancel');
  els.docForm = document.getElementById('doc-form');
  els.docFormError = document.getElementById('doc-form-error');
  els.docId = document.getElementById('doc-id');
  els.docTitle = document.getElementById('doc-title');
  els.docRoom = document.getElementById('doc-room');
  els.docOwner = document.getElementById('doc-owner');
  els.docType = document.getElementById('doc-type');
  els.docNumber = document.getElementById('doc-number');
  els.docIssued = document.getElementById('doc-issued');
  els.docExpiry = document.getElementById('doc-expiry');
  els.docFile = document.getElementById('doc-file');
  els.docCameraFile = document.getElementById('doc-camera-file');
  els.docFileLabel = document.getElementById('doc-file-label');
  els.fileDropzone = document.getElementById('file-dropzone');
  els.storageFileGroup = document.getElementById('storage-file-group');
  els.storageLinkGroup = document.getElementById('storage-link-group');
  els.docUploadDriveHint = document.getElementById('doc-upload-drive-hint');
  els.docCompressImg = document.getElementById('doc-compress-img');
  els.docEncryptToggle = document.getElementById('doc-encrypt-toggle');
  els.docEncryptPassWrap = document.getElementById('doc-encrypt-pass-wrap');
  els.docEncryptPass = document.getElementById('doc-encrypt-pass');
  els.docVersionOptionWrap = document.getElementById('doc-version-option-wrap');
  els.docSaveVersion = document.getElementById('doc-save-version');
  els.docDriveUrl = document.getElementById('doc-drive-url');
  els.driveLinkPreviewHint = document.getElementById('drive-link-preview-hint');
  els.docTags = document.getElementById('doc-tags');
  els.docPinned = document.getElementById('doc-pinned');
  els.docPrivate = document.getElementById('doc-private');
  els.docNotes = document.getElementById('doc-notes');
  els.docModalSubmit = document.getElementById('doc-modal-submit');

  els.inspectorModal = document.getElementById('inspector-modal');
  els.inspectorRoomBadge = document.getElementById('inspector-room-badge');
  els.inspectorTitle = document.getElementById('inspector-title');
  els.inspectorClose = document.getElementById('inspector-close');
  els.inspectorBody = document.getElementById('inspector-body');

  els.roomModal = document.getElementById('room-modal');
  els.roomModalTitle = document.getElementById('room-modal-title');
  els.roomModalClose = document.getElementById('room-modal-close');
  els.roomModalCancel = document.getElementById('room-modal-cancel');
  els.roomForm = document.getElementById('room-form');
  els.roomId = document.getElementById('room-id');
  els.roomName = document.getElementById('room-name');
  els.roomSubtitle = document.getElementById('room-subtitle');
  els.roomIcon = document.getElementById('room-icon');
  els.roomFormError = document.getElementById('room-form-error');
  els.roomModalSubmit = document.getElementById('room-modal-submit');

  els.familyModal = document.getElementById('family-modal');
  els.familyForm = document.getElementById('family-form');
  els.familyId = document.getElementById('family-id');
  els.familyName = document.getElementById('family-name');
  els.familyRole = document.getElementById('family-role');
  els.familyBlood = document.getElementById('family-blood');
  els.familyBirthdate = document.getElementById('family-birthdate');
  els.familyGender = document.getElementById('family-gender');
  els.familyWeight = document.getElementById('family-weight');
  els.familyHeight = document.getElementById('family-height');
  els.familyActivity = document.getElementById('family-activity');
  els.familyCalorieGoal = document.getElementById('family-calorie-goal');
  els.familyEmergency = document.getElementById('family-emergency');
  els.familyFormError = document.getElementById('family-form-error');

  els.bundleModal = document.getElementById('bundle-modal');
  els.bundleForm = document.getElementById('bundle-form');
  els.bundleId = document.getElementById('bundle-id');
  els.bundleTitle = document.getElementById('bundle-title');
  els.bundleDesc = document.getElementById('bundle-desc');
  els.bundleDocPicker = document.getElementById('bundle-doc-picker');
  els.bundleExtraItems = document.getElementById('bundle-extra-items');
  els.bundleFormError = document.getElementById('bundle-form-error');

  els.financeModal = document.getElementById('finance-modal');
  els.financeForm = document.getElementById('finance-form');
  els.financeId = document.getElementById('finance-id');
  els.financeType = document.getElementById('finance-type');
  els.financeDate = document.getElementById('finance-date');
  els.financeTitle = document.getElementById('finance-title');
  els.financeAmount = document.getElementById('finance-amount');
  els.financeCategory = document.getElementById('finance-category');
  els.financeMember = document.getElementById('finance-member');
  els.financeFormError = document.getElementById('finance-form-error');

  els.transferModal = document.getElementById('transfer-modal');
  els.transferForm = document.getElementById('transfer-form');
  els.transferFrom = document.getElementById('transfer-from');
  els.transferTo = document.getElementById('transfer-to');
  els.transferAmount = document.getElementById('transfer-amount');
  els.transferDate = document.getElementById('transfer-date');
  els.transferNote = document.getElementById('transfer-note');
  els.transferFormError = document.getElementById('transfer-form-error');

  els.billModal = document.getElementById('bill-modal');
  els.billForm = document.getElementById('bill-form');
  els.billId = document.getElementById('bill-id');

  els.mealModal = document.getElementById('meal-modal');
  els.mealForm = document.getElementById('meal-form');
  els.mealId = document.getElementById('meal-id');
  els.mealMember = document.getElementById('meal-member');
  els.mealSlot = document.getElementById('meal-slot');
  els.mealDate = document.getElementById('meal-date');
  els.mealTime = document.getElementById('meal-time');
  els.mealMenu = document.getElementById('meal-menu');
  els.mealCalories = document.getElementById('meal-calories');
  els.mealFormError = document.getElementById('meal-form-error');

  els.healthModal = document.getElementById('health-modal');
  els.healthForm = document.getElementById('health-form');
  els.healthId = document.getElementById('health-id');
  els.healthMember = document.getElementById('health-member');
  els.healthDate = document.getElementById('health-date');
  els.healthKind = document.getElementById('health-kind');
  els.healthSeverity = document.getElementById('health-severity');
  els.healthTitle = document.getElementById('health-title');
  els.healthStatus = document.getElementById('health-status');
  els.healthMedicine = document.getElementById('health-medicine');
  els.healthFormError = document.getElementById('health-form-error');

  els.maintenanceModal = document.getElementById('maintenance-modal');
  els.maintenanceForm = document.getElementById('maintenance-form');
  els.mntId = document.getElementById('mnt-id');
  els.mntTitle = document.getElementById('mnt-title');
  els.mntAssetType = document.getElementById('mnt-asset-type');
  els.mntScheduleType = document.getElementById('mnt-schedule-type');
  els.mntIntervalMonths = document.getElementById('mnt-interval-months');
  els.mntIntervalKm = document.getElementById('mnt-interval-km');
  els.mntAnnualMonth = document.getElementById('mnt-annual-month');
  els.mntLastDate = document.getElementById('mnt-last-date');
  els.mntLastKm = document.getElementById('mnt-last-km');
  els.mntLastCost = document.getElementById('mnt-last-cost');
  els.mntNotes = document.getElementById('mnt-notes');
  els.mntFormError = document.getElementById('mnt-form-error');

  els.maintenanceDoneModal = document.getElementById('maintenance-done-modal');
  els.maintenanceDoneForm = document.getElementById('maintenance-done-form');
  els.mntDoneId = document.getElementById('mnt-done-id');
  els.mntDoneItemLabel = document.getElementById('mnt-done-item-label');
  els.mntDoneDate = document.getElementById('mnt-done-date');
  els.mntDoneKm = document.getElementById('mnt-done-km');
  els.mntDoneCost = document.getElementById('mnt-done-cost');
  els.mntDoneNote = document.getElementById('mnt-done-note');
  els.mntDoneLogFinance = document.getElementById('mnt-done-log-finance');
  els.mntDoneError = document.getElementById('mnt-done-error');
  els.billTitle = document.getElementById('bill-title');
  els.billAmount = document.getElementById('bill-amount');
  els.billFrequency = document.getElementById('bill-frequency');
  els.billDueDay = document.getElementById('bill-due-day');
  els.billCategory = document.getElementById('bill-category');
  els.billAutoLog = document.getElementById('bill-auto-log');
  els.billFormError = document.getElementById('bill-form-error');

  els.tripModal = document.getElementById('trip-modal');
  els.tripForm = document.getElementById('trip-form');
  els.tripId = document.getElementById('trip-id');
  els.tripTitle = document.getElementById('trip-title');
  els.tripStatus = document.getElementById('trip-status');
  els.tripStart = document.getElementById('trip-start');
  els.tripEnd = document.getElementById('trip-end');
  els.tripBudget = document.getElementById('trip-budget');
  els.tripPacking = document.getElementById('trip-packing');
  els.tripNotes = document.getElementById('trip-notes');
  els.tripFormError = document.getElementById('trip-form-error');

  els.goalModal = document.getElementById('goal-modal');
  els.goalForm = document.getElementById('goal-form');
  els.goalId = document.getElementById('goal-id');
  els.goalTitle = document.getElementById('goal-title');
  els.goalTarget = document.getElementById('goal-target');
  els.goalCurrent = document.getElementById('goal-current');
  els.goalUnit = document.getElementById('goal-unit');
  els.goalDeadline = document.getElementById('goal-deadline');
  els.goalMember = document.getElementById('goal-member');
  els.goalNotes = document.getElementById('goal-notes');
  els.goalFormError = document.getElementById('goal-form-error');

  els.noteModal = document.getElementById('note-modal');
  els.noteForm = document.getElementById('note-form');
  els.noteId = document.getElementById('note-id');
  els.noteTitle = document.getElementById('note-title');
  els.noteCategory = document.getElementById('note-category');
  els.noteMember = document.getElementById('note-member');
  els.noteBody = document.getElementById('note-body');
  els.notePinned = document.getElementById('note-pinned');
  els.notePrivate = document.getElementById('note-private');
  els.noteFormError = document.getElementById('note-form-error');

  els.memoryModal = document.getElementById('memory-modal');
  els.memoryForm = document.getElementById('memory-form');
  els.memoryId = document.getElementById('memory-id');
  els.memoryTitle = document.getElementById('memory-title');
  els.memoryDate = document.getElementById('memory-date');
  els.memoryLocation = document.getElementById('memory-location');
  els.memoryMember = document.getElementById('memory-member');
  els.memoryPhoto = document.getElementById('memory-photo');
  els.memoryUploadDrive = document.getElementById('memory-upload-drive');
  els.memoryPhotoHint = document.getElementById('memory-photo-hint');
  els.memoryDriveUrl = document.getElementById('memory-drive-url');
  els.memoryStory = document.getElementById('memory-story');
  els.memoryFormError = document.getElementById('memory-form-error');

  els.workoutModal = document.getElementById('workout-modal');
  els.workoutForm = document.getElementById('workout-form');
  els.workoutId = document.getElementById('workout-id');
  els.workoutMember = document.getElementById('workout-member');
  els.workoutType = document.getElementById('workout-type');
  els.workoutTitle = document.getElementById('workout-title');
  els.workoutDate = document.getElementById('workout-date');
  els.workoutTime = document.getElementById('workout-time');
  els.workoutDuration = document.getElementById('workout-duration');
  els.workoutDistance = document.getElementById('workout-distance');
  els.workoutCalories = document.getElementById('workout-calories');
  els.workoutPhoto = document.getElementById('workout-photo');
  els.workoutUploadDrive = document.getElementById('workout-upload-drive');
  els.workoutPhotoHint = document.getElementById('workout-photo-hint');
  els.workoutDriveUrl = document.getElementById('workout-drive-url');
  els.workoutNotes = document.getElementById('workout-notes');
  els.workoutFormError = document.getElementById('workout-form-error');

  els.globalSearchModal = document.getElementById('global-search-modal');
  els.globalSearchInput = document.getElementById('global-search-input');
  els.globalSearchResults = document.getElementById('global-search-results');

  els.toastRegion = document.getElementById('toast-region');
  els.assertiveAnnouncer = document.getElementById('assertive-announcer');
}

function hydrateStaticIcons() {
  document.getElementById('brand-icon-slot').innerHTML = getIcon('logo', 22);
  els.lockEmblemSlot.innerHTML = getIcon('lock', 26);
  els.drawerOpenBtn.innerHTML = getIcon('menu', 20);
  els.drawerCloseBtn.innerHTML = getIcon('close', 20);
  els.sidebarCollapseBtn.innerHTML = getIcon('menu', 18);
  els.docModalClose.innerHTML = getIcon('close', 20);
  els.inspectorClose.innerHTML = getIcon('close', 20);
  els.roomModalClose.innerHTML = getIcon('close', 20);
  els.btnLockNow.innerHTML = getIcon('lock', 19);

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    if (btn.classList.contains('icon-btn')) {
      btn.innerHTML = getIcon('close', 20);
    }
  });

  document.querySelectorAll('[data-icon]').forEach((slot) => {
    slot.innerHTML = getIcon(slot.dataset.icon, 19);
  });
}

function applyTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light';
  state.settings.theme = next;
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem('rumahku-theme', next);
  } catch {}
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', next === 'dark' ? '#151412' : '#B54A2B');
  }
  els.btnThemeToggle.innerHTML = getIcon(next === 'dark' ? 'sun' : 'moon', 19);
  els.btnThemeToggle.setAttribute(
    'aria-label',
    next === 'dark' ? 'Beralih ke mode Siang' : 'Beralih ke mode Malam'
  );
  els.btnThemeToggle.setAttribute(
    'title',
    next === 'dark' ? 'Beralih ke mode Siang' : 'Beralih ke mode Malam'
  );
}

function updateMaskButton() {
  els.btnMaskToggle.setAttribute('aria-pressed', String(state.maskNumbers));
  els.btnMaskToggle.innerHTML = getIcon(state.maskNumbers ? 'eyeOff' : 'eye', 19);
  els.btnMaskToggle.setAttribute(
    'title',
    state.maskNumbers
      ? 'Nomor sensitif disensor (klik untuk buka)'
      : 'Nomor sensitif terlihat (klik untuk sensor)'
  );
}

function updatePrivateButton() {
  els.btnPrivateToggle.setAttribute('aria-pressed', String(state.showPrivate));
  els.btnPrivateToggle.innerHTML = getIcon(state.showPrivate ? 'unlock' : 'shield', 18);
  els.btnPrivateToggle.setAttribute(
    'title',
    state.showPrivate
      ? 'Item Khusus Pribadi terlihat (klik untuk sembunyikan)'
      : 'Item Khusus Pribadi disembunyikan (klik untuk tampilkan)'
  );
}

function updateDriveStatusBadge() {
  const isDriveConnected =
    state.driveSession.connected && Date.now() < state.driveSession.expiresAt;
  const isCloudSynced = state.cloudSync.available === true;
  els.driveStatusDot.classList.toggle('is-online', isDriveConnected || isCloudSynced);
  if (isDriveConnected) {
    els.driveStatusText.textContent =
      state.driveSession.user?.emailAddress || 'Google Drive Terhubung';
  } else if (isCloudSynced) {
    els.driveStatusText.textContent = 'Sinkron Keluarga Aktif';
  } else {
    els.driveStatusText.textContent = 'Mode Lokal Offline';
  }
}

function openMobileDrawer() {
  els.sidebar.classList.add('is-open');
  els.drawerBackdrop.hidden = false;
  els.drawerOpenBtn.setAttribute('aria-expanded', 'true');
  els.drawerCloseBtn.focus();
}

function closeMobileDrawer(restoreFocus = false) {
  els.sidebar.classList.remove('is-open');
  els.drawerBackdrop.hidden = true;
  els.drawerOpenBtn.setAttribute('aria-expanded', 'false');
  if (restoreFocus && window.innerWidth < 1024) {
    els.drawerOpenBtn.focus();
  }
}

function parseHashRoute() {
  const hash = window.location.hash.replace(/^#/, '') || 'beranda';
  if (hash.startsWith('ruangan:')) {
    state.route = 'ruangan';
    state.activeRoomId = decodeURIComponent(hash.slice('ruangan:'.length));
    return;
  }
  const validRoutes = [
    'beranda',
    'keluarga',
    'keuangan',
    'kesehatan',
    'olahraga',
    'perawatan',
    'jalan',
    'goals',
    'catatan',
    'semua',
    'bundel',
    'kadaluarsa',
    'pengaturan'
  ];
  if (validRoutes.includes(hash)) {
    state.route = hash;
    state.activeRoomId = null;
    return;
  }
  state.route = 'beranda';
  state.activeRoomId = null;
}

function renderSidebarNav() {
  const expiringCount = state.documents.filter((d) => {
    const st = getExpiryStatus(d.expiryDate);
    return st.code === 'expired' || st.code === 'urgent' || st.code === 'soon';
  }).length;

  els.navCountAll.textContent = String(state.documents.length);
  if (expiringCount > 0) {
    els.navCountExpiring.hidden = false;
    els.navCountExpiring.textContent = String(expiringCount);
  } else {
    els.navCountExpiring.hidden = true;
  }

  els.sidebarRoomsList.innerHTML = state.rooms
    .map((room) => {
      const count = state.documents.filter((d) => d.roomId === room.id).length;
      const isActive = state.route === 'ruangan' && state.activeRoomId === room.id;
      return `
        <a
          href="#ruangan:${encodeURIComponent(room.id)}"
          class="nav-item ${isActive ? 'is-active' : ''}"
          title="${escapeHtml(room.name)}"
        >
          <span class="nav-icon">${getIcon(room.icon || 'custom', 18)}</span>
          <span class="nav-label">${escapeHtml(room.name)}</span>
          <span class="nav-count">${count}</span>
        </a>
      `;
    })
    .join('');

  document.querySelectorAll('[data-nav]').forEach((el) => {
    const target = el.dataset.nav;
    const isActive =
      (target === state.route && state.route !== 'ruangan') ||
      (target === 'semua' && state.route === 'ruangan' && el.classList.contains('mobile-nav-link'));
    el.classList.toggle('is-active', isActive);
    if (isActive) {
      el.setAttribute('aria-current', 'page');
    } else {
      el.removeAttribute('aria-current');
    }
  });

  const routeNames = {
    beranda: 'Serambi Depan',
    keluarga: 'Keluarga & Mode Siaga',
    keuangan: 'Keuangan & Tagihan',
    kesehatan: 'Makan & Kesehatan',
    olahraga: 'Aktivitas Olahraga',
    perawatan: 'Perawatan & Kendaraan',
    jalan: 'Rencana Jalan-Jalan',
    goals: 'Goals Keluarga',
    catatan: 'Catatan & Core Memory',
    semua: 'Semua Dokumen Rumah',
    bundel: 'Bundel Keperluan',
    kadaluarsa: 'Jadwal Masa Berlaku',
    pengaturan: 'Integrasi & PIN'
  };
  els.topbarCrumb.textContent =
    state.route === 'ruangan'
      ? getRoomById(state, state.activeRoomId).name
      : routeNames[state.route] || 'RUMAHKU';
}

function inferMimeType(mimeType, fileName = '') {
  const cleanMime = String(mimeType || '').toLowerCase().trim();
  if (cleanMime && cleanMime !== 'application/octet-stream') return cleanMime;
  const lowerName = String(fileName || '').toLowerCase();
  if (/\.(jpg|jpeg)$/.test(lowerName)) return 'image/jpeg';
  if (/\.png$/.test(lowerName)) return 'image/png';
  if (/\.webp$/.test(lowerName)) return 'image/webp';
  if (/\.gif$/.test(lowerName)) return 'image/gif';
  if (/\.bmp$/.test(lowerName)) return 'image/bmp';
  if (/\.svg$/.test(lowerName)) return 'image/svg+xml';
  if (/\.pdf$/.test(lowerName)) return 'application/pdf';
  if (/\.(txt|csv|json|md|log)$/.test(lowerName)) return 'text/plain';
  return cleanMime || 'application/octet-stream';
}

async function hydrateDocumentPreviewUrls() {
  Object.values(state.docPreviewMap || {}).forEach((entry) => {
    if (entry?.url) URL.revokeObjectURL(entry.url);
  });
  state.docPreviewMap = {};
  for (const doc of state.documents) {
    if (!doc.hasLocalFile || doc.isEncrypted) continue;
    const entry = await getFileBlob(doc.id);
    if (!entry?.blob) continue;
    const mime = inferMimeType(entry.mimeType || entry.blob.type, entry.fileName || doc.fileName || doc.title);
    const isImage = mime.startsWith('image/');
    const isPdf = mime === 'application/pdf';
    if (isImage || isPdf) {
      const typedBlob = entry.blob.type === mime ? entry.blob : new Blob([entry.blob], { type: mime });
      state.docPreviewMap[doc.id] = {
        url: URL.createObjectURL(typedBlob),
        mimeType: mime,
        isImage,
        isPdf
      };
    }
  }
}

async function hydrateMemoryPhotoUrls() {
  Object.values(state.memoryPhotoUrls).forEach((url) => URL.revokeObjectURL(url));
  state.memoryPhotoUrls = {};
  for (const mem of state.memories) {
    if (mem.photoId) {
      const entry = await getFileBlob(mem.photoId);
      if (entry?.blob) {
        state.memoryPhotoUrls[mem.id] = URL.createObjectURL(entry.blob);
      }
    }
  }
}

async function hydrateWorkoutPhotoUrls() {
  Object.values(state.workoutPhotoUrls).forEach((url) => URL.revokeObjectURL(url));
  state.workoutPhotoUrls = {};
  for (const wrk of state.workouts) {
    if (wrk.photoId) {
      const entry = await getFileBlob(wrk.photoId);
      if (entry?.blob) {
        state.workoutPhotoUrls[wrk.id] = URL.createObjectURL(entry.blob);
      }
    }
  }
}

async function renderCurrentView() {
  renderSidebarNav();
  if (state.route === 'beranda') {
    els.viewContainer.innerHTML = renderBerandaView(state);
  } else if (state.route === 'ruangan') {
    await hydrateDocumentPreviewUrls();
    els.viewContainer.innerHTML = renderRoomOrAllView(state, state.activeRoomId);
  } else if (state.route === 'semua') {
    await hydrateDocumentPreviewUrls();
    els.viewContainer.innerHTML = renderRoomOrAllView(state, null);
  } else if (state.route === 'bundel') {
    els.viewContainer.innerHTML = renderBundelView(state);
  } else if (state.route === 'kadaluarsa') {
    els.viewContainer.innerHTML = renderKadaluarsaView(state);
  } else if (state.route === 'keluarga') {
    els.viewContainer.innerHTML = renderKeluargaSiagaView(state);
  } else if (state.route === 'keuangan') {
    els.viewContainer.innerHTML = renderKeuanganView(state);
  } else if (state.route === 'kesehatan') {
    els.viewContainer.innerHTML = renderKesehatanMakanView(state);
  } else if (state.route === 'olahraga') {
    await hydrateWorkoutPhotoUrls();
    els.viewContainer.innerHTML = renderOlahragaView(state, state.workoutPhotoUrls);
  } else if (state.route === 'perawatan') {
    els.viewContainer.innerHTML = renderPerawatanView(state);
  } else if (state.route === 'jalan') {
    els.viewContainer.innerHTML = renderJalanView(state);
  } else if (state.route === 'goals') {
    els.viewContainer.innerHTML = renderGoalsView(state);
  } else if (state.route === 'catatan') {
    await hydrateMemoryPhotoUrls();
    els.viewContainer.innerHTML = renderCatatanKenanganView(state, state.memoryPhotoUrls);
  } else if (state.route === 'pengaturan') {
    els.viewContainer.innerHTML = renderPengaturanView(state);
  }
}

function openGlobalSearchModal(initialQuery = '') {
  state.lastFocusedElement = document.activeElement;
  els.globalSearchInput.value = initialQuery;
  renderGlobalSearchResults(initialQuery);
  els.globalSearchModal.showModal();
  els.globalSearchInput.focus();
}

function renderGlobalSearchResults(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    els.globalSearchResults.innerHTML =
      '<p class="section-sub">Ketik kata kunci untuk mencari di Dokumen, Catatan, Core Memory, Keuangan, Tagihan, Jalan-Jalan, dan Goals.</p>';
    return;
  }

  const hits = [];

  for (const doc of state.documents) {
    if (!state.showPrivate && doc.isPrivate) continue;
    const text = [doc.title, doc.docNumber, doc.docType, doc.notes, ...(doc.tags || [])].join(' ').toLowerCase();
    if (text.includes(q)) {
      hits.push({
        kind: 'Dokumen',
        title: doc.title,
        meta: getRoomById(state, doc.roomId).name,
        action: 'inspect-doc',
        id: doc.id
      });
    }
  }
  for (const note of state.notes) {
    if (!state.showPrivate && note.isPrivate) continue;
    if ([note.title, note.category, note.body].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Catatan',
        title: note.title,
        meta: note.category || 'Catatan Bebas',
        hash: '#catatan',
        lifeTab: 'notes'
      });
    }
  }
  for (const mem of state.memories) {
    if ([mem.title, mem.location, mem.story].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Core Memory',
        title: mem.title,
        meta: formatDateId(mem.date),
        hash: '#catatan',
        lifeTab: 'memories'
      });
    }
  }
  for (const meal of state.meals) {
    if ([meal.menu, meal.slot, getMemberName(state, meal.memberId)].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Makan & Kalori',
        title: `${getMemberName(state, meal.memberId)}: ${meal.menu}`,
        meta: `${formatDateId(meal.date)} · ~${meal.calories || 0} kkal`,
        hash: '#kesehatan'
      });
    }
  }
  for (const h of state.healthLogs) {
    if ([h.title, h.medicine, h.kind, getMemberName(state, h.memberId)].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Kesehatan',
        title: `${getMemberName(state, h.memberId)}: ${h.title}`,
        meta: `${formatDateId(h.date)} · ${h.status === 'sembuh' ? 'Sembuh' : 'Pemulihan'}`,
        hash: '#kesehatan'
      });
    }
  }
  for (const w of state.workouts || []) {
    if (
      [w.title, WORKOUT_TYPE_LABELS[w.workoutType] || '', w.notes, getMemberName(state, w.memberId)]
        .join(' ')
        .toLowerCase()
        .includes(q)
    ) {
      hits.push({
        kind: 'Olahraga',
        title: `${getMemberName(state, w.memberId)}: ${w.title}`,
        meta: `${formatDateId(w.date)} · ${w.durationMinutes || 0} mnt${Number(w.distanceKm || 0) > 0 ? ` · ${w.distanceKm} km` : ''}`,
        hash: '#olahraga'
      });
    }
  }
  for (const mnt of state.maintenance) {
    if ([mnt.title, mnt.assetType, mnt.notes].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Perawatan',
        title: mnt.title,
        meta: mnt.nextDueDate ? `Jadwal: ${formatDateId(mnt.nextDueDate)}` : 'Checklist Perawatan',
        hash: '#perawatan'
      });
    }
  }
  for (const fin of state.finances) {
    if ([fin.title, fin.category].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Keuangan',
        title: fin.title,
        meta: `${formatDateId(fin.date)} · ${formatCurrencyIdr(fin.amount)}`,
        hash: '#keuangan'
      });
    }
  }
  for (const bill of state.bills) {
    if ([bill.title, bill.category].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Tagihan',
        title: bill.title,
        meta: formatCurrencyIdr(bill.amount),
        hash: '#keuangan',
        financeTab: 'tagihan'
      });
    }
  }
  for (const trip of state.trips) {
    if ([trip.title, trip.notes].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Jalan-Jalan',
        title: trip.title,
        meta: trip.startDate ? formatDateId(trip.startDate) : 'Rencana',
        hash: '#jalan'
      });
    }
  }
  for (const goal of state.goals) {
    if ([goal.title, goal.notes].join(' ').toLowerCase().includes(q)) {
      hits.push({
        kind: 'Goal',
        title: goal.title,
        meta: `${goal.current}/${goal.target}`,
        hash: '#goals'
      });
    }
  }

  if (hits.length === 0) {
    els.globalSearchResults.innerHTML = `<p class="section-sub">Tidak ditemukan hasil untuk "${escapeHtml(query)}".</p>`;
    return;
  }

  els.globalSearchResults.innerHTML = hits
    .slice(0, 20)
    .map(
      (h, idx) => `
      <button type="button" class="search-hit-btn" data-hit-index="${idx}">
        <div>
          <strong>${escapeHtml(h.title)}</strong>
          <div class="section-sub">${escapeHtml(h.meta)}</div>
        </div>
        <span class="status-tag tag-accent">${escapeHtml(h.kind)}</span>
      </button>
    `
    )
    .join('');

  els.globalSearchResults.querySelectorAll('.search-hit-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const hit = hits[Number(btn.dataset.hitIndex)];
      closeDialog(els.globalSearchModal);
      if (hit.action === 'inspect-doc') {
        await openInspectorModal(hit.id);
      } else if (hit.hash) {
        if (hit.lifeTab) state.lifeTab = hit.lifeTab;
        if (hit.financeTab) state.financeTab = hit.financeTab;
        window.location.hash = hit.hash;
        await renderCurrentView();
      }
    });
  });
}

function populateMemberSelect(selectEl, selectedId = 'all') {
  selectEl.innerHTML =
    `<option value="all" ${selectedId === 'all' ? 'selected' : ''}>Bersama (Seluruh Rumah)</option>` +
    state.familyMembers
      .map(
        (m) =>
          `<option value="${escapeHtml(m.id)}" ${m.id === selectedId ? 'selected' : ''}>${escapeHtml(m.name)} (${escapeHtml(m.role || 'Keluarga')})</option>`
      )
      .join('');
}

function populateRoomSelect(selectedId) {
  els.docRoom.innerHTML = state.rooms
    .map(
      (r) =>
        `<option value="${escapeHtml(r.id)}" ${r.id === selectedId ? 'selected' : ''}>${escapeHtml(r.name)}</option>`
    )
    .join('');
}

function syncStorageModePanels() {
  const mode = els.docForm.querySelector('input[name="storageMode"]:checked')?.value || 'local';
  els.storageFileGroup.hidden = mode === 'drive_link';
  els.storageLinkGroup.hidden = mode !== 'drive_link';
  els.docUploadDriveHint.hidden = mode !== 'drive_upload';
}

function closeDialog(dialog) {
  if (dialog.open) dialog.close();
  if (state.lastFocusedElement && typeof state.lastFocusedElement.focus === 'function') {
    state.lastFocusedElement.focus();
  }
}

function openRoomModal(room = null) {
  state.lastFocusedElement = document.activeElement;
  els.roomForm.reset();
  els.roomFormError.hidden = true;
  els.roomFormError.textContent = '';

  if (room) {
    els.roomModalTitle.textContent = 'Ubah Ruangan Rumah';
    els.roomModalSubmit.textContent = 'Simpan Perubahan';
    els.roomId.value = room.id;
    els.roomName.value = room.name || '';
    els.roomSubtitle.value = room.subtitle || '';
    els.roomIcon.value = room.icon || 'custom';
  } else {
    els.roomModalTitle.textContent = 'Buat Ruangan Baru di Rumah';
    els.roomModalSubmit.textContent = 'Tambah Ruangan';
    els.roomId.value = '';
  }

  els.roomModal.showModal();
  els.roomName.focus();
}

function openDocModal(options = {}) {
  state.lastFocusedElement = document.activeElement;
  state.pendingDocFile = null;
  els.docForm.reset();
  els.docFormError.hidden = true;
  els.docFormError.textContent = '';

  const defaultRoomId = options.roomId || state.activeRoomId || state.rooms[0]?.id || 'meja-kerja';
  populateRoomSelect(defaultRoomId);

  if (options.doc) {
    const doc = options.doc;
    populateMemberSelect(els.docOwner, doc.ownerId || 'all');
    els.docModalTitle.textContent = 'Ubah Dokumen';
    els.docModalSubmit.textContent = 'Simpan Perubahan';
    els.docId.value = doc.id;
    els.docTitle.value = doc.title || '';
    els.docRoom.value = doc.roomId || defaultRoomId;
    els.docType.value = doc.docType || 'Identitas';
    els.docNumber.value = doc.docNumber || '';
    els.docIssued.value = doc.issuedDate || '';
    els.docExpiry.value = doc.expiryDate || '';
    els.docTags.value = Array.isArray(doc.tags) ? doc.tags.join(', ') : '';
    els.docPinned.checked = Boolean(doc.pinned);
    els.docPrivate.checked = Boolean(doc.isPrivate);
    els.docNotes.value = doc.notes || '';
    els.docDriveUrl.value = doc.driveUrl || '';
    els.docEncryptToggle.checked = Boolean(doc.isEncrypted);
    els.docEncryptPassWrap.hidden = !doc.isEncrypted;
    els.docVersionOptionWrap.hidden = false;
    els.docSaveVersion.checked = false;
    els.docFileLabel.textContent = doc.fileName
      ? `Berkas saat ini: ${doc.fileName} (pilih berkas baru untuk mengganti)`
      : 'Tarik berkas ke sini atau pilih dari perangkat Anda';
    const modeRadio = els.docForm.querySelector(
      `input[name="storageMode"][value="${doc.storageMode || 'local'}"]`
    );
    if (modeRadio) modeRadio.checked = true;
  } else {
    populateMemberSelect(els.docOwner, 'all');
    els.docModalTitle.textContent = 'Simpan Dokumen ke Rumah';
    els.docModalSubmit.textContent = 'Simpan ke Ruangan';
    els.docId.value = '';
    els.docPrivate.checked = false;
    els.docEncryptToggle.checked = false;
    els.docEncryptPassWrap.hidden = true;
    els.docVersionOptionWrap.hidden = true;
    els.docFileLabel.textContent = 'Tarik berkas ke sini atau pilih dari perangkat Anda';
  }

  syncStorageModePanels();
  els.docModal.showModal();
  els.docTitle.focus();
}

function openFamilyModal(member = null) {
  state.lastFocusedElement = document.activeElement;
  els.familyForm.reset();
  els.familyFormError.hidden = true;
  if (member) {
    els.familyId.value = member.id;
    els.familyName.value = member.name || '';
    els.familyRole.value = member.role || '';
    els.familyBlood.value = member.bloodType || '';
    els.familyBirthdate.value = member.birthdate || '';
    els.familyGender.value = member.gender || '';
    els.familyWeight.value = member.weightKg ? String(member.weightKg) : '';
    els.familyHeight.value = member.heightCm ? String(member.heightCm) : '';
    els.familyActivity.value = member.activityLevel || 'light';
    els.familyCalorieGoal.value = member.calorieGoal || 'maintain';
    els.familyEmergency.value = member.emergencyNote || '';
  } else {
    els.familyId.value = '';
    els.familyGender.value = '';
    els.familyActivity.value = 'light';
    els.familyCalorieGoal.value = 'maintain';
  }
  els.familyModal.showModal();
  els.familyName.focus();
}

function openBundleModal(bundle = null) {
  state.lastFocusedElement = document.activeElement;
  els.bundleForm.reset();
  els.bundleFormError.hidden = true;
  const selectedIds = new Set(bundle?.docIds || []);
  els.bundleDocPicker.innerHTML =
    state.documents.length === 0
      ? '<p class="field-hint">Belum ada dokumen tersimpan di ruangan.</p>'
      : state.documents
          .map(
            (d) => `
            <label class="checklist-item-row">
              <input type="checkbox" name="bundleDocIds" value="${escapeHtml(d.id)}" ${selectedIds.has(d.id) ? 'checked' : ''}>
              <span>${escapeHtml(d.title)} (${escapeHtml(getRoomById(state, d.roomId).name)})</span>
            </label>
          `
          )
          .join('');

  if (bundle) {
    els.bundleId.value = bundle.id;
    els.bundleTitle.value = bundle.title || '';
    els.bundleDesc.value = bundle.description || '';
    els.bundleExtraItems.value = (bundle.extraItems || []).map((x) => x.text).join('\n');
  } else {
    els.bundleId.value = '';
  }
  els.bundleModal.showModal();
  els.bundleTitle.focus();
}

function populatePocketSelect(selectEl, selectedId = 'all') {
  selectEl.innerHTML =
    `<option value="all" ${selectedId === 'all' ? 'selected' : ''}>Kas Bersama (Rumah)</option>` +
    state.familyMembers
      .map(
        (m) =>
          `<option value="${escapeHtml(m.id)}" ${m.id === selectedId ? 'selected' : ''}>Kantong ${escapeHtml(m.name)}</option>`
      )
      .join('');
}

function openFinanceModal(entry = null) {
  state.lastFocusedElement = document.activeElement;
  els.financeForm.reset();
  els.financeFormError.hidden = true;
  const defaultPocket =
    state.financeMember && !['all_pockets', 'shared'].includes(state.financeMember)
      ? state.financeMember
      : 'all';
  populatePocketSelect(els.financeMember, entry?.memberId || defaultPocket);
  if (entry) {
    els.financeId.value = entry.id;
    els.financeType.value = entry.type || 'expense';
    els.financeDate.value = entry.date || '';
    els.financeTitle.value = entry.title || '';
    els.financeAmount.value = entry.amount || '';
    els.financeCategory.value = entry.category || 'Dapur & Harian';
  } else {
    els.financeId.value = '';
    els.financeDate.value = getLocalDateIso();
  }
  els.financeModal.showModal();
  els.financeTitle.focus();
}

function openTransferModal() {
  state.lastFocusedElement = document.activeElement;
  els.transferForm.reset();
  els.transferFormError.hidden = true;
  const fromDefault = state.familyMembers[0]?.id || 'all';
  const toDefault = state.familyMembers[1]?.id || 'all';
  populatePocketSelect(els.transferFrom, fromDefault);
  populatePocketSelect(els.transferTo, toDefault);
  els.transferDate.value = getLocalDateIso();
  els.transferModal.showModal();
  els.transferAmount.focus();
}

function openBillModal(bill = null) {
  state.lastFocusedElement = document.activeElement;
  els.billForm.reset();
  els.billFormError.hidden = true;
  if (bill) {
    els.billId.value = bill.id;
    els.billTitle.value = bill.title || '';
    els.billAmount.value = bill.amount || '';
    els.billFrequency.value = bill.frequency || 'monthly';
    els.billDueDay.value = bill.dueDay || '';
    els.billCategory.value = bill.category || 'Tagihan Rumah';
    els.billAutoLog.checked = bill.autoLogFinance !== false;
  } else {
    els.billId.value = '';
    els.billAutoLog.checked = true;
  }
  els.billModal.showModal();
  els.billTitle.focus();
}

function openMealModal(meal = null) {
  state.lastFocusedElement = document.activeElement;
  els.mealForm.reset();
  els.mealFormError.hidden = true;
  const defaultMember = meal?.memberId || state.familyMembers[0]?.id || 'all';
  populateMemberSelect(els.mealMember, defaultMember);
  if (meal) {
    els.mealId.value = meal.id;
    els.mealSlot.value = meal.slot || 'Makan Siang';
    els.mealDate.value = meal.date || getLocalDateIso();
    els.mealTime.value = meal.time || '';
    els.mealMenu.value = meal.menu || '';
    els.mealCalories.value = meal.calories || '';
  } else {
    els.mealId.value = '';
    els.mealSlot.value = guessMealSlotByHour();
    els.mealDate.value = state.mealDate || getLocalDateIso();
    els.mealTime.value = new Date().toTimeString().slice(0, 5);
  }
  els.mealModal.showModal();
  els.mealMenu.focus();
}

function openHealthModal(health = null) {
  state.lastFocusedElement = document.activeElement;
  els.healthForm.reset();
  els.healthFormError.hidden = true;
  const defaultMember = health?.memberId || state.familyMembers[0]?.id || 'all';
  populateMemberSelect(els.healthMember, defaultMember);
  if (health) {
    els.healthId.value = health.id;
    els.healthDate.value = health.date || getLocalDateIso();
    els.healthKind.value = health.kind || 'sakit';
    els.healthSeverity.value = health.severity || 'ringan';
    els.healthTitle.value = health.title || '';
    els.healthStatus.value = health.status || 'pemulihan';
    els.healthMedicine.value = health.medicine || '';
  } else {
    els.healthId.value = '';
    els.healthDate.value = getLocalDateIso();
    els.healthKind.value = 'sakit';
    els.healthSeverity.value = 'ringan';
    els.healthStatus.value = 'pemulihan';
  }
  els.healthModal.showModal();
  els.healthTitle.focus();
}

function openMaintenanceModal(item = null) {
  state.lastFocusedElement = document.activeElement;
  els.maintenanceForm.reset();
  els.mntFormError.hidden = true;
  if (item) {
    els.mntId.value = item.id;
    els.mntTitle.value = item.title || '';
    els.mntAssetType.value = item.assetType || 'motor';
    els.mntScheduleType.value = item.scheduleType || 'interval_months';
    els.mntIntervalMonths.value = item.intervalMonths || '';
    els.mntIntervalKm.value = item.intervalKm || '';
    els.mntAnnualMonth.value = item.annualMonth || '';
    els.mntLastDate.value = item.lastDoneDate || getLocalDateIso();
    els.mntLastKm.value = item.lastOdometer || '';
    els.mntLastCost.value = item.lastCost || '';
    els.mntNotes.value = item.notes || '';
  } else {
    els.mntId.value = '';
    els.mntAssetType.value = 'motor';
    els.mntScheduleType.value = 'interval_months';
    els.mntIntervalMonths.value = 2;
    els.mntLastDate.value = getLocalDateIso();
  }
  els.maintenanceModal.showModal();
  els.mntTitle.focus();
}

function openMaintenanceDoneModal(item) {
  if (!item) return;
  state.lastFocusedElement = document.activeElement;
  els.maintenanceDoneForm.reset();
  els.mntDoneError.hidden = true;
  els.mntDoneId.value = item.id;
  els.mntDoneItemLabel.textContent = item.title;
  els.mntDoneDate.value = getLocalDateIso();
  els.mntDoneKm.value = item.lastOdometer || '';
  els.mntDoneCost.value = item.lastCost || '';
  els.mntDoneLogFinance.checked = true;
  els.maintenanceDoneModal.showModal();
  els.mntDoneDate.focus();
}

function openTripModal(trip = null) {
  state.lastFocusedElement = document.activeElement;
  els.tripForm.reset();
  els.tripFormError.hidden = true;
  if (trip) {
    els.tripId.value = trip.id;
    els.tripTitle.value = trip.title || '';
    els.tripStatus.value = trip.status || 'rencana';
    els.tripStart.value = trip.startDate || '';
    els.tripEnd.value = trip.endDate || '';
    els.tripBudget.value = trip.budget || '';
    els.tripPacking.value = (trip.packingList || []).map((p) => p.text).join('\n');
    els.tripNotes.value = trip.notes || '';
  } else {
    els.tripId.value = '';
  }
  els.tripModal.showModal();
  els.tripTitle.focus();
}

function openGoalModal(goal = null) {
  state.lastFocusedElement = document.activeElement;
  els.goalForm.reset();
  els.goalFormError.hidden = true;
  populateMemberSelect(els.goalMember, goal?.memberId || 'all');
  if (goal) {
    els.goalId.value = goal.id;
    els.goalTitle.value = goal.title || '';
    els.goalTarget.value = goal.target || '';
    els.goalCurrent.value = goal.current || 0;
    els.goalUnit.value = goal.unit || 'idr';
    els.goalDeadline.value = goal.deadline || '';
    els.goalNotes.value = goal.notes || '';
  } else {
    els.goalId.value = '';
    els.goalCurrent.value = 0;
  }
  els.goalModal.showModal();
  els.goalTitle.focus();
}

function openNoteModal(note = null) {
  state.lastFocusedElement = document.activeElement;
  els.noteForm.reset();
  els.noteFormError.hidden = true;
  populateMemberSelect(els.noteMember, note?.memberId || 'all');
  if (note) {
    els.noteId.value = note.id;
    els.noteTitle.value = note.title || '';
    els.noteCategory.value = note.category || '';
    els.noteBody.value = note.body || '';
    els.notePinned.checked = Boolean(note.pinned);
    els.notePrivate.checked = Boolean(note.isPrivate);
  } else {
    els.noteId.value = '';
    els.notePrivate.checked = false;
  }
  els.noteModal.showModal();
  els.noteTitle.focus();
}

function openMemoryModal(memory = null) {
  state.lastFocusedElement = document.activeElement;
  els.memoryForm.reset();
  els.memoryFormError.hidden = true;
  populateMemberSelect(els.memoryMember, memory?.memberId || 'all');
  if (memory) {
    els.memoryId.value = memory.id;
    els.memoryTitle.value = memory.title || '';
    els.memoryDate.value = memory.date || '';
    els.memoryLocation.value = memory.location || '';
    els.memoryDriveUrl.value = memory.driveUrl || '';
    els.memoryStory.value = memory.story || '';
    els.memoryPhotoHint.textContent = memory.photoId
      ? 'Foto tersimpan. Pilih gambar baru jika ingin menggantinya.'
      : 'Opsional. Anda juga bisa menempelkan tautan album Google Drive/Photos di bawah.';
  } else {
    els.memoryId.value = '';
    els.memoryDate.value = getLocalDateIso();
    els.memoryPhotoHint.textContent =
      'Opsional. Anda juga bisa menempelkan tautan album Google Drive/Photos di bawah.';
  }
  els.memoryModal.showModal();
  els.memoryTitle.focus();
}

function openWorkoutModal(workout = null) {
  state.lastFocusedElement = document.activeElement;
  els.workoutForm.reset();
  els.workoutFormError.hidden = true;
  populateMemberSelect(els.workoutMember, workout?.memberId || 'all');
  if (workout) {
    els.workoutId.value = workout.id;
    els.workoutType.value = workout.workoutType || 'lari';
    els.workoutTitle.value = workout.title || '';
    els.workoutDate.value = workout.date || '';
    els.workoutTime.value = workout.time || '';
    els.workoutDuration.value = workout.durationMinutes || 30;
    els.workoutDistance.value = workout.distanceKm || '';
    els.workoutCalories.value = workout.calories || '';
    els.workoutDriveUrl.value = workout.driveUrl || '';
    els.workoutNotes.value = workout.notes || '';
    els.workoutPhotoHint.textContent = workout.photoId
      ? 'Foto olahraga sudah tersimpan. Pilih gambar baru jika ingin menggantinya.'
      : 'Opsional. Foto juga bisa dikirim langsung lewat Bot Telegram dengan caption jenis olahraga.';
  } else {
    els.workoutId.value = '';
    els.workoutType.value = 'lari';
    els.workoutDate.value = getLocalDateIso();
    els.workoutTime.value = new Date().toTimeString().slice(0, 5);
    els.workoutDuration.value = 30;
    els.workoutPhotoHint.textContent =
      'Opsional. Foto juga bisa dikirim langsung lewat Bot Telegram dengan caption seperti "olahraga lari 5km 30 menit".';
  }
  els.workoutModal.showModal();
  els.workoutTitle.focus();
}

function clearPreviewUrls() {
  for (const url of state.activePreviewUrls) {
    URL.revokeObjectURL(url);
  }
  state.activePreviewUrls = [];
}

function renderPreviewForBlob(blob, fileName, mimeType, textSnippet = '') {
  const mime = inferMimeType(mimeType || blob.type, fileName);
  const typedBlob = blob.type === mime ? blob : new Blob([blob], { type: mime });
  const blobUrl = URL.createObjectURL(typedBlob);
  state.activePreviewUrls.push(blobUrl);

  if (mime.startsWith('image/')) {
    return `
      <img src="${blobUrl}" alt="Pratinjau ${escapeHtml(fileName)}">
      <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;">
        <a href="${blobUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-compact">
          ${getIcon('external', 16)} Buka Layar Penuh
        </a>
        <a href="${blobUrl}" download="${escapeHtml(fileName)}" class="btn btn-secondary btn-compact">
          ${getIcon('download', 16)} Unduh Gambar (${formatBytes(blob.size)})
        </a>
      </div>
    `;
  }
  if (mime === 'application/pdf') {
    return `
      <iframe src="${blobUrl}#view=FitH" title="Pratinjau PDF ${escapeHtml(fileName)}"></iframe>
      <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;">
        <a href="${blobUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-compact">
          ${getIcon('external', 16)} Baca PDF di Tab Baru
        </a>
        <a href="${blobUrl}" download="${escapeHtml(fileName)}" class="btn btn-secondary btn-compact">
          ${getIcon('download', 16)} Unduh PDF (${formatBytes(blob.size)})
        </a>
      </div>
    `;
  }
  if (mime.startsWith('text/') && textSnippet) {
    return `
      <pre class="inspector-text-preview">${escapeHtml(textSnippet)}</pre>
      <a href="${blobUrl}" download="${escapeHtml(fileName)}" class="btn btn-secondary btn-compact">
        ${getIcon('download', 16)} Unduh Berkas (${formatBytes(blob.size)})
      </a>
    `;
  }
  return `
    <p class="section-sub">Berkas siap: <strong>${escapeHtml(fileName)}</strong> (${formatBytes(blob.size)})</p>
    <a href="${blobUrl}" download="${escapeHtml(fileName)}" class="btn btn-primary btn-compact">
      ${getIcon('download', 16)} Unduh Berkas
    </a>
  `;
}

async function openInspectorModal(docId) {
  const doc = state.documents.find((d) => d.id === docId);
  if (!doc) return;

  state.lastFocusedElement = document.activeElement;
  state.pendingDeleteDocId = null;
  clearPreviewUrls();

  const room = getRoomById(state, doc.roomId);
  const expiry = getExpiryStatus(doc.expiryDate);
  const storage = getStorageBadge(doc);
  let revealNumber = !state.maskNumbers;
  let decryptedPreviewHtml = null;

  els.inspectorRoomBadge.textContent = room.name;
  els.inspectorTitle.textContent = doc.title;

  let localFileEntry = null;
  let localTextSnippet = '';
  if (doc.hasLocalFile) {
    localFileEntry = await getFileBlob(doc.id);
    if (localFileEntry?.blob && !doc.isEncrypted) {
      const m = inferMimeType(localFileEntry.mimeType || localFileEntry.blob.type, localFileEntry.fileName || doc.title);
      if (m.startsWith('text/')) {
        try {
          localTextSnippet = (await localFileEntry.blob.text()).slice(0, 8000);
        } catch {}
      }
    }
  }

  function buildInitialPreviewHtml() {
    if (decryptedPreviewHtml) return decryptedPreviewHtml;
    if (doc.isEncrypted && localFileEntry?.blob) {
      return `
        <div style="text-align:center;max-width:340px;display:grid;gap:10px;">
          <div style="margin:0 auto;color:var(--warn);">${getIcon('shield', 28)}</div>
          <p class="state-title" style="font-size:1.1rem;">Berkas Terenkripsi AES-GCM</p>
          <p class="section-sub">Masukkan kata sandi enkripsi untuk membuka pratinjau dan mengunduh berkas asli.</p>
          <form id="inspector-decrypt-form" style="display:grid;gap:8px;text-align:left;">
            <label for="inspector-decrypt-pass" class="sr-only">Kata sandi enkripsi</label>
            <input id="inspector-decrypt-pass" type="password" placeholder="Masukkan kata sandi berkas" required style="min-height:44px;padding:8px 12px;border:1px solid var(--border-control);border-radius:var(--radius-sm);background:var(--bg-surface);color:var(--ink-primary);">
            <p id="inspector-decrypt-error" class="form-error" role="alert" hidden></p>
            <button type="submit" class="btn btn-primary btn-compact">Buka Dekripsi Berkas</button>
          </form>
        </div>
      `;
    }
    if (localFileEntry?.blob) {
      return renderPreviewForBlob(
        localFileEntry.blob,
        localFileEntry.fileName || doc.title,
        localFileEntry.mimeType,
        localTextSnippet
      );
    }
    if (doc.driveUrl || doc.driveFileId) {
      const parsed = doc.driveUrl
        ? parseDriveLink(doc.driveUrl)
        : {
            valid: true,
            kind: 'file',
            fileId: doc.driveFileId,
            previewUrl: `https://drive.google.com/file/d/${doc.driveFileId}/preview`,
            openUrl: doc.driveWebViewLink || `https://drive.google.com/file/d/${doc.driveFileId}/view`
          };
      if (parsed.valid && parsed.previewUrl) {
        return `
          <iframe src="${escapeHtml(parsed.previewUrl)}" title="Pratinjau Google Drive ${escapeHtml(doc.title)}" allow="autoplay"></iframe>
          <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;">
            <a href="${escapeHtml(parsed.openUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-compact">
              ${getIcon('external', 16)} Buka di Google Drive
            </a>
            ${
              doc.driveFileId && state.driveSession.connected
                ? `<button type="button" class="btn btn-ghost btn-compact" id="btn-cache-drive-local">Unduh ke Perangkat (Offline)</button>`
                : ''
            }
          </div>
        `;
      }
      return `
        <p class="section-sub">Tautan Google Drive tertanam siap dibuka.</p>
        <a href="${escapeHtml(doc.driveUrl || doc.driveWebViewLink)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-compact">
          ${getIcon('external', 16)} Buka di Google Drive
        </a>
      `;
    }
    return `
      <p class="section-sub">Dokumen ini disimpan sebagai catatan metadata tanpa lampiran file.</p>
      <button type="button" class="btn btn-secondary btn-compact" id="btn-inspector-attach">
        Lampirkan File atau Link Drive
      </button>
    `;
  }

  function renderInspectorContent() {
    const numberDisplay = doc.docNumber
      ? revealNumber
        ? doc.docNumber
        : maskDocumentNumber(doc.docNumber)
      : 'Tidak dicatat';
    const versions = Array.isArray(doc.versions) ? doc.versions : [];

    els.inspectorBody.innerHTML = `
      <div class="inspector-meta-list">
        <div class="doc-badges">
          <span class="status-tag tag-neutral">${escapeHtml(getMemberName(state, doc.ownerId))}</span>
          ${doc.isPrivate ? `<span class="status-tag tag-warn">Khusus Pribadi</span>` : ''}
          <span class="status-tag ${storage.cls}">${escapeHtml(storage.label)}</span>
          <span class="status-tag ${expiry.tagClass}">${escapeHtml(expiry.label)}</span>
        </div>

        <div class="meta-row">
          <span class="meta-label">Kategori</span>
          <span class="meta-value">${escapeHtml(doc.docType || 'Umum')}</span>
        </div>

        <div class="meta-row">
          <span class="meta-label">Nomor Dokumen</span>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span class="meta-value" style="font-family:var(--font-mono);">${escapeHtml(numberDisplay)}</span>
            ${
              doc.docNumber
                ? `<div style="display:flex;gap:6px;">
                     <button type="button" class="text-action-btn" id="btn-toggle-reveal">${revealNumber ? 'Sensor' : 'Tampilkan'}</button>
                     <button type="button" class="text-action-btn" data-action="copy-number" data-doc-id="${escapeHtml(doc.id)}">Salin</button>
                   </div>`
                : ''
            }
          </div>
        </div>

        <div class="meta-row">
          <span class="meta-label">Tanggal Terbit &amp; Kadaluarsa</span>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span class="meta-value">${formatDateId(doc.issuedDate)} sampai ${formatDateId(doc.expiryDate)}</span>
            ${
              doc.expiryDate
                ? `<button type="button" class="text-action-btn" id="btn-inspector-ics">${getIcon('calendar', 14)} Ekspor .ics</button>`
                : ''
            }
          </div>
        </div>

        <div class="meta-row">
          <span class="meta-label">Pindah Ruangan Cepat</span>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:4px;">
            <label for="inspector-move-room" class="sr-only">Pilih ruangan tujuan</label>
            <select id="inspector-move-room" style="min-height:40px;padding:6px 10px;border:1px solid var(--border-control);border-radius:var(--radius-sm);background:var(--bg-canvas);color:var(--ink-primary);font:inherit;font-size:0.88rem;">
              ${state.rooms
                .map(
                  (r) =>
                    `<option value="${escapeHtml(r.id)}" ${r.id === doc.roomId ? 'selected' : ''}>${escapeHtml(r.name)}</option>`
                )
                .join('')}
            </select>
            <button type="button" class="btn btn-ghost btn-compact" id="btn-inspector-move">Pindahkan</button>
          </div>
        </div>

        ${
          doc.tags?.length
            ? `<div class="meta-row">
                 <span class="meta-label">Tag</span>
                 <div class="doc-badges">${doc.tags.map((t) => `<span class="status-tag tag-neutral">#${escapeHtml(t)}</span>`).join('')}</div>
               </div>`
            : ''
        }

        <div class="meta-row">
          <span class="meta-label">Catatan Pribadi</span>
          <span class="meta-value">${doc.notes ? escapeHtml(doc.notes) : 'Tidak ada catatan.'}</span>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;padding-top:6px;">
          <button type="button" class="btn btn-secondary btn-compact" id="btn-inspector-edit">
            ${getIcon('edit', 16)} Ubah / Perpanjang
          </button>
          <button type="button" class="btn btn-ghost btn-compact" id="btn-inspector-pin">
            ${getIcon('pin', 16)} ${doc.pinned ? 'Lepas Sematan' : 'Sematkan'}
          </button>
          ${
            doc.hasLocalFile && !doc.driveFileId
              ? `<button type="button" class="btn btn-primary btn-compact" id="btn-inspector-upload-drive">
                   ${getIcon('cloud', 16)} Unggah ke Drive
                 </button>`
              : ''
          }
          <button type="button" class="btn btn-danger btn-compact" id="btn-inspector-delete">
            ${getIcon('trash', 16)} ${state.pendingDeleteDocId === doc.id ? 'Konfirmasi Hapus?' : 'Hapus'}
          </button>
        </div>

        ${
          versions.length > 0
            ? `<div class="version-timeline">
                 <span class="meta-label">${getIcon('history', 14)} Riwayat Versi Sebelumnya (${versions.length})</span>
                 ${versions
                   .map(
                     (v) => `
                     <div class="version-row">
                       <span>${formatDateId((v.archivedAt || '').slice(0, 10))} · No: ${escapeHtml(v.docNumber || '-')}</span>
                       <span>${v.expiryDate ? `Habis ${formatDateId(v.expiryDate)}` : escapeHtml(v.fileName || 'Arsip')}</span>
                     </div>
                   `
                   )
                   .join('')}
               </div>`
            : ''
        }
      </div>

      <div class="preview-box">${buildInitialPreviewHtml()}</div>
    `;

    document.getElementById('btn-toggle-reveal')?.addEventListener('click', () => {
      revealNumber = !revealNumber;
      renderInspectorContent();
    });

    document.getElementById('btn-inspector-ics')?.addEventListener('click', () => {
      downloadIcsEvent({
        title: `Perpanjang ${doc.title}`,
        startDate: doc.expiryDate,
        description: `Pengingat masa berlaku dokumen RUMAHKU (${room.name}). Nomor: ${doc.docNumber || '-'}`
      });
      showToast('File kalender .ics berhasil diunduh.');
    });

    document.getElementById('btn-inspector-move')?.addEventListener('click', async () => {
      const targetRoomId = document.getElementById('inspector-move-room').value;
      if (!targetRoomId || targetRoomId === doc.roomId) return;
      doc.roomId = targetRoomId;
      doc.updatedAt = new Date().toISOString();
      await saveDocument(doc);
      state.documents = await getAllDocuments();
      els.inspectorRoomBadge.textContent = getRoomById(state, targetRoomId).name;
      await renderCurrentView();
      showToast(`Dokumen dipindahkan ke ${getRoomById(state, targetRoomId).name}.`);
    });

    document.getElementById('inspector-decrypt-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const passInput = document.getElementById('inspector-decrypt-pass');
      const errEl = document.getElementById('inspector-decrypt-error');
      errEl.hidden = true;
      try {
        const plainBlob = await decryptBlob(
          localFileEntry.blob,
          passInput.value,
          doc.originalMimeType || 'application/octet-stream'
        );
        decryptedPreviewHtml = renderPreviewForBlob(
          plainBlob,
          doc.fileName || doc.title,
          doc.originalMimeType
        );
        renderInspectorContent();
        showToast('Berkas berhasil didekripsi.');
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        passInput.focus();
      }
    });

    document.getElementById('btn-inspector-edit').addEventListener('click', () => {
      closeDialog(els.inspectorModal);
      openDocModal({ doc });
    });

    document.getElementById('btn-inspector-pin').addEventListener('click', async () => {
      doc.pinned = !doc.pinned;
      doc.updatedAt = new Date().toISOString();
      await saveDocument(doc);
      state.documents = await getAllDocuments();
      await renderCurrentView();
      renderInspectorContent();
      showToast(doc.pinned ? 'Dokumen disematkan di rak atas.' : 'Sematan dilepas.');
    });

    document.getElementById('btn-inspector-upload-drive')?.addEventListener('click', async (e) => {
      const uploadBtn = e.currentTarget;
      if (!state.driveSession.connected || Date.now() >= state.driveSession.expiresAt) {
        showToast('Hubungkan akun Google dulu di menu Integrasi & PIN.');
        return;
      }
      if (!localFileEntry?.blob) {
        showToast('File lokal tidak ditemukan.');
        return;
      }
      uploadBtn.disabled = true;
      uploadBtn.textContent = 'Mengunggah...';
      try {
        const folderId = await ensureVaultFolder(
          state.driveSession.accessToken,
          state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
        );
        state.settings.driveFolderId = folderId;
        await saveSetting('driveFolderId', folderId);
        const uploadName = doc.isEncrypted
          ? `${localFileEntry.fileName || doc.title}.rumahku.enc`
          : localFileEntry.fileName || doc.title;
        const uploaded = await uploadFileToDrive(
          state.driveSession.accessToken,
          folderId,
          localFileEntry.blob,
          uploadName,
          localFileEntry.mimeType
        );
        doc.driveFileId = uploaded.id;
        doc.driveWebViewLink = uploaded.webViewLink;
        doc.driveUrl = uploaded.webViewLink;
        doc.storageMode = 'drive_upload';
        doc.updatedAt = new Date().toISOString();
        await saveDocument(doc);
        state.documents = await getAllDocuments();
        await renderCurrentView();
        closeDialog(els.inspectorModal);
        showToast('Berkas berhasil diunggah ke Google Drive.');
      } catch (err) {
        showToast(err.message);
        uploadBtn.disabled = false;
        uploadBtn.textContent = 'Unggah ke Drive';
      }
    });

    document.getElementById('btn-cache-drive-local')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Mengunduh...';
      try {
        const blob = await downloadDriveFileBlob(state.driveSession.accessToken, doc.driveFileId);
        await saveFileBlob(doc.id, {
          blob,
          fileName: doc.fileName || doc.title,
          mimeType: blob.type || doc.fileMimeType || 'application/octet-stream',
          size: blob.size
        });
        doc.hasLocalFile = true;
        doc.fileSize = blob.size;
        doc.updatedAt = new Date().toISOString();
        await saveDocument(doc);
        state.documents = await getAllDocuments();
        await renderCurrentView();
        await openInspectorModal(doc.id);
        showToast('Salinan offline tersimpan di perangkat.');
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
        btn.textContent = 'Unduh ke Perangkat (Offline)';
      }
    });

    document.getElementById('btn-inspector-attach')?.addEventListener('click', () => {
      closeDialog(els.inspectorModal);
      openDocModal({ doc });
    });

    document.getElementById('btn-inspector-delete').addEventListener('click', async () => {
      if (state.pendingDeleteDocId !== doc.id) {
        state.pendingDeleteDocId = doc.id;
        renderInspectorContent();
        return;
      }
      const deletedDoc = { ...doc };
      const deletedFile = localFileEntry ? { ...localFileEntry } : null;
      await deleteDocument(doc.id);
      state.documents = await getAllDocuments();
      closeDialog(els.inspectorModal);
      await renderCurrentView();
      showToast('Dokumen dihapus dari rumah.', async () => {
        await saveDocument(deletedDoc);
        if (deletedFile?.blob) {
          await saveFileBlob(deletedDoc.id, deletedFile);
        }
        state.documents = await getAllDocuments();
        await renderCurrentView();
        showToast('Dokumen dikembalikan.');
      });
    });
  }

  renderInspectorContent();
  els.inspectorModal.showModal();
}

async function handleDocFormSubmit(event) {
  event.preventDefault();
  els.docFormError.hidden = true;
  els.docFormError.textContent = '';

  const title = els.docTitle.value.trim();
  if (!title) {
    els.docFormError.textContent = 'Nama dokumen wajib diisi.';
    els.docFormError.hidden = false;
    els.docTitle.focus();
    return;
  }

  const storageMode =
    els.docForm.querySelector('input[name="storageMode"]:checked')?.value || 'local';
  const rawFile = state.pendingDocFile || els.docFile.files?.[0] || null;
  const rawDriveUrl = els.docDriveUrl.value.trim();
  const shouldEncrypt = els.docEncryptToggle.checked;
  const encryptPass = els.docEncryptPass.value;

  let parsedLink = null;
  if (storageMode === 'drive_link') {
    if (!rawDriveUrl) {
      els.docFormError.textContent = 'Tempel tautan Google Drive jika memilih mode Tautkan Link.';
      els.docFormError.hidden = false;
      els.docDriveUrl.focus();
      return;
    }
    parsedLink = parseDriveLink(rawDriveUrl);
    if (!parsedLink.valid) {
      els.docFormError.textContent = parsedLink.reason;
      els.docFormError.hidden = false;
      els.docDriveUrl.focus();
      return;
    }
  }

  const existingId = els.docId.value.trim();
  const existingDoc = existingId ? state.documents.find((d) => d.id === existingId) : null;

  if (storageMode === 'drive_upload' && !rawFile && !existingDoc?.hasLocalFile) {
    els.docFormError.textContent = 'Pilih file terlebih dahulu untuk diunggah ke Google Drive.';
    els.docFormError.hidden = false;
    return;
  }

  if (shouldEncrypt && rawFile && encryptPass.length < 4) {
    els.docFormError.textContent = 'Kata sandi enkripsi minimal 4 karakter.';
    els.docFormError.hidden = false;
    els.docEncryptPass.focus();
    return;
  }

  if (storageMode === 'drive_upload') {
    const isDriveActive =
      state.driveSession.connected && Date.now() < state.driveSession.expiresAt;
    if (!isDriveActive) {
      els.docFormError.textContent =
        'Akun Google Drive belum terhubung. Hubungkan terlebih dahulu di menu Integrasi & PIN, atau pilih mode Simpan di Perangkat / Tautkan Link.';
      els.docFormError.hidden = false;
      return;
    }
  }

  els.docModalSubmit.disabled = true;
  els.docModalSubmit.textContent = 'Menyimpan...';

  try {
    const docId = existingDoc?.id || createId();
    const now = new Date().toISOString();
    const tags = els.docTags.value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const versions = Array.isArray(existingDoc?.versions) ? [...existingDoc.versions] : [];
    if (existingDoc && els.docSaveVersion.checked) {
      versions.unshift({
        archivedAt: now,
        docNumber: existingDoc.docNumber || '',
        issuedDate: existingDoc.issuedDate || '',
        expiryDate: existingDoc.expiryDate || '',
        fileName: existingDoc.fileName || '',
        driveUrl: existingDoc.driveUrl || ''
      });
    }

    let finalFile = rawFile;
    let originalMimeType = existingDoc?.originalMimeType || '';
    if (finalFile && els.docCompressImg.checked && finalFile.type?.startsWith('image/')) {
      finalFile = await compressImageFile(finalFile);
    }
    if (finalFile) {
      originalMimeType = finalFile.type || 'application/octet-stream';
    }

    let blobToStore = finalFile;
    let isEncrypted = Boolean(existingDoc?.isEncrypted);
    if (finalFile && shouldEncrypt) {
      blobToStore = await encryptBlob(finalFile, encryptPass);
      isEncrypted = true;
    } else if (finalFile && !shouldEncrypt) {
      isEncrypted = false;
    }

    const docRecord = {
      id: docId,
      title,
      roomId: els.docRoom.value,
      ownerId: els.docOwner.value || 'all',
      docType: els.docType.value,
      docNumber: els.docNumber.value.trim(),
      issuedDate: els.docIssued.value,
      expiryDate: els.docExpiry.value,
      tags,
      pinned: els.docPinned.checked,
      isPrivate: els.docPrivate.checked,
      notes: els.docNotes.value.trim(),
      storageMode,
      isEncrypted,
      originalMimeType,
      versions,
      hasLocalFile: Boolean(existingDoc?.hasLocalFile),
      fileName: existingDoc?.fileName || '',
      fileMimeType: existingDoc?.fileMimeType || '',
      fileSize: existingDoc?.fileSize || 0,
      driveUrl: storageMode === 'drive_link' ? rawDriveUrl : existingDoc?.driveUrl || '',
      driveFileId:
        storageMode === 'drive_link' ? parsedLink.fileId : existingDoc?.driveFileId || '',
      driveWebViewLink: existingDoc?.driveWebViewLink || '',
      createdAt: existingDoc?.createdAt || now,
      updatedAt: now
    };

    if (blobToStore) {
      await saveFileBlob(docId, {
        blob: blobToStore,
        fileName: finalFile.name,
        mimeType: isEncrypted ? 'application/octet-stream' : originalMimeType,
        size: blobToStore.size
      });
      docRecord.hasLocalFile = true;
      docRecord.fileName = finalFile.name;
      docRecord.fileMimeType = isEncrypted ? 'application/octet-stream' : originalMimeType;
      docRecord.fileSize = blobToStore.size;
    }

    if (storageMode === 'drive_upload') {
      const uploadTarget = blobToStore || (await getFileBlob(docId))?.blob;
      const uploadName = isEncrypted
        ? `${docRecord.fileName || docRecord.title}.rumahku.enc`
        : docRecord.fileName || docRecord.title;
      const uploadMime = isEncrypted
        ? 'application/octet-stream'
        : docRecord.fileMimeType || 'application/octet-stream';

      const folderId = await ensureVaultFolder(
        state.driveSession.accessToken,
        state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
      );
      state.settings.driveFolderId = folderId;
      await saveSetting('driveFolderId', folderId);

      const uploaded = await uploadFileToDrive(
        state.driveSession.accessToken,
        folderId,
        uploadTarget,
        uploadName,
        uploadMime
      );
      docRecord.driveFileId = uploaded.id;
      docRecord.driveWebViewLink = uploaded.webViewLink;
      docRecord.driveUrl = uploaded.webViewLink;
    }

    await saveDocument(docRecord);
    state.documents = await getAllDocuments();
    closeDialog(els.docModal);
    await renderCurrentView();
    if (isGoogleDriveReady() && (storageMode === 'drive_upload' || state.settings.autoSyncDrive)) {
      performSmartMergeWithDrive()
        .then(() => renderCurrentView())
        .catch(() => {});
    }
    showToast(
      storageMode === 'drive_upload'
        ? 'Dokumen tersimpan lokal dan diunggah ke Google Drive.'
        : 'Dokumen berhasil disimpan ke ruangan.'
    );
  } catch (err) {
    els.docFormError.textContent = err.message || 'Gagal menyimpan dokumen.';
    els.docFormError.hidden = false;
  } finally {
    els.docModalSubmit.disabled = false;
    els.docModalSubmit.textContent = existingDoc ? 'Simpan Perubahan' : 'Simpan ke Ruangan';
  }
}

async function seedDemoLayoutDocuments() {
  const now = new Date().toISOString();
  const in20Days = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const in240Days = new Date(Date.now() + 240 * 86400000).toISOString().slice(0, 10);

  const samples = [
    {
      id: createId(),
      title: '[CONTOH] SIM A Pribadi',
      roomId: 'meja-kerja',
      ownerId: 'member-saya',
      docType: 'Identitas',
      docNumber: '0000-CONTOH-4821',
      issuedDate: '2021-12-20',
      expiryDate: in20Days,
      tags: ['contoh', 'identitas'],
      pinned: true,
      notes: 'Contoh tata letak dokumen dengan masa berlaku mendekati habis. Anda dapat mengubah atau menghapusnya.',
      storageMode: 'local',
      hasLocalFile: false,
      createdAt: now,
      updatedAt: now
    },
    {
      id: createId(),
      title: '[CONTOH] Polis Asuransi Kesehatan',
      roomId: 'laci-keuangan',
      ownerId: 'all',
      docType: 'Keuangan & Pajak',
      docNumber: 'POL-CONTOH-9032',
      issuedDate: '2025-01-10',
      expiryDate: in240Days,
      tags: ['contoh', 'keuangan'],
      pinned: false,
      notes: 'Contoh item di Laci Keuangan.',
      storageMode: 'local',
      hasLocalFile: false,
      createdAt: now,
      updatedAt: now
    },
    {
      id: createId(),
      title: '[CONTOH] STNK Kendaraan Rumah',
      roomId: 'lemari-properti',
      ownerId: 'member-istri',
      docType: 'Properti & Kendaraan',
      docNumber: 'STNK-CONTOH-1104',
      issuedDate: '2023-05-05',
      expiryDate: in240Days,
      tags: ['contoh', 'kendaraan'],
      pinned: false,
      notes: 'Contoh item di Lemari Properti.',
      storageMode: 'local',
      hasLocalFile: false,
      createdAt: now,
      updatedAt: now
    }
  ];

  for (const item of samples) {
    await saveDocument(item);
  }
  state.documents = await getAllDocuments();
  await renderCurrentView();
  showToast('3 contoh tata letak ditambahkan.');
}

function isGoogleDriveReady() {
  return Boolean(state.driveSession.connected && Date.now() < state.driveSession.expiresAt);
}

async function uploadPendingLocalMediaToDrive(folderId) {
  if (!isGoogleDriveReady()) return 0;
  let uploadedCount = 0;

  const docs = await getAllDocuments();
  for (const doc of docs) {
    if (!doc.hasLocalFile || doc.driveFileId || doc.driveUrl) continue;
    try {
      const entry = await getFileBlob(doc.id);
      if (!entry?.blob) continue;
      const uploadName = doc.isEncrypted
        ? `${doc.fileName || doc.title}.rumahku.enc`
        : entry.fileName || doc.fileName || doc.title;
      const uploadMime = doc.isEncrypted
        ? 'application/octet-stream'
        : entry.mimeType || doc.fileMimeType || entry.blob.type || 'application/octet-stream';
      const uploaded = await uploadFileToDrive(
        state.driveSession.accessToken,
        folderId,
        entry.blob,
        uploadName,
        uploadMime
      );
      await saveDocument({
        ...doc,
        driveFileId: uploaded.id,
        driveWebViewLink: uploaded.webViewLink,
        driveUrl: uploaded.webViewLink,
        storageMode: 'drive_upload',
        updatedAt: new Date().toISOString()
      });
      uploadedCount += 1;
    } catch {
      // Keep local file intact if Drive upload fails for a single item.
    }
  }

  const memories = await getAllRecords('memories');
  for (const mem of memories) {
    if (!mem.photoId || mem.driveFileId || mem.driveUrl) continue;
    try {
      const entry = await getFileBlob(mem.photoId);
      if (!entry?.blob) continue;
      const uploaded = await uploadFileToDrive(
        state.driveSession.accessToken,
        folderId,
        entry.blob,
        entry.fileName || `memori-${mem.id}.jpg`,
        entry.mimeType || entry.blob.type || 'image/jpeg'
      );
      await saveRecord('memories', {
        ...mem,
        driveFileId: uploaded.id,
        driveUrl: uploaded.webViewLink,
        updatedAt: new Date().toISOString()
      });
      uploadedCount += 1;
    } catch {
      // Keep local photo intact if Drive upload fails.
    }
  }

  const workouts = await getAllRecords('workouts');
  for (const wrk of workouts) {
    if (!wrk.photoId || wrk.driveFileId || wrk.driveUrl) continue;
    try {
      const entry = await getFileBlob(wrk.photoId);
      if (!entry?.blob) continue;
      const uploaded = await uploadFileToDrive(
        state.driveSession.accessToken,
        folderId,
        entry.blob,
        entry.fileName || `olahraga-${wrk.id}.jpg`,
        entry.mimeType || entry.blob.type || 'image/jpeg'
      );
      await saveRecord('workouts', {
        ...wrk,
        driveFileId: uploaded.id,
        driveUrl: uploaded.webViewLink,
        updatedAt: new Date().toISOString()
      });
      uploadedCount += 1;
    } catch {
      // Keep local photo intact if Drive upload fails.
    }
  }

  return uploadedCount;
}

async function performSmartMergeWithDrive() {
  if (state.isSyncingDrive) return;
  state.isSyncingDrive = true;
  try {
    const folderId = await ensureVaultFolder(
      state.driveSession.accessToken,
      state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
    );
    state.settings.driveFolderId = folderId;
    await saveSetting('driveFolderId', folderId);

    // Ensure local-only documents and photos are uploaded to Drive so other devices can view them.
    await uploadPendingLocalMediaToDrive(folderId);

    const localCatalog = await exportVaultCatalog(false);
    let merged = localCatalog;
    try {
      const remoteCatalog = await restoreCatalogFromDrive(state.driveSession.accessToken, folderId);
      merged = smartMergeCatalogs(localCatalog, remoteCatalog);
      await importVaultCatalog(merged);
    } catch {
      // No remote catalog yet: first upload will create it cleanly.
    }

    await syncCatalogToDrive(state.driveSession.accessToken, folderId, merged);
    state.settings.lastDriveSyncAt = new Date().toISOString();
    await saveSetting('lastDriveSyncAt', state.settings.lastDriveSyncAt);
    await refreshAllCollections();
  } finally {
    state.isSyncingDrive = false;
  }
}

function isUserActivelyEditing() {
  const activeTag = document.activeElement?.tagName;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return true;
  if (document.querySelector('dialog[open]')) return true;
  return false;
}

async function applySyncedCloudState(catalog, { rerender = true } = {}) {
  const { changed } = await applyRemoteCloudCatalog(catalog);
  if (!changed) return false;

  const savedSettings = await getSettings();
  state.settings = { ...state.settings, ...savedSettings };
  await refreshAllCollections();
  if (rerender && !isUserActivelyEditing()) {
    await renderCurrentView();
  }
  return true;
}

async function pushCloudSync({ silent = true, rerender = true } = {}) {
  if (state.cloudSync.syncing || state.cloudSync.available === false) return false;
  state.cloudSync.syncing = true;
  try {
    const localCatalog = await exportVaultCatalog(false);
    const res = await fetch('/api/family-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        catalog: localCatalog,
        tombstones: localCatalog.tombstones || {}
      })
    });
    if (res.status === 404 || res.status === 405) {
      state.cloudSync.available = false;
      updateDriveStatusBadge();
      return false;
    }
    if (!res.ok) return false;

    const data = await res.json().catch(() => null);
    if (!data?.ok) return false;

    state.cloudSync.available = true;
    state.cloudSync.revision = Number(data.revision || state.cloudSync.revision);
    state.cloudSync.lastSyncedAt = data.updatedAt || new Date().toISOString();
    state.cloudSync.dirty = false;
    updateDriveStatusBadge();

    if (data.catalog) {
      await applySyncedCloudState(data.catalog, { rerender });
    }
    return true;
  } catch {
    if (!silent) showToast('Gagal menyinkronkan data keluarga. Perubahan tetap aman secara lokal.');
    return false;
  } finally {
    state.cloudSync.syncing = false;
  }
}

async function pullCloudSync({ force = false, silent = true, rerender = true } = {}) {
  if (state.cloudSync.syncing || state.cloudSync.available === false) return false;
  if (state.cloudSync.dirty) {
    return pushCloudSync({ silent, rerender });
  }

  state.cloudSync.syncing = true;
  try {
    const query =
      !force && state.cloudSync.revision > 0
        ? `?since=${encodeURIComponent(state.cloudSync.revision)}`
        : '';
    const res = await fetch(`/api/family-sync${query}`, { cache: 'no-store' });
    if (res.status === 404 || res.status === 405) {
      state.cloudSync.available = false;
      updateDriveStatusBadge();
      return false;
    }
    if (!res.ok) return false;

    const data = await res.json().catch(() => null);
    if (!data?.ok) return false;

    state.cloudSync.available = true;
    updateDriveStatusBadge();

    if (!data.initialized) {
      state.cloudSync.syncing = false;
      return pushCloudSync({ silent, rerender });
    }

    state.cloudSync.revision = Number(data.revision || state.cloudSync.revision);
    state.cloudSync.lastSyncedAt = data.updatedAt || state.cloudSync.lastSyncedAt;

    if (data.changed && data.catalog) {
      await applySyncedCloudState(data.catalog, { rerender });
      return true;
    }
    return false;
  } catch {
    if (!silent) showToast('Tidak dapat memeriksa sinkronisasi cloud (mode offline).');
    return false;
  } finally {
    state.cloudSync.syncing = false;
  }
}

function persistDriveSession(session) {
  try {
    if (!session?.accessToken) {
      localStorage.removeItem('rumahku-drive-session');
      return;
    }
    localStorage.setItem(
      'rumahku-drive-session',
      JSON.stringify({
        accessToken: session.accessToken,
        expiresAt: Number(session.expiresAt || 0),
        user: session.user || null
      })
    );
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

function restorePersistedDriveSession() {
  try {
    const raw = localStorage.getItem('rumahku-drive-session');
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (parsed?.accessToken && Number(parsed.expiresAt || 0) > Date.now() + 60000) {
      state.driveSession = {
        connected: true,
        accessToken: parsed.accessToken,
        expiresAt: Number(parsed.expiresAt),
        user: parsed.user || null
      };
      return true;
    }
    localStorage.removeItem('rumahku-drive-session');
  } catch {
    // Ignore corrupt localStorage entry.
  }
  return false;
}

async function trySilentDriveReconnect() {
  if (isGoogleDriveReady()) return true;
  const clientId = String(state.settings.driveClientId || '').trim();
  const hintEmail = String(state.settings.driveLastEmail || '').trim();
  if (!clientId || !hintEmail) return false;

  try {
    const session = await connectGoogleDrive(clientId, { silent: true, hint: hintEmail });
    state.driveSession = { connected: true, ...session };
    persistDriveSession(session);
    updateDriveStatusBadge();
    if (state.settings.autoSyncDrive) {
      performSmartMergeWithDrive().catch(() => {});
    }
    return true;
  } catch {
    // Silent refresh requires prior browser session; fail quietly without interrupting user.
    return false;
  }
}

let driveAutoSyncTimerId = null;
function scheduleDriveAutoSync(delayMs = 4500) {
  if (!isGoogleDriveReady() || !state.settings.autoSyncDrive) return;
  if (driveAutoSyncTimerId) clearTimeout(driveAutoSyncTimerId);
  driveAutoSyncTimerId = setTimeout(() => {
    driveAutoSyncTimerId = null;
    if (!state.isLocked && isGoogleDriveReady() && state.settings.autoSyncDrive) {
      performSmartMergeWithDrive().catch(() => {});
    }
  }, delayMs);
}

function scheduleCloudSync(delayMs = 900) {
  state.cloudSync.dirty = true;
  scheduleDriveAutoSync();
  if (state.cloudSync.available === false) return;
  if (state.cloudSync.debounceTimerId) {
    clearTimeout(state.cloudSync.debounceTimerId);
  }
  state.cloudSync.debounceTimerId = setTimeout(() => {
    state.cloudSync.debounceTimerId = null;
    if (!state.isLocked) {
      pushCloudSync({ silent: true, rerender: true }).catch(() => {});
    }
  }, delayMs);
}

function syncCloudTimer() {
  if (state.cloudSync.timerId) {
    clearInterval(state.cloudSync.timerId);
    state.cloudSync.timerId = null;
  }
  if (!state.isLocked) {
    state.cloudSync.timerId = setInterval(() => {
      if (!document.hidden && !state.isLocked) {
        pullCloudSync({ silent: true, rerender: true }).catch(() => {});
      }
    }, 15000);
  }
}

function buildWebhookSnapshotPayload() {
  return {
    familyMembers: state.familyMembers || [],
    rooms: state.rooms || [],
    finances: state.finances || [],
    bills: state.bills || [],
    goals: state.goals || [],
    meals: state.meals || [],
    healthLogs: state.healthLogs || [],
    maintenance: state.maintenance || [],
    workouts: state.workouts || [],
    documents: state.documents || [],
    notes: state.notes || []
  };
}

async function syncWebhookSnapshotQuietly() {
  if (!state.settings.tgWebhookEnabled) return;
  try {
    await fetch('/api/telegram-inbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'sync_snapshot',
        snapshot: buildWebhookSnapshotPayload()
      })
    });
  } catch {
    // Ignore when running offline or on local server.py without Netlify Functions.
  }
}

async function handlePullTelegram(silent = false) {
  if (state.isPullingTelegram) return;
  const token = state.settings.telegramBotToken;

  state.isPullingTelegram = true;
  try {
    let updates = [];
    let fromWebhookInbox = false;
    let webhookAckIds = [];

    try {
      const inboxRes = await fetch('/api/telegram-inbox', { cache: 'no-store' });
      if (inboxRes.ok) {
        const inboxData = await inboxRes.json().catch(() => null);
        if (inboxData?.ok && inboxData.webhookActive) {
          fromWebhookInbox = true;
          if (!state.settings.tgWebhookEnabled) {
            state.settings.tgWebhookEnabled = true;
            await saveSetting('tgWebhookEnabled', true);
          }
          const entries = Array.isArray(inboxData.entries) ? inboxData.entries : [];
          updates = entries.map((e) => e.update).filter(Boolean);
          webhookAckIds = entries.map((e) => e.update_id).filter((id) => Number.isFinite(Number(id)));
        }
      }
    } catch {
      // Fall through to direct Telegram polling when running locally or offline.
    }

    if (!fromWebhookInbox) {
      if (silent && !state.settings.tgAutoPoll) {
        return;
      }
      if (!token) {
        if (!silent) showToast('Isi Telegram Bot Token di menu Integrasi & PIN terlebih dahulu.');
        return;
      }
      updates = await fetchTelegramUpdatesRaw(token, state.settings.telegramLastUpdateId || 0);
    }

    if (updates.length === 0) {
      if (fromWebhookInbox) {
        await syncWebhookSnapshotQuietly();
      }
      if (!silent) {
        showToast(
          fromWebhookInbox
            ? 'Webhook 24/7 aktif. Tidak ada antrean pesan baru untuk disinkronkan.'
            : 'Tidak ada pesan baru dari Telegram.'
        );
      }
      return;
    }

    const allowedChatIdRaw = String(state.settings.telegramChatId || '').trim();
    const allowedChatIds = new Set(
      [
        ...allowedChatIdRaw.split(',').map((s) => s.trim()),
        String(state.settings.tgHusbandUserId || '').trim(),
        String(state.settings.tgWifeUserId || '').trim()
      ].filter(Boolean)
    );
    const isGoogleReady =
      state.driveSession.connected && Date.now() < state.driveSession.expiresAt;

    let maxUpdateId = Number(state.settings.telegramLastUpdateId || 0);
    let importedCount = 0;
    let financeTouched = false;
    let healthOrMealTouched = false;
    let maintenanceTouched = false;
    let workoutTouched = false;
    let repliedCount = 0;

    for (const upd of updates) {
      if (upd.update_id > maxUpdateId) maxUpdateId = upd.update_id;
      const msg = upd.message || upd.channel_post;
      if (!msg) continue;

      const parsedIntents = parseTelegramMessageIntents(msg, state);
      if (parsedIntents.length === 0) continue;

      const incomingChatId = String(msg.chat?.id || '').trim();
      const isAllowedChat =
        allowedChatIds.size === 0 ||
        allowedChatIds.has(incomingChatId) ||
        parsedIntents.some((it) => it.kind === 'claim_identity' || it.kind === 'query_help');
      if (!isAllowedChat) continue;

      const replyChatId = parsedIntents[0]?.chatId || allowedChatIdRaw.split(',')[0]?.trim() || '';
      const batchedReplies = [];
      const replySafe = async (txt) => {
        if (fromWebhookInbox) return;
        if (!replyChatId || !token) return;
        if (parsedIntents.length > 1) {
          batchedReplies.push(txt);
          return;
        }
        try {
          await sendTelegramMessage(token, replyChatId, txt);
          repliedCount += 1;
        } catch {
          // Do not fail data import if reply send fails.
        }
      };

      for (const intent of parsedIntents) {

      if (intent.kind === 'claim_identity') {
        if (!intent.senderId) {
          await replySafe('Maaf, Telegram tidak menyertakan User ID pengirim (kirim dari chat pribadi atau grup, bukan channel).');
          continue;
        }
        if (intent.role === 'husband') {
          state.settings.tgHusbandUserId = intent.senderId;
          await saveSetting('tgHusbandUserId', intent.senderId);
          allowedChatIds.add(intent.senderId);
          if (incomingChatId) allowedChatIds.add(incomingChatId);
          if (state.settings.tgWifeUserId === intent.senderId) {
            state.settings.tgWifeUserId = '';
            await saveSetting('tgWifeUserId', '');
          }
          importedCount += 1;
          await replySafe(
            `Siap, Pak Suami! Akun Telegram Anda${intent.senderName ? ` (${intent.senderName})` : ''} dengan ID ${intent.senderId} sudah terdaftar sebagai Pak Suami.\nMulai sekarang, catatan keuangan, makan, kesehatan, dan dokumen dari akun ini otomatis masuk ke profil & Kantong Pak Suami.`
          );
        } else {
          state.settings.tgWifeUserId = intent.senderId;
          await saveSetting('tgWifeUserId', intent.senderId);
          allowedChatIds.add(intent.senderId);
          if (incomingChatId) allowedChatIds.add(incomingChatId);
          if (state.settings.tgHusbandUserId === intent.senderId) {
            state.settings.tgHusbandUserId = '';
            await saveSetting('tgHusbandUserId', '');
          }
          importedCount += 1;
          await replySafe(
            `Siap, Bu Istri! Akun Telegram Anda${intent.senderName ? ` (${intent.senderName})` : ''} dengan ID ${intent.senderId} sudah terdaftar sebagai Bu Istri.\nMulai sekarang, catatan makan (prioritas GERD), kesehatan, dokumen, dan keuangan dari akun ini otomatis masuk ke profil & Kantong Bu Istri.`
          );
        }
        continue;
      }

      if (intent.kind === 'query_identity') {
        const label =
          intent.senderPocket && intent.senderPocket !== 'all'
            ? getMemberName(state, intent.senderPocket)
            : 'Belum terdaftar (default: Kas Bersama)';
        await replySafe(
          `Identitas Telegram Anda:\n- Nama: ${intent.senderName || '-'}\n- User ID: ${intent.senderId || '-'}\n- Terdaftar sebagai: ${label}\n\nKetik "saya suami" atau "saya istri" jika ingin mendaftarkan/mengubah identitas.`
        );
        continue;
      }

      if (intent.kind === 'query_help') {
        await replySafe(buildTelegramHelpReply());
        continue;
      }

      if (intent.kind === 'query_rekap') {
        const monthStr = new Date().toISOString().slice(0, 7);
        const analysis = analyzeFinances(state.finances, state.bills, state.goals, monthStr);
        const pockets = computePocketBalances(state.finances, state.familyMembers, monthStr);
        await replySafe(buildFinanceSummaryText(analysis, state.goals, pockets));
        continue;
      }

      if (intent.kind === 'query_daily_summary') {
        const todayIso = getLocalDateIso();
        await replySafe(
          buildDailyFullSummaryText({
            dateIso: todayIso,
            meals: state.meals,
            workouts: state.workouts,
            finances: state.finances,
            healthLogs: state.healthLogs,
            familyMembers: state.familyMembers
          })
        );
        continue;
      }

      if (intent.kind === 'query_meals') {
        const todayIso = getLocalDateIso();
        const mealAnalysis = analyzeDailyMeals(state.meals, state.familyMembers, todayIso, state.workouts || []);
        const variety = suggestMealVariety(state.meals);
        await replySafe(buildMealsSummaryText(mealAnalysis, variety));
        continue;
      }

      if (intent.kind === 'query_meal_suggest') {
        const variety = suggestMealVariety(state.meals);
        const lines = ['Rekomendasi Menu Ramah GERD & Keluarga:'];
        if (variety.repeatedMenus.length > 0) {
          lines.push(
            `Menu yang sering diulang 5 hari terakhir: ${variety.repeatedMenus.map((r) => `${r.name} (${r.count}x)`).join(', ')}`
          );
        }
        variety.suggestions.forEach((s) => {
          lines.push(`- ${s.name} (${s.slot}): ${s.note}`);
        });
        await replySafe(lines.join('\n'));
        continue;
      }

      if (intent.kind === 'query_health') {
        const monthStr = new Date().toISOString().slice(0, 7);
        const healthAnalysis = analyzeMonthlyHealth(state.healthLogs, state.familyMembers, monthStr);
        await replySafe(buildHealthSummaryText(healthAnalysis));
        continue;
      }

      if (intent.kind === 'query_maintenance') {
        await replySafe(buildMaintenanceSummaryText(state.maintenance));
        continue;
      }

      if (intent.kind === 'query_workouts') {
        const monthStr = new Date().toISOString().slice(0, 7);
        const analysis = analyzeWorkouts(state.workouts, state.familyMembers, monthStr);
        await replySafe(buildWorkoutSummaryText(analysis));
        continue;
      }

      if (intent.kind === 'transfer_pocket') {
        const tr = intent.transfer;
        const fromLabel = tr.fromId === 'all' ? 'Kas Bersama' : `Kantong ${getMemberName(state, tr.fromId)}`;
        const toLabel = tr.toId === 'all' ? 'Kas Bersama' : `Kantong ${getMemberName(state, tr.toId)}`;
        const now = new Date().toISOString();
        await saveRecord('finances', {
          id: `fin-${createId().slice(0, 8)}`,
          type: 'expense',
          date: tr.date,
          title: `Transfer ke ${toLabel}`,
          amount: tr.amount,
          category: 'Transfer Kantong',
          memberId: tr.fromId,
          updatedAt: now
        });
        await saveRecord('finances', {
          id: `fin-${createId().slice(0, 8)}`,
          type: 'income',
          date: tr.date,
          title: `Terima dari ${fromLabel}`,
          amount: tr.amount,
          category: 'Transfer Kantong',
          memberId: tr.toId,
          updatedAt: now
        });
        state.finances = await getAllRecords('finances');
        importedCount += 1;
        financeTouched = true;
        await replySafe(
          `Transfer ${formatCurrencyIdr(tr.amount)} dari ${fromLabel} ke ${toLabel} berhasil dicatat.`
        );
        continue;
      }

      if (intent.kind === 'query_bills') {
        const curMonth = new Date().toISOString().slice(0, 7);
        const curYear = curMonth.slice(0, 4);
        if (state.bills.length === 0) {
          await replySafe('Belum ada tagihan rutin yang dicatat di RUMAHKU.');
        } else {
          const lines = state.bills.map((b) => {
            const paid = b.frequency === 'yearly' ? b.lastPaidYear === curYear : b.lastPaidMonth === curMonth;
            return `- ${b.title} (${formatCurrencyIdr(b.amount)}): ${paid ? 'Lunas' : 'Belum Lunas'}`;
          });
          await replySafe(`Status Tagihan Rutin (${curMonth}):\n${lines.join('\n')}`);
        }
        continue;
      }

      if (intent.kind === 'query_search') {
        const kw = intent.keyword.toLowerCase();
        const docHits = state.documents.filter((d) =>
          [d.title, d.docNumber, d.docType, d.notes].filter(Boolean).join(' ').toLowerCase().includes(kw)
        );
        const noteHits = state.notes.filter((n) =>
          [n.title, n.body, n.category].filter(Boolean).join(' ').toLowerCase().includes(kw)
        );
        if (docHits.length === 0 && noteHits.length === 0) {
          await replySafe(`Tidak ditemukan dokumen atau catatan untuk "${intent.keyword}".`);
        } else {
          const lines = [];
          docHits.slice(0, 5).forEach((d) => {
            const rm = getRoomById(state, d.roomId).name;
            const link = d.driveUrl ? ` (${d.driveUrl})` : '';
            lines.push(`- [Dokumen - ${rm}] ${d.title}${d.docNumber ? ` · No: ${d.docNumber}` : ''}${link}`);
          });
          noteHits.slice(0, 3).forEach((n) => {
            lines.push(`- [Catatan] ${n.title}: ${n.body.slice(0, 80)}`);
          });
          await replySafe(`Hasil pencarian "${intent.keyword}":\n${lines.join('\n')}`);
        }
        continue;
      }

      if (intent.kind === 'upload_document') {
        try {
          const downloaded = await downloadTelegramFile(token, intent.fileId, intent.fileName);
          let fileObj = new File([downloaded.blob], downloaded.fileName, {
            type: downloaded.mimeType || intent.mimeType
          });
          if (fileObj.type.startsWith('image/')) {
            fileObj = await compressImageFile(fileObj);
          }
          const docId = createId();
          const now = new Date().toISOString();
          await saveFileBlob(docId, {
            blob: fileObj,
            fileName: fileObj.name,
            mimeType: fileObj.type || 'application/octet-stream',
            size: fileObj.size
          });

          const c = intent.classification;
          const docRecord = {
            id: docId,
            title: c.title,
            roomId: c.roomId,
            ownerId: c.ownerId || 'all',
            docType: c.docType || 'Arsip Umum',
            docNumber: '',
            issuedDate: intent.dateIso,
            expiryDate: '',
            tags: ['telegram'],
            pinned: false,
            isPrivate: false,
            notes: c.notes,
            storageMode: 'local',
            hasLocalFile: true,
            fileName: fileObj.name,
            fileMimeType: fileObj.type || 'application/octet-stream',
            fileSize: fileObj.size,
            driveUrl: '',
            driveFileId: '',
            createdAt: now,
            updatedAt: now
          };

          let driveNote = ' (tersimpan lokal di RUMAHKU; hubungkan Google Drive jika ingin sinkron ke cloud)';
          if (isGoogleReady && state.settings.tgAutoDrive !== false) {
            try {
              const folderId = await ensureVaultFolder(
                state.driveSession.accessToken,
                state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
              );
              const uploaded = await uploadFileToDrive(
                state.driveSession.accessToken,
                folderId,
                fileObj,
                fileObj.name,
                fileObj.type
              );
              docRecord.driveFileId = uploaded.id;
              docRecord.driveWebViewLink = uploaded.webViewLink;
              docRecord.driveUrl = uploaded.webViewLink;
              docRecord.storageMode = 'drive_upload';
              driveNote = `\nLink Google Drive: ${uploaded.webViewLink}`;
            } catch {
              driveNote = ' (tersimpan lokal; gagal upload otomatis ke Drive)';
            }
          }

          await saveDocument(docRecord);
          state.documents = await getAllDocuments();
          importedCount += 1;
          const roomName = getRoomById(state, docRecord.roomId).name;
          await replySafe(`Dokumen "${docRecord.title}" disimpan ke ruangan ${roomName}.${driveNote}`);
        } catch (err) {
          await replySafe(`Gagal memproses file Telegram: ${err.message}`);
        }
        continue;
      }

      if (intent.kind === 'upload_workout') {
        try {
          const downloaded = await downloadTelegramFile(token, intent.fileId, intent.fileName);
          let fileObj = new File([downloaded.blob], downloaded.fileName, {
            type: downloaded.mimeType || intent.mimeType
          });
          if (fileObj.type.startsWith('image/')) {
            fileObj = await compressImageFile(fileObj, 1400, 0.8);
          }
          const wrkId = `wrk-${createId().slice(0, 8)}`;
          const photoId = `photo-${wrkId}`;
          await saveFileBlob(photoId, {
            blob: fileObj,
            fileName: fileObj.name,
            mimeType: fileObj.type || 'image/jpeg',
            size: fileObj.size
          });

          const c = intent.classification;
          const w = c.workout || {};
          const workoutDate = w.date || intent.dateIso;

          let driveUrl = '';
          let driveFileId = '';
          if (isGoogleReady && state.settings.tgAutoDrive !== false) {
            try {
              const folderId = await ensureVaultFolder(
                state.driveSession.accessToken,
                state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
              );
              const uploaded = await uploadFileToDrive(
                state.driveSession.accessToken,
                folderId,
                fileObj,
                `olahraga-${workoutDate}-${fileObj.name}`,
                fileObj.type || 'image/jpeg'
              );
              driveFileId = uploaded.id;
              driveUrl = uploaded.webViewLink;
            } catch {}
          }

          const record = {
            id: wrkId,
            date: workoutDate,
            time: intent.timeStr || new Date().toTimeString().slice(0, 5),
            memberId: c.memberId || 'all',
            workoutType: w.workoutType || 'lainnya',
            title: w.title || 'Aktivitas Olahraga',
            durationMinutes: Number(w.durationMinutes || 30),
            distanceKm: Number(w.distanceKm || 0),
            calories: Number(w.calories || estimateWorkoutCalories(w.workoutType || 'lainnya', w.durationMinutes || 30, w.distanceKm || 0)),
            photoId,
            driveFileId,
            driveUrl,
            notes: w.notes || '',
            updatedAt: new Date().toISOString()
          };
          await saveRecord('workouts', record);
          state.workouts = await getAllRecords('workouts');
          importedCount += 1;
          workoutTouched = true;
          const memberName = getMemberName(state, record.memberId);
          const distPart = record.distanceKm > 0 ? ` · ${record.distanceKm} km` : '';
          await replySafe(
            `Olahraga & foto tersimpan: ${memberName} - ${record.title} (${record.durationMinutes} mnt${distPart}, ~${record.calories} kkal)${driveUrl ? `\nFoto di Google Drive: ${driveUrl}` : '.'}`
          );
        } catch (err) {
          await replySafe(`Gagal menyimpan foto olahraga: ${err.message}`);
        }
        continue;
      }

      if (intent.kind === 'upload_memory') {
        try {
          const downloaded = await downloadTelegramFile(token, intent.fileId, intent.fileName);
          let fileObj = new File([downloaded.blob], downloaded.fileName, {
            type: downloaded.mimeType || intent.mimeType
          });
          if (fileObj.type.startsWith('image/')) {
            fileObj = await compressImageFile(fileObj, 1400, 0.8);
          }
          const memId = `mem-${createId().slice(0, 8)}`;
          const photoId = `photo-${memId}`;
          await saveFileBlob(photoId, {
            blob: fileObj,
            fileName: fileObj.name,
            mimeType: fileObj.type || 'image/jpeg',
            size: fileObj.size
          });

          let driveUrl = '';
          let driveFileId = '';
          if (isGoogleReady && state.settings.tgAutoDrive !== false) {
            try {
              const folderId = await ensureVaultFolder(
                state.driveSession.accessToken,
                state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
              );
              const uploaded = await uploadFileToDrive(
                state.driveSession.accessToken,
                folderId,
                fileObj,
                `memory-${intent.dateIso}-${fileObj.name}`,
                fileObj.type || 'image/jpeg'
              );
              driveFileId = uploaded.id;
              driveUrl = uploaded.webViewLink;
            } catch {}
          }

          const c = intent.classification;
          await saveRecord('memories', {
            id: memId,
            title: c.title,
            date: intent.dateIso,
            location: '',
            memberId: c.memberId || 'all',
            photoId,
            driveFileId,
            driveUrl,
            story: c.story,
            updatedAt: new Date().toISOString()
          });
          importedCount += 1;
          await replySafe(
            `Core Memory "${c.title}" tersimpan${driveUrl ? `\nLink Drive: ${driveUrl}` : '.'}`
          );
        } catch (err) {
          await replySafe(`Gagal menyimpan foto kenangan: ${err.message}`);
        }
        continue;
      }

      if (intent.kind === 'add_finance') {
        const finRec = {
          id: `fin-${createId().slice(0, 8)}`,
          ...intent.finance,
          updatedAt: new Date().toISOString()
        };
        await saveRecord('finances', finRec);
        state.finances = await getAllRecords('finances');
        const lastMap = { ...(state.settings.tgLastActions || {}) };
        lastMap[intent.chatId || 'default'] = {
          store: 'finances',
          id: finRec.id,
          summary: `${finRec.title} (${formatCurrencyIdr(finRec.amount)})`
        };
        state.settings.tgLastActions = lastMap;
        await saveSetting('tgLastActions', lastMap);
        importedCount += 1;
        financeTouched = true;
        const labelJenis = intent.finance.type === 'income' ? 'Pemasukan' : 'Pengeluaran';
        const pocketName =
          !intent.finance.memberId || intent.finance.memberId === 'all'
            ? 'Kas Bersama'
            : `Kantong ${getMemberName(state, intent.finance.memberId)}`;
        await replySafe(
          `Tercatat: ${labelJenis} ${formatCurrencyIdr(intent.finance.amount)} untuk "${intent.finance.title}" (${intent.finance.category} · ${pocketName}).\n\n(Tersimpan di RUMAHKU. Balas "batal" untuk menghapus atau "ubah ..." jika ada yang keliru.)`
        );
        continue;
      }

      if (intent.kind === 'add_note') {
        await saveRecord('notes', {
          id: `note-${createId().slice(0, 8)}`,
          ...intent.note,
          pinned: false,
          isPrivate: false,
          updatedAt: new Date().toISOString()
        });
        importedCount += 1;
        await replySafe(`Catatan "${intent.note.title}" disimpan ke Catatan Rumah.`);
        continue;
      }

      if (intent.kind === 'add_memory') {
        await saveRecord('memories', {
          id: `mem-${createId().slice(0, 8)}`,
          ...intent.memory,
          location: '',
          photoId: '',
          driveUrl: '',
          updatedAt: new Date().toISOString()
        });
        importedCount += 1;
        await replySafe(`Core Memory "${intent.memory.title}" disimpan.`);
        continue;
      }

      if (intent.kind === 'add_trip') {
        await saveRecord('trips', {
          id: `trip-${createId().slice(0, 8)}`,
          ...intent.trip,
          status: 'rencana',
          endDate: '',
          packingList: [],
          updatedAt: new Date().toISOString()
        });
        importedCount += 1;
        await replySafe(`Rencana Jalan-Jalan "${intent.trip.title}" disimpan.`);
        continue;
      }

      if (intent.kind === 'add_meal') {
        const meal = {
          id: `meal-${createId().slice(0, 8)}`,
          ...intent.meal,
          updatedAt: new Date().toISOString()
        };
        await saveRecord('meals', meal);
        state.meals = await getAllRecords('meals');
        const lastMap = { ...(state.settings.tgLastActions || {}) };
        lastMap[intent.chatId || 'default'] = {
          store: 'meals',
          id: meal.id,
          summary: `Makan ${getMemberName(state, meal.memberId)} (${meal.slot}): ${meal.menu} (~${meal.calories} kkal)`
        };
        state.settings.tgLastActions = lastMap;
        await saveSetting('tgLastActions', lastMap);
        importedCount += 1;
        healthOrMealTouched = true;

        const memberName = getMemberName(state, meal.memberId);
        let financeLine = '';
        if (Number(intent.expenseAmount || 0) > 0) {
          await saveRecord('finances', {
            id: `fin-${createId().slice(0, 8)}`,
            type: 'expense',
            date: meal.date,
            title: `${meal.slot}: ${meal.menu}`,
            amount: Number(intent.expenseAmount),
            category: 'Dapur & Harian',
            memberId: meal.memberId || 'all',
            updatedAt: new Date().toISOString()
          });
          state.finances = await getAllRecords('finances');
          financeTouched = true;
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
        await replySafe(
          `Makan dicatat: ${memberName} (${meal.slot}) ${meal.menu} (~${meal.calories} kkal).${financeLine}${triggerNote}`
        );
        continue;
      }

      if (intent.kind === 'add_health') {
        const health = {
          id: `hlth-${createId().slice(0, 8)}`,
          ...intent.health,
          updatedAt: new Date().toISOString()
        };
        await saveRecord('healthLogs', health);
        state.healthLogs = await getAllRecords('healthLogs');
        importedCount += 1;
        healthOrMealTouched = true;
        const memberName = getMemberName(state, health.memberId);
        await replySafe(
          `Catatan kesehatan disimpan: ${memberName} - ${health.title} (${health.status === 'sembuh' ? 'Sembuh' : 'Pemulihan'}). Semoga lekas membaik.`
        );
        continue;
      }

      if (intent.kind === 'log_maintenance') {
        const m = intent.maintenance;
        const isPajak = /pajak|stnk/i.test(m.title);
        const isAc = /\bac\b/i.test(m.title);
        const existing = state.maintenance.find((item) => {
          if (item.assetType !== m.assetType) return false;
          const itemIsPajak = /pajak|stnk/i.test(item.title);
          const itemIsAc = /\bac\b/i.test(item.title);
          return itemIsPajak === isPajak && itemIsAc === isAc;
        });

        const history = Array.isArray(existing?.history) ? [...existing.history] : [];
        history.unshift({
          date: m.date,
          odometer: m.odometer || 0,
          cost: m.cost || 0,
          note: m.notes
        });

        const baseRecord = {
          id: existing?.id || `mnt-${createId().slice(0, 8)}`,
          title: existing?.title || m.title,
          assetType: m.assetType,
          scheduleType: m.scheduleType || existing?.scheduleType || 'interval_months',
          intervalMonths: m.intervalMonths || existing?.intervalMonths || 0,
          intervalKm: m.intervalKm || existing?.intervalKm || 0,
          annualMonth: m.annualMonth || existing?.annualMonth || 0,
          annualDay: existing?.annualDay || m.annualDay || 20,
          lastDoneDate: m.date,
          lastOdometer: m.odometer || existing?.lastOdometer || 0,
          currentOdometer: m.odometer || existing?.currentOdometer || 0,
          lastCost: m.cost || existing?.lastCost || 0,
          notes: m.notes,
          history: history.slice(0, 20),
          updatedAt: new Date().toISOString()
        };
        const next = computeNextSchedule(baseRecord);
        const savedRecord = { ...baseRecord, ...next };
        await saveRecord('maintenance', savedRecord);
        state.maintenance = await getAllRecords('maintenance');
        importedCount += 1;
        maintenanceTouched = true;

        if (m.cost > 0) {
          await saveRecord('finances', {
            id: `fin-${createId().slice(0, 8)}`,
            type: 'expense',
            date: m.date,
            title: `${savedRecord.title} (via Telegram)`,
            amount: m.cost,
            category: savedRecord.assetType === 'rumah' ? 'Tagihan Rumah' : 'Transportasi',
            memberId: m.memberId || 'all',
            updatedAt: new Date().toISOString()
          });
          state.finances = await getAllRecords('finances');
          financeTouched = true;
        }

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
        await replySafe(replyLines.join('\n'));
        continue;
      }

      if (intent.kind === 'add_workout') {
        const w = intent.workout;
        const record = {
          id: `wrk-${createId().slice(0, 8)}`,
          date: w.date,
          time: w.time || new Date().toTimeString().slice(0, 5),
          memberId: w.memberId || 'all',
          workoutType: w.workoutType || 'lainnya',
          title: w.title || 'Aktivitas Olahraga',
          durationMinutes: Number(w.durationMinutes || 30),
          distanceKm: Number(w.distanceKm || 0),
          calories: Number(w.calories || estimateWorkoutCalories(w.workoutType || 'lainnya', w.durationMinutes || 30, w.distanceKm || 0)),
          photoId: '',
          driveFileId: '',
          driveUrl: '',
          notes: w.notes || '',
          updatedAt: new Date().toISOString()
        };
        await saveRecord('workouts', record);
        state.workouts = await getAllRecords('workouts');
        importedCount += 1;
        workoutTouched = true;
        const memberName = getMemberName(state, record.memberId);
        const distPart = record.distanceKm > 0 ? ` · ${record.distanceKm} km` : '';
        await replySafe(
          `Olahraga dicatat: ${memberName} - ${record.title} (${record.durationMinutes} mnt${distPart}, ~${record.calories} kkal). Tetap semangat!`
        );
        continue;
      }

      if (intent.kind === 'add_goal') {
        await saveRecord('goals', {
          id: `goal-${createId().slice(0, 8)}`,
          ...intent.goal,
          current: 0,
          deadline: '',
          notes: 'Dibuat via Telegram',
          updatedAt: new Date().toISOString()
        });
        importedCount += 1;
        await replySafe(`Goal "${intent.goal.title}" disimpan.\n\n(Tersimpan di RUMAHKU. Balas "batal" untuk menghapus atau "ubah ..." jika ada yang keliru.)`);
        continue;
      }

      if (intent.kind === 'update_body_metrics') {
        const m = intent.metrics;
        const target = state.familyMembers.find((fm) => fm.id === m.memberId) || state.familyMembers[0];
        if (target) {
          const updatedMember = {
            ...target,
            weightKg: m.weightKg || target.weightKg || null,
            heightCm: m.heightCm || target.heightCm || null
          };
          await saveRecord('familyMembers', updatedMember);
          state.familyMembers = await getAllFamilyMembers();
          importedCount += 1;
          const profile = computeMemberCalorieProfile(updatedMember);
          const base = `Profil tubuh ${updatedMember.name} diperbarui: ${updatedMember.weightKg ? `BB ${updatedMember.weightKg} kg` : ''}${updatedMember.weightKg && updatedMember.heightCm ? ' · ' : ''}${updatedMember.heightCm ? `TB ${updatedMember.heightCm} cm` : ''}.`;
          await replySafe(
            profile
              ? `${base}\n- IMT: ${profile.bmi} (${profile.bmiCategory})\n- Target kalori optimal: ${profile.targetCalories.toLocaleString('id-ID')} kkal/hari\n- Kebutuhan air: ~${profile.waterGlasses} gelas/hari`
              : `${base}\nLengkapi berat & tinggi badan (misal: "bb 65 tb 170") untuk menghitung target kalori harian.`
          );
        }
        continue;
      }

      if (intent.kind === 'undo_last') {
        const chatKey = intent.chatId || 'default';
        const lastMap = { ...(state.settings.tgLastActions || {}) };
        const last = lastMap[chatKey];
        if (!last) {
          await replySafe('Belum ada catatan terakhir yang bisa dibatalkan. Anda bisa edit/hapus langsung di dashboard RUMAHKU.');
          continue;
        }
        await deleteRecord(last.store, last.id);
        delete lastMap[chatKey];
        state.settings.tgLastActions = lastMap;
        await saveSetting('tgLastActions', lastMap);
        importedCount += 1;
        if (last.store === 'meals' || last.store === 'healthLogs') healthOrMealTouched = true;
        if (last.store === 'finances') financeTouched = true;
        if (last.store === 'workouts') workoutTouched = true;
        await replySafe(`Siap, catatan terakhir (${last.summary}) dibatalkan dan dihapus dari RUMAHKU.`);
        continue;
      }

      if (intent.kind === 'edit_last') {
        const chatKey = intent.chatId || 'default';
        const lastMap = { ...(state.settings.tgLastActions || {}) };
        const last = lastMap[chatKey];
        const ed = intent.edit || {};
        if (!last || !ed.rawBody) {
          await replySafe(
            'Untuk mengubah catatan terakhir, kirim misal:\n- "ubah jadi nasi goreng 450 kkal"\n- "ubah 35rb"\n- "ubah jadi bu istri"\nAtau ketik "batal" untuk menghapus catatan terakhir.'
          );
          continue;
        }
        const list = await getAllRecords(last.store);
        const existing = list.find((x) => x.id === last.id);
        if (!existing) {
          await replySafe('Catatan terakhir tidak ditemukan di database lokal. Silakan ubah langsung di dashboard RUMAHKU.');
          continue;
        }
        const updated = { ...existing };
        let summary = last.summary;
        if (last.store === 'meals') {
          if (ed.newText) {
            updated.menu = ed.newText.charAt(0).toUpperCase() + ed.newText.slice(1);
            updated.gerdTriggers = detectGerdTriggers(updated.menu);
            if (!ed.calories) updated.calories = estimateIndonesianCalories(updated.menu).calories;
          }
          if (ed.calories > 0) updated.calories = ed.calories;
          if (ed.slot) updated.slot = ed.slot;
          if (ed.memberId) updated.memberId = ed.memberId;
          summary = `Makan ${getMemberName(state, updated.memberId)} (${updated.slot}): ${updated.menu} (~${updated.calories} kkal)`;
          healthOrMealTouched = true;
        } else if (last.store === 'finances') {
          if (ed.amount > 0) updated.amount = ed.amount;
          if (ed.newText) updated.title = ed.newText.charAt(0).toUpperCase() + ed.newText.slice(1);
          if (ed.memberId) updated.memberId = ed.memberId;
          summary = `${updated.title} (${formatCurrencyIdr(updated.amount)})`;
          financeTouched = true;
        } else {
          if (ed.newText) updated.title = ed.newText.charAt(0).toUpperCase() + ed.newText.slice(1);
          if (ed.memberId) updated.memberId = ed.memberId;
          summary = updated.title || summary;
        }
        await saveRecord(last.store, updated);
        lastMap[chatKey] = { ...last, summary };
        state.settings.tgLastActions = lastMap;
        await saveSetting('tgLastActions', lastMap);
        importedCount += 1;
        await replySafe(`Catatan terakhir berhasil dikoreksi: ${summary}`);
        continue;
      }

      if (intent.kind === 'unrecognized') {
        const snippet = String(intent.rawText || '').slice(0, 50);
        await replySafe(
          [
            `Pesan "${snippet}" belum tercatat otomatis karena formatnya belum saya kenali.`,
            '',
            'Contoh yang langsung saya catat:',
            '- Makan: "sarapan bubur ayam" / "istri makan siang sup ayam"',
            '- Keuangan: "beli bensin 50rb" / "gaji masuk 7jt"',
            '- Olahraga: "lari 30 menit 4km"',
            '- Berat/Tinggi: "bb istri 55 tb 158"',
            '- Rekap: "rekap harian" / "cek makan"',
            '- Koreksi: "batal" atau "ubah jadi ..."'
          ].join('\n')
        );
      }
      }

      if (!fromWebhookInbox && batchedReplies.length > 0 && replyChatId && token) {
        try {
          await sendTelegramMessage(
            token,
            replyChatId,
            `Tercatat ${batchedReplies.length} aktivitas sekaligus:\n${batchedReplies.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
          );
          repliedCount += 1;
        } catch {
          // Ignore transient send error.
        }
      }
    }

    if (maxUpdateId > Number(state.settings.telegramLastUpdateId || 0)) {
      state.settings.telegramLastUpdateId = maxUpdateId;
      await saveSetting('telegramLastUpdateId', maxUpdateId);
    }

    if (importedCount > 0) {
      await pushCloudSync({ silent: true, rerender: false });
    }

    if (fromWebhookInbox && webhookAckIds.length > 0) {
      try {
        await fetch('/api/telegram-inbox', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'ack', updateIds: webhookAckIds })
        });
      } catch {
        // Ignore transient ack failure; next pull will retry safely.
      }
    }

    if (fromWebhookInbox) {
      await syncWebhookSnapshotQuietly();
    }

    if (financeTouched && isGoogleReady && state.settings.tgAutoSheet !== false) {
      try {
        const sheetRes = await syncFinancesToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.finances,
          state.familyMembers
        );
        state.settings.financeSheetId = sheetRes.spreadsheetId;
        await saveSetting('financeSheetId', sheetRes.spreadsheetId);
      } catch {
        // Keep local finance records intact if Sheets API fails.
      }
    }

    if (healthOrMealTouched && isGoogleReady && state.settings.tgAutoSheet !== false) {
      try {
        const sheetRes = await syncHealthAndMealsToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.meals,
          state.healthLogs,
          state.familyMembers
        );
        state.settings.financeSheetId = sheetRes.spreadsheetId;
        await saveSetting('financeSheetId', sheetRes.spreadsheetId);
      } catch {
        // Keep local health & meal records intact if Sheets API fails.
      }
    }

    if (maintenanceTouched && isGoogleReady && state.settings.tgAutoSheet !== false) {
      try {
        const sheetRes = await syncMaintenanceToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.maintenance
        );
        state.settings.financeSheetId = sheetRes.spreadsheetId;
        await saveSetting('financeSheetId', sheetRes.spreadsheetId);
      } catch {
        // Keep local maintenance records intact if Sheets API fails.
      }
    }

    if (workoutTouched && isGoogleReady && state.settings.tgAutoSheet !== false) {
      try {
        const sheetRes = await syncWorkoutsToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.workouts,
          state.familyMembers
        );
        state.settings.financeSheetId = sheetRes.spreadsheetId;
        await saveSetting('financeSheetId', sheetRes.spreadsheetId);
      } catch {
        // Keep local workout records intact if Sheets API fails.
      }
    }

    if (importedCount > 0) {
      let driveSynced = false;
      if (isGoogleReady && (state.settings.tgAutoDrive !== false || state.settings.autoSyncDrive)) {
        try {
          await performSmartMergeWithDrive();
          driveSynced = true;
        } catch {
          // Keep local Telegram imports intact if Drive catalog sync fails.
        }
      }
      await refreshAllCollections();
      const activeTag = document.activeElement?.tagName;
      if (!silent || !['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) {
        await renderCurrentView();
      }
      showToast(
        driveSynced
          ? `${importedCount} item baru dari Bot Telegram tersimpan & tersinkron ke Google Drive.`
          : `${importedCount} item baru diproses dari Bot Telegram.`
      );
    } else if (!silent) {
      showToast(
        repliedCount > 0
          ? `${repliedCount} permintaan Telegram dijawab oleh bot.`
          : 'Tidak ada perintah atau file baru di Telegram.'
      );
    }
  } finally {
    state.isPullingTelegram = false;
  }
}

function syncTelegramTimer() {
  if (state.tgPollTimerId) {
    clearInterval(state.tgPollTimerId);
    state.tgPollTimerId = null;
  }
  const shouldAutoCheck =
    !state.isLocked &&
    ((state.settings.tgAutoPoll && state.settings.telegramBotToken) || state.settings.tgWebhookEnabled);
  if (shouldAutoCheck) {
    state.tgPollTimerId = setInterval(() => {
      if (!document.hidden && !state.isLocked) {
        handlePullTelegram(true).catch(() => {});
      }
    }, 12000);
  }
}

function getReminderTargetChats() {
  const rawMain = String(state.settings.telegramChatId || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const set = new Set([
    ...rawMain,
    String(state.settings.tgHusbandUserId || '').trim(),
    String(state.settings.tgWifeUserId || '').trim()
  ].filter(Boolean));
  return Array.from(set);
}

async function checkAndSendAutoReminders(forceTest = false) {
  const token = state.settings.telegramBotToken;
  const targets = getReminderTargetChats();
  if (!token || targets.length === 0) {
    if (forceTest) showToast('Isi Bot Token & Chat ID Telegram terlebih dahulu.');
    return;
  }

  // Always pull the latest shared family data before checking missed meals or reminders.
  await pullCloudSync({ silent: true, rerender: false }).catch(() => {});

  const now = new Date();
  const todayIso = getLocalDateIso(now);
  const currentHm = getLocalTimeHm(now);
  const sentMap = { ...(state.settings.autoReminderSent || {}) };
  let sentCount = 0;

  const markSent = async (key) => {
    sentMap[key] = true;
    const keys = Object.keys(sentMap);
    if (keys.length > 40) {
      keys.slice(0, keys.length - 40).forEach((k) => delete sentMap[k]);
    }
    state.settings.autoReminderSent = sentMap;
    await saveSetting('autoReminderSent', sentMap);
    scheduleCloudSync(500);
  };

  const broadcastSafe = async (text, specificTargets = targets) => {
    for (const cid of specificTargets) {
      try {
        await sendTelegramMessage(token, cid, text);
      } catch {
        // Keep checking other targets even if one fails.
      }
    }
    sentCount += 1;
  };

  // 1. Meal & GERD Priority Reminders
  if (state.settings.remMealEnabled !== false) {
    const mealSlots = [
      { key: 'sarapan', slot: 'Sarapan', time: state.settings.remBreakfastTime || '08:30' },
      { key: 'siang', slot: 'Makan Siang', time: state.settings.remLunchTime || '13:00' },
      { key: 'malam', slot: 'Makan Malam', time: state.settings.remDinnerTime || '19:30' }
    ];
    const mealAnalysis = analyzeDailyMeals(state.meals, state.familyMembers, todayIso, state.workouts || []);
    for (const s of mealSlots) {
      const sentKey = `meal_${s.key}_${todayIso}`;
      if (!forceTest && (sentMap[sentKey] || currentHm < s.time)) continue;
      if (forceTest && currentHm < s.time) continue;

      const missingMembers = mealAnalysis.perMember.filter((row) => {
        if (s.slot === 'Sarapan') {
          return !row.slots.includes('Sarapan') && row.meals.length === 0;
        }
        return !row.slots.includes(s.slot);
      });
      if (missingMembers.length > 0) {
        const wifeMissing = missingMembers.find((r) => r.isGerdPriority);
        const names = missingMembers.map((r) => r.member.name).join(', ');
        const lines = [
          `Pengingat ${s.slot} RUMAHKU (${s.time})`,
          wifeMissing
            ? `Prioritas GERD: ${wifeMissing.member.name} belum tercatat ${s.slot.toLowerCase()} hari ini. Yuk makan hangat porsi ringan agar lambung tidak kosong.`
            : `Belum ada catatan ${s.slot.toLowerCase()} untuk: ${names}.`,
          `Balas santai di sini setelah makan, misal: "sarapan bubur ayam" atau "makan siang sup ayam".`
        ];
        await broadcastSafe(lines.join('\n'));
        await markSent(sentKey);
        if (forceTest) break;
      }
    }
  }

  // 2. Morning H-7 Digest (Maintenance, Bills, Expiring Documents)
  if (state.settings.remDigestEnabled !== false) {
    const digestTime = state.settings.remDigestTime || '08:00';
    const digestKey = `digest_${todayIso}`;
    if (forceTest || (!sentMap[digestKey] && currentHm >= digestTime)) {
      const alertLines = [];
      const curMonth = todayIso.slice(0, 7);
      const curYear = todayIso.slice(0, 4);
      const todayDay = now.getDate();

      for (const mnt of state.maintenance || []) {
        const st = computeMaintenanceStatus(mnt);
        if (st.code === 'overdue' || (st.daysLeft !== null && st.daysLeft <= 7) || (st.kmLeft !== null && st.kmLeft <= 500)) {
          alertLines.push(`- [Perawatan] ${mnt.title}: ${st.label}${mnt.nextDueDate ? ` (${formatDateId(mnt.nextDueDate)})` : ''}`);
        }
      }
      for (const bill of state.bills || []) {
        const paid = bill.frequency === 'yearly' ? bill.lastPaidYear === curYear : bill.lastPaidMonth === curMonth;
        const dueDay = Number(bill.dueDay || 0);
        if (!paid && dueDay > 0 && dueDay - todayDay <= 7 && dueDay - todayDay >= -3) {
          alertLines.push(`- [Tagihan] ${bill.title} (${formatCurrencyIdr(bill.amount)}), jatuh tempo tgl ${dueDay}`);
        }
      }
      for (const doc of state.documents || []) {
        const exp = getExpiryStatus(doc.expiryDate);
        if (exp.code === 'expired' || exp.code === 'urgent') {
          alertLines.push(`- [Dokumen] ${doc.title}: ${exp.label} (${formatDateId(doc.expiryDate)})`);
        }
      }

      if (alertLines.length > 0) {
        await broadcastSafe(`Pengingat Pagi RUMAHKU (${formatDateId(todayIso)}):\n${alertLines.join('\n')}`);
        await markSent(digestKey);
      }
    }
  }

  // 3. Daily Finance Recap
  if (state.settings.remFinanceEnabled !== false) {
    const finTime = state.settings.remFinanceTime || '20:30';
    const finKey = `finance_${todayIso}`;
    if (forceTest || (!sentMap[finKey] && currentHm >= finTime)) {
      const monthStr = todayIso.slice(0, 7);
      const analysis = analyzeFinances(state.finances, state.bills, state.goals, monthStr);
      const pockets = computePocketBalances(state.finances, state.familyMembers, monthStr);
      await broadcastSafe(`Rekap Harian Otomatis RUMAHKU:\n\n${buildFinanceSummaryText(analysis, state.goals, pockets)}`);
      await markSent(finKey);
    }
  }

  // 4. Activity / Workout Reminder (if no workout logged in last 2 days)
  if (state.settings.remWorkoutEnabled !== false) {
    const workoutTime = state.settings.remWorkoutTime || '17:00';
    const workoutKey = `workout_${todayIso}`;
    if (forceTest || (!sentMap[workoutKey] && currentHm >= workoutTime)) {
      const yesterdayIso = getLocalDateIso(new Date(now.getTime() - 86400000));
      const recentWorkouts = (state.workouts || []).filter(
        (w) => w.date === todayIso || w.date === yesterdayIso
      );
      if (recentWorkouts.length === 0) {
        await broadcastSafe(
          `Pengingat Aktivitas & Olahraga RUMAHKU (${workoutTime})\nBelum ada catatan olahraga 2 hari terakhir. Yuk luangkan 15–30 menit jalan santai, stretching, atau olahraga ringan hari ini.\nBalas setelah selesai, misal: "olahraga jalan sore 25 menit".`
        );
        await markSent(workoutKey);
      }
    }
  }

  // 5. Daily Full Summary (Meals, Calories, Workouts, Finances, Health)
  if (state.settings.remDailySummaryEnabled !== false) {
    const summaryTime = state.settings.remDailySummaryTime || '21:00';
    const summaryKey = `daily_summary_${todayIso}`;
    if (forceTest || (!sentMap[summaryKey] && currentHm >= summaryTime)) {
      const summaryText = buildDailyFullSummaryText({
        dateIso: todayIso,
        meals: state.meals,
        workouts: state.workouts,
        finances: state.finances,
        healthLogs: state.healthLogs,
        familyMembers: state.familyMembers
      });
      await broadcastSafe(summaryText);
      await markSent(summaryKey);
    }
  }

  if (forceTest) {
    showToast(
      sentCount > 0
        ? `${sentCount} pengingat otomatis berhasil dikirim ke Telegram.`
        : 'Semua jadwal makan/tagihan/perawatan saat ini sudah aman atau belum masuk jam pengingat.'
    );
  }
}

function syncReminderTimer() {
  if (state.reminderTimerId) {
    clearInterval(state.reminderTimerId);
    state.reminderTimerId = null;
  }
  if (state.settings.telegramBotToken && !state.isLocked) {
    state.reminderTimerId = setInterval(() => {
      if (!state.isLocked) {
        checkAndSendAutoReminders(false).catch(() => {});
      }
    }, 60000);
  }
}

function lockVaultNow() {
  if (!state.settings.pinHash) return;
  state.isLocked = true;
  els.lockError.hidden = true;
  els.lockPinInput.value = '';
  els.lockScreen.hidden = false;
  els.appShell.setAttribute('inert', '');
  els.lockPinInput.focus();
}

function unlockVault(isBootstrap = false) {
  state.isLocked = false;
  els.lockScreen.hidden = true;
  els.appShell.removeAttribute('inert');
  resetAutoLockTimer();
  if (!isBootstrap) {
    syncCloudTimer();
    syncTelegramTimer();
    syncReminderTimer();
    pullCloudSync({ force: true, silent: true, rerender: true })
      .then(() => handlePullTelegram(true))
      .catch(() => {});
  }
}

function resetAutoLockTimer() {
  if (state.idleTimerId) {
    clearTimeout(state.idleTimerId);
    state.idleTimerId = null;
  }
  const mins = Number(state.settings.autoLockMinutes || 0);
  if (!state.settings.pinHash || mins <= 0 || state.isLocked) return;
  state.idleTimerId = setTimeout(() => {
    lockVaultNow();
  }, mins * 60000);
}

function bindGlobalEvents() {
  window.addEventListener('hashchange', async () => {
    parseHashRoute();
    await renderCurrentView();
    closeMobileDrawer(false);
    if (!state.isLocked && ['beranda', 'kesehatan', 'keuangan'].includes(state.route)) {
      pullCloudSync({ silent: true, rerender: true }).catch(() => {});
    }
  });

  const triggerForegroundSync = () => {
    if (document.hidden || state.isLocked) return;
    const now = Date.now();
    if (now - state.cloudSync.lastFocusCheckAt < 4000) return;
    state.cloudSync.lastFocusCheckAt = now;
    pullCloudSync({ silent: true, rerender: true }).catch(() => {});
    handlePullTelegram(true).catch(() => {});
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) triggerForegroundSync();
  });
  window.addEventListener('focus', triggerForegroundSync);
  window.addEventListener('online', () => {
    if (!state.isLocked) {
      pushCloudSync({ silent: true, rerender: true }).catch(() => {});
      handlePullTelegram(true).catch(() => {});
    }
  });

  ['click', 'keydown', 'pointerdown'].forEach((evt) => {
    window.addEventListener(evt, resetAutoLockTimer, { passive: true });
  });

  els.drawerOpenBtn.addEventListener('click', openMobileDrawer);
  els.mobileMoreBtn.addEventListener('click', openMobileDrawer);
  els.drawerCloseBtn.addEventListener('click', () => closeMobileDrawer(true));
  els.drawerBackdrop.addEventListener('click', () => closeMobileDrawer(true));

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!state.isLocked) openGlobalSearchModal('');
      return;
    }
    if (e.key === 'Escape' && els.sidebar.classList.contains('is-open')) {
      closeMobileDrawer(true);
    }
  });

  els.btnGlobalSearch.addEventListener('click', () => openGlobalSearchModal(''));
  els.globalSearchInput.addEventListener('input', () => {
    renderGlobalSearchResults(els.globalSearchInput.value);
  });

  els.sidebarCollapseBtn.addEventListener('click', () => {
    const collapsed = els.appShell.classList.toggle('is-rail-collapsed');
    els.sidebarCollapseBtn.setAttribute('aria-expanded', String(!collapsed));
  });

  els.btnThemeToggle.addEventListener('click', async () => {
    const next = state.settings.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    await saveSetting('theme', next);
  });

  els.btnMaskToggle.addEventListener('click', async () => {
    state.maskNumbers = !state.maskNumbers;
    updateMaskButton();
    await renderCurrentView();
  });

  els.btnPrivateToggle.addEventListener('click', async () => {
    state.showPrivate = !state.showPrivate;
    updatePrivateButton();
    await renderCurrentView();
    showToast(state.showPrivate ? 'Item Khusus Pribadi ditampilkan.' : 'Item Khusus Pribadi disembunyikan.');
  });

  els.btnLockNow.addEventListener('click', lockVaultNow);
  els.btnAddDocTop.addEventListener('click', () => openDocModal());

  document.getElementById('btn-add-room-side').addEventListener('click', () => openRoomModal(null));

  els.btnInstallPwa.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    els.btnInstallPwa.hidden = true;
  });

  els.lockForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.lockError.hidden = true;
    const pin = els.lockPinInput.value.trim();
    if (!pin) {
      els.lockError.textContent = 'Masukkan PIN terlebih dahulu.';
      els.lockError.hidden = false;
      els.lockPinInput.focus();
      return;
    }
    const ok = await verifyPin(pin, state.settings.pinSalt, state.settings.pinHash);
    if (!ok) {
      els.lockError.textContent = 'PIN salah. Coba periksa kembali.';
      els.lockError.hidden = false;
      els.lockPinInput.select();
      return;
    }
    unlockVault();
    showToast('Pintu RUMAHKU terbuka.');
  });

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetDialog = document.getElementById(btn.dataset.closeDialog);
      if (targetDialog) closeDialog(targetDialog);
    });
  });

  [
    els.familyModal,
    els.bundleModal,
    els.financeModal,
    els.transferModal,
    els.billModal,
    els.tripModal,
    els.goalModal,
    els.noteModal,
    els.memoryModal,
    els.globalSearchModal
  ].forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) closeDialog(dlg);
    });
  });

  els.docModalClose.addEventListener('click', () => closeDialog(els.docModal));
  els.docModalCancel.addEventListener('click', () => closeDialog(els.docModal));
  els.docModal.addEventListener('click', (e) => {
    if (e.target === els.docModal) closeDialog(els.docModal);
  });
  els.docForm.addEventListener('submit', handleDocFormSubmit);

  els.docForm.querySelectorAll('input[name="storageMode"]').forEach((radio) => {
    radio.addEventListener('change', syncStorageModePanels);
  });

  els.docEncryptToggle.addEventListener('change', () => {
    els.docEncryptPassWrap.hidden = !els.docEncryptToggle.checked;
  });

  els.docFile.addEventListener('change', () => {
    state.pendingDocFile = els.docFile.files?.[0] || null;
    els.docFileLabel.textContent = state.pendingDocFile
      ? `${state.pendingDocFile.name} (${formatBytes(state.pendingDocFile.size)})`
      : 'Tarik berkas ke sini atau pilih dari perangkat Anda';
  });

  els.docCameraFile.addEventListener('change', () => {
    const camFile = els.docCameraFile.files?.[0] || null;
    if (camFile) {
      state.pendingDocFile = camFile;
      els.docFileLabel.textContent = `Foto kamera: ${camFile.name} (${formatBytes(camFile.size)})`;
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    els.fileDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      els.fileDropzone.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    els.fileDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      els.fileDropzone.classList.remove('is-dragover');
    });
  });
  els.fileDropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      state.pendingDocFile = file;
      els.docFileLabel.textContent = `${file.name} (${formatBytes(file.size)})`;
    }
  });

  els.docDriveUrl.addEventListener('input', () => {
    const val = els.docDriveUrl.value.trim();
    if (!val) {
      els.driveLinkPreviewHint.textContent = 'Tempel link file atau folder Google Drive yang sudah ada.';
      return;
    }
    const parsed = parseDriveLink(val);
    els.driveLinkPreviewHint.textContent = parsed.valid
      ? `Terdeteksi ${parsed.kind === 'folder' ? 'Folder' : 'Berkas'} Drive ID: ${parsed.fileId}`
      : parsed.reason;
  });

  els.inspectorClose.addEventListener('click', () => {
    clearPreviewUrls();
    closeDialog(els.inspectorModal);
  });
  els.inspectorModal.addEventListener('click', (e) => {
    if (e.target === els.inspectorModal) {
      clearPreviewUrls();
      closeDialog(els.inspectorModal);
    }
  });

  els.roomModalClose.addEventListener('click', () => closeDialog(els.roomModal));
  els.roomModalCancel.addEventListener('click', () => closeDialog(els.roomModal));
  els.roomModal.addEventListener('click', (e) => {
    if (e.target === els.roomModal) closeDialog(els.roomModal);
  });
  els.roomForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.roomFormError.hidden = true;
    const name = els.roomName.value.trim();
    if (!name) {
      els.roomFormError.textContent = 'Nama ruangan tidak boleh kosong.';
      els.roomFormError.hidden = false;
      els.roomName.focus();
      return;
    }

    const editingId = els.roomId.value.trim();
    if (editingId) {
      const existing = state.rooms.find((r) => r.id === editingId);
      if (!existing) return;
      await saveRoom({
        ...existing,
        name,
        subtitle: els.roomSubtitle.value.trim() || 'Ruangan dokumen pribadi',
        icon: els.roomIcon.value || existing.icon || 'custom'
      });
      state.rooms = await getAllRooms();
      closeDialog(els.roomModal);
      await renderCurrentView();
      showToast(`Ruangan "${name}" diperbarui.`);
      return;
    }

    const newRoom = {
      id: `ruang-${createId().slice(0, 8)}`,
      name,
      subtitle: els.roomSubtitle.value.trim() || 'Ruangan kustom pribadi',
      icon: els.roomIcon.value || 'custom',
      order: state.rooms.length + 1
    };
    await saveRoom(newRoom);
    state.rooms = await getAllRooms();
    closeDialog(els.roomModal);
    window.location.hash = `#ruangan:${encodeURIComponent(newRoom.id)}`;
    showToast(`Ruangan "${name}" ditambahkan ke rumah.`);
  });

  els.familyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.familyFormError.hidden = true;
    const name = els.familyName.value.trim();
    if (!name) {
      els.familyFormError.textContent = 'Nama anggota wajib diisi.';
      els.familyFormError.hidden = false;
      els.familyName.focus();
      return;
    }
    const rawWeight = els.familyWeight.value.trim();
    const rawHeight = els.familyHeight.value.trim();
    const weightKg = rawWeight ? Number(rawWeight) : 0;
    const heightCm = rawHeight ? Number(rawHeight) : 0;
    if ((rawWeight && (Number.isNaN(weightKg) || weightKg < 5 || weightKg > 250)) || (rawHeight && (Number.isNaN(heightCm) || heightCm < 50 || heightCm > 230))) {
      els.familyFormError.textContent = 'Masukkan berat badan (5–250 kg) dan tinggi badan (50–230 cm) yang valid.';
      els.familyFormError.hidden = false;
      return;
    }

    const existingId = els.familyId.value.trim();
    const existing = existingId ? state.familyMembers.find((m) => m.id === existingId) : null;
    await saveRecord('familyMembers', {
      id: existing?.id || `member-${createId().slice(0, 8)}`,
      name,
      role: els.familyRole.value.trim() || 'Keluarga',
      bloodType: els.familyBlood.value.trim(),
      birthdate: els.familyBirthdate.value,
      gender: els.familyGender.value || '',
      weightKg: weightKg > 0 ? weightKg : null,
      heightCm: heightCm > 0 ? heightCm : null,
      activityLevel: els.familyActivity.value || 'light',
      calorieGoal: els.familyCalorieGoal.value || 'maintain',
      emergencyNote: els.familyEmergency.value.trim(),
      order: existing?.order || state.familyMembers.length + 1
    });
    state.familyMembers = await getAllFamilyMembers();
    closeDialog(els.familyModal);
    await renderCurrentView();
    showToast(`Profil ${name} disimpan.`);
  });

  els.bundleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.bundleFormError.hidden = true;
    const title = els.bundleTitle.value.trim();
    if (!title) {
      els.bundleFormError.textContent = 'Nama bundel wajib diisi.';
      els.bundleFormError.hidden = false;
      els.bundleTitle.focus();
      return;
    }
    const docIds = [...els.bundleDocPicker.querySelectorAll('input:checked')].map((i) => i.value);
    const existingId = els.bundleId.value.trim();
    const existing = existingId ? state.bundles.find((b) => b.id === existingId) : null;
    const oldDoneMap = new Map((existing?.extraItems || []).map((x) => [x.text, Boolean(x.done)]));
    const extraItems = els.bundleExtraItems.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((text) => ({ text, done: Boolean(oldDoneMap.get(text)) }));

    await saveRecord('bundles', {
      id: existing?.id || `bnd-${createId().slice(0, 8)}`,
      title,
      description: els.bundleDesc.value.trim(),
      docIds,
      extraItems,
      updatedAt: new Date().toISOString()
    });
    state.bundles = await getAllRecords('bundles');
    closeDialog(els.bundleModal);
    await renderCurrentView();
    showToast('Bundel keperluan disimpan.');
  });

  els.financeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.financeFormError.hidden = true;
    const title = els.financeTitle.value.trim();
    const amount = Number(els.financeAmount.value);
    const date = els.financeDate.value;
    if (!title || !date || Number.isNaN(amount) || amount <= 0) {
      els.financeFormError.textContent = 'Lengkapi tanggal, keterangan, dan nominal lebih dari 0.';
      els.financeFormError.hidden = false;
      return;
    }
    const existingId = els.financeId.value.trim();
    await saveRecord('finances', {
      id: existingId || `fin-${createId().slice(0, 8)}`,
      type: els.financeType.value,
      date,
      title,
      amount,
      category: els.financeCategory.value,
      memberId: els.financeMember.value || 'all',
      updatedAt: new Date().toISOString()
    });
    state.finances = await getAllRecords('finances');
    if (date) state.financeMonth = date.slice(0, 7);
    closeDialog(els.financeModal);
    await renderCurrentView();
    showToast('Catatan keuangan disimpan.');
  });

  els.transferForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.transferFormError.hidden = true;
    const fromId = els.transferFrom.value || 'all';
    const toId = els.transferTo.value || 'all';
    const amount = Number(els.transferAmount.value);
    const date = els.transferDate.value;
    if (fromId === toId) {
      els.transferFormError.textContent = 'Pilih kantong asal dan kantong tujuan yang berbeda.';
      els.transferFormError.hidden = false;
      return;
    }
    if (!date || Number.isNaN(amount) || amount <= 0) {
      els.transferFormError.textContent = 'Isi tanggal dan nominal transfer lebih dari 0.';
      els.transferFormError.hidden = false;
      return;
    }
    const fromLabel = fromId === 'all' ? 'Kas Bersama' : `Kantong ${getMemberName(state, fromId)}`;
    const toLabel = toId === 'all' ? 'Kas Bersama' : `Kantong ${getMemberName(state, toId)}`;
    const extraNote = els.transferNote.value.trim();
    const suffix = extraNote ? ` (${extraNote})` : '';
    const now = new Date().toISOString();

    await saveRecord('finances', {
      id: `fin-${createId().slice(0, 8)}`,
      type: 'expense',
      date,
      title: `Transfer ke ${toLabel}${suffix}`,
      amount,
      category: 'Transfer Kantong',
      memberId: fromId,
      updatedAt: now
    });
    await saveRecord('finances', {
      id: `fin-${createId().slice(0, 8)}`,
      type: 'income',
      date,
      title: `Terima dari ${fromLabel}${suffix}`,
      amount,
      category: 'Transfer Kantong',
      memberId: toId,
      updatedAt: now
    });
    state.finances = await getAllRecords('finances');
    if (date) state.financeMonth = date.slice(0, 7);
    closeDialog(els.transferModal);
    await renderCurrentView();
    showToast(`Transfer ${formatCurrencyIdr(amount)} ke ${toLabel} dicatat.`);
  });

  els.mealForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.mealFormError.hidden = true;
    const menu = els.mealMenu.value.trim();
    const date = els.mealDate.value;
    if (!menu || !date) {
      els.mealFormError.textContent = 'Isi tanggal dan menu yang dimakan.';
      els.mealFormError.hidden = false;
      return;
    }
    const rawCal = els.mealCalories.value.trim();
    const calories = rawCal ? Number(rawCal) : estimateIndonesianCalories(menu).calories;
    const gerdTriggers = detectGerdTriggers(menu);
    const existingId = els.mealId.value.trim();
    await saveRecord('meals', {
      id: existingId || `meal-${createId().slice(0, 8)}`,
      memberId: els.mealMember.value || 'all',
      date,
      time: els.mealTime.value || new Date().toTimeString().slice(0, 5),
      slot: els.mealSlot.value || guessMealSlotByHour(),
      menu,
      calories: Number.isNaN(calories) ? 0 : calories,
      gerdTriggers,
      updatedAt: new Date().toISOString()
    });
    state.meals = await getAllRecords('meals');
    state.mealDate = date;
    closeDialog(els.mealModal);
    await renderCurrentView();
    showToast(
      gerdTriggers.length > 0
        ? `Makan disimpan (~${calories} kkal). Perhatian GERD: ${gerdTriggers.join(', ')}.`
        : `Catatan makan disimpan (~${calories} kkal).`
    );
  });

  els.healthForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.healthFormError.hidden = true;
    const title = els.healthTitle.value.trim();
    const date = els.healthDate.value;
    if (!title || !date) {
      els.healthFormError.textContent = 'Isi tanggal dan keluhan atau catatan kesehatan.';
      els.healthFormError.hidden = false;
      return;
    }
    const existingId = els.healthId.value.trim();
    await saveRecord('healthLogs', {
      id: existingId || `hlth-${createId().slice(0, 8)}`,
      memberId: els.healthMember.value || 'all',
      date,
      kind: els.healthKind.value || 'sakit',
      severity: els.healthSeverity.value || 'ringan',
      title,
      status: els.healthStatus.value || 'pemulihan',
      medicine: els.healthMedicine.value.trim(),
      updatedAt: new Date().toISOString()
    });
    state.healthLogs = await getAllRecords('healthLogs');
    state.healthMonth = date.slice(0, 7);
    closeDialog(els.healthModal);
    await renderCurrentView();
    showToast('Catatan kesehatan keluarga disimpan.');
  });

  els.maintenanceForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.mntFormError.hidden = true;
    const title = els.mntTitle.value.trim();
    if (!title) {
      els.mntFormError.textContent = 'Isi nama jadwal perawatan terlebih dahulu.';
      els.mntFormError.hidden = false;
      return;
    }
    const existingId = els.mntId.value.trim();
    const existing = existingId ? state.maintenance.find((m) => m.id === existingId) : null;
    const baseRecord = {
      id: existingId || `mnt-${createId().slice(0, 8)}`,
      title,
      assetType: els.mntAssetType.value || 'motor',
      scheduleType: els.mntScheduleType.value || 'interval_months',
      intervalMonths: Number(els.mntIntervalMonths.value || 0),
      intervalKm: Number(els.mntIntervalKm.value || 0),
      annualMonth: Number(els.mntAnnualMonth.value || 0),
      annualDay: existing?.annualDay || 20,
      lastDoneDate: els.mntLastDate.value || new Date().toISOString().slice(0, 10),
      lastOdometer: Number(els.mntLastKm.value || 0),
      currentOdometer: Number(els.mntLastKm.value || 0),
      lastCost: Number(els.mntLastCost.value || 0),
      notes: els.mntNotes.value.trim(),
      history: existing?.history || [],
      updatedAt: new Date().toISOString()
    };
    const next = computeNextSchedule(baseRecord);
    await saveRecord('maintenance', { ...baseRecord, ...next });
    state.maintenance = await getAllRecords('maintenance');
    closeDialog(els.maintenanceModal);
    await renderCurrentView();
    showToast('Jadwal perawatan disimpan & jadwal berikutnya dihitung otomatis.');
  });

  els.maintenanceDoneForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.mntDoneError.hidden = true;
    const id = els.mntDoneId.value.trim();
    const item = state.maintenance.find((m) => m.id === id);
    const date = els.mntDoneDate.value;
    if (!item || !date) {
      els.mntDoneError.textContent = 'Isi tanggal pengerjaan terlebih dahulu.';
      els.mntDoneError.hidden = false;
      return;
    }
    const odometer = Number(els.mntDoneKm.value || 0);
    const cost = Number(els.mntDoneCost.value || 0);
    const note = els.mntDoneNote.value.trim();
    const history = Array.isArray(item.history) ? [...item.history] : [];
    history.unshift({ date, odometer, cost, note });

    const updatedBase = {
      ...item,
      lastDoneDate: date,
      lastOdometer: odometer || item.lastOdometer || 0,
      currentOdometer: odometer || item.currentOdometer || 0,
      lastCost: cost || item.lastCost || 0,
      notes: note || item.notes || '',
      history: history.slice(0, 20),
      updatedAt: new Date().toISOString()
    };
    const next = computeNextSchedule(updatedBase);
    await saveRecord('maintenance', { ...updatedBase, ...next });
    state.maintenance = await getAllRecords('maintenance');

    if (els.mntDoneLogFinance.checked && cost > 0) {
      await saveRecord('finances', {
        id: `fin-${createId().slice(0, 8)}`,
        type: 'expense',
        date,
        title: `${item.title}${note ? ` (${note.slice(0, 40)})` : ''}`,
        amount: cost,
        category: item.assetType === 'rumah' ? 'Tagihan Rumah' : 'Transportasi',
        memberId: 'all',
        updatedAt: new Date().toISOString()
      });
      state.finances = await getAllRecords('finances');
    }

    closeDialog(els.maintenanceDoneModal);
    await renderCurrentView();
    showToast(
      next.nextDueDate
        ? `Servis dicatat! Jadwal berikutnya: ${formatDateId(next.nextDueDate)}.`
        : 'Servis berhasil dicatat.'
    );
  });

  els.billForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.billFormError.hidden = true;
    const title = els.billTitle.value.trim();
    const amount = Number(els.billAmount.value);
    if (!title || Number.isNaN(amount) || amount <= 0) {
      els.billFormError.textContent = 'Nama tagihan dan nominal (> 0) wajib diisi.';
      els.billFormError.hidden = false;
      return;
    }
    const existingId = els.billId.value.trim();
    const existing = existingId ? state.bills.find((b) => b.id === existingId) : null;
    await saveRecord('bills', {
      id: existing?.id || `bill-${createId().slice(0, 8)}`,
      title,
      amount,
      frequency: els.billFrequency.value,
      dueDay: Number(els.billDueDay.value || 0) || null,
      category: els.billCategory.value,
      autoLogFinance: els.billAutoLog.checked,
      lastPaidMonth: existing?.lastPaidMonth || '',
      lastPaidYear: existing?.lastPaidYear || '',
      updatedAt: new Date().toISOString()
    });
    state.bills = await getAllRecords('bills');
    state.financeTab = 'tagihan';
    closeDialog(els.billModal);
    await renderCurrentView();
    showToast('Tagihan rutin disimpan.');
  });

  els.tripForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.tripFormError.hidden = true;
    const title = els.tripTitle.value.trim();
    if (!title) {
      els.tripFormError.textContent = 'Nama atau tujuan perjalanan wajib diisi.';
      els.tripFormError.hidden = false;
      els.tripTitle.focus();
      return;
    }
    const existingId = els.tripId.value.trim();
    const existing = existingId ? state.trips.find((t) => t.id === existingId) : null;
    const oldDoneMap = new Map((existing?.packingList || []).map((x) => [x.text, Boolean(x.done)]));
    const packingList = els.tripPacking.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((text) => ({ text, done: Boolean(oldDoneMap.get(text)) }));

    await saveRecord('trips', {
      id: existing?.id || `trip-${createId().slice(0, 8)}`,
      title,
      status: els.tripStatus.value,
      startDate: els.tripStart.value,
      endDate: els.tripEnd.value,
      budget: Number(els.tripBudget.value || 0),
      packingList,
      notes: els.tripNotes.value.trim(),
      updatedAt: new Date().toISOString()
    });
    state.trips = await getAllRecords('trips');
    closeDialog(els.tripModal);
    await renderCurrentView();
    showToast('Rencana jalan-jalan disimpan.');
  });

  els.goalForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.goalFormError.hidden = true;
    const title = els.goalTitle.value.trim();
    const target = Number(els.goalTarget.value);
    if (!title || Number.isNaN(target) || target <= 0) {
      els.goalFormError.textContent = 'Nama goal dan nilai target (> 0) wajib diisi.';
      els.goalFormError.hidden = false;
      return;
    }
    const existingId = els.goalId.value.trim();
    await saveRecord('goals', {
      id: existingId || `goal-${createId().slice(0, 8)}`,
      title,
      target,
      current: Number(els.goalCurrent.value || 0),
      unit: els.goalUnit.value,
      deadline: els.goalDeadline.value,
      memberId: els.goalMember.value || 'all',
      notes: els.goalNotes.value.trim(),
      updatedAt: new Date().toISOString()
    });
    state.goals = await getAllRecords('goals');
    closeDialog(els.goalModal);
    await renderCurrentView();
    showToast('Goal rumah disimpan.');
  });

  els.noteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.noteFormError.hidden = true;
    const title = els.noteTitle.value.trim();
    const body = els.noteBody.value.trim();
    if (!title || !body) {
      els.noteFormError.textContent = 'Judul dan isi catatan wajib diisi.';
      els.noteFormError.hidden = false;
      return;
    }
    const existingId = els.noteId.value.trim();
    await saveRecord('notes', {
      id: existingId || `note-${createId().slice(0, 8)}`,
      title,
      category: els.noteCategory.value.trim(),
      memberId: els.noteMember.value || 'all',
      body,
      pinned: els.notePinned.checked,
      isPrivate: els.notePrivate.checked,
      updatedAt: new Date().toISOString()
    });
    state.notes = await getAllRecords('notes');
    state.lifeTab = 'notes';
    closeDialog(els.noteModal);
    await renderCurrentView();
    showToast('Catatan rumah disimpan.');
  });

  els.memoryForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.memoryFormError.hidden = true;
    const title = els.memoryTitle.value.trim();
    const date = els.memoryDate.value;
    const story = els.memoryStory.value.trim();
    if (!title || !date || !story) {
      els.memoryFormError.textContent = 'Judul momen, tanggal, dan cerita kenangan wajib diisi.';
      els.memoryFormError.hidden = false;
      return;
    }
    const existingId = els.memoryId.value.trim();
    const existing = existingId ? state.memories.find((m) => m.id === existingId) : null;
    const memId = existing?.id || `mem-${createId().slice(0, 8)}`;
    let photoId = existing?.photoId || '';
    let driveUrl = els.memoryDriveUrl.value.trim();
    let driveFileId = existing?.driveFileId || '';

    const rawPhoto = els.memoryPhoto.files?.[0];
    if (rawPhoto) {
      const compressed = await compressImageFile(rawPhoto, 1400, 0.8);
      photoId = `photo-${memId}`;
      await saveFileBlob(photoId, {
        blob: compressed,
        fileName: compressed.name,
        mimeType: compressed.type || 'image/jpeg',
        size: compressed.size
      });

      if (els.memoryUploadDrive.checked && state.driveSession.connected && Date.now() < state.driveSession.expiresAt) {
        try {
          const folderId = await ensureVaultFolder(
            state.driveSession.accessToken,
            state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
          );
          const uploaded = await uploadFileToDrive(
            state.driveSession.accessToken,
            folderId,
            compressed,
            `memory-${date}-${compressed.name}`,
            compressed.type || 'image/jpeg'
          );
          driveFileId = uploaded.id;
          driveUrl = uploaded.webViewLink;
        } catch (err) {
          showToast(`Foto tersimpan lokal, gagal upload Drive: ${err.message}`);
        }
      }
    }

    await saveRecord('memories', {
      id: memId,
      title,
      date,
      location: els.memoryLocation.value.trim(),
      memberId: els.memoryMember.value || 'all',
      photoId,
      driveFileId,
      driveUrl,
      story,
      updatedAt: new Date().toISOString()
    });
    state.memories = await getAllRecords('memories');
    state.lifeTab = 'memories';
    closeDialog(els.memoryModal);
    await renderCurrentView();
    showToast('Core Memory keluarga disimpan.');
  });

  els.workoutForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.workoutFormError.hidden = true;
    const title = els.workoutTitle.value.trim();
    const date = els.workoutDate.value;
    const durationMinutes = Number(els.workoutDuration.value || 0);
    if (!title || !date || durationMinutes <= 0) {
      els.workoutFormError.textContent = 'Nama aktivitas, tanggal, dan durasi (menit) wajib diisi.';
      els.workoutFormError.hidden = false;
      return;
    }

    const existingId = els.workoutId.value.trim();
    const existing = existingId ? state.workouts.find((w) => w.id === existingId) : null;
    const wrkId = existing?.id || `wrk-${createId().slice(0, 8)}`;
    const workoutType = els.workoutType.value || 'lainnya';
    const distanceKm = Number(els.workoutDistance.value || 0);
    const caloriesInput = Number(els.workoutCalories.value || 0);
    const calories =
      caloriesInput > 0 ? caloriesInput : estimateWorkoutCalories(workoutType, durationMinutes, distanceKm);

    let photoId = existing?.photoId || '';
    let driveUrl = els.workoutDriveUrl.value.trim();
    let driveFileId = existing?.driveFileId || '';

    const rawPhoto = els.workoutPhoto.files?.[0];
    if (rawPhoto) {
      const compressed = await compressImageFile(rawPhoto, 1400, 0.8);
      photoId = `photo-${wrkId}`;
      await saveFileBlob(photoId, {
        blob: compressed,
        fileName: compressed.name,
        mimeType: compressed.type || 'image/jpeg',
        size: compressed.size
      });

      if (els.workoutUploadDrive.checked && state.driveSession.connected && Date.now() < state.driveSession.expiresAt) {
        try {
          const folderId = await ensureVaultFolder(
            state.driveSession.accessToken,
            state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
          );
          const uploaded = await uploadFileToDrive(
            state.driveSession.accessToken,
            folderId,
            compressed,
            `olahraga-${date}-${compressed.name}`,
            compressed.type || 'image/jpeg'
          );
          driveFileId = uploaded.id;
          driveUrl = uploaded.webViewLink;
        } catch (err) {
          showToast(`Foto tersimpan lokal, gagal upload Drive: ${err.message}`);
        }
      }
    }

    await saveRecord('workouts', {
      id: wrkId,
      date,
      time: els.workoutTime.value || new Date().toTimeString().slice(0, 5),
      memberId: els.workoutMember.value || 'all',
      workoutType,
      title,
      durationMinutes,
      distanceKm,
      calories,
      photoId,
      driveFileId,
      driveUrl,
      notes: els.workoutNotes.value.trim(),
      updatedAt: new Date().toISOString()
    });
    state.workouts = await getAllRecords('workouts');
    state.workoutMonth = date.slice(0, 7);
    closeDialog(els.workoutModal);
    await renderCurrentView();

    if (state.driveSession.connected && Date.now() < state.driveSession.expiresAt && state.settings.tgAutoSheet !== false) {
      try {
        const sheetRes = await syncWorkoutsToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.workouts,
          state.familyMembers
        );
        state.settings.financeSheetId = sheetRes.spreadsheetId;
        await saveSetting('financeSheetId', sheetRes.spreadsheetId);
      } catch {
        // Keep local record intact if Sheets sync fails.
      }
    }

    showToast('Aktivitas olahraga disimpan.');
  });

  els.viewContainer.addEventListener('click', async (e) => {
    const target = e.target.closest(
      '[data-action], #btn-connect-drive, #btn-connect-google-cloud-247, #btn-test-google-cloud-247, #btn-smart-merge-drive, #btn-sync-drive-now, #btn-restore-drive-now, #btn-test-telegram, #btn-run-auto-reminders-now, #btn-pull-telegram-settings, #btn-enable-tg-webhook, #btn-disable-tg-webhook, #btn-check-tg-webhook, #btn-remove-pin, #btn-export-catalog, #btn-export-full'
    );
    if (!target) return;

    const action = target.dataset.action;

    if (action === 'open-add-modal') {
      openDocModal({ roomId: target.dataset.roomId || null });
      return;
    }
    if (action === 'set-home-member') {
      state.homeMemberFilter = target.dataset.memberId || 'all';
      await renderCurrentView();
      return;
    }
    if (action === 'toggle-private-mode') {
      state.showPrivate = !state.showPrivate;
      updatePrivateButton();
      await renderCurrentView();
      showToast(state.showPrivate ? 'Item Khusus Pribadi ditampilkan.' : 'Item Khusus Pribadi disembunyikan.');
      return;
    }
    if (action === 'open-add-room') {
      openRoomModal(null);
      return;
    }
    if (action === 'edit-room') {
      const room = state.rooms.find((r) => r.id === target.dataset.roomId);
      if (room) openRoomModal(room);
      return;
    }
    if (action === 'move-room-up' || action === 'move-room-down') {
      const idx = state.rooms.findIndex((r) => r.id === target.dataset.roomId);
      const swapIdx = action === 'move-room-up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= state.rooms.length) return;
      const reordered = [...state.rooms];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(swapIdx, 0, moved);
      for (let i = 0; i < reordered.length; i += 1) {
        reordered[i].order = i + 1;
        await saveRoom(reordered[i]);
      }
      state.rooms = await getAllRooms();
      await renderCurrentView();
      showToast('Urutan ruangan diperbarui.');
      return;
    }
    if (action === 'delete-room') {
      const roomId = target.dataset.roomId;
      const hasDocs = state.documents.some((d) => d.roomId === roomId);
      if (hasDocs) {
        showToast('Pindahkan atau hapus dulu semua dokumen di ruangan ini sebelum menghapus ruangan.');
        return;
      }
      await deleteRoom(roomId);
      state.rooms = await getAllRooms();
      if (state.route === 'ruangan') {
        window.location.hash = '#beranda';
      } else {
        await renderCurrentView();
      }
      showToast('Ruangan berhasil dihapus.');
      return;
    }
    if (action === 'seed-demo-docs') {
      await seedDemoLayoutDocuments();
      return;
    }
    if (action === 'inspect-doc') {
      await openInspectorModal(target.dataset.docId);
      return;
    }
    if (action === 'copy-number') {
      const doc = state.documents.find((d) => d.id === target.dataset.docId);
      if (doc?.docNumber && navigator.clipboard) {
        await navigator.clipboard.writeText(doc.docNumber);
        showToast(`Nomor ${doc.title} disalin.`);
      }
      return;
    }
    if (action === 'export-doc-ics') {
      const doc = state.documents.find((d) => d.id === target.dataset.docId);
      if (doc?.expiryDate) {
        downloadIcsEvent({
          title: `Perpanjang ${doc.title}`,
          startDate: doc.expiryDate,
          description: `Pengingat masa berlaku dokumen RUMAHKU (${getRoomById(state, doc.roomId).name}).`
        });
        showToast('Pengingat kalender (.ics) diunduh.');
      }
      return;
    }
    if (action === 'reset-filters') {
      state.searchQuery = '';
      state.filterOwner = 'all';
      state.filterStorage = 'all';
      state.filterExpiry = 'all';
      await renderCurrentView();
      return;
    }

    if (action === 'print-siaga') {
      window.print();
      return;
    }
    if (action === 'open-family-modal') {
      openFamilyModal(null);
      return;
    }
    if (action === 'edit-family') {
      const member = state.familyMembers.find((m) => m.id === target.dataset.familyId);
      if (member) openFamilyModal(member);
      return;
    }
    if (action === 'delete-family') {
      await deleteRecord('familyMembers', target.dataset.familyId);
      state.familyMembers = await getAllFamilyMembers();
      await renderCurrentView();
      showToast('Anggota keluarga dihapus.');
      return;
    }

    if (action === 'open-bundle-modal') {
      openBundleModal(null);
      return;
    }
    if (action === 'edit-bundle') {
      const bundle = state.bundles.find((b) => b.id === target.dataset.bundleId);
      if (bundle) openBundleModal(bundle);
      return;
    }
    if (action === 'delete-bundle') {
      const removed = state.bundles.find((b) => b.id === target.dataset.bundleId);
      await deleteRecord('bundles', target.dataset.bundleId);
      state.bundles = await getAllRecords('bundles');
      await renderCurrentView();
      showToast('Bundel dihapus.', removed ? async () => {
        await saveRecord('bundles', removed);
        state.bundles = await getAllRecords('bundles');
        await renderCurrentView();
      } : null);
      return;
    }

    if (action === 'switch-finance-tab') {
      state.financeTab = target.dataset.tab || 'transaksi';
      await renderCurrentView();
      return;
    }
    if (action === 'open-finance-modal') {
      openFinanceModal(null);
      return;
    }
    if (action === 'open-transfer-modal') {
      openTransferModal();
      return;
    }
    if (action === 'select-finance-pocket') {
      const pid = target.dataset.pocketId || 'all_pockets';
      state.financeMember = state.financeMember === pid ? 'all_pockets' : pid;
      await renderCurrentView();
      return;
    }
    if (action === 'edit-finance') {
      const entry = state.finances.find((f) => f.id === target.dataset.financeId);
      if (entry) openFinanceModal(entry);
      return;
    }
    if (action === 'delete-finance') {
      const removed = state.finances.find((f) => f.id === target.dataset.financeId);
      await deleteRecord('finances', target.dataset.financeId);
      state.finances = await getAllRecords('finances');
      await renderCurrentView();
      showToast('Catatan keuangan dihapus.', removed ? async () => {
        await saveRecord('finances', removed);
        state.finances = await getAllRecords('finances');
        await renderCurrentView();
      } : null);
      return;
    }
    if (action === 'export-finance-csv') {
      exportFinancesCsv(state.finances, state.familyMembers, state.financeMonth);
      showToast('File CSV keuangan berhasil diunduh.');
      return;
    }
    if (action === 'sync-finance-sheet') {
      if (!state.driveSession.connected || Date.now() >= state.driveSession.expiresAt) {
        showToast('Hubungkan akun Google di menu Integrasi & PIN dulu untuk sinkron ke Google Sheets.');
        return;
      }
      target.disabled = true;
      try {
        const result = await syncFinancesToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.finances,
          state.familyMembers
        );
        state.settings.financeSheetId = result.spreadsheetId;
        await saveSetting('financeSheetId', result.spreadsheetId);
        await renderCurrentView();
        showToast(
          result.createdNew
            ? `Google Sheet baru dibuat & dirapikan (${result.rowCount} baris).`
            : `Google Sheet diperbarui & dirapikan (${result.rowCount} baris).`
        );
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'send-rekap-telegram') {
      target.disabled = true;
      try {
        const analysis = analyzeFinances(state.finances, state.bills, state.goals, state.financeMonth);
        const pockets = computePocketBalances(state.finances, state.familyMembers, state.financeMonth);
        const msg = buildFinanceSummaryText(analysis, state.goals, pockets);
        await sendTelegramMessage(
          state.settings.telegramBotToken,
          state.settings.telegramChatId,
          msg
        );
        showToast('Rekap keuangan berhasil dikirim ke Telegram.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'pull-telegram-now') {
      target.disabled = true;
      try {
        await handlePullTelegram();
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'copy-ai-prompt') {
      const analysis = analyzeFinances(state.finances, state.bills, state.goals, state.financeMonth);
      const pockets = computePocketBalances(state.finances, state.familyMembers, state.financeMonth);
      const summary = buildFinanceSummaryText(analysis, state.goals, pockets);
      const prompt = `Tolong analisis dan berikan saran pengaturan keuangan rumah tangga berdasarkan data nyata ini:\n\n${summary}`;
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(prompt);
        showToast('Ringkasan prompt keuangan disalin ke papan klip.');
      }
      return;
    }
    if (action === 'run-gemini-advice') {
      target.disabled = true;
      target.textContent = 'Menganalisis...';
      try {
        const analysis = analyzeFinances(state.finances, state.bills, state.goals, state.financeMonth);
        state.aiFinanceAdvice = await requestGeminiFinanceAdvice(
          state.settings.geminiApiKey,
          analysis,
          state.goals
        );
        await renderCurrentView();
        showToast('Analisis & saran Gemini AI selesai.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    // Vehicle & Home Maintenance actions
    if (action === 'set-mnt-filter') {
      state.maintenanceAssetFilter = target.dataset.asset || 'all';
      await renderCurrentView();
      return;
    }
    if (action === 'open-maintenance-modal') {
      openMaintenanceModal(null);
      return;
    }
    if (action === 'edit-maintenance') {
      const mnt = state.maintenance.find((m) => m.id === target.dataset.mntId);
      if (mnt) openMaintenanceModal(mnt);
      return;
    }
    if (action === 'open-mnt-done-modal') {
      const mnt = state.maintenance.find((m) => m.id === target.dataset.mntId);
      if (mnt) openMaintenanceDoneModal(mnt);
      return;
    }
    if (action === 'delete-maintenance') {
      const removed = state.maintenance.find((m) => m.id === target.dataset.mntId);
      await deleteRecord('maintenance', target.dataset.mntId);
      state.maintenance = await getAllRecords('maintenance');
      await renderCurrentView();
      showToast('Jadwal perawatan dihapus.', removed ? async () => {
        await saveRecord('maintenance', removed);
        state.maintenance = await getAllRecords('maintenance');
        await renderCurrentView();
      } : null);
      return;
    }
    if (action === 'export-mnt-ics') {
      const mnt = state.maintenance.find((m) => m.id === target.dataset.mntId);
      if (mnt?.nextDueDate) {
        downloadIcsEvent({
          title: `Perawatan: ${mnt.title}`,
          startDate: mnt.nextDueDate,
          endDate: mnt.nextDueDate,
          description: `${mnt.notes || ''}\nRekomendasi: ${buildSmartRecommendation(mnt).join('; ')}`,
          reminderDays: 7
        });
        showToast('Pengingat kalender (.ics) diunduh.');
      }
      return;
    }
    if (action === 'seed-default-maintenance') {
      const templates = getDefaultMaintenanceTemplates();
      let added = 0;
      for (const tpl of templates) {
        if (!state.maintenance.some((m) => m.id === tpl.id)) {
          await saveRecord('maintenance', tpl);
          added += 1;
        }
      }
      state.maintenance = await getAllRecords('maintenance');
      await renderCurrentView();
      showToast(added > 0 ? `${added} jadwal standar (Motor, Mobil 5k km, Pajak Mobil, AC) dimuat.` : 'Semua jadwal standar sudah ada.');
      return;
    }
    if (action === 'send-maintenance-telegram') {
      const token = state.settings.telegramBotToken;
      const chatId = state.settings.telegramChatId;
      if (!token || !chatId) {
        showToast('Hubungkan Bot Telegram terlebih dahulu di Integrasi & PIN.');
        return;
      }
      target.disabled = true;
      try {
        await sendTelegramMessage(token, chatId, buildMaintenanceSummaryText(state.maintenance));
        showToast('Checklist perawatan kendaraan & rumah terkirim ke Telegram.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'sync-maintenance-sheet') {
      if (!state.driveSession.connected || Date.now() >= state.driveSession.expiresAt) {
        showToast('Hubungkan akun Google terlebih dahulu di Integrasi & PIN.');
        return;
      }
      target.disabled = true;
      try {
        const res = await syncMaintenanceToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.maintenance
        );
        state.settings.financeSheetId = res.spreadsheetId;
        await saveSetting('financeSheetId', res.spreadsheetId);
        await renderCurrentView();
        showToast('Tab Perawatan & Kendaraan berhasil dirapikan di Google Sheet.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    // Workout / Exercise actions
    if (action === 'open-workout-modal') {
      openWorkoutModal(null);
      return;
    }
    if (action === 'edit-workout') {
      const wrk = state.workouts.find((w) => w.id === target.dataset.workoutId);
      if (wrk) openWorkoutModal(wrk);
      return;
    }
    if (action === 'delete-workout') {
      const removed = state.workouts.find((w) => w.id === target.dataset.workoutId);
      await deleteRecord('workouts', target.dataset.workoutId);
      state.workouts = await getAllRecords('workouts');
      await renderCurrentView();
      showToast('Aktivitas olahraga dihapus.', removed ? async () => {
        await saveRecord('workouts', removed);
        state.workouts = await getAllRecords('workouts');
        await renderCurrentView();
      } : null);
      return;
    }
    if (action === 'send-workout-telegram') {
      const token = state.settings.telegramBotToken;
      const chatId = state.settings.telegramChatId;
      if (!token || !chatId) {
        showToast('Hubungkan Bot Telegram terlebih dahulu di Integrasi & PIN.');
        return;
      }
      target.disabled = true;
      try {
        const analysis = analyzeWorkouts(state.workouts, state.familyMembers, state.workoutMonth);
        await sendTelegramMessage(token, chatId, buildWorkoutSummaryText(analysis));
        showToast('Rekap olahraga bulanan terkirim ke Telegram.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'sync-workout-sheet') {
      if (!state.driveSession.connected || Date.now() >= state.driveSession.expiresAt) {
        showToast('Hubungkan akun Google terlebih dahulu di Integrasi & PIN.');
        return;
      }
      target.disabled = true;
      try {
        const res = await syncWorkoutsToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.workouts,
          state.familyMembers
        );
        state.settings.financeSheetId = res.spreadsheetId;
        await saveSetting('financeSheetId', res.spreadsheetId);
        await renderCurrentView();
        showToast('Tab Olahraga berhasil dirapikan di Google Sheet.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    // Meals & Health actions
    if (action === 'set-health-tab') {
      state.healthTab = target.dataset.tab || 'makan';
      await renderCurrentView();
      return;
    }
    if (action === 'open-meal-modal') {
      openMealModal(null);
      return;
    }
    if (action === 'edit-meal') {
      const meal = state.meals.find((m) => m.id === target.dataset.mealId);
      if (meal) openMealModal(meal);
      return;
    }
    if (action === 'delete-meal') {
      const removed = state.meals.find((m) => m.id === target.dataset.mealId);
      await deleteRecord('meals', target.dataset.mealId);
      state.meals = await getAllRecords('meals');
      await renderCurrentView();
      showToast('Catatan makan dihapus.', removed ? async () => {
        await saveRecord('meals', removed);
        state.meals = await getAllRecords('meals');
        await renderCurrentView();
      } : null);
      return;
    }
    if (action === 'open-health-modal') {
      openHealthModal(null);
      return;
    }
    if (action === 'edit-health') {
      const h = state.healthLogs.find((x) => x.id === target.dataset.healthId);
      if (h) openHealthModal(h);
      return;
    }
    if (action === 'toggle-health-recovered') {
      const h = state.healthLogs.find((x) => x.id === target.dataset.healthId);
      if (!h) return;
      h.status = h.status === 'sembuh' ? 'pemulihan' : 'sembuh';
      h.updatedAt = new Date().toISOString();
      await saveRecord('healthLogs', h);
      state.healthLogs = await getAllRecords('healthLogs');
      await renderCurrentView();
      showToast(h.status === 'sembuh' ? 'Ditandai sudah sembuh.' : 'Ditandai masih pemulihan.');
      return;
    }
    if (action === 'delete-health') {
      const removed = state.healthLogs.find((x) => x.id === target.dataset.healthId);
      await deleteRecord('healthLogs', target.dataset.healthId);
      state.healthLogs = await getAllRecords('healthLogs');
      await renderCurrentView();
      showToast('Catatan kesehatan dihapus.', removed ? async () => {
        await saveRecord('healthLogs', removed);
        state.healthLogs = await getAllRecords('healthLogs');
        await renderCurrentView();
      } : null);
      return;
    }
    if (action === 'sync-cloud-now') {
      target.disabled = true;
      try {
        await handlePullTelegram(true);
        const synced = await pushCloudSync({ silent: false, rerender: true });
        if (synced) {
          showToast('Dashboard sudah tersinkron dengan data terbaru keluarga.');
        } else if (state.cloudSync.available === false) {
          showToast('Mode lokal aktif (sinkron otomatis cloud berjalan saat diakses via Netlify).');
        }
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'send-daily-summary-telegram') {
      const todayIso = getLocalDateIso();
      const summaryText = buildDailyFullSummaryText({
        dateIso: todayIso,
        meals: state.meals,
        workouts: state.workouts,
        finances: state.finances,
        healthLogs: state.healthLogs,
        familyMembers: state.familyMembers
      });
      const token = state.settings.telegramBotToken;
      const targets = getReminderTargetChats();
      if (!token || targets.length === 0) {
        try {
          await navigator.clipboard.writeText(summaryText);
          showToast('Telegram belum diatur. Rekap harian disalin ke clipboard.');
        } catch {
          showToast('Hubungkan Bot Telegram di Integrasi & PIN untuk mengirim rekap harian.');
        }
        return;
      }
      target.disabled = true;
      try {
        for (const cid of targets) {
          await sendTelegramMessage(token, cid, summaryText);
        }
        showToast('Rekap harian lengkap berhasil dikirim ke Telegram.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'send-meal-reminder-telegram') {
      const token = state.settings.telegramBotToken;
      const chatId = state.settings.telegramChatId;
      if (!token || !chatId) {
        showToast('Hubungkan Bot Telegram terlebih dahulu di Integrasi & PIN.');
        return;
      }
      target.disabled = true;
      try {
        const mealAnalysis = analyzeDailyMeals(state.meals, state.familyMembers, state.mealDate, state.workouts || []);
        const variety = suggestMealVariety(state.meals);
        await sendTelegramMessage(token, chatId, buildMealsSummaryText(mealAnalysis, variety));
        showToast('Rekap makan & pengingat GERD terkirim ke Telegram.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'send-health-rekap-telegram') {
      const token = state.settings.telegramBotToken;
      const chatId = state.settings.telegramChatId;
      if (!token || !chatId) {
        showToast('Hubungkan Bot Telegram terlebih dahulu di Integrasi & PIN.');
        return;
      }
      target.disabled = true;
      try {
        const healthAnalysis = analyzeMonthlyHealth(state.healthLogs, state.familyMembers, state.healthMonth);
        await sendTelegramMessage(token, chatId, buildHealthSummaryText(healthAnalysis));
        showToast('Rekap kesehatan bulanan terkirim ke Telegram.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }
    if (action === 'sync-health-sheet') {
      if (!state.driveSession.connected || Date.now() >= state.driveSession.expiresAt) {
        showToast('Hubungkan akun Google terlebih dahulu di Integrasi & PIN.');
        return;
      }
      target.disabled = true;
      try {
        const res = await syncHealthAndMealsToGoogleSheet(
          state.driveSession.accessToken,
          state.settings.financeSheetId,
          state.meals,
          state.healthLogs,
          state.familyMembers
        );
        state.settings.financeSheetId = res.spreadsheetId;
        await saveSetting('financeSheetId', res.spreadsheetId);
        await renderCurrentView();
        showToast('Tab Makan & Kalori serta Kesehatan berhasil dirapikan di Google Sheet.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    // Recurring Bills actions
    if (action === 'open-bill-modal') {
      openBillModal(null);
      return;
    }
    if (action === 'edit-bill') {
      const bill = state.bills.find((b) => b.id === target.dataset.billId);
      if (bill) openBillModal(bill);
      return;
    }
    if (action === 'toggle-bill-paid') {
      const bill = state.bills.find((b) => b.id === target.dataset.billId);
      if (!bill) return;
      const targetMonth = state.financeMonth || new Date().toISOString().slice(0, 7);
      const targetYear = targetMonth.slice(0, 4);
      const currentlyPaid =
        bill.frequency === 'yearly'
          ? bill.lastPaidYear === targetYear
          : bill.lastPaidMonth === targetMonth;

      if (currentlyPaid) {
        if (bill.frequency === 'yearly') bill.lastPaidYear = '';
        else bill.lastPaidMonth = '';
      } else {
        if (bill.frequency === 'yearly') bill.lastPaidYear = targetYear;
        else bill.lastPaidMonth = targetMonth;

        if (bill.autoLogFinance !== false) {
          await saveRecord('finances', {
            id: `fin-${createId().slice(0, 8)}`,
            type: 'expense',
            date: new Date().toISOString().slice(0, 10),
            title: `Bayar ${bill.title}`,
            amount: Number(bill.amount || 0),
            category: bill.category || 'Tagihan Rumah',
            memberId: 'all',
            updatedAt: new Date().toISOString()
          });
        }
      }
      bill.updatedAt = new Date().toISOString();
      await saveRecord('bills', bill);
      await refreshAllCollections();
      await renderCurrentView();
      showToast(
        currentlyPaid
          ? `Status lunas ${bill.title} dibatalkan.`
          : bill.autoLogFinance !== false
          ? `${bill.title} ditandai lunas & dicatat ke Keuangan.`
          : `${bill.title} ditandai lunas.`
      );
      return;
    }
    if (action === 'delete-bill') {
      const removed = state.bills.find((b) => b.id === target.dataset.billId);
      await deleteRecord('bills', target.dataset.billId);
      state.bills = await getAllRecords('bills');
      await renderCurrentView();
      showToast('Tagihan dihapus.', removed ? async () => {
        await saveRecord('bills', removed);
        state.bills = await getAllRecords('bills');
        await renderCurrentView();
      } : null);
      return;
    }

    if (action === 'open-trip-modal') {
      openTripModal(null);
      return;
    }
    if (action === 'edit-trip') {
      const trip = state.trips.find((t) => t.id === target.dataset.tripId);
      if (trip) openTripModal(trip);
      return;
    }
    if (action === 'delete-trip') {
      const removed = state.trips.find((t) => t.id === target.dataset.tripId);
      await deleteRecord('trips', target.dataset.tripId);
      state.trips = await getAllRecords('trips');
      await renderCurrentView();
      showToast('Rencana jalan-jalan dihapus.', removed ? async () => {
        await saveRecord('trips', removed);
        state.trips = await getAllRecords('trips');
        await renderCurrentView();
      } : null);
      return;
    }
    if (action === 'export-trip-ics') {
      const trip = state.trips.find((t) => t.id === target.dataset.tripId);
      if (trip?.startDate) {
        downloadIcsEvent({
          title: `Jalan-Jalan: ${trip.title}`,
          startDate: trip.startDate,
          endDate: trip.endDate || trip.startDate,
          description: trip.notes || 'Jadwal liburan keluarga dari RUMAHKU.',
          reminderDays: 7
        });
        showToast('Jadwal perjalanan (.ics) diunduh.');
      }
      return;
    }

    if (action === 'open-goal-modal') {
      openGoalModal(null);
      return;
    }
    if (action === 'bump-goal-progress') {
      const goal = state.goals.find((g) => g.id === target.dataset.goalId);
      const step = Number(target.dataset.step || 0);
      if (!goal || step <= 0) return;
      goal.current = Number(goal.current || 0) + step;
      goal.updatedAt = new Date().toISOString();
      await saveRecord('goals', goal);
      state.goals = await getAllRecords('goals');
      await renderCurrentView();
      showToast(`Progres "${goal.title}" diperbarui.`);
      return;
    }
    if (action === 'edit-goal') {
      const goal = state.goals.find((g) => g.id === target.dataset.goalId);
      if (goal) openGoalModal(goal);
      return;
    }
    if (action === 'delete-goal') {
      const removed = state.goals.find((g) => g.id === target.dataset.goalId);
      await deleteRecord('goals', target.dataset.goalId);
      state.goals = await getAllRecords('goals');
      await renderCurrentView();
      showToast('Goal dihapus.', removed ? async () => {
        await saveRecord('goals', removed);
        state.goals = await getAllRecords('goals');
        await renderCurrentView();
      } : null);
      return;
    }

    if (action === 'switch-life-tab') {
      state.lifeTab = target.dataset.tab === 'notes' ? 'notes' : 'memories';
      await renderCurrentView();
      return;
    }
    if (action === 'open-note-modal') {
      openNoteModal(null);
      return;
    }
    if (action === 'copy-note') {
      const note = state.notes.find((n) => n.id === target.dataset.noteId);
      if (note?.body && navigator.clipboard) {
        await navigator.clipboard.writeText(note.body);
        showToast(`Isi catatan "${note.title}" disalin.`);
      }
      return;
    }
    if (action === 'edit-note') {
      const note = state.notes.find((n) => n.id === target.dataset.noteId);
      if (note) openNoteModal(note);
      return;
    }
    if (action === 'delete-note') {
      const removed = state.notes.find((n) => n.id === target.dataset.noteId);
      await deleteRecord('notes', target.dataset.noteId);
      state.notes = await getAllRecords('notes');
      await renderCurrentView();
      showToast('Catatan dihapus.', removed ? async () => {
        await saveRecord('notes', removed);
        state.notes = await getAllRecords('notes');
        await renderCurrentView();
      } : null);
      return;
    }
    if (action === 'open-memory-modal') {
      openMemoryModal(null);
      return;
    }
    if (action === 'edit-memory') {
      const mem = state.memories.find((m) => m.id === target.dataset.memoryId);
      if (mem) openMemoryModal(mem);
      return;
    }
    if (action === 'delete-memory') {
      const mem = state.memories.find((m) => m.id === target.dataset.memoryId);
      const removedPhoto = mem?.photoId ? await getFileBlob(mem.photoId) : null;
      if (mem?.photoId) {
        await deleteRecord('files', mem.photoId);
      }
      await deleteRecord('memories', target.dataset.memoryId);
      state.memories = await getAllRecords('memories');
      await renderCurrentView();
      showToast('Core Memory dihapus.', mem ? async () => {
        if (removedPhoto?.blob) {
          await saveFileBlob(mem.photoId, removedPhoto);
        }
        await saveRecord('memories', mem);
        state.memories = await getAllRecords('memories');
        await renderCurrentView();
      } : null);
      return;
    }

    if (target.id === 'btn-connect-drive') {
      const clientInput = document.getElementById('setting-drive-client-id');
      const folderInput = document.getElementById('setting-drive-folder');
      const sheetInput = document.getElementById('setting-finance-sheet');
      const autoSyncEl = document.getElementById('setting-auto-sync-drive');
      const clientId = clientInput?.value.trim() || state.settings.driveClientId;
      const folderName = folderInput?.value.trim() || 'RUMAHKU - Dokumen Pribadi';
      const financeSheetId = parseGoogleSheetId(sheetInput?.value) || state.settings.financeSheetId;
      const autoSyncDrive = Boolean(autoSyncEl?.checked);

      target.disabled = true;
      try {
        await saveSetting('driveClientId', clientId);
        await saveSetting('driveFolderName', folderName);
        await saveSetting('financeSheetId', financeSheetId);
        await saveSetting('autoSyncDrive', autoSyncDrive);
        state.settings.driveClientId = clientId;
        state.settings.driveFolderName = folderName;
        state.settings.financeSheetId = financeSheetId;
        state.settings.autoSyncDrive = autoSyncDrive;

        const session = await connectGoogleDrive(clientId);
        state.driveSession = { connected: true, ...session };
        persistDriveSession(session);
        if (session.user?.emailAddress) {
          state.settings.driveLastEmail = session.user.emailAddress;
          await saveSetting('driveLastEmail', session.user.emailAddress);
        }
        const folderId = await ensureVaultFolder(session.accessToken, folderName);
        state.settings.driveFolderId = folderId;
        await saveSetting('driveFolderId', folderId);
        scheduleCloudSync(300);

        if (autoSyncDrive) {
          await performSmartMergeWithDrive();
        }

        updateDriveStatusBadge();
        await renderCurrentView();
        showToast(
          autoSyncDrive
            ? `Terhubung & data rumah berhasil digabungkan (${session.user?.emailAddress || 'OK'}).`
            : `Terhubung ke Google (${session.user?.emailAddress || 'OK'}).`
        );
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    if (target.id === 'btn-smart-merge-drive') {
      target.disabled = true;
      try {
        await performSmartMergeWithDrive();
        await renderCurrentView();
        showToast('Data lokal dan Google Drive berhasil digabungkan (merge terbaru).');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    if (target.id === 'btn-sync-drive-now') {
      target.disabled = true;
      try {
        const folderId = await ensureVaultFolder(
          state.driveSession.accessToken,
          state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
        );
        await uploadPendingLocalMediaToDrive(folderId);
        const catalog = await exportVaultCatalog(false);
        await syncCatalogToDrive(state.driveSession.accessToken, folderId, catalog);
        state.settings.lastDriveSyncAt = new Date().toISOString();
        await saveSetting('lastDriveSyncAt', state.settings.lastDriveSyncAt);
        await refreshAllCollections();
        await renderCurrentView();
        showToast('Seluruh katalog & berkas lokal RUMAHKU berhasil diunggah ke Google Drive.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    if (target.id === 'btn-restore-drive-now') {
      target.disabled = true;
      try {
        const folderId = await ensureVaultFolder(
          state.driveSession.accessToken,
          state.settings.driveFolderName || 'RUMAHKU - Dokumen Pribadi'
        );
        const payload = await restoreCatalogFromDrive(state.driveSession.accessToken, folderId);
        const result = await importVaultCatalog(payload);
        await refreshAllCollections();
        await renderCurrentView();
        showToast(`Berhasil memulihkan ${result.docsCount} dokumen dan data rumah dari Google Drive.`);
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    if (target.id === 'btn-test-telegram') {
      const token = document.getElementById('setting-tg-token')?.value.trim() || state.settings.telegramBotToken;
      const chatId = document.getElementById('setting-tg-chat-id')?.value.trim() || state.settings.telegramChatId;
      target.disabled = true;
      try {
        await saveSetting('telegramBotToken', token);
        await saveSetting('telegramChatId', chatId);
        state.settings.telegramBotToken = token;
        state.settings.telegramChatId = chatId;
        await sendTelegramMessage(token, chatId, 'Halo dari RUMAHKU! Koneksi Bot Telegram keluarga berhasil.');
        showToast('Pesan uji berhasil terkirim ke Telegram.');
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    if (target.id === 'btn-run-auto-reminders-now') {
      target.disabled = true;
      try {
        await checkAndSendAutoReminders(true);
      } finally {
        target.disabled = false;
      }
      return;
    }

    if (target.id === 'btn-pull-telegram-settings') {
      const token = document.getElementById('setting-tg-token')?.value.trim() || state.settings.telegramBotToken;
      const chatId = document.getElementById('setting-tg-chat-id')?.value.trim() || state.settings.telegramChatId;
      state.settings.telegramBotToken = token;
      state.settings.telegramChatId = chatId;
      await saveSetting('telegramBotToken', token);
      await saveSetting('telegramChatId', chatId);
      target.disabled = true;
      try {
        await handlePullTelegram();
      } catch (err) {
        showToast(err.message);
      } finally {
        target.disabled = false;
      }
      return;
    }

    if (target.id === 'btn-enable-tg-webhook') {
      const token = document.getElementById('setting-tg-token')?.value.trim() || state.settings.telegramBotToken;
      const chatId = document.getElementById('setting-tg-chat-id')?.value.trim() || state.settings.telegramChatId;
      const husbandId = document.getElementById('setting-tg-husband-id')?.value.trim() || state.settings.tgHusbandUserId;
      const wifeId = document.getElementById('setting-tg-wife-id')?.value.trim() || state.settings.tgWifeUserId;
      const feedbackEl = document.getElementById('tg-webhook-feedback');
      if (!token) {
        const msg = 'Isi Telegram Bot Token terlebih dahulu sebelum mengaktifkan Webhook 24/7.';
        if (feedbackEl) feedbackEl.textContent = msg;
        showToast(msg);
        return;
      }
      const prevLabel = target.textContent;
      target.disabled = true;
      target.textContent = 'Mengaktifkan...';
      if (feedbackEl) feedbackEl.textContent = 'Mendaftarkan Webhook 24/7 ke server Telegram...';
      try {
        state.settings.telegramBotToken = token;
        state.settings.telegramChatId = chatId;
        state.settings.tgHusbandUserId = husbandId;
        state.settings.tgWifeUserId = wifeId;
        await saveSetting('telegramBotToken', token);
        await saveSetting('telegramChatId', chatId);
        await saveSetting('tgHusbandUserId', husbandId);
        await saveSetting('tgWifeUserId', wifeId);

        const res = await fetch('/api/telegram-webhook-setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'enable',
            botToken: token,
            telegramChatId: chatId,
            tgHusbandUserId: husbandId,
            tgWifeUserId: wifeId,
            snapshot: buildWebhookSnapshotPayload()
          })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `Gagal mengaktifkan Webhook 24/7 (HTTP ${res.status}).`);
        }
        state.settings.tgWebhookEnabled = true;
        await saveSetting('tgWebhookEnabled', true);
        syncTelegramTimer();
        await renderCurrentView();
        const okMsg = `Webhook 24/7 aktif di ${data.webhookUrl}`;
        const nextFeedback = document.getElementById('tg-webhook-feedback');
        if (nextFeedback) nextFeedback.textContent = okMsg;
        showToast(okMsg);
      } catch (err) {
        const errMsg = err.message || 'Gagal mengaktifkan Webhook 24/7.';
        if (feedbackEl) feedbackEl.textContent = errMsg;
        showToast(errMsg);
      } finally {
        target.disabled = false;
        target.textContent = prevLabel;
      }
      return;
    }

    if (target.id === 'btn-disable-tg-webhook') {
      const token = document.getElementById('setting-tg-token')?.value.trim() || state.settings.telegramBotToken;
      const feedbackEl = document.getElementById('tg-webhook-feedback');
      const prevLabel = target.textContent;
      target.disabled = true;
      target.textContent = 'Menonaktifkan...';
      try {
        const res = await fetch('/api/telegram-webhook-setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'disable', botToken: token })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `Gagal menonaktifkan Webhook 24/7 (HTTP ${res.status}).`);
        }
        state.settings.tgWebhookEnabled = false;
        await saveSetting('tgWebhookEnabled', false);
        syncTelegramTimer();
        await renderCurrentView();
        const okMsg = data.message || 'Webhook 24/7 dinonaktifkan.';
        const nextFeedback = document.getElementById('tg-webhook-feedback');
        if (nextFeedback) nextFeedback.textContent = okMsg;
        showToast(okMsg);
      } catch (err) {
        const errMsg = err.message || 'Gagal menonaktifkan Webhook 24/7.';
        if (feedbackEl) feedbackEl.textContent = errMsg;
        showToast(errMsg);
      } finally {
        target.disabled = false;
        target.textContent = prevLabel;
      }
      return;
    }

    if (target.id === 'btn-connect-google-cloud-247') {
      window.location.href = '/api/google-oauth?action=start';
      return;
    }

    if (target.id === 'btn-test-google-cloud-247') {
      const feedbackEl = document.getElementById('google-cloud-247-feedback');
      const prevLabel = target.textContent;
      target.disabled = true;
      target.textContent = 'Menguji koneksi...';
      try {
        const res = await fetch('/api/google-oauth?action=test', { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.message || data?.error || `Google Cloud belum terhubung (HTTP ${res.status}).`);
        }
        await pushCloudSync({ silent: true, rerender: true });
        const okMsg = `✅ ${data.message} Spreadsheet ID: ${data.spreadsheetId}`;
        if (feedbackEl) feedbackEl.textContent = okMsg;
        showToast('Google Sheets & Drive 24/7 aktif & tersinkron!');
      } catch (err) {
        const errMsg = err.message || 'Gagal menguji koneksi Google Cloud 24/7.';
        if (feedbackEl) feedbackEl.textContent = errMsg;
        showToast(errMsg);
      } finally {
        target.disabled = false;
        target.textContent = prevLabel;
      }
      return;
    }

    if (target.id === 'btn-check-tg-webhook') {
      const feedbackEl = document.getElementById('tg-webhook-feedback');
      const prevLabel = target.textContent;
      target.disabled = true;
      target.textContent = 'Mengecek...';
      try {
        const res = await fetch('/api/telegram-webhook-setup', { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `Endpoint webhook belum tersedia (HTTP ${res.status}).`);
        }
        state.settings.tgWebhookEnabled = Boolean(data.enabled);
        await saveSetting('tgWebhookEnabled', state.settings.tgWebhookEnabled);
        syncTelegramTimer();
        await renderCurrentView();
        const errHint = data.telegramInfo?.lastErrorMessage
          ? ` | Error terakhir: ${data.telegramInfo.lastErrorMessage}`
          : '';
        const statusMsg = data.enabled
          ? `Webhook 24/7 AKTIF (${data.pendingInboxCount || 0} antrean menunggu sinkron)${errHint}`
          : 'Webhook 24/7 belum aktif (saat ini mode polling).';
        const nextFeedback = document.getElementById('tg-webhook-feedback');
        if (nextFeedback) nextFeedback.textContent = statusMsg;
        showToast(statusMsg);
      } catch (err) {
        const errMsg = err.message || 'Gagal mengecek status webhook.';
        if (feedbackEl) feedbackEl.textContent = errMsg;
        showToast(errMsg);
      } finally {
        target.disabled = false;
        target.textContent = prevLabel;
      }
      return;
    }

    if (target.id === 'btn-remove-pin') {
      const currentInput = document.getElementById('pin-current')?.value.trim() || '';
      const valid = await verifyPin(currentInput, state.settings.pinSalt, state.settings.pinHash);
      if (!valid) {
        showToast('Masukkan PIN saat ini dengan benar untuk menonaktifkan kunci.');
        return;
      }
      state.settings.pinHash = '';
      state.settings.pinSalt = '';
      await saveSetting('pinHash', '');
      await saveSetting('pinSalt', '');
      els.btnLockNow.hidden = true;
      await renderCurrentView();
      showToast('Kunci PIN rumah dinonaktifkan.');
      return;
    }

    if (target.id === 'btn-export-catalog' || target.id === 'btn-export-full') {
      const includeFiles = target.id === 'btn-export-full';
      const payload = await exportVaultCatalog(includeFiles);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rumahku-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(includeFiles ? 'Cadangan lengkap berhasil diunduh.' : 'Cadangan katalog berhasil diunduh.');
    }
  });

  els.viewContainer.addEventListener('submit', async (e) => {
    if (e.target.id === 'hall-search-form') {
      e.preventDefault();
      const q = document.getElementById('hall-search-input')?.value || '';
      openGlobalSearchModal(q);
      return;
    }

    if (e.target.id === 'drive-settings-form') {
      e.preventDefault();
      const clientId = document.getElementById('setting-drive-client-id').value.trim();
      const folderName =
        document.getElementById('setting-drive-folder').value.trim() ||
        'RUMAHKU - Dokumen Pribadi';
      const financeSheetId = parseGoogleSheetId(document.getElementById('setting-finance-sheet').value);
      const autoSyncDrive = Boolean(document.getElementById('setting-auto-sync-drive').checked);
      state.settings.driveClientId = clientId;
      state.settings.driveFolderName = folderName;
      state.settings.financeSheetId = financeSheetId;
      state.settings.autoSyncDrive = autoSyncDrive;
      await saveSetting('driveClientId', clientId);
      await saveSetting('driveFolderName', folderName);
      await saveSetting('financeSheetId', financeSheetId);
      await saveSetting('autoSyncDrive', autoSyncDrive);
      scheduleCloudSync(300);
      showToast('Konfigurasi Google Drive & Sheets disimpan & disinkronkan.');
      return;
    }

    if (e.target.id === 'telegram-ai-form') {
      e.preventDefault();
      const token = document.getElementById('setting-tg-token').value.trim();
      const chatId = document.getElementById('setting-tg-chat-id').value.trim();
      const tgHusbandUserId = document.getElementById('setting-tg-husband-id').value.trim();
      const tgWifeUserId = document.getElementById('setting-tg-wife-id').value.trim();
      const geminiKey = document.getElementById('setting-gemini-key').value.trim();
      const tgAutoPoll = Boolean(document.getElementById('setting-tg-auto-poll').checked);
      const tgAutoDrive = Boolean(document.getElementById('setting-tg-auto-drive').checked);
      const tgAutoSheet = Boolean(document.getElementById('setting-tg-auto-sheet').checked);
      const remMealEnabled = Boolean(document.getElementById('setting-rem-meal-enabled')?.checked);
      const remBreakfastTime = document.getElementById('setting-rem-breakfast')?.value || '08:30';
      const remLunchTime = document.getElementById('setting-rem-lunch')?.value || '13:00';
      const remDinnerTime = document.getElementById('setting-rem-dinner')?.value || '19:30';
      const remFinanceEnabled = Boolean(document.getElementById('setting-rem-finance-enabled')?.checked);
      const remFinanceTime = document.getElementById('setting-rem-finance-time')?.value || '20:30';
      const remWorkoutEnabled = Boolean(document.getElementById('setting-rem-workout-enabled')?.checked);
      const remWorkoutTime = document.getElementById('setting-rem-workout-time')?.value || '17:00';
      const remDailySummaryEnabled = Boolean(document.getElementById('setting-rem-daily-summary-enabled')?.checked);
      const remDailySummaryTime = document.getElementById('setting-rem-daily-summary-time')?.value || '21:00';
      const remDigestEnabled = Boolean(document.getElementById('setting-rem-digest-enabled')?.checked);
      const remDigestTime = document.getElementById('setting-rem-digest-time')?.value || '08:00';

      state.settings.telegramBotToken = token;
      state.settings.telegramChatId = chatId;
      state.settings.tgHusbandUserId = tgHusbandUserId;
      state.settings.tgWifeUserId = tgWifeUserId;
      state.settings.geminiApiKey = geminiKey;
      state.settings.tgAutoPoll = tgAutoPoll;
      state.settings.tgAutoDrive = tgAutoDrive;
      state.settings.tgAutoSheet = tgAutoSheet;
      state.settings.remMealEnabled = remMealEnabled;
      state.settings.remBreakfastTime = remBreakfastTime;
      state.settings.remLunchTime = remLunchTime;
      state.settings.remDinnerTime = remDinnerTime;
      state.settings.remFinanceEnabled = remFinanceEnabled;
      state.settings.remFinanceTime = remFinanceTime;
      state.settings.remWorkoutEnabled = remWorkoutEnabled;
      state.settings.remWorkoutTime = remWorkoutTime;
      state.settings.remDailySummaryEnabled = remDailySummaryEnabled;
      state.settings.remDailySummaryTime = remDailySummaryTime;
      state.settings.remDigestEnabled = remDigestEnabled;
      state.settings.remDigestTime = remDigestTime;

      await saveSetting('telegramBotToken', token);
      await saveSetting('telegramChatId', chatId);
      await saveSetting('tgHusbandUserId', tgHusbandUserId);
      await saveSetting('tgWifeUserId', tgWifeUserId);
      await saveSetting('geminiApiKey', geminiKey);
      await saveSetting('tgAutoPoll', tgAutoPoll);
      await saveSetting('tgAutoDrive', tgAutoDrive);
      await saveSetting('tgAutoSheet', tgAutoSheet);
      await saveSetting('remMealEnabled', remMealEnabled);
      await saveSetting('remBreakfastTime', remBreakfastTime);
      await saveSetting('remLunchTime', remLunchTime);
      await saveSetting('remDinnerTime', remDinnerTime);
      await saveSetting('remFinanceEnabled', remFinanceEnabled);
      await saveSetting('remFinanceTime', remFinanceTime);
      await saveSetting('remWorkoutEnabled', remWorkoutEnabled);
      await saveSetting('remWorkoutTime', remWorkoutTime);
      await saveSetting('remDailySummaryEnabled', remDailySummaryEnabled);
      await saveSetting('remDailySummaryTime', remDailySummaryTime);
      await saveSetting('remDigestEnabled', remDigestEnabled);
      await saveSetting('remDigestTime', remDigestTime);
      scheduleCloudSync(400);
      syncTelegramTimer();
      syncReminderTimer();
      showToast('Konfigurasi Bot Telegram & Pengingat Otomatis disimpan.');
      return;
    }

    if (e.target.id === 'pin-settings-form') {
      e.preventDefault();
      const currentInput = document.getElementById('pin-current')?.value.trim() || '';
      const newPin = document.getElementById('pin-new')?.value.trim() || '';
      const autoLockMinutes = Number(document.getElementById('pin-autolock').value || 0);
      const privacyMaskDefault = Boolean(document.getElementById('setting-privacy-mask').checked);

      if (newPin) {
        if (!/^\d{4,8}$/.test(newPin)) {
          showToast('PIN harus berupa 4 sampai 8 digit angka.');
          return;
        }
        if (state.settings.pinHash) {
          const ok = await verifyPin(currentInput, state.settings.pinSalt, state.settings.pinHash);
          if (!ok) {
            showToast('PIN saat ini tidak sesuai.');
            return;
          }
        }
        const salt = generateSalt();
        const hash = await hashPin(newPin, salt);
        state.settings.pinSalt = salt;
        state.settings.pinHash = hash;
        await saveSetting('pinSalt', salt);
        await saveSetting('pinHash', hash);
        els.btnLockNow.hidden = false;
      }

      state.settings.autoLockMinutes = autoLockMinutes;
      state.settings.privacyMaskDefault = privacyMaskDefault;
      state.maskNumbers = privacyMaskDefault;
      await saveSetting('autoLockMinutes', autoLockMinutes);
      await saveSetting('privacyMaskDefault', privacyMaskDefault);
      updateMaskButton();
      resetAutoLockTimer();
      await renderCurrentView();
      showToast('Pengaturan keamanan & privasi disimpan.');
    }
  });

  els.viewContainer.addEventListener('input', async (e) => {
    if (e.target.id === 'room-search-input') {
      state.searchQuery = e.target.value;
      const cursorPos = e.target.selectionStart;
      await renderCurrentView();
      const reInput = document.getElementById('room-search-input');
      if (reInput) {
        reInput.focus();
        reInput.setSelectionRange(cursorPos, cursorPos);
      }
    } else if (e.target.id === 'life-search-input') {
      state.lifeSearch = e.target.value;
      const cursorPos = e.target.selectionStart;
      await renderCurrentView();
      const reInput = document.getElementById('life-search-input');
      if (reInput) {
        reInput.focus();
        reInput.setSelectionRange(cursorPos, cursorPos);
      }
    }
  });

  els.viewContainer.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.action === 'toggle-bundle-item') {
      const bundle = state.bundles.find((b) => b.id === t.dataset.bundleId);
      const idx = Number(t.dataset.itemIndex);
      if (bundle?.extraItems?.[idx]) {
        bundle.extraItems[idx].done = t.checked;
        await saveRecord('bundles', bundle);
        state.bundles = await getAllRecords('bundles');
        await renderCurrentView();
      }
      return;
    }
    if (t.dataset.action === 'toggle-trip-item') {
      const trip = state.trips.find((tr) => tr.id === t.dataset.tripId);
      const idx = Number(t.dataset.itemIndex);
      if (trip?.packingList?.[idx]) {
        trip.packingList[idx].done = t.checked;
        await saveRecord('trips', trip);
        state.trips = await getAllRecords('trips');
        await renderCurrentView();
      }
      return;
    }

    if (t.id === 'filter-owner') {
      state.filterOwner = t.value;
      await renderCurrentView();
    } else if (t.id === 'filter-storage') {
      state.filterStorage = t.value;
      await renderCurrentView();
    } else if (t.id === 'filter-expiry') {
      state.filterExpiry = t.value;
      await renderCurrentView();
    } else if (t.id === 'sort-docs') {
      state.sortBy = t.value;
      await renderCurrentView();
    } else if (t.id === 'finance-month-filter') {
      state.financeMonth = t.value;
      await renderCurrentView();
    } else if (t.id === 'finance-member-filter') {
      state.financeMember = t.value;
      await renderCurrentView();
    } else if (t.id === 'life-member-filter') {
      state.lifeMemberFilter = t.value;
      await renderCurrentView();
    } else if (t.id === 'meal-date-filter') {
      state.mealDate = t.value;
      await renderCurrentView();
    } else if (t.id === 'health-month-filter') {
      state.healthMonth = t.value;
      await renderCurrentView();
    } else if (t.id === 'workout-month-filter') {
      state.workoutMonth = t.value;
      await renderCurrentView();
    } else if (t.id === 'workout-member-filter') {
      state.workoutMemberFilter = t.value;
      await renderCurrentView();
    } else if (t.id === 'workout-type-filter') {
      state.workoutTypeFilter = t.value;
      await renderCurrentView();
    } else if (t.id === 'input-import-vault') {
      const file = t.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const payload = JSON.parse(text);
        const result = await importVaultCatalog(payload);
        await refreshAllCollections();
        await renderCurrentView();
        showToast(`Berhasil mengimpor ${result.docsCount} dokumen dan data keluarga.`);
      } catch (err) {
        showToast(err.message || 'File cadangan tidak valid.');
      }
    }
  });

  els.btnRetryInit.addEventListener('click', bootstrapApp);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    els.btnInstallPwa.hidden = false;
  });
}

async function refreshAllCollections() {
  const [rooms, familyMembers, documents, finances, trips, goals, notes, memories, bundles, bills, meals, healthLogs, maintenance, workouts] =
    await Promise.all([
      getAllRooms(),
      getAllFamilyMembers(),
      getAllDocuments(),
      getAllRecords('finances'),
      getAllRecords('trips'),
      getAllRecords('goals'),
      getAllRecords('notes'),
      getAllRecords('memories'),
      getAllRecords('bundles'),
      getAllRecords('bills'),
      getAllRecords('meals'),
      getAllRecords('healthLogs'),
      getAllRecords('maintenance'),
      getAllRecords('workouts')
    ]);
  state.rooms = rooms;
  state.familyMembers = familyMembers;
  state.documents = documents;
  state.finances = finances;
  state.trips = trips;
  state.goals = goals;
  state.notes = notes;
  state.memories = memories;
  state.bundles = bundles;
  state.bills = bills;
  state.meals = meals;
  state.healthLogs = healthLogs;
  state.maintenance = maintenance;
  state.workouts = workouts;
}

async function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    try {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !reloading) {
          reloading = true;
          window.location.reload();
        }
      });
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      reg.update().catch(() => {});
    } catch {
      // Service worker registration failure should never break app usage.
    }
  }
}

async function bootstrapApp() {
  els.viewError.hidden = true;
  els.viewLoading.hidden = false;
  els.viewContainer.innerHTML = '';

  try {
    await initDb();
    await refreshAllCollections();
    const savedSettings = await getSettings();
    state.settings = { ...state.settings, ...savedSettings };

    let localTheme = null;
    try {
      localTheme = localStorage.getItem('rumahku-theme');
    } catch {}
    applyTheme(localTheme || state.settings.theme || 'light');

    state.maskNumbers = state.settings.privacyMaskDefault !== false;
    updateMaskButton();
    updatePrivateButton();
    restorePersistedDriveSession();
    updateDriveStatusBadge();

    if (state.settings.pinHash) {
      els.btnLockNow.hidden = false;
      lockVaultNow();
    } else {
      els.btnLockNow.hidden = true;
      unlockVault(true);
    }

    parseHashRoute();
    els.viewLoading.hidden = true;
    await renderCurrentView();
    onDbMutation(() => {
      scheduleCloudSync();
    });
    syncTelegramTimer();
    syncReminderTimer();
    syncCloudTimer();
    if (!state.isLocked) {
      await pushCloudSync({ silent: true, rerender: true }).catch(() => {});
      await handlePullTelegram(true).catch(() => {});
      trySilentDriveReconnect().catch(() => {});
    }
    if (state.settings.telegramBotToken && !state.isLocked) {
      checkAndSendAutoReminders(false).catch(() => {});
    }
  } catch (err) {
    els.viewLoading.hidden = true;
    els.viewError.hidden = false;
    els.viewErrorMessage.textContent = err?.message || 'Penyimpanan IndexedDB gagal dimuat.';
    announceUrgent('Gagal memuat aplikasi RUMAHKU.');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  cacheDomReferences();
  hydrateStaticIcons();
  bindGlobalEvents();
  registerServiceWorker();
  bootstrapApp();
});
