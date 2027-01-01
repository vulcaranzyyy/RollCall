// One request in, one answer out: who is asking, may they, run the rule, store what changed, say which phones need to hear it.
// Everything here runs without waiting, so two phones can never change the same thing at the same moment.
import { createHmac, randomBytes } from 'node:crypto';
import { ActionError, createActions, need, needPassword, publicUser, READS } from '../js/actions.js';
import { whoLogsIn } from '../js/people.js';
import { cleanBody } from '../js/shapes.js';
import { changedParts, loadData, SCHEMA, storeParts } from './store.js';
import { createBrake, createSessions, fingerprint, hashPassword, isSame, matchesPassword, qrCodes, secretOf } from './safety.js';

const MINUTE_MS = 60000;
const DAY_MS = 86400000;
const STATUS = { login_required: 401, forbidden: 403, too_many_tries: 429 };
const JPEG = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;
// All phones in the church may share one address, so the limits per address are wide and the ones per account narrow.
const ASKS_PER_HOUR = 30;
const ASKS_PER_DAY = 200;
const FREE_TRIES = 3;
const GUESS_ERRORS = new Set(['invalid_credentials', 'incorrect_password', 'setup_code_wrong']);

/**
 * Wrong guesses as [key, most, for how long, own]. Any full one stops the action before a password is even checked.
 * With `own`, the limit leaves alone whoever has hardly guessed themself: else a stranger could lock an account by guessing at it.
 */
function limitsFor(action, body, user, place, isChild) {
  const quarter = 15 * MINUTE_MS;
  if (action === 'login') {
    const name = String(body.username).slice(0, 64);
    const own = `login ${place} ${name}`;
    const limits = [[own, 10, quarter], [`login ${name}`, 100, DAY_MS, own], [`login ${place}`, 200, quarter], [`day ${place}`, 1000, DAY_MS]];
    // A child's password is short, so many addresses together may not go on for ever. One or two cannot reach this.
    return isChild ? [...limits, [`all ${name}`, 2500, DAY_MS]] : limits;
  }
  if (action === 'change_password' && user) return [[`old ${user.id}`, 10, quarter]];
  return action === 'setup' ? [[`setup ${place}`, 10, quarter]] : [];
}

/** What succeeds but costs a lot, such as checking a password, is counted too: it may not eat the day's room in the database. */
function quotaFor(action, body, user, place) {
  if (action === 'login') return [[`in ${body.username}`, 40, DAY_MS]];
  if (action === 'ask_account') return [[`ask ${place}`, ASKS_PER_HOUR, 60 * MINUTE_MS], ['asks', ASKS_PER_DAY, DAY_MS]];
  return user && (action === 'change_password' || action === 'update_profile') ? [[`own ${user.id}`, 30, DAY_MS]] : [];
}

/** Naming petugas concerns only the children named. Null when a Misa besar itself is new, gone or moved: that changes the schedule of everybody. */
function renamedOfficers(before, after) {
  const old = new Map(before.map((mass) => [mass.id, mass]));
  const isSame = before.length === after.length && after.every((mass) => ['name', 'day', 'time', 'site'].every((key) => old.get(mass.id)?.[key] === mass[key]));
  if (!isSame) return null;
  return after.flatMap(({ id, participant_ids: now }) => {
    const then = old.get(id).participant_ids;
    return [...now.filter((child) => !then.includes(child)), ...then.filter((child) => !now.includes(child))];
  });
}

/** Staff changes concern the pengurus; one child's row concerns that child and their PIC; the schedule concerns everybody. */
function listenersOf(parts, before, after) {
  const kinds = new Set(parts.map(([kind]) => kind));
  const renamed = kinds.has('specials') ? renamedOfficers(before.specials, after.specials) : [];
  const isForAll = !renamed || ['terms', 'overrides', 'groups_since'].some((kind) => kinds.has(kind));
  const children = new Set([...(renamed || []), ...parts.flatMap(([kind, key, rows]) => {
    if (kind === 'claims' || kind === 'thanks' || kind === 'users') return [key];
    if (kind !== 'attendance') return [];
    const old = new Set(before.attendance);
    const now = new Set(after.attendance);
    return [...(rows || []).filter((row) => !old.has(row)), ...before.attendance.filter((row) => row.day === key && !now.has(row))].map((row) => row.participant_id);
  })]);
  const groups = new Set(after.users.filter((user) => children.has(user.id)).map((user) => user.group_code).filter(Boolean));
  const isOnlyStars = [...kinds].every((kind) => kind === 'claims' || kind === 'thanks');
  return (user) => {
    if (user.role === 'supervisor') return kinds.size > 0 && !isOnlyStars;
    return isForAll || children.has(user.id) || (user.role === 'pic' && groups.has(user.group_code));
  };
}

/**
 * sql(query, ...values) returns rows, atomic(work) is one transaction, setupCode lets the first pengurus in.
 * notify(isListener, exceptHash) and disconnect(isGone) reach the phones that are connected.
 */
export function createParish({ sql, atomic, setupCode = '', notify = () => {}, disconnect = () => {} }) {
  atomic(() => SCHEMA.forEach((line) => sql(line)));
  const sessions = createSessions(sql);
  const brake = createBrake(sql);
  const addressSecret = secretOf(sql, 'address');
  let db = loadData(sql);
  let draft = db;
  const save = (next) => { draft = next; };

  function keepPhoto(user, photo) {
    if (photo && photo === user.profile_photo) return photo;
    const data = Buffer.from(photo.match(JPEG)?.[1] || '', 'base64');
    need(data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff, 'photo_invalid');
    const version = randomBytes(9).toString('base64url');
    sql('INSERT INTO photos (user_id, version, data) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET version = excluded.version, data = excluded.data', user.id, version, data);
    return `/functions/v1/app?action=photo&id=${user.id}&v=${version}`;
  }
  const passwords = { hash: hashPassword, matches: matchesPassword };
  const { run } = createActions({ save, passwords, codes: qrCodes(secretOf(sql, 'qr')), keepPhoto });

  /**
   * Every code of the person who put the server online works once. The first makes the first pengurus.
   * A new code replaces that account, for when its password is forgotten or known to somebody else.
   */
  function setup(body) {
    const cleaned = cleanBody('setup', body);
    need(cleaned && /^[a-z0-9_]{3,32}$/.test(cleaned.username), 'invalid_username');
    const mark = fingerprint(setupCode);
    need(sql("SELECT value FROM secrets WHERE name = 'setup_used'")[0]?.value !== mark, 'setup_done');
    need(setupCode.length >= 20 && isSame(cleaned.code, setupCode), 'setup_code_wrong');
    const first = db.users.find((user) => user.role === 'supervisor' && !user.staff_id);
    need(!db.users.some((user) => user !== first && user.username === cleaned.username), 'username_taken');
    needPassword(cleaned.password);
    const user = { id: crypto.randomUUID(), display_name: 'Pengurus', role: 'supervisor', ...first, username: cleaned.username, password: hashPassword(cleaned.password) };
    sql("INSERT INTO secrets (name, value) VALUES ('setup_used', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", mark);
    save({ ...db, users: [...db.users.filter((one) => one !== first), user] });
    return { user: publicUser(user) };
  }

  /** Stores the draft. A changed password or a removed account ends its sign-ins on every other phone. */
  function store(exceptHash) {
    const parts = changedParts(db, draft);
    if (!parts.length) return parts;
    storeParts(sql, parts);
    const now = new Map(draft.users.map((user) => [user.id, user]));
    for (const user of db.users) {
      if (now.get(user.id) === user) continue;
      if (now.get(user.id)?.password !== user.password) {
        sessions.closeAll(user.id, exceptHash);
        if (user.username) brake.clearLogins(user.username); // a new password also ends the wait after wrong ones
      }
      if (!now.has(user.id)) sql('DELETE FROM photos WHERE user_id = ?', user.id);
    }
    return parts;
  }

  function answer({ action, body, params, session }) {
    const user = session && db.users.find((one) => one.id === session.user_id);
    if (action === 'logout') {
      if (session) sessions.close(session.hash);
      return { reply: { ok: true }, cookie: { token: '', seconds: 0 }, parts: [] };
    }
    const reply = action === 'setup' ? setup(body) : run(action, { db, user, body, params });
    const parts = store(session?.hash);
    const isNewHere = action === 'login' || action === 'setup';
    if (isNewHere) return { reply, parts, cookie: { token: sessions.open(reply.user), seconds: sessions.seconds(reply.user.role) } };
    const renew = action === 'me' && sessions.extend(session, user.role);
    return { reply, parts, cookie: renew ? { seconds: sessions.seconds(user.role) } : null };
  }

  function photo(params, viewer) {
    need(viewer, 'login_required');
    const child = db.users.find((user) => user.id === params.id);
    const isMate = viewer.role === 'pic' && !!viewer.group_code && viewer.group_code === child?.group_code;
    need(child && (viewer.role === 'supervisor' || viewer.id === child.id || isMate), 'forbidden');
    const [row] = sql('SELECT data FROM photos WHERE user_id = ? AND version = ?', child.id, String(params.v));
    need(row, 'request_failed');
    return { status: 200, file: row.data };
  }

  function handle({ method, action, params = {}, body = {}, token = '', address = '' }) {
    const isObject = body && typeof body === 'object' && !Array.isArray(body);
    const place = createHmac('sha256', addressSecret).update(address).digest('base64url').slice(0, 16);
    const session = sessions.find(token);
    const user = session && db.users.find((one) => one.id === session.user_id);
    if (action === 'photo') return photo(params, user);
    need(isObject && (method === 'POST' || READS.has(action)), 'request_failed');
    // Every way to write one name counts for the same account, else each spelling would give ten more guesses.
    const target = action === 'login' ? whoLogsIn(db.users, String(body.username).slice(0, 64)) : undefined;
    const counted = target ? { ...body, username: target.username } : body;
    const limits = limitsFor(action, counted, user, place, !!target && target.role !== 'supervisor');
    const quota = quotaFor(action, counted, user, place);
    const isBlocked = (limit) => brake.isFull(limit) && (!limit[3] || brake.isFull([limit[3], FREE_TRIES]));
    need(!limits.some(isBlocked) && !quota.some(brake.isFull), 'too_many_tries');
    const before = db;
    draft = db;
    let result;
    try {
      result = atomic(() => answer({ action, body, params, session }));
    } catch (error) {
      draft = db;
      if (GUESS_ERRORS.has(error.code)) limits.forEach(brake.count);
      throw error;
    }
    db = draft;
    if (limits.length) brake.clear(limits[0]);
    quota.forEach(brake.count);
    if (result.parts.length) notify(listenersOf(result.parts, before, db), session?.hash);
    if (action === 'logout' || result.parts.some(([kind]) => kind === 'users')) disconnect((hash) => !sql('SELECT 1 FROM sessions WHERE hash = ?', hash).length);
    return { status: 200, reply: result.reply, cookie: result.cookie && { ...result.cookie, token: result.cookie.token ?? token } };
  }

  return {
    handle(request) {
      try {
        return handle(request);
      } catch (error) {
        if (error instanceof ActionError) return { status: STATUS[error.code] || 400, reply: { error: error.code } };
        // Only the action and the kind of fault: names and passwords do not belong in a log.
        console.error('action failed', String(request.action).slice(0, 40), error?.name, error?.stack?.split('\n')[1]?.trim());
        return { status: 500, reply: { error: 'request_failed' } };
      }
    },
    /** For the live connection: { hash, userId } of a signed-in phone, or null. */
    whoIs(token) {
      const session = sessions.find(token);
      return session && db.users.some((user) => user.id === session.user_id) ? { hash: session.hash, userId: session.user_id } : null;
    },
    userById: (id) => db.users.find((user) => user.id === id) || null,
  };
}
