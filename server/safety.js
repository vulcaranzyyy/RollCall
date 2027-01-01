// Passwords, sign-ins, signed QR codes and the brake on guessing.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// scrypt as OWASP advises for 16 MB of memory. The numbers stand in every stored password, so they can be raised later.
const COST = { N: 16384, r: 8, p: 5 };
const KEY_BYTES = 32;
const DAY_MS = 86400000;
const QR_FRESH_MS = 2 * 60 * 1000;
const QR_PREFIX = 'MISDINAR2';
const SESSION_DAYS = { supervisor: 60 };
const CHILD_SESSION_DAYS = 180;
const PHONES_PER_ACCOUNT = 10;

export const isSame = (a, b) => {
  const [left, right] = [a, b].map((text) => createHash('sha256').update(String(text ?? '')).digest());
  return timingSafeEqual(left, right);
};
const digest = (text) => createHash('sha256').update(text).digest('base64url');
export const fingerprint = digest;

const derive = (text, salt, { N, r, p }) => scryptSync(text.normalize('NFKC'), Buffer.from(salt, 'base64url'), KEY_BYTES, { N, r, p, maxmem: 64 * 1024 * 1024 }).toString('base64url');
export function hashPassword(text, cost = COST) {
  const salt = randomBytes(16).toString('base64url');
  return ['scrypt', cost.N, cost.r, cost.p, salt, derive(text, salt, cost)].join('$');
}
const NOBODY = `scrypt$${COST.N}$${COST.r}$${COST.p}$AAAAAAAAAAAAAAAAAAAAAA$none`;
/** Works just as long when there is no such user, so the time says nothing either. */
export function matchesPassword(user, text) {
  const stored = user?.username && user.password ? user.password : NOBODY;
  const [, N, r, p, salt, key] = stored.split('$');
  return isSame(derive(text, salt, { N: Number(N), r: Number(r), p: Number(p) }), key) && stored !== NOBODY;
}

/** A secret that is made once, inside the database, and never leaves it. */
export function secretOf(sql, name) {
  sql('INSERT INTO secrets (name, value) VALUES (?, ?) ON CONFLICT (name) DO NOTHING', name, randomBytes(32).toString('base64url'));
  return sql('SELECT value FROM secrets WHERE name = ?', name)[0].value;
}

/** The QR of a child: who, when, and a signature that only this server can make. */
export function qrCodes(secret) {
  const sign = (id, stamp) => createHmac('sha256', secret).update(`${id}|${stamp}`).digest('base64url').slice(0, 27);
  return {
    write(id) {
      const stamp = Math.floor(Date.now() / 1000).toString(36);
      return [QR_PREFIX, id, stamp, sign(id, stamp)].join('|');
    },
    read(text) {
      const [prefix, id, stamp, signature, extra] = String(text).split('|');
      if (prefix !== QR_PREFIX || !id || !/^[0-9a-z]{1,9}$/.test(stamp || '') || !signature || extra !== undefined) return { error: 'qr_unknown' };
      if (!isSame(signature, sign(id, stamp))) return { error: 'qr_unknown' };
      return Math.abs(Date.now() - parseInt(stamp, 36) * 1000) > QR_FRESH_MS ? { error: 'qr_old' } : { id };
    },
  };
}

/** Sign-ins. The phone holds a random token, the database only its hash. */
export function createSessions(sql) {
  const daysFor = (role) => (SESSION_DAYS[role] || CHILD_SESSION_DAYS);
  return {
    open(user) {
      const token = randomBytes(32).toString('base64url');
      sql('DELETE FROM sessions WHERE expires < ?', Date.now());
      sql('DELETE FROM sessions WHERE user_id = ? AND hash NOT IN (SELECT hash FROM sessions WHERE user_id = ? ORDER BY expires DESC, rowid DESC LIMIT ?)', user.id, user.id, PHONES_PER_ACCOUNT - 1);
      sql('INSERT INTO sessions (hash, user_id, expires) VALUES (?, ?, ?)', digest(token), user.id, Date.now() + daysFor(user.role) * DAY_MS);
      return token;
    },
    find(token) {
      if (!token) return null;
      const [row] = sql('SELECT hash, user_id, expires FROM sessions WHERE hash = ? AND expires > ?', digest(token), Date.now());
      return row || null;
    },
    /** Moves the end forward, at most once a day. Says whether the phone needs a new cookie. */
    extend(session, role) {
      const expires = Date.now() + daysFor(role) * DAY_MS;
      if (expires - session.expires < DAY_MS) return false;
      sql('UPDATE sessions SET expires = ? WHERE hash = ?', expires, session.hash);
      return true;
    },
    close: (hash) => sql('DELETE FROM sessions WHERE hash = ?', hash),
    closeAll: (userId, exceptHash = '') => sql('DELETE FROM sessions WHERE user_id = ? AND hash <> ?', userId, exceptHash),
    seconds: (role) => daysFor(role) * 86400,
  };
}

/** An IPv6 phone or home owns a whole range of addresses, so only the first 56 bits count. */
export function placeOf(address) {
  if (!address.includes(':')) return address;
  const [left, right = []] = address.toLowerCase().split('::').map((half) => half.split(':').filter(Boolean));
  const groups = address.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return groups.slice(0, 4).map((group) => group.padStart(4, '0')).join('').slice(0, 14);
}

/** Counts per key until a moment, for example wrong passwords in a quarter of an hour. */
export function createBrake(sql) {
  return {
    isFull: ([key, most]) => (sql('SELECT count FROM tries WHERE key = ? AND until > ?', key, Date.now())[0]?.count || 0) >= most,
    count([key, , ms]) {
      const now = Date.now();
      sql('DELETE FROM tries WHERE until <= ?', now);
      sql('INSERT INTO tries (key, count, until) VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET count = count + 1', key, now + ms);
    },
    clear: ([key]) => sql('DELETE FROM tries WHERE key = ?', key),
    clearLogins: (name) => sql("DELETE FROM tries WHERE key IN (?, ?, ?) OR (key LIKE 'login %' AND substr(key, ?) = ?)", `login ${name}`, `all ${name}`, `in ${name}`, -name.length - 1, ` ${name}`),
  };
}
