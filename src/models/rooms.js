'use strict';

function list(db, { onlyActive = false } = {}) {
  const where = onlyActive ? 'WHERE active = 1' : '';
  return db.prepare(`SELECT * FROM rooms ${where} ORDER BY name`).all();
}

function find(db, id) {
  return db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
}

function findByName(db, name) {
  return db.prepare('SELECT * FROM rooms WHERE lower(name) = lower(?)').get(name);
}

function create(db, { name, location, capacity, facilities = '', active = 1 }) {
  const info = db
    .prepare('INSERT INTO rooms (name, location, capacity, facilities, active) VALUES (?, ?, ?, ?, ?)')
    .run(name, location, capacity, facilities, active ? 1 : 0);
  return Number(info.lastInsertRowid);
}

function update(db, id, { name, location, capacity, facilities, active }) {
  db.prepare(
    'UPDATE rooms SET name = ?, location = ?, capacity = ?, facilities = ?, active = ? WHERE id = ?'
  ).run(name, location, capacity, facilities, active ? 1 : 0, id);
}

function remove(db, id) {
  db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
}

function countBookings(db, id) {
  return db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE room_id = ?').get(id).n;
}

module.exports = { list, find, findByName, create, update, remove, countBookings };
