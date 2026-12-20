'use strict';
const users = require('../models/users');
const { hashPassword, verifyPassword } = require('../lib/password');

// Hash tiruan agar waktu respons login tidak membocorkan apakah email terdaftar.
const DUMMY_HASH = hashPassword('dummy-password-untuk-timing');

/** Registrasi mandiri: peran SELALU mahasiswa (input peran dari klien diabaikan). */
function register(db, input) {
  const name = String(input.name ?? '').trim();
  const email = String(input.email ?? '').trim().toLowerCase();
  const password = String(input.password ?? '');
  const confirm = String(input.password_confirm ?? '');
  const errors = {};

  if (name.length < 2 || name.length > 80) errors.name = 'Nama 2-80 karakter.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) errors.email = 'Email tidak valid.';
  if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.password = 'Kata sandi minimal 8 karakter dan mengandung huruf serta angka.';
  }
  if (password !== confirm) errors.password_confirm = 'Konfirmasi kata sandi tidak sama.';
  if (!errors.email && users.findByEmail(db, email)) errors.email = 'Email sudah terdaftar.';

  if (Object.keys(errors).length) return { ok: false, errors, values: { name, email } };

  const id = users.create(db, { name, email, passwordHash: hashPassword(password), role: 'mahasiswa' });
  return { ok: true, user: users.findById(db, id) };
}

/** Mengembalikan user (tanpa hash) atau null. */
function authenticate(db, email, password) {
  const row = users.findByEmail(db, String(email ?? '').trim());
  const ok = verifyPassword(String(password ?? ''), row ? row.password_hash : DUMMY_HASH);
  return row && ok ? users.findById(db, row.id) : null;
}

module.exports = { register, authenticate };
