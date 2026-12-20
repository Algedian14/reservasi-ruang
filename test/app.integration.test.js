'use strict';
/**
 * Pengujian integrasi HTTP end-to-end (Express + EJS + sesi + CSRF).
 * Dilewati otomatis bila dependensi belum dipasang (jalankan `npm install` dahulu).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { NOW, TOMORROW, freshDb, makeUser, makeRoom, bookingInput } = require('./helpers');
const { createLoginLimiter } = require('../src/middleware/rateLimit');

let createApp = null;
try {
  require.resolve('express');
  require.resolve('ejs');
  require.resolve('express-session');
  ({ createApp } = require('../src/app'));
} catch {
  createApp = null;
}
const skip = createApp ? false : 'dependensi belum terpasang (npm install)';

/** Klien HTTP kecil dengan cookie jar dan pengambil token CSRF. */
function createClient(base) {
  let jar = {};
  async function request(path, { method = 'GET', form } = {}) {
    const headers = {};
    const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers.cookie = cookie;
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    const res = await fetch(base + path, { method, headers, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const idx = pair.indexOf('=');
      jar[pair.slice(0, idx)] = pair.slice(idx + 1);
    }
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  }
  async function csrfFrom(path) {
    const page = await request(path);
    const m = page.text.match(/name="_csrf" value="([^"]+)"/);
    assert.ok(m, `token CSRF tidak ditemukan di ${path}`);
    return m[1];
  }
  async function post(path, form, tokenPage) {
    return request(path, { method: 'POST', form: { ...form, _csrf: await csrfFrom(tokenPage) } });
  }
  async function login(user) {
    const res = await post('/login', { email: user.email, password: user.password }, '/login');
    assert.equal(res.status, 302, 'login harus berhasil');
    return res;
  }
  return { request, post, login, reset: () => { jar = {}; } };
}

async function setup() {
  const db = freshDb();
  const mhs = makeUser(db, { name: 'Mahasiswa Uji' });
  const other = makeUser(db, { name: 'Mahasiswa Lain' });
  const admin = makeUser(db, { name: 'Pengelola Uji', role: 'pengelola' });
  const room = makeRoom(db, { name: 'Ruang Integrasi', capacity: 10 });
  const app = createApp({ db, sessionSecret: 'rahasia-uji-bukan-produksi', now: () => NOW, loginLimiter: createLoginLimiter({ max: 5 }) });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, mhs, other, admin, room, base, close: () => new Promise((r) => server.close(r)) };
}

test('H1 akses tanpa login: halaman terlindungi dialihkan ke /login', { skip }, async () => {
  const env = await setup();
  try {
    const c = createClient(env.base);
    const res = await c.request('/bookings');
    assert.equal(res.status, 302);
    assert.equal(res.location, '/login');
  } finally { await env.close(); }
});

test('H2 CSRF: POST tanpa token ditolak 403; login salah 401 dengan pesan generik', { skip }, async () => {
  const env = await setup();
  try {
    const c = createClient(env.base);
    await c.request('/login'); // membuat sesi
    const noToken = await c.request('/login', { method: 'POST', form: { email: env.mhs.email, password: env.mhs.password } });
    assert.equal(noToken.status, 403);

    const wrong = await c.post('/login', { email: env.mhs.email, password: 'salah-total' }, '/login');
    assert.equal(wrong.status, 401);
    assert.match(wrong.text, /Email atau kata sandi salah/);
  } finally { await env.close(); }
});

test('H3 pembatas login: percobaan gagal berulang berujung 429', { skip }, async () => {
  const env = await setup();
  try {
    const c = createClient(env.base);
    let last;
    for (let i = 0; i < 6; i += 1) {
      last = await c.post('/login', { email: env.mhs.email, password: `salah-${i}` }, '/login');
    }
    assert.equal(last.status, 429);
  } finally { await env.close(); }
});

test('H4 otorisasi server: mahasiswa tidak dapat membuka form tambah ruang atau memutuskan reservasi', { skip }, async () => {
  const env = await setup();
  try {
    const c = createClient(env.base);
    await c.login(env.mhs);
    assert.equal((await c.request('/rooms/new')).status, 403);
    const created = await c.post('/bookings', bookingInput(env.room), '/bookings/new');
    assert.equal(created.status, 302);
    const id = created.location.split('/').pop();
    const decide = await c.post(`/bookings/${id}/decision`, { decision: 'approve' }, '/bookings/new');
    assert.equal(decide.status, 403);
  } finally { await env.close(); }
});

test('H5 registrasi mandiri tidak dapat mengangkat diri menjadi pengelola', { skip }, async () => {
  const env = await setup();
  try {
    const c = createClient(env.base);
    const reg = await c.post('/register', {
      name: 'Calon Penyusup', email: 'penyusup@example.test', password: 'Password123',
      password_confirm: 'Password123', role: 'pengelola',
    }, '/register');
    assert.equal(reg.status, 302);
    await c.login({ email: 'penyusup@example.test', password: 'Password123' });
    assert.equal((await c.request('/rooms/new')).status, 403);
  } finally { await env.close(); }
});

test('H6 alur utama: ajukan -> pengelola setujui -> mahasiswa melihat status; mahasiswa lain ditolak (403)', { skip }, async () => {
  const env = await setup();
  try {
    const student = createClient(env.base);
    await student.login(env.mhs);
    const created = await student.post('/bookings', bookingInput(env.room), '/bookings/new');
    assert.equal(created.status, 302);
    const id = created.location.split('/').pop();

    const admin = createClient(env.base);
    await admin.login(env.admin);
    const approve = await admin.post(`/bookings/${id}/decision`, { decision: 'approve', note: '' }, `/bookings/${id}`);
    assert.equal(approve.status, 302);

    const view = await student.request(`/bookings/${id}`);
    assert.equal(view.status, 200);
    assert.match(view.text, /Disetujui/);

    const stranger = createClient(env.base);
    await stranger.login(env.other);
    assert.equal((await stranger.request(`/bookings/${id}`)).status, 403);
  } finally { await env.close(); }
});

test('H7 bentrok: pengajuan pada slot yang sudah disetujui mendapat 409 dan saran ruang alternatif', { skip }, async () => {
  const env = await setup();
  try {
    const alt = makeRoom(env.db, { name: 'Ruang Alternatif', capacity: 20 });
    const student = createClient(env.base);
    await student.login(env.mhs);
    const first = await student.post('/bookings', bookingInput(env.room), '/bookings/new');
    const id = first.location.split('/').pop();
    const admin = createClient(env.base);
    await admin.login(env.admin);
    await admin.post(`/bookings/${id}/decision`, { decision: 'approve' }, `/bookings/${id}`);

    const clash = await student.post('/bookings', bookingInput(env.room, { date: TOMORROW }), '/bookings/new');
    assert.equal(clash.status, 409);
    assert.match(clash.text, /Jadwal bentrok/);
    assert.ok(clash.text.includes(alt.name));
  } finally { await env.close(); }
});

test('H8 XSS: keperluan berisi tag skrip ditampilkan sebagai teks (di-escape)', { skip }, async () => {
  const env = await setup();
  try {
    const c = createClient(env.base);
    await c.login(env.mhs);
    const payload = '<script>alert(1)</script> diskusi';
    const created = await c.post('/bookings', bookingInput(env.room, { purpose: payload }), '/bookings/new');
    assert.equal(created.status, 302);
    const view = await c.request(created.location);
    assert.ok(!view.text.includes('<script>alert(1)</script>'));
    assert.ok(view.text.includes('&lt;script&gt;'));
  } finally { await env.close(); }
});

test('H9 pengelola: konflik saat menyetujui tetap menampilkan detail reservasi dan saran ruang alternatif (409)', { skip }, async () => {
  const env = await setup();
  try {
    const alt = makeRoom(env.db, { name: 'Ruang Cadangan', capacity: 15 });
    const s1 = createClient(env.base);
    const s2 = createClient(env.base);
    await s1.login(env.mhs);
    await s2.login(env.other);
    const b1 = await s1.post('/bookings', bookingInput(env.room), '/bookings/new');
    const b2 = await s2.post('/bookings', bookingInput(env.room), '/bookings/new');
    const id1 = b1.location.split('/').pop();
    const id2 = b2.location.split('/').pop();

    const admin = createClient(env.base);
    await admin.login(env.admin);
    const ok = await admin.post(`/bookings/${id1}/decision`, { decision: 'approve' }, `/bookings/${id1}`);
    assert.equal(ok.status, 302);

    const clash = await admin.post(`/bookings/${id2}/decision`, { decision: 'approve' }, `/bookings/${id2}`);
    assert.equal(clash.status, 409);
    assert.match(clash.text, /Tidak dapat disetujui/);
    assert.match(clash.text, /Keputusan pengelola/);
    assert.ok(clash.text.includes(alt.name));
  } finally { await env.close(); }
});

test('H10 halaman ruang & daftar reservasi: tanggal kalender tidak valid fallback ke hari ini, slot visual tampil', { skip }, async () => {
  const env = await setup();
  try {
    const c = createClient(env.base);
    await c.login(env.mhs);
    const roomPage = await c.request(`/rooms/${env.room.id}?date=2026-02-31`);
    assert.equal(roomPage.status, 200);
    assert.match(roomPage.text, /slots-grid/);
    assert.match(roomPage.text, /21 Des 2026/);
    const listPage = await c.request('/bookings?q=tidak-ada-xyz');
    assert.equal(listPage.status, 200);
    assert.match(listPage.text, /Tidak ada reservasi yang cocok/);
  } finally { await env.close(); }
});
