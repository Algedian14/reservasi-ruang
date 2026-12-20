'use strict';

const BASE = `
  SELECT b.*, r.name AS room_name, r.location AS room_location, r.capacity AS room_capacity,
         u.name AS user_name, u.email AS user_email
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
  JOIN users u ON u.id = b.user_id`;

function find(db, id) {
  return db.prepare(`${BASE} WHERE b.id = ?`).get(id);
}

function list(db, { userId = null, status = null, roomId = null, q = '' } = {}) {
  const where = [];
  const params = [];
  if (userId !== null) { where.push('b.user_id = ?'); params.push(userId); }
  if (status) { where.push('b.status = ?'); params.push(status); }
  if (roomId !== null) { where.push('b.room_id = ?'); params.push(roomId); }
  const keyword = String(q || '').trim();
  if (keyword) {
    const like = `%${keyword}%`;
    where.push('(b.purpose LIKE ? OR r.name LIKE ? OR u.name LIKE ?)');
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return db.prepare(`${BASE} ${clause} ORDER BY b.date DESC, b.start_time DESC, b.id DESC`).all(...params);
}

function countByStatus(db, { userId = null } = {}) {
  const where = userId !== null ? 'WHERE user_id = ?' : '';
  const params = userId !== null ? [userId] : [];
  const rows = db
    .prepare(`SELECT status, COUNT(*) AS n FROM bookings ${where} GROUP BY status`)
    .all(...params);
  const counts = { all: 0, pending: 0, approved: 0, rejected: 0, cancelled: 0 };
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(counts, row.status)) {
      counts[row.status] = row.n;
      counts.all += row.n;
    }
  }
  return counts;
}

function approvedForRoomDate(db, roomId, date) {
  return db
    .prepare(
      `SELECT id, start_time, end_time FROM bookings
       WHERE room_id = ? AND date = ? AND status = 'approved' ORDER BY start_time`
    )
    .all(roomId, date);
}

function pendingForRoomDate(db, roomId, date) {
  return db
    .prepare(
      `SELECT start_time, end_time FROM bookings
       WHERE room_id = ? AND date = ? AND status = 'pending' ORDER BY start_time`
    )
    .all(roomId, date);
}

function approvedCountByRoomDate(db, date) {
  const rows = db
    .prepare(
      `SELECT room_id, COUNT(*) AS n FROM bookings
       WHERE date = ? AND status = 'approved' GROUP BY room_id`
    )
    .all(date);
  return Object.fromEntries(rows.map((r) => [r.room_id, r.n]));
}

function insert(db, v) {
  const info = db
    .prepare(
      `INSERT INTO bookings (user_id, room_id, date, start_time, end_time, attendees, purpose)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(v.user_id, v.room_id, v.date, v.start_time, v.end_time, v.attendees, v.purpose);
  return Number(info.lastInsertRowid);
}

function updateFields(db, id, v) {
  db.prepare(
    `UPDATE bookings SET room_id = ?, date = ?, start_time = ?, end_time = ?, attendees = ?, purpose = ?,
       updated_at = datetime('now') WHERE id = ?`
  ).run(v.room_id, v.date, v.start_time, v.end_time, v.attendees, v.purpose, id);
}

function setStatus(db, id, status, note = null) {
  db.prepare(
    `UPDATE bookings SET status = ?, decision_note = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(status, note, id);
}

function addLog(db, { bookingId, actorId, action, note = null }) {
  db.prepare('INSERT INTO booking_logs (booking_id, actor_id, action, note) VALUES (?, ?, ?, ?)').run(
    bookingId, actorId, action, note
  );
}

function logs(db, bookingId) {
  return db
    .prepare(
      `SELECT l.*, u.name AS actor_name FROM booking_logs l
       JOIN users u ON u.id = l.actor_id WHERE l.booking_id = ? ORDER BY l.id`
    )
    .all(bookingId);
}

module.exports = {
  find,
  list,
  countByStatus,
  approvedForRoomDate,
  pendingForRoomDate,
  approvedCountByRoomDate,
  insert,
  updateFields,
  setStatus,
  addLog,
  logs,
};
