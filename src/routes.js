'use strict';
const express = require('express');
const { requireLogin, requireRole } = require('./middleware/auth');
const authController = require('./controllers/authController');
const roomController = require('./controllers/roomController');
const bookingController = require('./controllers/bookingController');

module.exports = function buildRoutes(deps) {
  const router = express.Router();
  const auth = authController(deps);
  const room = roomController(deps);
  const booking = bookingController(deps);

  const pengelola = [requireLogin, requireRole('pengelola')];
  const mahasiswa = [requireLogin, requireRole('mahasiswa')];

  router.get('/', (req, res) => res.redirect(req.user ? '/bookings' : '/login'));

  // Autentikasi
  router.get('/login', auth.showLogin);
  router.post('/login', auth.login);
  router.get('/register', auth.showRegister);
  router.post('/register', auth.register);
  router.post('/logout', requireLogin, auth.logout);

  // Ruang: semua yang login boleh melihat; hanya pengelola yang boleh mengubah.
  router.get('/rooms', requireLogin, room.index);
  router.get('/rooms/new', ...pengelola, room.newForm);
  router.post('/rooms', ...pengelola, room.create);
  router.get('/rooms/:id', requireLogin, room.show);
  router.get('/rooms/:id/edit', ...pengelola, room.editForm);
  router.post('/rooms/:id', ...pengelola, room.update);
  router.post('/rooms/:id/delete', ...pengelola, room.destroy);

  // Reservasi: mahasiswa mengajukan/mengubah/membatalkan; pengelola memutuskan.
  router.get('/bookings', requireLogin, booking.index);
  router.get('/bookings/new', ...mahasiswa, booking.newForm);
  router.post('/bookings', ...mahasiswa, booking.create);
  router.get('/bookings/:id', requireLogin, booking.show);
  router.get('/bookings/:id/edit', ...mahasiswa, booking.editForm);
  router.post('/bookings/:id', ...mahasiswa, booking.update);
  router.post('/bookings/:id/cancel', ...mahasiswa, booking.cancel);
  router.post('/bookings/:id/decision', ...pengelola, booking.decide);

  return router;
};
