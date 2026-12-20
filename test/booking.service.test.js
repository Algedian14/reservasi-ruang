'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const svc = require('../src/services/bookingService');
const auth = require('../src/services/authService');
const roomSvc = require('../src/services/roomService');
const { hashPassword, verifyPassword } = require('../src/lib/password');
const { NOW, TODAY, TOMORROW, freshDb, makeUser, makeRoom, bookingInput } = require('./helpers');

// ---------------- Skenario normal ----------------
test('N1 normal: mahasiswa membuat reservasi -> berstatus pending dan tercatat di jejak audit', () => {
  const db = freshDb();
  const mhs = makeUser(db);
  const room = makeRoom(db);
  const res = svc.createBooking(db, mhs, bookingInput(room), NOW);
  assert.equal(res.ok, true);
  assert.equal(res.booking.status, 'pending');
  const detail = svc.getBooking(db, mhs, res.booking.id);
  assert.equal(detail.logs.length, 1);
  assert.equal(detail.logs[0].action, 'dibuat');
});

test('N2 normal: pengelola menyetujui, lalu pemilik membatalkan; setiap langkah tercatat', () => {
  const db = freshDb();
  const mhs = makeUser(db);
  const admin = makeUser(db, { role: 'pengelola' });
  const room = makeRoom(db);
  const { booking } = svc.createBooking(db, mhs, bookingInput(room), NOW);

  const approved = svc.decideBooking(db, admin, booking.id, 'approve', 'Silakan digunakan');
  assert.equal(approved.ok, true);
  assert.equal(approved.booking.status, 'approved');

  const cancelled = svc.cancelBooking(db, mhs, booking.id);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.booking.status, 'cancelled');
  assert.deepEqual(
    svc.getBooking(db, admin, booking.id).logs.map((l) => l.action),
    ['dibuat', 'disetujui', 'dibatalkan']
  );
});

// ---------------- Input tidak valid ----------------
test('V1 tidak valid: jam selesai sebelum jam mulai ditolak', () => {
  const db = freshDb();
  const room = makeRoom(db);
  const res = svc.createBooking(db, makeUser(db), bookingInput(room, { start_time: '14:00', end_time: '13:00' }), NOW);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'VALIDATION');
  assert.ok(res.errors.end_time);
});

test('V2 tidak valid: jumlah peserta melebihi kapasitas, tanggal lewat, dan format salah', () => {
  const db = freshDb();
  const mhs = makeUser(db);
  const room = makeRoom(db, { capacity: 6 });

  const tooMany = svc.createBooking(db, mhs, bookingInput(room, { attendees: '7' }), NOW);
  assert.ok(tooMany.errors.attendees);

  const past = svc.createBooking(db, mhs, bookingInput(room, { date: '2026-12-20' }), NOW);
  assert.ok(past.errors.date);

  const badDate = svc.createBooking(db, mhs, bookingInput(room, { date: '2026-02-31' }), NOW);
  assert.ok(badDate.errors.date);

  const notNumber = svc.createBooking(db, mhs, bookingInput(room, { attendees: 'abc' }), NOW);
  assert.ok(notNumber.errors.attendees);
});

test('V3 tidak valid: di luar jam operasional dan keperluan terlalu pendek', () => {
  const db = freshDb();
  const mhs = makeUser(db);
  const room = makeRoom(db);
  const early = svc.createBooking(db, mhs, bookingInput(room, { start_time: '06:00', end_time: '08:00' }), NOW);
  assert.ok(early.errors.start_time);
  const late = svc.createBooking(db, mhs, bookingInput(room, { start_time: '20:00', end_time: '21:30' }), NOW);
  assert.ok(late.errors.start_time);
  const shortPurpose = svc.createBooking(db, mhs, bookingInput(room, { purpose: 'abc' }), NOW);
  assert.ok(shortPurpose.errors.purpose);
});

// ---------------- Akses tanpa izin ----------------
test('A1 akses: mahasiswa tidak dapat memutuskan reservasi, dan mahasiswa lain tidak dapat melihat/membatalkan', () => {
  const db = freshDb();
  const pemilik = makeUser(db);
  const orangLain = makeUser(db);
  const room = makeRoom(db);
  const { booking } = svc.createBooking(db, pemilik, bookingInput(room), NOW);

  assert.equal(svc.decideBooking(db, pemilik, booking.id, 'approve').code, 'FORBIDDEN');
  assert.equal(svc.getBooking(db, orangLain, booking.id).code, 'FORBIDDEN');
  assert.equal(svc.cancelBooking(db, orangLain, booking.id).code, 'FORBIDDEN');
  assert.equal(svc.updateBooking(db, orangLain, booking.id, bookingInput(room), NOW).code, 'FORBIDDEN');
  // Status tidak berubah oleh percobaan di atas.
  assert.equal(svc.getBooking(db, pemilik, booking.id).booking.status, 'pending');
});

test('A2 akses: pengelola tidak dapat mengajukan reservasi; mahasiswa tidak dapat mengelola ruang', () => {
  const db = freshDb();
  const admin = makeUser(db, { role: 'pengelola' });
  const mhs = makeUser(db);
  const room = makeRoom(db);
  assert.equal(svc.createBooking(db, admin, bookingInput(room), NOW).code, 'FORBIDDEN');
  const input = { name: 'Ruang Baru', location: 'Gedung X', capacity: '10' };
  assert.equal(roomSvc.createRoom(db, mhs, input).code, 'FORBIDDEN');
  assert.equal(roomSvc.deleteRoom(db, mhs, room.id).code, 'FORBIDDEN');
});

test('A3 akses: registrasi mandiri selalu menghasilkan peran mahasiswa walau klien mengirim peran pengelola', () => {
  const db = freshDb();
  const res = auth.register(db, {
    name: 'Calon Penyusup', email: 'x@example.test', password: 'Password1', password_confirm: 'Password1',
    role: 'pengelola',
  });
  assert.equal(res.ok, true);
  assert.equal(res.user.role, 'mahasiswa');
});

// ---------------- Kasus batas ----------------
test('B1 batas: reservasi yang berurutan (selesai 12:00, mulai 12:00) tidak dianggap bentrok', () => {
  const db = freshDb();
  const admin = makeUser(db, { role: 'pengelola' });
  const mhs = makeUser(db);
  const room = makeRoom(db);
  const first = svc.createBooking(db, mhs, bookingInput(room, { start_time: '10:00', end_time: '12:00' }), NOW);
  svc.decideBooking(db, admin, first.booking.id, 'approve');

  const next = svc.createBooking(db, mhs, bookingInput(room, { start_time: '12:00', end_time: '13:00' }), NOW);
  assert.equal(next.ok, true);
  const before = svc.createBooking(db, mhs, bookingInput(room, { start_time: '09:00', end_time: '10:00' }), NOW);
  assert.equal(before.ok, true);
  const overlap = svc.createBooking(db, mhs, bookingInput(room, { start_time: '11:59', end_time: '12:30' }), NOW);
  assert.equal(overlap.code, 'CONFLICT');
});

test('B2 batas: durasi tepat 4 jam diterima, 4 jam 15 menit ditolak; kapasitas tepat penuh diterima', () => {
  const db = freshDb();
  const mhs = makeUser(db);
  const room = makeRoom(db, { capacity: 8 });
  const exact = svc.createBooking(db, mhs, bookingInput(room, { start_time: '08:00', end_time: '12:00', attendees: '8' }), NOW);
  assert.equal(exact.ok, true);
  const over = svc.createBooking(db, mhs, bookingInput(room, { start_time: '08:00', end_time: '12:15' }), NOW);
  assert.ok(over.errors.end_time);
});

test('B3 batas: hari ini hanya boleh untuk jam yang belum lewat', () => {
  const db = freshDb();
  const mhs = makeUser(db);
  const room = makeRoom(db);
  const passed = svc.createBooking(db, mhs, bookingInput(room, { date: TODAY, start_time: '07:30', end_time: '09:00' }), NOW);
  assert.ok(passed.errors.start_time);
  const ok = svc.createBooking(db, mhs, bookingInput(room, { date: TODAY, start_time: '08:30', end_time: '09:30' }), NOW);
  assert.equal(ok.ok, true);
});

// ---------------- Bentrok dan inovasi ----------------
test('C1 bentrok: saat bentrok sistem menyarankan ruang lain yang kosong dan cukup kapasitas', () => {
  const db = freshDb();
  const admin = makeUser(db, { role: 'pengelola' });
  const mhs = makeUser(db);
  const terisi = makeRoom(db, { name: 'Ruang A', capacity: 10 });
  const cocok = makeRoom(db, { name: 'Ruang B', capacity: 12 });
  const kecil = makeRoom(db, { name: 'Ruang Kecil', capacity: 3 });
  const nonaktif = makeRoom(db, { name: 'Ruang Tutup', capacity: 20, active: 0 });
  const penuhJuga = makeRoom(db, { name: 'Ruang C', capacity: 15 });

  const a = svc.createBooking(db, mhs, bookingInput(terisi), NOW);
  svc.decideBooking(db, admin, a.booking.id, 'approve');
  const c = svc.createBooking(db, mhs, bookingInput(penuhJuga), NOW);
  svc.decideBooking(db, admin, c.booking.id, 'approve');

  const res = svc.createBooking(db, mhs, bookingInput(terisi, { attendees: '6' }), NOW);
  assert.equal(res.code, 'CONFLICT');
  const names = res.alternatives.map((r) => r.name);
  assert.deepEqual(names, [cocok.name]);
  assert.ok(!names.includes(kecil.name), 'ruang terlalu kecil tidak disarankan');
  assert.ok(!names.includes(nonaktif.name), 'ruang nonaktif tidak disarankan');
  assert.ok(!names.includes(penuhJuga.name), 'ruang yang juga terisi tidak disarankan');
});

test('C2 bentrok: pengajuan menunggu tidak memblokir, tetapi persetujuan kedua ditolak (cek ulang)', () => {
  const db = freshDb();
  const admin = makeUser(db, { role: 'pengelola' });
  const m1 = makeUser(db);
  const m2 = makeUser(db);
  const room = makeRoom(db);
  const r1 = svc.createBooking(db, m1, bookingInput(room), NOW);
  const r2 = svc.createBooking(db, m2, bookingInput(room), NOW);
  assert.equal(r1.ok && r2.ok, true, 'dua pengajuan pending pada slot sama diperbolehkan');

  assert.equal(svc.decideBooking(db, admin, r1.booking.id, 'approve').ok, true);
  const second = svc.decideBooking(db, admin, r2.booking.id, 'approve');
  assert.equal(second.code, 'CONFLICT');
  assert.equal(svc.getBooking(db, admin, r2.booking.id).booking.status, 'pending');
});

// ---------------- Alur keputusan ----------------
test('D1 penolakan wajib disertai alasan; keputusan hanya untuk status menunggu', () => {
  const db = freshDb();
  const admin = makeUser(db, { role: 'pengelola' });
  const mhs = makeUser(db);
  const room = makeRoom(db);
  const { booking } = svc.createBooking(db, mhs, bookingInput(room), NOW);

  const noNote = svc.decideBooking(db, admin, booking.id, 'reject', '  ');
  assert.equal(noNote.code, 'VALIDATION');
  const rejected = svc.decideBooking(db, admin, booking.id, 'reject', 'Ruang dipakai kegiatan jurusan');
  assert.equal(rejected.booking.status, 'rejected');
  assert.equal(rejected.booking.decision_note, 'Ruang dipakai kegiatan jurusan');
  assert.equal(svc.decideBooking(db, admin, booking.id, 'approve').code, 'INVALID_STATE');
  assert.equal(svc.updateBooking(db, mhs, booking.id, bookingInput(room), NOW).code, 'INVALID_STATE');
});

// ---------------- Ruang dan autentikasi ----------------
test('R1 ruang: nama ganda ditolak; ruang berriwayat dinonaktifkan, bukan dihapus', () => {
  const db = freshDb();
  const admin = makeUser(db, { role: 'pengelola' });
  const mhs = makeUser(db);
  const room = makeRoom(db, { name: 'Lab Jaringan' });

  const dup = roomSvc.createRoom(db, admin, { name: 'lab jaringan', location: 'Gedung B', capacity: '20' });
  assert.equal(dup.code, 'VALIDATION');
  assert.ok(dup.errors.name);

  svc.createBooking(db, mhs, bookingInput(room), NOW);
  const del = roomSvc.deleteRoom(db, admin, room.id);
  assert.equal(del.ok, true);
  assert.equal(del.deactivated, true);

  const empty = makeRoom(db, { name: 'Ruang Kosong' });
  assert.equal(roomSvc.deleteRoom(db, admin, empty.id).deactivated, false);
});

test('S1 autentikasi: kata sandi di-hash (tidak tersimpan polos), verifikasi benar/salah, registrasi tervalidasi', () => {
  const stored = hashPassword('KataSandi99');
  assert.ok(!stored.includes('KataSandi99'));
  assert.equal(verifyPassword('KataSandi99', stored), true);
  assert.equal(verifyPassword('katasandi99', stored), false);

  const db = freshDb();
  const user = makeUser(db, { password: 'Rahasia123' });
  assert.equal(auth.authenticate(db, user.email, 'Rahasia123').id, user.id);
  assert.equal(auth.authenticate(db, user.email, 'salah'), null);
  assert.equal(auth.authenticate(db, 'tidakada@example.test', 'Rahasia123'), null);

  const weak = auth.register(db, { name: 'A', email: 'bukan-email', password: 'pendek', password_confirm: 'beda' });
  assert.equal(weak.ok, false);
  assert.ok(weak.errors.name && weak.errors.email && weak.errors.password && weak.errors.password_confirm);
  const dup = auth.register(db, { name: 'Dua', email: user.email, password: 'Password1', password_confirm: 'Password1' });
  assert.ok(dup.errors.email);
});

test('L1 daftar: mahasiswa hanya melihat reservasinya sendiri, pengelola melihat semua dan dapat memfilter status', () => {
  const db = freshDb();
  const admin = makeUser(db, { role: 'pengelola' });
  const m1 = makeUser(db);
  const m2 = makeUser(db);
  const room = makeRoom(db);
  const a = svc.createBooking(db, m1, bookingInput(room, { start_time: '08:00', end_time: '09:00' }), NOW);
  svc.createBooking(db, m2, bookingInput(room, { start_time: '10:00', end_time: '11:00' }), NOW);
  svc.decideBooking(db, admin, a.booking.id, 'approve');

  assert.equal(svc.listBookings(db, m1).length, 1);
  assert.equal(svc.listBookings(db, admin).length, 2);
  assert.equal(svc.listBookings(db, admin, { status: 'approved' }).length, 1);
  assert.equal(svc.listBookings(db, admin, { status: "'; DROP TABLE bookings;--" }).length, 2, 'filter status tidak dikenal diabaikan');
});

test('E1 perbaikan sistem: tolak persetujuan pada ruang nonaktif, ID tidak valid ditolak aman, dan filter pencarian/ruang bekerja', () => {
  const db = freshDb();
  const admin = makeUser(db, { role: 'pengelola' });
  const mhs = makeUser(db);
  const r1 = makeRoom(db, { name: 'Lab Alpha', capacity: 10 });
  const r2 = makeRoom(db, { name: 'Lab Beta', capacity: 12 });

  const b1 = svc.createBooking(db, mhs, bookingInput(r1, { purpose: 'Seminar keamanan siber' }), NOW);
  svc.createBooking(db, mhs, bookingInput(r2, { purpose: 'Rapat koordinasi UKM' }), NOW);

  // Nonaktifkan r1 -> pengelola tidak boleh menyetujui pengajuan lama di ruang nonaktif.
  roomSvc.deleteRoom(db, admin, r1.id);
  const blocked = svc.decideBooking(db, admin, b1.booking.id, 'approve');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'INVALID_STATE');

  // ID tidak valid (NaN / negatif / nol) mengembalikan NOT_FOUND.
  assert.equal(svc.getBooking(db, admin, NaN).code, 'NOT_FOUND');
  assert.equal(svc.cancelBooking(db, mhs, 0).code, 'NOT_FOUND');
  assert.equal(roomSvc.updateRoom(db, admin, NaN, { name: 'X', location: 'Y', capacity: '5' }).code, 'NOT_FOUND');
  assert.equal(roomSvc.deleteRoom(db, admin, -1).code, 'NOT_FOUND');

  // Pencarian, filter ruang, dan ringkasan hitungan status.
  assert.equal(svc.listBookings(db, admin, { q: 'keamanan' }).length, 1);
  assert.equal(svc.listBookings(db, admin, { roomId: r2.id }).length, 1);
  assert.deepEqual(svc.getBookingCounts(db, admin), { all: 2, pending: 2, approved: 0, rejected: 0, cancelled: 0 });
});

test('E2 slot jadwal: buildDaySlots membedakan slot terisi, menunggu, lewat, dan kosong', () => {
  const slots = svc.buildDaySlots(
    [{ start_time: '09:00', end_time: '10:00' }],
    [{ start_time: '11:00', end_time: '12:00' }],
    { date: TODAY, now: NOW }
  );
  assert.equal(slots.length, 28); // 07:00 - 21:00 per 30 menit
  const byStart = Object.fromEntries(slots.map((s) => [s.start, s]));
  assert.equal(byStart['07:30'].isPast, true);
  assert.equal(byStart['07:30'].bookable, false);
  assert.equal(byStart['09:00'].state, 'busy');
  assert.equal(byStart['09:00'].bookable, false);
  assert.equal(byStart['11:00'].state, 'pending');
  assert.equal(byStart['11:00'].bookable, true);
  assert.equal(byStart['13:00'].state, 'free');
  assert.equal(byStart['13:00'].defaultEnd, '14:00');
});
