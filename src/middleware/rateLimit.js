'use strict';

/** Pembatas percobaan login sederhana (dalam memori): max percobaan gagal per kunci dalam windowMs. */
function createLoginLimiter({ max = 5, windowMs = 15 * 60 * 1000, clock = () => Date.now() } = {}) {
  const hits = new Map();

  const live = (key) => {
    const entry = hits.get(key);
    if (entry && clock() - entry.first > windowMs) {
      hits.delete(key);
      return undefined;
    }
    return entry;
  };

  return {
    isBlocked: (key) => {
      const entry = live(key);
      return Boolean(entry && entry.count >= max);
    },
    fail: (key) => {
      const entry = live(key);
      if (entry) entry.count += 1;
      else hits.set(key, { count: 1, first: clock() });
    },
    reset: (key) => hits.delete(key),
  };
}

module.exports = { createLoginLimiter };
