# Reservasi Ruang Kampus

Aplikasi web reservasi ruang dengan persetujuan pengelola. Project Akhir Pemrograman Berbasis Kerangka Kerja (Informatika, Universitas Bengkulu).

**Stack:** Node.js >= 22.13, Express 4 (MVC), EJS, SQLite (`node:sqlite` bawaan Node), sesi `express-session`. Kata sandi di-hash dengan scrypt (`crypto` bawaan).

## Fitur

- Dua peran: **mahasiswa** (ajukan, ubah, batalkan reservasi) dan **pengelola** (kelola ruang, setujui atau tolak).
- CRUD pada dua entitas: **ruang** (pengelola) dan **reservasi** (mahasiswa).
- Alur utama: ajukan, validasi, cek bentrok, menunggu, setujui atau tolak, riwayat.
- Autentikasi, otorisasi sisi server, validasi input, token CSRF, pembatas percobaan login, header keamanan, output di-escape.
- **Kontribusi orisinal:** (1) saat jadwal bentrok, sistem menyarankan hingga 3 ruang lain yang kosong dan cukup kapasitas; (2) jejak audit setiap perubahan reservasi.

## Instalasi

```bash
npm install
cp .env.example .env      # isi SESSION_SECRET dengan string acak
npm run seed              # data contoh; kata sandi dibuat acak dan ditampilkan di terminal
npm start                 # http://localhost:3000
```

Akun contoh (sintetis): `pengelola@example.test`, `mahasiswa1@example.test`, `mahasiswa2@example.test`.
Gunakan `SEED_PASSWORD` di `.env` jika ingin menentukan sendiri kata sandi demo. Jangan commit `.env`.

## Pengujian

```bash
npm test
```

- `test/booking.service.test.js`: 19 skenario logika bisnis (normal, input tidak valid, akses tanpa izin, kasus batas, bentrok, alternatif, ruang nonaktif, ID tidak valid, filter, dan slot jadwal).
- `test/ratelimit.test.js`: pembatas login.
- `test/app.integration.test.js`: 10 skenario HTTP end-to-end (CSRF, otorisasi, alur persetujuan, konflik pengelola, validasi tanggal, dan XSS). Dilewati otomatis jika dependensi belum dipasang.

## Struktur

```
db/schema.sql            skema (migrasi)
src/app.js               pabrik aplikasi Express (middleware, sesi, CSRF)
src/routes.js            pemetaan rute dan peran
src/controllers/         lapisan controller (HTTP)
src/services/            logika bisnis (validasi, bentrok, keputusan)
src/models/              akses data SQL
src/middleware/          auth, CSRF, pembatas login
views/ public/           tampilan EJS dan CSS
docs/                    ERD, arsitektur, diagram alur (.mmd dan .png)
test/                    pengujian otomatis
```

## Aturan bisnis

- Jam operasional 07:00-21:00; durasi 30 menit sampai 4 jam; maksimal 60 hari ke depan; peserta tidak melebihi kapasitas.
- Hanya reservasi **disetujui** yang menutup jadwal. Pengajuan menunggu tidak memblokir, tetapi persetujuan dicek ulang agar tidak ada dua reservasi disetujui yang bentrok.
- Jam selesai sama dengan jam mulai reservasi lain tidak dianggap bentrok.
- Penolakan wajib disertai alasan. Ruang yang sudah punya riwayat dinonaktifkan, bukan dihapus.

## Keterbatasan

- Penyimpanan sesi dan pembatas login berada di memori (cocok untuk satu proses lokal, bukan produksi multi-instance).
- `node:sqlite` masih berstatus experimental di Node 22.
- Zona waktu mengikuti zona waktu server.
- Tidak ada notifikasi email.

## Penggunaan AI generatif

Kerangka kode awal dibantu AI generatif. Seluruh kode wajib dibaca, dijalankan, dan dipahami anggota kelompok; catat bagian yang dibantu AI di logbook.
