'use strict';
const authService = require('../services/authService');
const rooms = require('../models/rooms');
const { RULES } = require('../services/bookingService');

module.exports = function authController({ db, loginLimiter }) {
  const loginView = (res, status, extra = {}) =>
    res.status(status).render('login', {
      title: 'Masuk',
      error: null,
      values: {},
      roomCount: rooms.list(db, { onlyActive: true }).length,
      rules: RULES,
      ...extra,
    });

  return {
    showLogin(req, res) {
      if (req.user) return res.redirect('/bookings');
      return loginView(res, 200);
    },

    login(req, res) {
      const email = String((req.body && req.body.email) || '').trim().toLowerCase();
      const key = `${req.ip}|${email}`;

      if (loginLimiter.isBlocked(key)) {
        return loginView(res, 429, {
          error: 'Terlalu banyak percobaan gagal. Coba lagi beberapa menit lagi.',
          values: { email },
        });
      }

      const user = authService.authenticate(db, email, req.body && req.body.password);
      if (!user) {
        loginLimiter.fail(key);
        return loginView(res, 401, { error: 'Email atau kata sandi salah.', values: { email } });
      }

      loginLimiter.reset(key);
      // Buat sesi baru setelah login untuk mencegah session fixation.
      return req.session.regenerate((err) => {
        if (err) throw err;
        req.session.userId = user.id;
        req.session.flash = { type: 'ok', message: `Selamat datang, ${user.name}.` };
        req.session.save(() => res.redirect('/bookings'));
      });
    },

    logout(req, res) {
      req.session.destroy(() => res.redirect('/login'));
    },

    showRegister(req, res) {
      if (req.user) return res.redirect('/bookings');
      return res.render('register', { title: 'Daftar', errors: {}, values: {} });
    },

    register(req, res) {
      const result = authService.register(db, req.body || {});
      if (!result.ok) {
        return res.status(422).render('register', { title: 'Daftar', errors: result.errors, values: result.values });
      }
      req.session.flash = { type: 'ok', message: 'Registrasi berhasil. Silakan masuk.' };
      return res.redirect('/login');
    },
  };
};
