'use strict';
const path = require('path');
const express = require('express');
const session = require('express-session');
const { attachUser } = require('./middleware/auth');
const { csrfProtection } = require('./middleware/csrf');
const { createLoginLimiter } = require('./middleware/rateLimit');
const buildRoutes = require('./routes');

const STATUS_LABEL = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', cancelled: 'Dibatalkan' };
const ACTION_LABEL = {
  dibuat: 'Pengajuan dibuat',
  diubah: 'Pengajuan diperbarui',
  disetujui: 'Disetujui pengelola',
  ditolak: 'Ditolak pengelola',
  dibatalkan: 'Dibatalkan pemohon',
};
const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return String(dateStr || '');
  const monthIdx = Number(m[2]) - 1;
  return `${Number(m[3])} ${MONTHS_ID[monthIdx] || m[2]} ${m[1]}`;
}

function formatDateTime(ts) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(String(ts || ''));
  if (!m) return String(ts || '');
  return `${formatDate(`${m[1]}-${m[2]}-${m[3]}`)}, ${m[4]} UTC`;
}

function splitFacilities(text) {
  return String(text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Pabrik aplikasi (dependency injection) sehingga mudah diuji:
 * basis data, waktu ("now"), dan pembatas login dapat diganti pada pengujian.
 */
function createApp({
  db,
  sessionSecret,
  secureCookie = false,
  loginLimiter = createLoginLimiter(),
  now = () => new Date(),
}) {
  if (!sessionSecret) throw new Error('sessionSecret wajib diisi');

  const app = express();
  app.disable('x-powered-by');
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.set('now', now);

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self'; script-src 'none'; form-action 'self'; frame-ancestors 'none'",
    });
    // Nilai bawaan untuk semua tampilan (termasuk halaman galat).
    res.locals.user = null;
    res.locals.csrfToken = '';
    res.locals.flash = null;
    res.locals.currentPath = req.path;
    res.locals.statusLabel = (s) => STATUS_LABEL[s] || s;
    res.locals.actionLabel = (a) => ACTION_LABEL[a] || a;
    res.locals.formatDate = formatDate;
    res.locals.formatDateTime = formatDateTime;
    res.locals.splitFacilities = splitFacilities;
    next();
  });

  app.use(express.urlencoded({ extended: false, limit: '20kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use(
    session({
      name: 'sid',
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: 'lax', secure: secureCookie, maxAge: 1000 * 60 * 60 * 8 },
    })
  );

  app.use(attachUser(db));
  app.use(csrfProtection);

  // Flash message sekali tampil.
  app.use((req, res, next) => {
    if (req.session.flash) {
      res.locals.flash = req.session.flash;
      delete req.session.flash;
    }
    next();
  });

  app.use(buildRoutes({ db, loginLimiter }));

  app.use((req, res) =>
    res.status(404).render('error', { title: 'Tidak ditemukan', message: 'Halaman tidak ditemukan.' })
  );

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).render('error', {
      title: 'Terjadi kesalahan',
      message: status === 500 ? 'Terjadi kesalahan pada server.' : 'Permintaan tidak dapat diproses.',
    });
  });

  return app;
}

module.exports = { createApp };
