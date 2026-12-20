'use strict';
const rooms = require('../models/rooms');
const bookingService = require('../services/bookingService');

const STATUS = { VALIDATION: 422, CONFLICT: 409, FORBIDDEN: 403, NOT_FOUND: 404, INVALID_STATE: 409 };
const parseId = (v) => (/^\d+$/.test(String(v)) ? Number(v) : NaN);

module.exports = function bookingController({ db }) {
  const nowOf = (req) => req.app.get('now')();

  const errorPage = (res, result) =>
    res.status(STATUS[result.code] || 400).render('error', { title: 'Gagal', message: result.message });

  // Angka yang gagal diparse (NaN) ditampilkan sebagai kolom kosong, bukan "NaN".
  const cleanValues = (values) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'number' && Number.isNaN(v) ? '' : v]));

  const renderForm = (req, res, status, { booking = null, values: rawValues, result = {} }) => {
    const values = cleanValues(rawValues);
    const today = bookingService.localDate(nowOf(req));
    return res.status(status).render('bookings/form', {
      title: booking ? 'Ubah reservasi' : 'Ajukan reservasi',
      booking,
      action: booking ? `/bookings/${booking.id}` : '/bookings',
      rooms: rooms.list(db, { onlyActive: true }),
      today,
      maxDate: bookingService.addDays(today, bookingService.RULES.MAX_ADVANCE_DAYS),
      rules: bookingService.RULES,
      values,
      errors: result.errors || {},
      message: result.message || null,
      conflicts: result.conflicts || [],
      alternatives: result.alternatives || [],
    });
  };

  const renderShow = (req, res, status, detail, extra = {}) => {
    const b = detail.booking;
    let conflicts = extra.conflicts || [];
    let alternatives = extra.alternatives || [];
    if (req.user.role === 'pengelola' && b.status === 'pending' && !extra.conflicts) {
      conflicts = bookingService.findConflicts(db, {
        roomId: b.room_id, date: b.date, start: b.start_time, end: b.end_time, excludeId: b.id,
      });
      if (conflicts.length) {
        alternatives = bookingService.suggestAlternatives(db, {
          date: b.date, start: b.start_time, end: b.end_time, attendees: b.attendees, excludeRoomId: b.room_id,
        });
      }
    }
    return res.status(status).render('bookings/show', {
      title: `Reservasi #${b.id}`,
      booking: b,
      logs: detail.logs,
      errors: {},
      note: '',
      decisionError: null,
      conflicts,
      alternatives,
      ...extra,
    });
  };

  return {
    index(req, res) {
      const status = String(req.query.status || '');
      const filter = ['pending', 'approved', 'rejected', 'cancelled'].includes(status) ? status : '';
      const rawRoom = String(req.query.room_id || '');
      const roomId = /^\d+$/.test(rawRoom) ? Number(rawRoom) : null;
      const q = String(req.query.q || '').trim().slice(0, 80);
      res.render('bookings/index', {
        title: 'Reservasi',
        bookings: bookingService.listBookings(db, req.user, { status: filter, roomId, q }),
        counts: bookingService.getBookingCounts(db, req.user),
        rooms: rooms.list(db, { onlyActive: req.user.role !== 'pengelola' }),
        filter,
        roomFilter: roomId ? String(roomId) : '',
        q,
      });
    },

    newForm(req, res) {
      // Nilai awal boleh diisi dari query (mis. dari saran ruang alternatif); tetap divalidasi saat POST.
      const q = (k) => String(req.query[k] || '').slice(0, 200);
      const values = {
        room_id: q('room_id'), date: q('date'), start_time: q('start_time'), end_time: q('end_time'),
        attendees: q('attendees'), purpose: q('purpose'),
      };
      renderForm(req, res, 200, { values });
    },

    create(req, res) {
      const result = bookingService.createBooking(db, req.user, req.body || {}, nowOf(req));
      if (!result.ok) {
        if (!['VALIDATION', 'CONFLICT'].includes(result.code)) return errorPage(res, result);
        return renderForm(req, res, STATUS[result.code], { values: result.values, result });
      }
      req.session.flash = { type: 'ok', message: 'Pengajuan terkirim dan menunggu persetujuan pengelola.' };
      return res.redirect(`/bookings/${result.booking.id}`);
    },

    show(req, res) {
      const result = bookingService.getBooking(db, req.user, parseId(req.params.id));
      if (!result.ok) return errorPage(res, result);
      return renderShow(req, res, 200, result);
    },

    editForm(req, res) {
      const result = bookingService.getBooking(db, req.user, parseId(req.params.id));
      if (!result.ok) return errorPage(res, result);
      const b = result.booking;
      if (b.user_id !== req.user.id) return errorPage(res, { code: 'FORBIDDEN', message: 'Anda bukan pemilik reservasi ini.' });
      if (b.status !== 'pending') {
        return errorPage(res, { code: 'INVALID_STATE', message: 'Hanya reservasi berstatus menunggu yang dapat diubah.' });
      }
      return renderForm(req, res, 200, { booking: b, values: b });
    },

    update(req, res) {
      const id = parseId(req.params.id);
      const result = bookingService.updateBooking(db, req.user, id, req.body || {}, nowOf(req));
      if (!result.ok) {
        if (!['VALIDATION', 'CONFLICT'].includes(result.code)) return errorPage(res, result);
        return renderForm(req, res, STATUS[result.code], { booking: { id }, values: result.values, result });
      }
      req.session.flash = { type: 'ok', message: 'Reservasi diperbarui.' };
      return res.redirect(`/bookings/${id}`);
    },

    cancel(req, res) {
      const result = bookingService.cancelBooking(db, req.user, parseId(req.params.id));
      if (!result.ok) return errorPage(res, result);
      req.session.flash = { type: 'ok', message: 'Reservasi dibatalkan.' };
      return res.redirect(`/bookings/${result.booking.id}`);
    },

    decide(req, res) {
      const id = parseId(req.params.id);
      const decision = req.body && req.body.decision;
      const note = req.body && req.body.note;
      const result = bookingService.decideBooking(db, req.user, id, decision, note);
      if (!result.ok) {
        if (['VALIDATION', 'CONFLICT', 'INVALID_STATE'].includes(result.code)) {
          const detail = bookingService.getBooking(db, req.user, id);
          if (detail.ok) {
            return renderShow(req, res, STATUS[result.code] || 400, detail, {
              errors: result.errors || {},
              note: note || '',
              decisionError: result.message,
              conflicts: result.conflicts || [],
              alternatives: result.alternatives || [],
            });
          }
        }
        return errorPage(res, result);
      }
      req.session.flash = {
        type: 'ok',
        message: result.booking.status === 'approved' ? 'Reservasi disetujui.' : 'Reservasi ditolak.',
      };
      return res.redirect(`/bookings/${id}`);
    },
  };
};
