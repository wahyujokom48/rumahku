# RUMAHKU: Rumah Dokumen Pribadi (PWA)

Aplikasi web progresif (PWA) untuk mengelola dokumen pribadi dengan metafora ruangan rumah (*Meja Kerja*, *Laci Keuangan*, *Lemari Properti*, *Kotak Medis*, *Rak Arsip Umum*, serta ruangan kustom).

## Fitur Utama

- **Denah Ruangan Rumah**: Kelompokkan dokumen penting (KTP, Paspor, SIM, Polis Asuransi, STNK, Sertifikat, Hasil Lab, PDF/gambar) ke ruangan yang sesuai.
- **Penyimpanan Offline-First (IndexedDB + Service Worker)**: Katalog dan salinan berkas tersimpan di peramban perangkat Anda dan tetap dapat dibuka saat offline.
- **Integrasi Google Drive (Dua Mode)**:
  1. **Tautkan Link Drive**: Tempel tautan file atau folder Google Drive langsung pada dokumen untuk akses dan pratinjau instan.
  2. **Unggah & Sinkronisasi Langsung (Google Drive API v3)**: Masukkan Google OAuth Client ID Anda di menu *Google Drive & PIN* untuk mengunggah file dan menyinkronkan katalog `rumahku-catalog.json` ke folder RUMAHKU di Google Drive.
- **Pengingat Masa Berlaku**: Pantau dokumen yang sudah habis atau akan habis dalam 30 dan 90 hari.
- **Kunci PIN Lokal & Sensor Nomor**: Kunci aplikasi dengan PIN 4 sampai 8 digit (di-hash PBKDF2-SHA256 via Web Crypto API) serta tombol sensor nomor dokumen sensitif.
- **Mode Siang & Malam**: Tema hangat *Siang di Rumah* dan tema gelap *Malam di Rumah* yang dapat diganti kapan saja.

## Cara Menjalankan di Komputer

1. Klik dua kali file `Mulai-RUMAHKU.bat`, atau jalankan di terminal:
   ```powershell
   python -m http.server 8765 --bind 127.0.0.1
   ```
2. Buka `http://localhost:8765` di Chrome atau Edge.
3. Untuk memasang sebagai aplikasi desktop/ponsel (PWA), klik tombol **Pasang Aplikasi** di pojok kanan atas atau ikon install di bilah alamat peramban.
