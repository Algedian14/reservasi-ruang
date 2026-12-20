'use strict';
const rooms = require('../models/rooms');

const fail = (code, message, extra = {}) => ({ ok: false, code, message, ...extra });

function validateRoom(db, input, selfId = null) {
  const errors = {};
  const capacityRaw = String(input.capacity ?? '').trim();
  const value = {
    name: String(input.name ?? '').trim(),
    location: String(input.location ?? '').trim(),
    capacity: /^\d+$/.test(capacityRaw) ? Number(capacityRaw) : NaN,
    facilities: String(input.facilities ?? '').trim(),
    active: input.active === '1' || input.active === 'on' || input.active === true ? 1 : 0,
  };
  if (value.name.length < 2 || value.name.length > 60) errors.name = 'Nama ruang 2-60 karakter.';
  if (value.location.length < 2 || value.location.length > 80) errors.location = 'Lokasi 2-80 karakter.';
  if (Number.isNaN(value.capacity) || value.capacity < 1 || value.capacity > 500) {
    errors.capacity = 'Kapasitas 1-500 (angka bulat).';
  }
  if (value.facilities.length > 200) errors.facilities = 'Fasilitas maksimal 200 karakter.';
  if (!errors.name) {
    const same = rooms.findByName(db, value.name);
    if (same && same.id !== selfId) errors.name = 'Nama ruang sudah dipakai.';
  }
  return { errors, value };
}

const requirePengelola = (actor) =>
  actor && actor.role === 'pengelola' ? null : fail('FORBIDDEN', 'Hanya pengelola yang dapat mengelola ruang.');

function createRoom(db, actor, input) {
  const denied = requirePengelola(actor);
  if (denied) return denied;
  const { errors, value } = validateRoom(db, input);
  if (Object.keys(errors).length) return fail('VALIDATION', 'Input tidak valid.', { errors, values: value });
  return { ok: true, room: rooms.find(db, rooms.create(db, value)) };
}

function updateRoom(db, actor, id, input) {
  const denied = requirePengelola(actor);
  if (denied) return denied;
  if (!Number.isInteger(id) || id < 1 || !rooms.find(db, id)) return fail('NOT_FOUND', 'Ruang tidak ditemukan.');
  const { errors, value } = validateRoom(db, input, id);
  if (Object.keys(errors).length) return fail('VALIDATION', 'Input tidak valid.', { errors, values: value });
  rooms.update(db, id, value);
  return { ok: true, room: rooms.find(db, id) };
}

/** Ruang yang sudah punya riwayat reservasi dinonaktifkan (bukan dihapus) agar riwayat tetap utuh. */
function deleteRoom(db, actor, id) {
  const denied = requirePengelola(actor);
  if (denied) return denied;
  const room = Number.isInteger(id) && id >= 1 ? rooms.find(db, id) : undefined;
  if (!room) return fail('NOT_FOUND', 'Ruang tidak ditemukan.');
  if (rooms.countBookings(db, id) > 0) {
    rooms.update(db, id, { ...room, active: 0 });
    return { ok: true, deactivated: true };
  }
  rooms.remove(db, id);
  return { ok: true, deactivated: false };
}

module.exports = { validateRoom, createRoom, updateRoom, deleteRoom };
