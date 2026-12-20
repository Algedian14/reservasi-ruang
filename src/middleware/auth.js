'use strict';
const users = require('../models/users');

/** Memuat pengguna dari sesi pada setiap permintaan (peran selalu diambil dari DB, bukan dari cookie). */
function attachUser(db) {
  return (req, res, next) => {
    req.user = null;
    if (req.session && req.session.userId) {
      const user = users.findById(db, req.session.userId);
      if (user) req.user = user;
      else delete req.session.userId;
    }
    res.locals.user = req.user;
    next();
  };
}

function requireLogin(req, res, next) {
  if (req.user) return next();
  return res.redirect('/login');
}

function requireRole(role) {
  return (req, res, next) => {
    if (req.user && req.user.role === role) return next();
    return res.status(403).render('error', {
      title: 'Akses ditolak',
      message: 'Anda tidak memiliki izin untuk membuka halaman atau tindakan ini.',
    });
  };
}

module.exports = { attachUser, requireLogin, requireRole };
