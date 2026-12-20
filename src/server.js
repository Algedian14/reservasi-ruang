'use strict';
const crypto = require('crypto');
const config = require('./config');
const { openDb, migrate } = require('./db');
const { createApp } = require('./app');

let secret = config.sessionSecret;
if (!secret) {
  if (config.isProduction) {
    console.error('SESSION_SECRET wajib diisi saat NODE_ENV=production.');
    process.exit(1);
  }
  secret = crypto.randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET kosong: memakai rahasia acak sementara (sesi hilang saat server restart).');
}

const db = openDb(config.dbFile);
migrate(db);

const app = createApp({ db, sessionSecret: secret, secureCookie: config.isProduction });
app.listen(config.port, () => {
  console.log(`Reservasi Ruang berjalan di http://localhost:${config.port}`);
});
