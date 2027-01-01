// Every rule of the parish. The sample in a browser (demo.js) and the real server (server/parish.js) both run this file,
// so what people try in the sample is what the server does. A handler gets the whole data and saves a changed copy.
import { dayKey, findSession, groupOn, isPractice, nextDuty, nextPractice, sessionsFor, SITES, slotKey, useSpecials } from './schedule.js';
import { isDone, isMistake, isOpen, LIMITS } from './attendance.js';
import { LEVELS, matchRoster, sameName, whoLogsIn } from './people.js';
import { toUsername } from './text.js';
import { cleanBody, cleanParams } from './shapes.js';
import { importPeople, quarterActions, startTerms, withOverseer } from './actions-quarter.js';
import { picActions } from './actions-pic.js';

const MIN_PASSWORD = 6;
const MOST_REQUESTS = 100;
const PAGE = 200;
const isServer = (user) => user.role !== 'supervisor';
const id = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const iso = (ms) => new Date(ms).toISOString();

export class ActionError extends Error {
  constructor(code) { super(code); this.code = code; }
}
export const need = (ok, code) => { if (!ok) throw new ActionError(code); };

/** Without level and family: only the pengurus list sends them. */
export const publicUser = ({ password, level, family, staff_id, ...user }) => user;

/** One rule for everybody, as Bray wants it: a birthday is fine. */
export const needPassword = (password) => need(password.length >= MIN_PASSWORD, 'invalid_password');

/** A login name nobody has yet: "budi", then "budi2". */
export function freeUsername(db, text) {
  const base = toUsername(text).slice(0, 28).padEnd(3, '0');
  const taken = new Set(db.users.map((user) => user.username));
  for (let n = 1; ; n += 1) if (!taken.has(n > 1 ? `${base}${n}` : base)) return n > 1 ? `${base}${n}` : base;
}

/** The users with one account more. A child on the list takes over that entry, so kelompok and earlier attendance stay theirs. */
function withAccount(db, { display_name, group_code, password }) {
  need(sameName(display_name), 'invalid_display_name');
  const listed = matchRoster(db.users, display_name, group_code || '');
  need(listed.length < 2, 'name_not_unique');
  const known = listed[0] || { id: id(), display_name, role: 'participant', group_code: group_code || '', level: '', family: '' };
  const user = { ...known, username: freeUsername(db, known.display_name), password };
  return { user, users: listed[0] ? db.users.map((u) => (u.id === user.id ? user : u)) : [...db.users, user] };
}

/** Requests that change nothing. Everything else must be sent as a POST. */
export const READS = new Set(['me', 'my_attendance', 'my_next_duty', 'my_service_rewards', 'my_code', 'my_group',
  'participants', 'anomalies', 'history', 'mass_group_assignments', 'special_masses', 'service_stats', 'quarter_plan', 'mass_plans']);

const byParticipant = (rows) => rows.reduce((map, row) => {
  if (!map.has(row.participant_id)) map.set(row.participant_id, []);
  map.get(row.participant_id).push(row);
  return map;
}, new Map());

/**
 * save(db) keeps the changed data. passwords: hash(text), matches(user, text). codes: write(id), read(text) for the QR.
 * keepPhoto(user, dataUrl) returns what goes in profile_photo. In the sample any day may stand in for a Mass day.
 */
export function createActions({ save, passwords, codes, keepPhoto, isSample = false }) {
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

  const page = (rows, offset = 0) => {
    const sorted = [...rows].sort((a, b) => b.punch_in.localeCompare(a.punch_in));
    const items = sorted.slice(offset, offset + PAGE);
    const hasMore = offset + items.length < sorted.length;
    return { items, hasMore, nextOffset: hasMore ? offset + items.length : null };
  };

  const OPEN_ACTIONS = {
    login(db, body) {
      const user = whoLogsIn(db.users, body.username);
      const asked = !user && db.requests.find((one) => sameName(one.display_name) === sameName(body.username));
      // One answer for a wrong name and a wrong password, so nobody can find out who has an account.
      need(passwords.matches(user || (asked ? { username: 'asked', password: asked.password } : undefined), body.password), 'invalid_credentials');
      need(user, 'not_accepted');
      return { user: publicUser(user) };
    },
    /** Anybody may ask for an account; without a kelompok it is for a romo, frater or pendamping. Nothing exists until a pengurus says yes, and the answer never says who is on the list. */
    ask_account(db, body) {
      need(sameName(body.display_name), 'invalid_display_name');
      needPassword(body.password);
      need(db.requests.length < MOST_REQUESTS, 'too_many_requests');
      const { display_name, group_code } = body;
      save({ ...db, requests: [...db.requests, { id: id(), display_name, group_code, password: passwords.hash(body.password), day: dayKey() }] });
      return { ok: true };
    },
    logout: () => ({ ok: true }),
  };

  const ANY_ACTIONS = {
    me: (db, body, params, user) => ({ user: publicUser(user), thresholds: { open_session_hours: LIMITS.openHours, short_session_minutes: LIMITS.shortMinutes } }),
    /** Only the photo: a name is what the pengurus know a child by. */
    update_profile(db, body, params, user) {
      const next = { ...user, profile_photo: keepPhoto(user, body.profile_photo) };
      save({ ...db, users: db.users.map((u) => (u.id === user.id ? next : u)) });
      return { user: publicUser(next) };
    },
    change_password(db, body, params, user) {
      // The cheap check first: comparing a password is slow on purpose.
      needPassword(body.password);
      need(passwords.matches(user, body.old_password), 'incorrect_password');
      setPassword(db, user.id, body.password);
      return { ok: true };
    },
  };

  const setPassword = (db, userId, password) => save({ ...db, users: db.users.map((u) => (u.id === userId ? { ...u, password: passwords.hash(password) } : u)) });

  const finished = (db, participantId, since = '', rows = db.attendance) => rows
    .filter((r) => r.participant_id === participantId && isDone(r) && !isPractice(r.mass_session) && r.day >= since)
    .sort((a, b) => b.punch_in.localeCompare(a.punch_in));

  /** Time and church come along, because a child's phone does not know the Misa besar. */
  const dutyReply = (duty) => duty && { day: duty.day, mass_session: duty.session.id, time: duty.session.time, site: duty.session.site, name: duty.session.name || '' };

  /** Who marked or corrected a row is for the pengurus. */
  const ownRecord = ({ marked_by, changed_by, audit_note, ...record }) => record;

  const KID_ACTIONS = {
    my_attendance: (db, body, params, user) => page(db.attendance.filter((r) => r.participant_id === user.id).map(ownRecord), Number(params.offset || 0)),
    my_code: (db, body, params, user) => ({ code: codes.write(user.id) }),
    my_next_duty(db, body, params, user) {
      const group = groupOn(db.terms, user);
      const isServed = (day, session) => db.attendance.some((r) => r.participant_id === user.id && r.day === day && r.mass_session === session && isDone(r) && !isMistake(r));
      return { duty: dutyReply(nextDuty(group, db.overrides, Date.now(), user.id, isServed)), practice: nextPractice(group, Date.now(), db.overrides, isServed) };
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

  const PIC_ACTIONS = picActions({ save, need, id, finished, dutyReply, codes });

  /** Would these Misa besar push out a usual Mass that already has children marked? */
  function hidesAttendance(db, items, days) {
    const idsOn = (list) => { useSpecials(list); return days.flatMap((day) => sessionsFor(day).map((one) => slotKey(day, one.id))); };
    const after = new Set(idsOn(items));
    return idsOn(db.specials).some((slot) => !after.has(slot) && db.attendance.some((r) => slotKey(r.day, r.mass_session) === slot && !isMistake(r)));
  }

  const COORDINATOR_ACTIONS = {
    ...quarterActions({ save, need, passwords, needPassword, freeUsername }),
    participants(db, body, params) {
      const day = dayKey();
      const now = byParticipant(db.attendance.filter((r) => r.day === day && r.mass_session === params.mass_session));
      const participants = db.users.filter(isServer).map((u) => ({
        ...publicUser(u),
        level: u.level || '',
        family: u.family || '',
        today: (now.get(u.id) || [])
          .sort((a, b) => b.punch_in.localeCompare(a.punch_in))[0] || null,
      }));
      const requests = db.requests.map(({ password, ...asked }) => asked);
      return { day, participants, requests };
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
    punch(db, body, params, user) {
      need(db.users.some((u) => u.id === body.participant_id && isServer(u)), 'request_failed');
      const own = db.attendance.filter((r) => r.participant_id === body.participant_id);
      const open = own.find(isOpen);
      const day = dayKey();
      if (body.type === 'in') {
        // Marked on two phones at once: both are right.
        if (open?.day === day && open.mass_session === body.mass_session) return { record: open };
        need(!open, 'already_punched_in');
        need(isSample ? findSession(body.mass_session) : sessionsFor(day).some((one) => one.id === body.mass_session), 'wrong_mass');
        // Two phones may mark the same child: one Mass is one record, because every record is worth a star.
        need(!own.some((r) => r.day === day && r.mass_session === body.mass_session && !isMistake(r)), 'already_done');
        const record = { id: id(), participant_id: body.participant_id, day, mass_session: body.mass_session, punch_in: iso(Date.now()), punch_out: null, marked_by: user.id };
        save({ ...db, attendance: [...db.attendance, record] });
        return { record };
      }
      need(open, 'no_open_punch');
      return COORDINATOR_ACTIONS.resolve_punch(db, { record_id: open.id, punch_out: iso(Date.now()) }, params, user);
    },
    resolve_punch(db, body, params, user) {
      const target = db.attendance.find((r) => r.id === body.record_id);
      need(target, 'request_failed');
      const end = Date.parse(body.punch_out);
      need(end <= Date.now() + 60000, 'invalid_punch_out');
      need(end >= Date.parse(target.punch_in), 'punch_out_before_punch_in');
      const isDouble = isMistake(target) && end - Date.parse(target.punch_in) >= LIMITS.shortMinutes * 60000
        && db.attendance.some((r) => r.id !== target.id && r.participant_id === target.participant_id && r.day === target.day && r.mass_session === target.mass_session && !isMistake(r));
      need(!isDouble, 'already_done');
      const record = { ...target, punch_out: iso(end), changed_by: user.id, ...(body.note ? { audit_note: body.note } : {}) };
      // A cancelled row takes its star and its thank you back.
      const keep = (row) => !isMistake(record) || row.attendance_id !== record.id;
      save({ ...db, attendance: db.attendance.map((r) => (r.id === record.id ? record : r)), claims: db.claims.filter(keep), thanks: db.thanks.filter(keep) });
      return { record };
    },
    /** Who a scanned QR belongs to. The code proves that the child's own phone showed it just now. */
    read_code(db, body) {
      const { id: childId, error } = codes.read(body.code);
      need(!error, error);
      need(db.users.some((u) => u.id === childId && isServer(u)), 'qr_no_child');
      return { participant_id: childId };
    },
    /** A new child, added by a pengurus. */
    register(db, body) {
      needPassword(body.password);
      const { users, user } = withAccount(db, { ...body, password: passwords.hash(body.password) });
      save({ ...db, users });
      return { user: publicUser(user) };
    },
    /** Yes makes the account with the password the child chose, no only takes the request away. */
    answer_request(db, body) {
      const asked = db.requests.find((one) => one.id === body.id);
      need(asked, 'changed_elsewhere');
      const requests = db.requests.filter((one) => one !== asked);
      if (!body.accept) { save({ ...db, requests }); return { ok: true }; }
      const name = sameName(asked.display_name);
      // A login name counts too: whoever types it must always reach the account that had it first.
      need(!db.users.some((u) => u.username && (sameName(u.display_name) === name || u.username === toUsername(name))), 'has_account');
      if (!asked.group_code) {
        // Full access is never given by accident: the one who accepts has to say so.
        need(body.is_overseer, 'request_failed');
        need(db.staff.every((person) => sameName(person.name) !== name || person.is_overseer), 'staff_exists');
        const made = withOverseer(db, asked, freeUsername(db, asked.display_name));
        save({ ...db, users: made.users, staff: made.staff, requests });
        return { user: publicUser(made.user) };
      }
      const { users, user } = withAccount(db, asked);
      save({ ...db, users, requests });
      return { user: publicUser(user) };
    },
    mass_group_assignments: (db) => ({
      assignments: Object.entries(db.overrides).map(([key, group_code]) => {
        const [day, mass_session] = key.split('|');
        return { day, mass_session, group_code };
      }),
    }),
    save_mass_group_assignment(db, body) {
      need(findSession(body.mass_session), 'request_failed');
      save({ ...db, overrides: { ...db.overrides, [slotKey(body.day, body.mass_session)]: body.group_code } });
      return { assignment: body };
    },
    reset_password(db, body) {
      need(db.users.some((u) => u.id === body.participant_id && isServer(u) && u.username), 'request_failed');
      needPassword(body.password);
      setPassword(db, body.participant_id, body.password);
      return { ok: true };
    },
    save_acolyte_group(db, body) {
      const child = db.users.find((u) => u.id === body.participant_id && isServer(u));
      need(child, 'request_failed');
      const next = moved(child, body.group_code);
      save({ ...db, users: db.users.map((u) => (u === child ? next : u)) });
      return { participant: publicUser(next) };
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
      save({ ...db, users: db.users.map((u) => (roleOf(u) === u.role ? u : { ...u, role: roleOf(u) })) });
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
      save({ ...db, users: db.users.filter((u) => u !== child), attendance: db.attendance.filter(keep), claims: db.claims.filter(keep), specials: db.specials.map((m) => ({ ...m, participant_ids: m.participant_ids.filter((other) => other !== child.id) })), plans: db.plans.map((plan) => (plan.ids.includes(child.id) ? { ...plan, ids: plan.ids.filter((other) => other !== child.id) } : plan)), thanks: db.thanks.filter(keep) });
      return { ok: true };
    },
    /** Who said yes beforehand: of one day, or of today and later. It says nothing about who came. */
    mass_plans(db, body, params) {
      const today = dayKey();
      return { items: db.plans.filter(({ key }) => (params.day ? key.startsWith(`${params.day}|`) : key >= today)), groups_since: db.groups_since || '' };
    },
    /** Only the change is sent, so two pengurus can tick at the same time. A Misa besar keeps its own list. */
    save_plan(db, body) {
      const { day, mass_session, add, remove } = body;
      need(day >= dayKey() && !isPractice(mass_session) && !db.specials.some((m) => m.id === mass_session) && sessionsFor(day).some((one) => one.id === mass_session), 'wrong_mass');
      const key = slotKey(day, mass_session);
      const known = new Set(db.users.filter(isServer).map((u) => u.id));
      const before = db.plans.find((plan) => plan.key === key)?.ids || [];
      const plan = { key, ids: [...new Set([...before, ...add])].filter((child) => known.has(child) && !remove.includes(child)) };
      save({ ...db, plans: [...db.plans.filter((one) => one.key !== key), plan] });
      return { plan };
    },
    special_masses: (db) => ({ items: db.specials }),
    /** Adds `masses` to one feast and takes out those in `off`. One that another pengurus just added is in neither list and stays; so does one with petugas or attendance. */
    save_special_masses(db, body) {
      const { name, days, masses, off } = body;
      const isValid = (m) => /^\d{4}-\d{2}-\d{2}$/.test(m.day) && /^\d{2}:\d{2}$/.test(m.time) && SITES.includes(m.site) && days.includes(m.day);
      need(name && name.length <= 40 && masses.every(isValid), 'mass_incomplete');
      const key = (m) => `${m.day} ${m.time} ${m.site}`;
      const isThis = (m) => m.name === name && days.includes(m.day);
      const before = db.specials.filter(isThis);
      const others = db.specials.filter((m) => !isThis(m));
      need(!masses.some((m) => others.some((other) => key(other) === key(m))), 'mass_exists');
      const isUsed = (m) => m.participant_ids.length || db.attendance.some((r) => r.mass_session === m.id && !isMistake(r));
      const wanted = new Map(masses.map((m) => [key(m), m]));
      const gone = new Set(off?.map(key));
      const kept = before.filter((m) => wanted.has(key(m)) || isUsed(m) || (off && !gone.has(key(m))));
      const known = new Set(kept.map(key));
      const fresh = [...wanted.values()].filter((m) => !known.has(key(m)));
      need(fresh.every((m) => m.day >= dayKey()), 'mass_past');
      const items = [...others, ...kept, ...fresh.map(({ day, time, site }) => ({ id: `big_${id()}`, name, day, time, site, participant_ids: [] }))];
      need(!hidesAttendance(db, items, fresh.map((m) => m.day)), 'mass_replaced');
      save({ ...db, specials: items });
      return { items };
    },
    /** Only what changed, so two pengurus can choose petugas at the same time. */
    save_special_mass(db, body) {
      const before = db.specials.find((m) => m.id === body.id);
      need(before, 'request_failed');
      const known = new Set(db.users.filter(isServer).map((u) => u.id));
      const mass = { ...before, participant_ids: [...new Set([...before.participant_ids, ...body.add])].filter((child) => known.has(child) && !body.remove.includes(child)) };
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
      const rows = byParticipant(db.attendance);
      const items = db.users.filter(isServer).map((u) => {
        const done = finished(db, u.id, params.since, rows.get(u.id) || []);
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

  /** Runs one action for a signed-in user, or for nobody. Rules never see a field they do not know. */
  function run(action, { db: saved, user: caller, body = {}, params = {} }) {
    const started = startTerms(saved);
    if (started !== saved) save(started);
    const { db, closed } = closeOverdue(started);
    useSpecials(db.specials);
    const user = caller && db.users.find((u) => u.id === caller.id);
    const isKnown = [OPEN_ACTIONS, ANY_ACTIONS, KID_ACTIONS, PIC_ACTIONS, COORDINATOR_ACTIONS].some((part) => Object.hasOwn(part, action));
    const cleaned = isKnown && cleanBody(action, body);
    const asked = cleanParams(params);
    if (Object.hasOwn(OPEN_ACTIONS, action)) {
      need(cleaned && asked, 'request_failed');
      return OPEN_ACTIONS[action](db, cleaned, asked, user);
    }
    need(user, 'login_required');
    if (action === 'cutoff') { need(user.role === 'supervisor', 'forbidden'); return { closed }; }
    need(isKnown, 'request_failed');
    const parts = { participant: [ANY_ACTIONS, KID_ACTIONS], pic: [ANY_ACTIONS, KID_ACTIONS, PIC_ACTIONS], supervisor: [ANY_ACTIONS, COORDINATOR_ACTIONS] }[user.role] || [];
    const part = parts.find((one) => Object.hasOwn(one, action));
    need(part, 'forbidden');
    need(cleaned && asked, 'request_failed');
    return part[action](db, cleaned, asked, user);
  }
  return { run };
}
