'use strict';
const { tx } = require('../db');
const rooms = require('../models/rooms');
const bookings = require('../models/bookings');

const RULES = {
  OPEN_TIME: '07:00',
  CLOSE_TIME: '21:00',
  MIN_MINUTES: 30,
  MAX_MINUTES: 240,
  MAX_ADVANCE_DAYS: 60,
  MIN_PURPOSE: 5,
  MAX_PURPOSE: 200,
  MIN_NOTE: 3,
};

const fail = (code, message, extra = {}) => ({ ok: false, code, message, ...extra });

// ---------- util tanggal/jam ----------
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const fromMinutes = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const isValidId = (id) => Number.isInteger(id) && id >= 1;

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function daysBetween(a, b) {
  const p = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((p(b) - p(a)) / 86400000);
}

const toInt = (v) => {
  const s = String(v ?? '').trim();
  return /^\d+$/.test(s) ? Number(s) : NaN;
};

// ---------- validasi ----------
/** Validasi input pengajuan. Mengembalikan { errors, value, room }. */
function validateBookingInput(db, input, now = new Date()) {
  const errors = {};
  const value = {
    room_id: toInt(input.room_id),
    date: String(input.date ?? '').trim(),
    start_time: String(input.start_time ?? '').trim(),
    end_time: String(input.end_time ?? '').trim(),
    attendees: toInt(input.attendees),
    purpose: String(input.purpose ?? '').trim(),
  };

  const room = Number.isNaN(value.room_id) ? undefined : rooms.find(db, value.room_id);
  if (!room || !room.active) errors.room_id = 'Pilih ruang yang tersedia.';

  const today = localDate(now);
  if (!isRealDate(value.date)) {
    errors.date = 'Tanggal tidak valid (format YYYY-MM-DD).';
  } else if (value.date < today) {
    errors.date = 'Tanggal sudah lewat.';
  } else if (daysBetween(today, value.date) > RULES.MAX_ADVANCE_DAYS) {
    errors.date = `Reservasi maksimal ${RULES.MAX_ADVANCE_DAYS} hari ke depan.`;
  }

  if (!isTime(value.start_time)) {
    errors.start_time = 'Jam mulai tidak valid (HH:MM).';
  }
  if (!isTime(value.end_time)) {
    errors.end_time = 'Jam selesai tidak valid (HH:MM).';
  }
  if (!errors.start_time && !errors.end_time) {
    const s = toMinutes(value.start_time);
    const e = toMinutes(value.end_time);
    if (e <= s) {
      errors.end_time = 'Jam selesai harus setelah jam mulai.';
    } else if (s < toMinutes(RULES.OPEN_TIME) || e > toMinutes(RULES.CLOSE_TIME)) {
      errors.start_time = `Jam operasional ${RULES.OPEN_TIME}-${RULES.CLOSE_TIME}.`;
    } else if (e - s < RULES.MIN_MINUTES) {
      errors.end_time = `Durasi minimal ${RULES.MIN_MINUTES} menit.`;
    } else if (e - s > RULES.MAX_MINUTES) {
      errors.end_time = `Durasi maksimal ${RULES.MAX_MINUTES / 60} jam.`;
    } else if (!errors.date && value.date === today && value.start_time <= localTime(now)) {
      errors.start_time = 'Jam mulai sudah lewat.';
    }
  }

  if (Number.isNaN(value.attendees) || value.attendees < 1) {
    errors.attendees = 'Jumlah peserta minimal 1 (angka bulat).';
  } else if (room && value.attendees > room.capacity) {
    errors.attendees = `Melebihi kapasitas ruang (${room.capacity} orang).`;
  }

  if (value.purpose.length < RULES.MIN_PURPOSE || value.purpose.length > RULES.MAX_PURPOSE) {
    errors.purpose = `Keperluan ${RULES.MIN_PURPOSE}-${RULES.MAX_PURPOSE} karakter.`;
  }

  return { errors, value, room };
}

// ---------- bentrok & alternatif ----------
/** Reservasi DISETUJUI yang beririsan waktu (jam selesai = jam mulai lain tidak dianggap bentrok). */
function findConflicts(db, { roomId, date, start, end, excludeId = null }) {
  return db
    .prepare(
      `SELECT b.*, u.name AS user_name FROM bookings b JOIN users u ON u.id = b.user_id
       WHERE b.room_id = ? AND b.date = ? AND b.status = 'approved'
         AND b.start_time < ? AND b.end_time > ? AND b.id <> ?`
    )
    .all(roomId, date, end, start, excludeId ?? -1);
}

/**
 * Kontribusi orisinal #1: saat jadwal bentrok, sarankan hingga 3 ruang aktif lain yang
 * cukup kapasitas dan kosong pada tanggal/jam yang sama (kapasitas terkecil lebih dulu).
 */
function suggestAlternatives(db, { date, start, end, attendees, excludeRoomId = null }) {
  return db
    .prepare('SELECT * FROM rooms WHERE active = 1 AND capacity >= ? AND id <> ? ORDER BY capacity, name')
    .all(attendees, excludeRoomId ?? -1)
    .filter((r) => findConflicts(db, { roomId: r.id, date, start, end }).length === 0)
    .slice(0, 3);
}

// ---------- operasi bisnis ----------
function createBooking(db, actor, input, now = new Date()) {
  if (!actor || actor.role !== 'mahasiswa') {
    return fail('FORBIDDEN', 'Hanya mahasiswa yang dapat mengajukan reservasi.');
  }
  return tx(db, () => {
    const { errors, value, room } = validateBookingInput(db, input, now);
    if (Object.keys(errors).length) return fail('VALIDATION', 'Input tidak valid.', { errors, values: value });

    const query = { roomId: room.id, date: value.date, start: value.start_time, end: value.end_time };
    const conflicts = findConflicts(db, query);
    if (conflicts.length) {
      return fail('CONFLICT', 'Ruang sudah dipesan pada jam tersebut.', {
        errors: { start_time: 'Bentrok dengan reservasi yang sudah disetujui.' },
        values: value,
        conflicts,
        alternatives: suggestAlternatives(db, { ...query, attendees: value.attendees, excludeRoomId: room.id }),
      });
    }

    const id = bookings.insert(db, { ...value, user_id: actor.id });
    bookings.addLog(db, { bookingId: id, actorId: actor.id, action: 'dibuat' });
    return { ok: true, booking: bookings.find(db, id) };
  });
}

function updateBooking(db, actor, id, input, now = new Date()) {
  if (!isValidId(id)) return fail('NOT_FOUND', 'Reservasi tidak ditemukan.');
  return tx(db, () => {
    const existing = bookings.find(db, id);
    if (!existing) return fail('NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (!actor || existing.user_id !== actor.id) return fail('FORBIDDEN', 'Anda bukan pemilik reservasi ini.');
    if (existing.status !== 'pending') {
      return fail('INVALID_STATE', 'Hanya reservasi berstatus menunggu yang dapat diubah.');
    }

    const { errors, value, room } = validateBookingInput(db, input, now);
    if (Object.keys(errors).length) return fail('VALIDATION', 'Input tidak valid.', { errors, values: value });

    const query = { roomId: room.id, date: value.date, start: value.start_time, end: value.end_time };
    const conflicts = findConflicts(db, { ...query, excludeId: id });
    if (conflicts.length) {
      return fail('CONFLICT', 'Ruang sudah dipesan pada jam tersebut.', {
        errors: { start_time: 'Bentrok dengan reservasi yang sudah disetujui.' },
        values: value,
        conflicts,
        alternatives: suggestAlternatives(db, { ...query, attendees: value.attendees, excludeRoomId: room.id }),
      });
    }

    bookings.updateFields(db, id, value);
    bookings.addLog(db, { bookingId: id, actorId: actor.id, action: 'diubah' });
    return { ok: true, booking: bookings.find(db, id) };
  });
}

function cancelBooking(db, actor, id) {
  if (!isValidId(id)) return fail('NOT_FOUND', 'Reservasi tidak ditemukan.');
  return tx(db, () => {
    const existing = bookings.find(db, id);
    if (!existing) return fail('NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (!actor || existing.user_id !== actor.id) return fail('FORBIDDEN', 'Anda bukan pemilik reservasi ini.');
    if (!['pending', 'approved'].includes(existing.status)) {
      return fail('INVALID_STATE', 'Reservasi ini sudah tidak dapat dibatalkan.');
    }
    bookings.setStatus(db, id, 'cancelled', existing.decision_note);
    bookings.addLog(db, { bookingId: id, actorId: actor.id, action: 'dibatalkan' });
    return { ok: true, booking: bookings.find(db, id) };
  });
}

/** Keputusan pengelola: decision = 'approve' | 'reject'. */
function decideBooking(db, actor, id, decision, note = '') {
  if (!actor || actor.role !== 'pengelola') {
    return fail('FORBIDDEN', 'Hanya pengelola yang dapat memutuskan reservasi.');
  }
  if (!['approve', 'reject'].includes(decision)) return fail('VALIDATION', 'Keputusan tidak dikenal.');
  if (!isValidId(id)) return fail('NOT_FOUND', 'Reservasi tidak ditemukan.');

  return tx(db, () => {
    const b = bookings.find(db, id);
    if (!b) return fail('NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (b.status !== 'pending') {
      return fail('INVALID_STATE', 'Hanya reservasi berstatus menunggu yang dapat diputuskan.');
    }
    const cleanNote = String(note ?? '').trim();

    if (decision === 'reject') {
      if (cleanNote.length < RULES.MIN_NOTE) {
        return fail('VALIDATION', 'Alasan penolakan wajib diisi.', {
          errors: { note: `Alasan penolakan minimal ${RULES.MIN_NOTE} karakter.` },
        });
      }
      bookings.setStatus(db, id, 'rejected', cleanNote);
      bookings.addLog(db, { bookingId: id, actorId: actor.id, action: 'ditolak', note: cleanNote });
      return { ok: true, booking: bookings.find(db, id) };
    }

    // Cek ulang saat persetujuan: pastikan ruang masih aktif dan belum bentrok dengan reservasi lain.
    const room = rooms.find(db, b.room_id);
    if (!room || !room.active) {
      return fail('INVALID_STATE', 'Ruang sudah dinonaktifkan sehingga reservasi ini tidak dapat disetujui.');
    }
    const conflicts = findConflicts(db, {
      roomId: b.room_id, date: b.date, start: b.start_time, end: b.end_time, excludeId: id,
    });
    if (conflicts.length) {
      return fail('CONFLICT', 'Tidak dapat disetujui: ruang sudah punya reservasi disetujui pada jam yang sama.', {
        conflicts,
        alternatives: suggestAlternatives(db, {
          date: b.date, start: b.start_time, end: b.end_time, attendees: b.attendees, excludeRoomId: b.room_id,
        }),
      });
    }
    bookings.setStatus(db, id, 'approved', cleanNote || null);
    bookings.addLog(db, { bookingId: id, actorId: actor.id, action: 'disetujui', note: cleanNote || null });
    return { ok: true, booking: bookings.find(db, id) };
  });
}

// ---------- baca (dengan otorisasi) ----------
function getBooking(db, actor, id) {
  if (!isValidId(id)) return fail('NOT_FOUND', 'Reservasi tidak ditemukan.');
  const b = bookings.find(db, id);
  if (!b) return fail('NOT_FOUND', 'Reservasi tidak ditemukan.');
  if (actor.role !== 'pengelola' && b.user_id !== actor.id) {
    return fail('FORBIDDEN', 'Anda tidak berhak melihat reservasi ini.');
  }
  return { ok: true, booking: b, logs: bookings.logs(db, id) };
}

function listBookings(db, actor, { status = null, roomId = null, q = '' } = {}) {
  const allowed = ['pending', 'approved', 'rejected', 'cancelled'];
  const filter = allowed.includes(status) ? status : null;
  const validRoomId = Number.isInteger(roomId) && roomId >= 1 ? roomId : null;
  return bookings.list(db, {
    userId: actor.role === 'pengelola' ? null : actor.id,
    status: filter,
    roomId: validRoomId,
    q,
  });
}

function getBookingCounts(db, actor) {
  return bookings.countByStatus(db, { userId: actor.role === 'pengelola' ? null : actor.id });
}

/** Menyusun slot 30 menit sepanjang jam operasional untuk visualisasi ketersediaan (tanpa JS/inline style). */
function buildDaySlots(approved = [], pending = [], { date, now = new Date() } = {}) {
  const openMin = toMinutes(RULES.OPEN_TIME);
  const closeMin = toMinutes(RULES.CLOSE_TIME);
  const today = localDate(now);
  const nowTime = localTime(now);
  const maxDate = addDays(today, RULES.MAX_ADVANCE_DAYS);
  const slots = [];

  for (let m = openMin; m < closeMin; m += 30) {
    const start = fromMinutes(m);
    const end = fromMinutes(m + 30);
    const defaultEnd = fromMinutes(Math.min(m + 60, closeMin));
    const isBusy = approved.some((b) => b.start_time < end && b.end_time > start);
    const pendingCount = pending.filter((b) => b.start_time < end && b.end_time > start).length;
    const isPast = Boolean(date && (date < today || (date === today && start <= nowTime)));
    const isBeyond = Boolean(date && date > maxDate);
    let state = 'free';
    if (isBusy) state = 'busy';
    else if (pendingCount > 0) state = 'pending';
    slots.push({
      start,
      end,
      defaultEnd,
      state,
      pendingCount,
      bookable: !isBusy && !isPast && !isBeyond,
      isPast,
    });
  }
  return slots;
}

module.exports = {
  RULES,
  localDate,
  localTime,
  addDays,
  isRealDate,
  validateBookingInput,
  findConflicts,
  suggestAlternatives,
  createBooking,
  updateBooking,
  cancelBooking,
  decideBooking,
  getBooking,
  listBookings,
  getBookingCounts,
  buildDaySlots,
};
