'use strict';

function create(db, { name, email, passwordHash, role }) {
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name, String(email).toLowerCase(), passwordHash, role);
  return Number(info.lastInsertRowid);
}

/** Termasuk password_hash; hanya untuk proses login. */
function findByEmail(db, email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
}

/** Tanpa password_hash; aman dipakai sebagai req.user. */
function findById(db, id) {
  return db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(id);
}

module.exports = { create, findByEmail, findById };
