'use strict';
const crypto = require('crypto');

/** Token CSRF per sesi; wajib ada di field tersembunyi `_csrf` pada setiap permintaan non-GET. */
function csrfProtection(req, res, next) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.locals.csrfToken = req.session.csrf;

  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const sent = Buffer.from(String((req.body && req.body._csrf) || ''));
  const real = Buffer.from(req.session.csrf);
  if (sent.length === real.length && crypto.timingSafeEqual(sent, real)) return next();

  return res.status(403).render('error', {
    title: 'Permintaan ditolak',
    message: 'Token keamanan tidak valid. Muat ulang halaman lalu coba lagi.',
  });
}

module.exports = { csrfProtection };
