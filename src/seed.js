'use strict';
/**
 * Data contoh (sintetis). Kata sandi TIDAK ditulis di repository:
 * diambil dari SEED_PASSWORD atau dibuat acak lalu ditampilkan di terminal.
 */
const crypto = require('crypto');
const config = require('./config');
const { openDb, migrate } = require('./db');
const users = require('./models/users');
const rooms = require('./models/rooms');
const bookings = require('./models/bookings');
const { hashPassword } = require('./lib/password');
const { localDate } = require('./services/bookingService');

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function seed(db, { password, now = new Date() }) {
  const hash = hashPassword(password);
  const admin = users.create(db, { name: 'Pengelola Contoh', email: 'pengelola@example.test', passwordHash: hash, role: 'pengelola' });
  const m1 = users.create(db, { name: 'Mahasiswa Satu', email: 'mahasiswa1@example.test', passwordHash: hash, role: 'mahasiswa' });
  const m2 = users.create(db, { name: 'Mahasiswa Dua', email: 'mahasiswa2@example.test', passwordHash: hash, role: 'mahasiswa' });

  const r1 = rooms.create(db, { name: 'Ruang Diskusi 1', location: 'Gedung Informatika Lt. 1', capacity: 8, facilities: 'Papan tulis, TV' });
  const r2 = rooms.create(db, { name: 'Ruang Diskusi 2', location: 'Gedung Informatika Lt. 1', capacity: 12, facilities: 'Papan tulis, proyektor' });
  rooms.create(db, { name: 'Ruang Kelas A', location: 'Gedung Informatika Lt. 2', capacity: 40, facilities: 'Proyektor, AC' });
  rooms.create(db, { name: 'Lab Komputer', location: 'Gedung Informatika Lt. 3', capacity: 30, facilities: '30 PC, AC' });
  rooms.create(db, { name: 'Ruang Seminar', location: 'Gedung Rektorat Lt. 2', capacity: 80, facilities: 'Panggung, sound system' });

  const besok = localDate(addDays(now, 1));
  const lusa = localDate(addDays(now, 2));

  const b1 = bookings.insert(db, { user_id: m1, room_id: r1, date: besok, start_time: '09:00', end_time: '11:00', attendees: 6, purpose: 'Diskusi kelompok proyek PBKK' });
  bookings.addLog(db, { bookingId: b1, actorId: m1, action: 'dibuat' });
  bookings.setStatus(db, b1, 'approved', null);
  bookings.addLog(db, { bookingId: b1, actorId: admin, action: 'disetujui' });

  const b2 = bookings.insert(db, { user_id: m2, room_id: r2, date: lusa, start_time: '13:00', end_time: '15:00', attendees: 10, purpose: 'Rapat himpunan mahasiswa' });
  bookings.addLog(db, { bookingId: b2, actorId: m2, action: 'dibuat' });
}

if (require.main === module) {
  const db = openDb(config.dbFile);
  migrate(db);
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) {
    console.log('Basis data sudah berisi pengguna; seed dilewati.');
  } else {
    const generated = !process.env.SEED_PASSWORD;
    const password = process.env.SEED_PASSWORD || crypto.randomBytes(9).toString('base64url');
    seed(db, { password });
    console.log('Seed selesai. Akun contoh: pengelola@example.test, mahasiswa1@example.test, mahasiswa2@example.test');
    console.log(generated ? `Kata sandi (dibuat acak, catat sekarang): ${password}` : 'Kata sandi: sesuai SEED_PASSWORD.');
  }
}

module.exports = { seed };
