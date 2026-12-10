# Panduan Deploy RUMAHKU 24/7 ke Netlify (Google Sheets + Drive + Bot Telegram Interaktif)

Alur ini menyamakan RUMAHKU dengan **WorkLog Assistant**:
- Semua perangkat (HP Pak Suami, HP Bu Istri, Laptop) dan **Bot Telegram** langsung membaca & menulis ke **Google Sheets** (`RUMAHKU_Database`) yang sama secara 24/7.
- Semua foto/PDF bukti dari Telegram langsung diunggah ke **Google Drive** folder `RUMAHKU/<Kategori>/<YYYY-MM-DD>/`.
- Bot Telegram mendukung **prompt bebas (Hybrid Gemini AI + Smart Parser)**, **tombol interaktif (Inline Keyboard)**, **edit langsung** (klik `✏️ Edit` atau Reply pesan bot), dan **menu rekap instan**.

---

## 1. Siapkan Google Cloud Console (OAuth2 — Gratis)

1. Buka [Google Cloud Console](https://console.cloud.google.com/) → buat/pilih project.
2. Aktifkan 2 API di **APIs & Services → Library**:
   - **Google Sheets API**
   - **Google Drive API**
3. Di **APIs & Services → OAuth consent screen**:
   - Pilih **External**, tambahkan email Gmail Anda ke **Test users**.
4. Di **Credentials → Create Credentials → OAuth client ID** (tipe **Web application**):
   - Tambahkan **Authorized redirect URI**:
     `https://<domain-netlify-anda>.netlify.app/api/google-oauth`
   - Salin **Client ID** dan **Client Secret**.

---

## 2. Environment Variables di Netlify Dashboard

Tambahkan di **Netlify Dashboard → Project configuration → Environment variables**:

| Key | Wajib? | Keterangan |
|---|---|---|
| `RUMAHKU_USERS` | Wajib | Login keluarga, mis. `suami:sandi1,istri:sandi2` |
| `TELEGRAM_BOT_TOKEN` | Wajib | Token dari `@BotFather` |
| `TELEGRAM_WEBHOOK_SECRET` | Disarankan | String acak 24–32 karakter |
| `GEMINI_API_KEY` | Disarankan | API Key gratis dari [Google AI Studio](https://aistudio.google.com/) agar bot paham prompt bebas |
| `GOOGLE_CLIENT_ID` | Wajib (Cloud Sync) | OAuth Client ID dari langkah 1 |
| `GOOGLE_CLIENT_SECRET` | Wajib (Cloud Sync) | OAuth Client Secret dari langkah 1 |
| `GOOGLE_REFRESH_TOKEN` | Wajib (Cloud Sync) | Didapat otomatis lewat tombol di menu **Integrasi & PIN** |
| `GOOGLE_SPREADSHEET_ID` | Opsional | Kosongkan agar otomatis dibuatkan `RUMAHKU_Database` di Drive |
| `GOOGLE_DRIVE_FOLDER_ID` | Opsional | Kosongkan agar otomatis dibuatkan folder `RUMAHKU` di Drive |

---

## 3. Aktivasi 1-Klik di Dashboard RUMAHKU

1. Deploy ke Netlify, buka URL situs, login, lalu masuk menu **Integrasi & PIN**.
2. Klik **Hubungkan Google Cloud 24/7** → izinkan akses Gmail → salin `GOOGLE_REFRESH_TOKEN` ke Netlify Environment Variables → **Redeploy**.
3. Klik **Test Koneksi & Sinkron Sekarang** → otomatis membuat/menginisialisasi tab di Google Sheets (`RUMAHKU_Sync`, `Transaksi`, `Makan`, `Kesehatan`, `Olahraga`, `Perawatan`, `Dokumen`, `Catatan`).
4. Klik **Aktifkan Webhook 24/7** di bagian Bot Telegram (pastikan klik ulang jika sebelumnya sudah aktif, agar `callback_query` ikut terdaftar di Telegram).
5. Selesai! Coba kirim chat bebas ke bot (mis. *"Tadi sarapan bubur ayam 15rb terus beli bensin 50rb pakai kantong istri"*) lalu coba klik tombol **✏️ Edit**, **🔄**, **👤**, atau **🗑️** di bawah balasan bot.
