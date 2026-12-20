'use strict';
const { openDb, migrate } = require('../src/db');
const users = require('../src/models/users');
const rooms = require('../src/models/rooms');
const { hashPassword } = require('../src/lib/password');

// Waktu tetap agar pengujian deterministik: Senin, 21 Des 2026 08:00 (waktu lokal).
const NOW = new Date(2026, 11, 21, 8, 0, 0);
const TODAY = '2026-12-21';
const TOMORROW = '2026-12-22';

let counter = 0;

function freshDb() {
  const db = openDb(':memory:');
  migrate(db);
  return db;
}

function makeUser(db, { name = 'Pengguna Uji', role = 'mahasiswa', password = 'Rahasia123' } = {}) {
  counter += 1;
  const email = `user${counter}@example.test`;
  const id = users.create(db, { name, email, role, passwordHash: hashPassword(password) });
  return { ...users.findById(db, id), password };
}

function makeRoom(db, { name, capacity = 10, active = 1 } = {}) {
  counter += 1;
  const id = rooms.create(db, {
    name: name || `Ruang Uji ${counter}`,
    location: 'Gedung Uji',
    capacity,
    facilities: 'Proyektor',
    active,
  });
  return rooms.find(db, id);
}

/** Input form yang valid; timpa field tertentu sesuai kebutuhan uji. */
function bookingInput(room, overrides = {}) {
  return {
    room_id: String(room.id),
    date: TOMORROW,
    start_time: '10:00',
    end_time: '12:00',
    attendees: '5',
    purpose: 'Diskusi kelompok proyek akhir',
    ...overrides,
  };
}

module.exports = { NOW, TODAY, TOMORROW, freshDb, makeUser, makeRoom, bookingInput };
