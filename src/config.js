'use strict';
const path = require('path');

module.exports = {
  port: Number(process.env.PORT) || 3000,
  dbFile: process.env.DB_FILE || path.join(__dirname, '..', 'data', 'app.db'),
  sessionSecret: process.env.SESSION_SECRET || '',
  isProduction: process.env.NODE_ENV === 'production',
};
