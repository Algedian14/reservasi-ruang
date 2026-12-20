'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoginLimiter } = require('../src/middleware/rateLimit');

test('RL1 batas: setelah 5 kegagalan kunci diblokir, kunci lain tidak, dan blokir berakhir setelah jendela waktu', () => {
  let t = 0;
  const limiter = createLoginLimiter({ max: 5, windowMs: 1000, clock: () => t });
  for (let i = 0; i < 4; i += 1) limiter.fail('a');
  assert.equal(limiter.isBlocked('a'), false, 'percobaan ke-4 belum diblokir');
  limiter.fail('a');
  assert.equal(limiter.isBlocked('a'), true, 'percobaan ke-5 memicu blokir');
  assert.equal(limiter.isBlocked('b'), false, 'kunci lain tidak terpengaruh');
  t = 1001;
  assert.equal(limiter.isBlocked('a'), false, 'blokir berakhir setelah jendela waktu');
});

test('RL2 batas: login sukses mereset hitungan', () => {
  const limiter = createLoginLimiter({ max: 2 });
  limiter.fail('a');
  limiter.reset('a');
  limiter.fail('a');
  assert.equal(limiter.isBlocked('a'), false);
});
