'use strict';
const rooms = require('../models/rooms');
const bookings = require('../models/bookings');
const roomService = require('../services/roomService');
const { localDate, addDays, isRealDate, buildDaySlots, RULES } = require('../services/bookingService');

const STATUS = { VALIDATION: 422, FORBIDDEN: 403, NOT_FOUND: 404 };
const parseId = (v) => (/^\d+$/.test(String(v)) ? Number(v) : NaN);

module.exports = function roomController({ db }) {
  const sendFailure = (res, result) =>
    res.status(STATUS[result.code] || 400).render('error', { title: 'Gagal', message: result.message });

  return {
    index(req, res) {
      const isAdmin = req.user.role === 'pengelola';
      const today = localDate(req.app.get('now')());
      const roomList = rooms.list(db, { onlyActive: !isAdmin });
      const todayCounts = bookings.approvedCountByRoomDate(db, today);
      res.render('rooms/index', {
        title: 'Ruang',
        rooms: roomList,
        today,
        todayCounts,
        rules: RULES,
      });
    },

    show(req, res) {
      const id = parseId(req.params.id);
      const room = Number.isNaN(id) ? undefined : rooms.find(db, id);
      if (!room || (!room.active && req.user.role !== 'pengelola')) {
        return res.status(404).render('error', { title: 'Tidak ditemukan', message: 'Ruang tidak ditemukan.' });
      }
      const now = req.app.get('now')();
      const today = localDate(now);
      const tomorrow = addDays(today, 1);
      const maxDate = addDays(today, RULES.MAX_ADVANCE_DAYS);
      const wanted = String(req.query.date || '');
      const date = isRealDate(wanted) ? wanted : today;
      const busy = bookings.approvedForRoomDate(db, room.id, date);
      const pending = bookings.pendingForRoomDate(db, room.id, date);
      return res.render('rooms/show', {
        title: room.name,
        room,
        date,
        today,
        tomorrow,
        maxDate,
        rules: RULES,
        busy,
        pendingCount: pending.length,
        slots: buildDaySlots(busy, pending, { date, now }),
      });
    },

    newForm(req, res) {
      res.render('rooms/form', {
        title: 'Tambah ruang', room: null, action: '/rooms', errors: {},
        values: { name: '', location: '', capacity: '', facilities: '', active: 1 },
      });
    },

    create(req, res) {
      const result = roomService.createRoom(db, req.user, req.body || {});
      if (!result.ok) {
        if (result.code !== 'VALIDATION') return sendFailure(res, result);
        return res.status(422).render('rooms/form', {
          title: 'Tambah ruang', room: null, action: '/rooms', errors: result.errors, values: result.values,
        });
      }
      req.session.flash = { type: 'ok', message: 'Ruang berhasil ditambahkan.' };
      return res.redirect('/rooms');
    },

    editForm(req, res) {
      const id = parseId(req.params.id);
      const room = Number.isNaN(id) ? undefined : rooms.find(db, id);
      if (!room) return res.status(404).render('error', { title: 'Tidak ditemukan', message: 'Ruang tidak ditemukan.' });
      return res.render('rooms/form', {
        title: 'Ubah ruang', room, action: `/rooms/${room.id}`, errors: {}, values: room,
      });
    },

    update(req, res) {
      const id = parseId(req.params.id);
      const result = roomService.updateRoom(db, req.user, id, req.body || {});
      if (!result.ok) {
        if (result.code !== 'VALIDATION') return sendFailure(res, result);
        return res.status(422).render('rooms/form', {
          title: 'Ubah ruang', room: { id }, action: `/rooms/${id}`, errors: result.errors, values: result.values,
        });
      }
      req.session.flash = { type: 'ok', message: 'Ruang berhasil diperbarui.' };
      return res.redirect('/rooms');
    },

    destroy(req, res) {
      const result = roomService.deleteRoom(db, req.user, parseId(req.params.id));
      if (!result.ok) return sendFailure(res, result);
      req.session.flash = {
        type: 'ok',
        message: result.deactivated
          ? 'Ruang memiliki riwayat reservasi sehingga dinonaktifkan, bukan dihapus.'
          : 'Ruang berhasil dihapus.',
      };
      return res.redirect('/rooms');
    },
  };
};
