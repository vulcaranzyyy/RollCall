// Sample parish kept in this browser. Same actions and replies as the real service.
import { dayKey, findSession, isPractice, nextDuty, nextPractice, sessionsFor, SITES, slotKey, upcomingRota, useSpecials } from './schedule.js';
import { isDone, isMistake, isOpen, LIMITS } from './attendance.js';
import { LEVELS, matchRoster, sameName } from './people.js';
import { groupOn } from './maker.js';
import { SAMPLE_KIDS, SAMPLE_LEVELS, sampleCrowd, sampleStaff } from './demo-sample.js';
import { importPeople, quarterActions, startTerms } from './demo-quarter.js';
import { picActions } from './demo-pic.js';

const KEY = 'rollcall.demo-v7';
const isServer = (user) => user.role !== 'supervisor';
const id = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const iso = (ms) => new Date(ms).toISOString();

export function demoEnabled() {
  const { hostname } = window.location;
  return ['localhost', '127.0.0.1', '::1'].includes(hostname)
    || hostname.endsWith('.github.io') || hostname.endsWith('.vercel.app');
}

function pastWeekends(count) {
  const days = [];
  for (let back = 1; days.length < count; back += 1) {
    const day = dayKey(new Date(Date.now() - back * 86400000));
    if ([0, 6].includes(new Date(`${day}T12:00:00+07:00`).getUTCDay())) days.push(day);
  }
  return days;
}

function seed() {
  const today = dayKey();
  const now = Date.now();
  const session = (sessionsFor(today)[0] || upcomingRota()[0].session).id; // no Mass today: the next one, as on the attendance page
  const users = [
    { id: 'demo-supervisor', username: 'pengurus', display_name: 'Pengurus', role: 'supervisor', password: 'contoh123' },
    { id: 'demo-admin', username: 'admin', display_name: 'Admin', role: 'supervisor', password: '123456' },
    ...SAMPLE_KIDS.map(([username, name, group, , password = 'contoh123']) => ({
      id: `demo-${username}`, username, display_name: name, role: username === 'pic' ? 'pic' : 'participant', password, group_code: group, level: SAMPLE_LEVELS[username] || '', family: '',
    })),
    ...sampleCrowd(),
  ];
  const past = SAMPLE_KIDS.flatMap(([username, , , count]) => pastWeekends(count).map((day, i) => {
    const mass = sessionsFor(day)[0];
    const start = Date.parse(`${day}T${mass.time}:00+07:00`) - 600000;
    return { id: `demo-past-${username}-${i}`, participant_id: `demo-${username}`, day, mass_session: mass.id, punch_in: iso(start), punch_out: iso(start + 5400000) };
  }));
  return {
    users,
    attendance: [
      { id: 'demo-budi-today', participant_id: 'demo-budi', day: today, mass_session: session, punch_in: iso(now - 42 * 60000), punch_out: null },
      { id: 'demo-siti-today', participant_id: 'demo-siti', day: today, mass_session: session, punch_in: iso(now - 100 * 60000), punch_out: iso(now - 20 * 60000) },
      ...past,
    ],
    claims: past.map((record) => ({ attendance_id: record.id, participant_id: record.participant_id })),
    overrides: {},
    thanks: [],
    specials: [],
    terms: [],
    staff: sampleStaff(),
    duty: {},
    absences: {},
  };
}

class DemoError extends Error {
  constructor(code) { super(code); this.code = code; }
}

let memory = null;
function load() {
  // Read every time: another tab may have saved since.
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.users?.length) return startTerms(saved);
  } catch { /* blocked or damaged storage */ }
  return memory || save(seed());
}
function save(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (error) {
    // Full storage must be said out loud; storage that is switched off falls back to memory.
    if (error?.name === 'QuotaExceededError') throw new DemoError('storage_full');
    memory = data;
  }
  return data;
}

function closeOverdue(db) {
  const limit = LIMITS.openHours * 3600000;
  const overdue = (r) => isOpen(r) && Date.now() - Date.parse(r.punch_in) >= limit;
  if (!db.attendance.some(overdue)) return { db, closed: 0 };
  const closed = db.attendance.filter(overdue).length;
  const attendance = db.attendance.map((r) => (overdue(r) ? { ...r, punch_out: iso(Date.parse(r.punch_in) + limit) } : r));
  const next = { ...db, attendance };
  try { save(next); } catch { /* full: closed again on the next read */ }
  return { db: next, closed };
}

const need = (ok, code) => { if (!ok) throw new DemoError(code); };
/** Without level and family: only the pengurus list sends them. */
const publicUser = ({ password, level, family, ...user }) => user;

const page = (rows, offset = 0) => {
  const sorted = [...rows].sort((a, b) => b.punch_in.localeCompare(a.punch_in));
  const items = sorted.slice(offset, offset + 20);
  const hasMore = offset + items.length < sorted.length;
  return { items, hasMore, nextOffset: hasMore ? offset + items.length : null };
};

const OPEN_ACTIONS = {
  login(db, body) {
    const user = db.users.find((u) => u.username === body.username);
    need(user?.username, 'invalid_credentials');
    need(user.password === body.password, 'incorrect_password');
    return { token: user.id, user: publicUser(user) };
  },
  register(db, body) {
    need(/^[a-z0-9_]{3,32}$/.test(body.username), 'invalid_username');
    need(!db.users.some((u) => u.username === body.username), 'username_taken');
    need(String(body.password).length >= 8, 'invalid_password');
    need(sameName(body.display_name), 'invalid_display_name');
    // A child on the pasted list takes over that entry, so earlier attendance stays theirs. The role never comes from here.
    const listed = matchRoster(db.users, body.display_name, body.group_code);
    need(listed.length < 2, 'name_not_unique');
    const known = listed[0] || { id: id(), display_name: body.display_name, group_code: body.group_code || '' };
    const user = { ...known, username: body.username, password: body.password, role: 'participant' };
    save({ ...db, users: [...db.users.filter((u) => u.id !== user.id), user] });
    return { token: user.id, user: publicUser(user) };
  },
  logout: () => ({ ok: true }),
};

const ANY_ACTIONS = {
  me: (db, body, params, user) => ({ user: publicUser(user), thresholds: { open_session_hours: LIMITS.openHours, short_session_minutes: LIMITS.shortMinutes } }),
  update_profile(db, body, params, user) {
    const next = { ...user, display_name: body.display_name, username: body.username, profile_photo: body.profile_photo };
    save({ ...db, users: db.users.map((u) => (u.id === user.id ? next : u)) });
    return { user: publicUser(next) };
  },
};

const finished = (db, participantId, since = '') => db.attendance
  .filter((r) => r.participant_id === participantId && isDone(r) && !isPractice(r.mass_session) && r.day >= since)
  .sort((a, b) => b.punch_in.localeCompare(a.punch_in));

/** Time and church come along, because a child's phone does not know the Misa besar. */
const dutyReply = (duty) => duty && { day: duty.day, mass_session: duty.session.id, time: duty.session.time, site: duty.session.site, name: duty.session.name || '' };

const KID_ACTIONS = {
  my_attendance: (db, body, params, user) => page(db.attendance.filter((r) => r.participant_id === user.id), Number(params.offset || 0)),
  my_next_duty(db, body, params, user) {
    const group = groupOn(db.terms, user);
    return { duty: dutyReply(nextDuty(group, db.overrides, Date.now(), user.id)), practice: nextPractice(group, Date.now(), db.overrides) };
  },
  my_service_rewards(db, body, params, user) {
    const own = db.claims.filter((c) => c.participant_id === user.id);
    const mates = new Set(db.users.filter((u) => isServer(u) && u.group_code === user.group_code).map((u) => u.id));
    return {
      points: own.length,
      claimed_attendance_ids: own.map((c) => c.attendance_id),
      group_points: user.group_code ? db.claims.filter((c) => mates.has(c.participant_id)).length : 0,
      thanks_from: db.thanks.filter((t) => t.participant_id === user.id && !t.seen).map((t) => t.from_name),
    };
  },
  see_thanks(db, body, params, user) {
    save({ ...db, thanks: db.thanks.map((t) => (t.participant_id === user.id ? { ...t, seen: true } : t)) });
    return { ok: true };
  },
  claim_service_point(db, body, params, user) {
    const record = db.attendance.find((r) => r.id === body.attendance_id && r.participant_id === user.id);
    need(record?.punch_out && !isMistake(record) && !isPractice(record.mass_session), 'activity_not_eligible');
    const isNew = !db.claims.some((c) => c.attendance_id === record.id);
    const claims = isNew ? [...db.claims, { attendance_id: record.id, participant_id: user.id }] : db.claims;
    save({ ...db, claims });
    return { claimed: isNew, attendance_id: record.id, points: claims.filter((c) => c.participant_id === user.id).length };
  },
};

const PIC_ACTIONS = picActions({ save, need, id, finished, dutyReply });

const COORDINATOR_ACTIONS = {
  ...quarterActions({ save, need }),
  participants(db, body, params) {
    const day = dayKey();
    const participants = db.users.filter(isServer).map((u) => ({
      ...publicUser(u),
      level: u.level || '',
      family: u.family || '',
      today: db.attendance.filter((r) => r.participant_id === u.id && r.day === day && r.mass_session === params.mass_session)
        .sort((a, b) => b.punch_in.localeCompare(a.punch_in))[0] || null,
    }));
    return { day, participants };
  },
  anomalies(db) {
    const open_sessions = db.attendance.filter(isOpen).map((r) => ({
      ...r, display_name: db.users.find((u) => u.id === r.participant_id)?.display_name || '',
    }));
    return { open_sessions };
  },
  history: (db, body, params) => page(db.attendance.filter((r) => (
    (!params.participant_id || r.participant_id === params.participant_id)
    && (!params.day || r.day === params.day)
    && (!params.mass_session || r.mass_session === params.mass_session)
  )), Number(params.offset || 0)),
  punch(db, body) {
    const open = db.attendance.find((r) => r.participant_id === body.participant_id && isOpen(r));
    if (body.type === 'in') {
      need(!open, 'already_punched_in');
      need(findSession(body.mass_session), 'request_failed');
      const record = { id: id(), participant_id: body.participant_id, day: dayKey(), mass_session: body.mass_session, punch_in: iso(Date.now()), punch_out: null };
      save({ ...db, attendance: [...db.attendance, record] });
      return { record };
    }
    need(open, 'no_open_punch');
    return COORDINATOR_ACTIONS.resolve_punch(db, { record_id: open.id, punch_out: iso(Date.now()) });
  },
  resolve_punch(db, body) {
    const target = db.attendance.find((r) => r.id === body.record_id);
    need(target, 'request_failed');
    need(Date.parse(body.punch_out) >= Date.parse(target.punch_in), 'punch_out_before_punch_in');
    const record = { ...target, punch_out: body.punch_out, audit_note: body.note };
    save({ ...db, attendance: db.attendance.map((r) => (r.id === record.id ? record : r)) });
    return { record };
  },
  mass_group_assignments: (db) => ({
    assignments: Object.entries(db.overrides).map(([key, group_code]) => {
      const [day, mass_session] = key.split('|');
      return { day, mass_session, group_code };
    }),
  }),
  save_mass_group_assignment(db, body) {
    save({ ...db, overrides: { ...db.overrides, [slotKey(body.day, body.mass_session)]: body.group_code } });
    return { assignment: body };
  },
  reset_password(db, body) {
    need(String(body.password).length >= 8, 'invalid_password');
    need(db.users.some((u) => u.id === body.participant_id && isServer(u) && u.username), 'request_failed');
    save({ ...db, users: db.users.map((u) => (u.id === body.participant_id ? { ...u, password: body.password } : u)) });
    return { ok: true };
  },
  save_acolyte_group(db, body) {
    save({ ...db, users: db.users.map((u) => (u.id === body.participant_id ? moved(u, body.group_code) : u)) });
    return { participant: publicUser(load().users.find((u) => u.id === body.participant_id)) };
  },
  /** One PIC per group: a new one takes over from the old one. */
  set_pic(db, body) {
    const child = db.users.find((u) => u.id === body.participant_id && isServer(u));
    need(child?.username, 'no_account');
    need(child.group_code, 'no_group');
    const roleOf = (u) => {
      if (u.id === child.id) return body.is_pic ? 'pic' : 'participant';
      return u.role === 'pic' && u.group_code === child.group_code && body.is_pic ? 'participant' : u.role;
    };
    save({ ...db, users: db.users.map((u) => ({ ...u, role: roleOf(u) })) });
    return { ok: true };
  },
  /** Adds the names of a pasted list. A name that is already known only moves to its new group and gets its level. */
  import_participants(db, body) {
    const known = new Map(db.users.filter(isServer).map((u) => [sameName(u.display_name), u]));
    const wanted = new Map(body.participants.map((p) => [sameName(p.display_name), p]));
    const fresh = [...wanted].filter(([name]) => !known.has(name)).map(([, p]) => ({
      id: id(), username: '', display_name: p.display_name, role: 'participant', group_code: p.group_code, level: p.level || '', family: '',
    }));
    const users = db.users.map((u) => {
      const entry = isServer(u) && wanted.get(sameName(u.display_name));
      return entry ? { ...moved(u, entry.group_code), level: entry.level ?? u.level } : u;
    });
    const people = importPeople({ ...db, users: [...users, ...fresh] }, body);
    save(people.db);
    return { added: fresh.length, moved: users.filter((u, i) => u.group_code !== db.users[i].group_code).length, families: people.families, unknown: people.unknown };
  },
  remove_participant(db, body) {
    const child = db.users.find((u) => u.id === body.participant_id && isServer(u));
    need(child, 'request_failed');
    const keep = (row) => row.participant_id !== child.id;
    save({ ...db, users: db.users.filter((u) => u !== child), attendance: db.attendance.filter(keep), claims: db.claims.filter(keep), specials: db.specials.map((m) => ({ ...m, participant_ids: m.participant_ids.filter((other) => other !== child.id) })), thanks: db.thanks.filter(keep) });
    return { ok: true };
  },
  special_masses: (db) => ({ items: db.specials }),
  /** Makes this the full list of Masses for one feast. One that already has petugas or attendance always stays. */
  save_special_masses(db, body) {
    const { name, days, masses } = body;
    const isValid = (m) => /^\d{4}-\d{2}-\d{2}$/.test(m.day) && /^\d{2}:\d{2}$/.test(m.time) && SITES.includes(m.site) && days.includes(m.day);
    need(name && name.length <= 40 && masses.every(isValid), 'mass_incomplete');
    const key = (m) => `${m.day} ${m.time} ${m.site}`;
    const isThis = (m) => m.name === name && days.includes(m.day);
    const before = db.specials.filter(isThis);
    const others = db.specials.filter((m) => !isThis(m));
    need(!masses.some((m) => others.some((other) => key(other) === key(m))), 'mass_exists');
    const isUsed = (m) => m.participant_ids.length || db.attendance.some((r) => r.mass_session === m.id && !isMistake(r));
    const wanted = new Map(masses.map((m) => [key(m), m]));
    const kept = before.filter((m) => wanted.has(key(m)) || isUsed(m));
    const known = new Set(kept.map(key));
    const fresh = [...wanted.values()].filter((m) => !known.has(key(m)));
    need(fresh.every((m) => m.day >= dayKey()), 'mass_past');
    const items = [...others, ...kept, ...fresh.map(({ day, time, site }) => ({ id: `big_${id()}`, name, day, time, site, participant_ids: [] }))];
    save({ ...db, specials: items });
    return { items };
  },
  save_special_mass(db, body) {
    const before = db.specials.find((m) => m.id === body.id);
    need(before, 'request_failed');
    const known = new Set(db.users.filter(isServer).map((u) => u.id));
    const mass = { ...before, participant_ids: [...new Set(body.participant_ids)].filter((child) => known.has(child)) };
    save({ ...db, specials: db.specials.map((m) => (m.id === mass.id ? mass : m)) });
    return { mass };
  },
  set_level(db, body) {
    need(LEVELS.some(([key]) => key === body.level) && db.users.some((u) => u.id === body.participant_id && isServer(u)), 'request_failed');
    save({ ...db, users: db.users.map((u) => (u.id === body.participant_id ? { ...u, level: body.level } : u)) });
    return { ok: true };
  },
  remove_special_mass(db, body) {
    need(!db.attendance.some((r) => r.mass_session === body.id && !isMistake(r)), 'mass_in_use');
    save({ ...db, specials: db.specials.filter((m) => m.id !== body.id) });
    return { ok: true };
  },
  service_stats(db, body, params) {
    const items = db.users.filter(isServer).map((u) => {
      const done = finished(db, u.id, params.since);
      return { participant_id: u.id, count: done.length, last_day: done[0]?.day || '' };
    });
    return { items: items.filter((item) => item.count).sort((a, b) => b.count - a.count || b.last_day.localeCompare(a.last_day)) };
  },
};

/** Being PIC belongs to a group, so it ends when the child changes group. */
function moved(user, group) {
  if (user.group_code === group) return user;
  return { ...user, group_code: group, role: 'participant' };
}

export async function demoApi(action, { body = {}, params = {}, token } = {}) {
  const { db, closed } = closeOverdue(load());
  useSpecials(db.specials);
  if (OPEN_ACTIONS[action]) return OPEN_ACTIONS[action](db, body);
  const user = db.users.find((u) => u.id === token);
  need(user, 'login_required');
  if (ANY_ACTIONS[action]) return ANY_ACTIONS[action](db, body, params, user);
  const allowed = { participant: KID_ACTIONS, pic: { ...KID_ACTIONS, ...PIC_ACTIONS }, supervisor: COORDINATOR_ACTIONS }[user.role];
  if (action === 'cutoff' && user.role === 'supervisor') return { closed };
  need(allowed[action], KID_ACTIONS[action] || PIC_ACTIONS[action] || COORDINATOR_ACTIONS[action] ? 'forbidden' : 'request_failed');
  return allowed[action](db, body, params, user);
}
