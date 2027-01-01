// The rules, part two: kelompok per quarter, Mass schedule, pengurus on guard and kakak adik.
import { dayKey, findSession, GROUPS, slotKey } from './schedule.js';
import { GUARDS } from './maker.js';
import { sameName } from './people.js';
import { firstName } from './text.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isGroup = (letter) => GROUPS.includes(letter);
const newId = (kind) => `${kind}_${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random()}`}`;

/** A saved quarter becomes the kelompok of every child on its first day. */
export function startTerms(db) {
  const due = db.terms.filter((term) => term.from <= dayKey()).sort((a, b) => a.from.localeCompare(b.from));
  if (!due.length) return db;
  const start = (users, term) => users.map((user) => {
    const member = term.members.find((one) => one.participant_id === user.id);
    if (!member) return user;
    const role = term.pics.includes(user.id) && user.username ? 'pic' : 'participant';
    return { ...user, group_code: member.group_code, role };
  });
  return { ...db, groups_since: due.at(-1).from, users: due.reduce(start, db.users), terms: db.terms.filter((term) => !due.includes(term)) };
}

/** Everybody in one list becomes one family; a list of one child stands alone and is not asked about again. */
export function joinFamilies(db, families) {
  const familyOf = new Map(families.flatMap((ids) => { const family = newId('family'); return ids.map((person) => [person, family]); }));
  const join = (person) => (familyOf.has(person.id) ? { ...person, family: familyOf.get(person.id) } : person);
  return { ...db, users: db.users.map(join), staff: db.staff.map(join) };
}

/** Pengurus and kakak adik from a pasted list, matched by name. Returns the names that nobody has. */
export function importPeople(db, { staff = [], families = [] }) {
  const known = new Map(db.staff.map((person) => [sameName(person.name), person]));
  const merged = staff.map(({ name, group_code }) => ({ id: newId('staff'), family: '', ...known.get(sameName(name)), name, group_code }));
  const names = new Set(staff.map(({ name }) => sameName(name)));
  const next = { ...db, staff: staff.length ? [...db.staff.filter((person) => !names.has(sameName(person.name))), ...merged] : db.staff };
  const people = new Map([...next.staff.map((person) => [sameName(person.name), person.id]), ...next.users.filter((user) => user.role !== 'supervisor').map((user) => [sameName(user.display_name), user.id])]);
  const unknown = families.flat().filter((name) => !people.has(sameName(name)));
  const found = families.map((list) => list.map((name) => people.get(sameName(name))).filter(Boolean)).filter((ids) => ids.length > 1);
  return { db: joinFamilies(next, found), unknown, families: found.length };
}

/** The account a romo, frater or orang tua pendamping asked for: full access, never on guard. */
export function withOverseer(db, { display_name, password }, username) {
  const listed = db.staff.find((person) => sameName(person.name) === sameName(display_name));
  const person = listed || { family: '', id: newId('staff'), name: display_name, group_code: '', is_overseer: true };
  const user = { id: newId('staff_user'), username, role: 'supervisor', staff_id: person.id, display_name: person.name, password };
  return { user, users: [...db.users, user], staff: listed ? db.staff : [...db.staff, person].sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Every pengurus with their login name, which is empty until somebody makes their account. */
/** Empties the places of one pengurus in the jaga schedule or among those away. */
const withoutPerson = (map, id) => Object.fromEntries(Object.entries(map).map(([key, ids]) => [key, ids.map((one) => (one === id ? '' : one))]));
const staffList = (db) => db.staff.map((person) => ({ ...person, username: db.users.find((user) => user.staff_id === person.id)?.username || '' }));

export function quarterActions({ save, need, passwords, needPassword, freeUsername }) {
  const staffUser = (db, person, password, account) => ({
    ...(account || { id: newId('staff_user'), username: freeUsername(db, firstName(person.name)), role: 'supervisor', staff_id: person.id }), display_name: person.name, password: passwords.hash(password),
  });
  return {
    quarter_plan: (db) => ({ terms: db.terms, staff: staffList(db), duty: db.duty, absences: db.absences }),
    save_groups(db, body) {
      const known = new Set(db.users.filter((user) => user.role !== 'supervisor').map((user) => user.id));
      const { from, to, members, pics, is_new } = body;
      need(DAY.test(from) && DAY.test(to) && from < to && members.every((one) => isGroup(one.group_code)), 'request_failed');
      // Two pengurus made the same quarter: the second must see the first one before replacing it.
      need(!is_new || !db.terms.some((one) => one.from === from), 'changed_elsewhere');
      const term = { from, to, members: members.filter((one) => known.has(one.participant_id)), pics: pics.filter((pic) => known.has(pic)) };
      const next = startTerms({ ...db, terms: [...db.terms.filter((one) => one.from !== from), term] });
      save(next);
      return { terms: next.terms };
    },
    /** Moves some children in a saved quarter, or makes one PIC. Only the change is sent, so two pengurus can do this at the same time. */
    move_in_term(db, body) {
      const known = new Set(db.users.filter((user) => user.role !== 'supervisor').map((user) => user.id));
      const term = db.terms.find((one) => one.from === body.from);
      need(term, 'changed_elsewhere');
      need(body.members.every((one) => isGroup(one.group_code) && known.has(one.participant_id)), 'request_failed');
      const moving = new Set(body.members.map((one) => one.participant_id));
      const members = [...term.members.filter((one) => !moving.has(one.participant_id)), ...body.members];
      const letterOf = (child) => members.find((one) => one.participant_id === child)?.group_code;
      need(!body.pic || letterOf(body.pic), 'request_failed');
      const stay = term.pics.filter((pic) => !moving.has(pic) && !(body.pic && letterOf(pic) === letterOf(body.pic)));
      const next = { ...term, members, pics: body.pic ? [...stay, body.pic] : stay };
      const terms = db.terms.map((one) => (one === term ? next : one));
      save({ ...db, terms });
      return { terms };
    },
    save_mass_group_assignments(db, body) {
      need(body.assignments.every((one) => DAY.test(one.day) && findSession(one.mass_session) && isGroup(one.group_code)), 'request_failed');
      need(body.assignments.every((one) => typeof one.before !== 'string' || (db.overrides[slotKey(one.day, one.mass_session)] || '') === one.before), 'changed_elsewhere');
      const fresh = Object.fromEntries(body.assignments.map((one) => [slotKey(one.day, one.mass_session), one.group_code]));
      save({ ...db, overrides: { ...db.overrides, ...fresh } });
      return { ok: true };
    },
    save_duty(db, body) {
      const staff = new Set(db.staff.filter((person) => !person.is_overseer).map((person) => person.id));
      const isValid = (ids) => ids.length <= GUARDS && ids.every((person) => !person || staff.has(person));
      need(Object.values(body.duty).every(isValid) && Object.values(body.absences || {}).every((ids) => ids.every((one) => !one || staff.has(one))) && Object.keys(body.absences || {}).every((day) => DAY.test(day)), 'request_failed');
      save({ ...db, duty: { ...db.duty, ...body.duty }, absences: { ...db.absences, ...body.absences } });
      return { ok: true };
    },
    /** An overseer (orang tua pendamping) sees and does what a pengurus does, but never stands guard. */
    save_staff(db, body) {
      const name = String(body.name || '').trim();
      need(name && name.length <= 64 && (!body.group_code || isGroup(body.group_code)), 'request_failed');
      need(!db.staff.some((person) => person.id !== body.id && sameName(person.name) === sameName(name)), 'staff_exists');
      const before = db.staff.find((person) => person.id === body.id);
      const isOverseer = !!body.is_overseer;
      const person = { family: '', ...before, id: before?.id || newId('staff'), name, group_code: isOverseer ? '' : body.group_code || '', is_overseer: isOverseer };
      // One pengurus per kelompok: the new one takes over.
      const others = db.staff.filter((one) => one.id !== person.id).map((one) => (person.group_code && one.group_code === person.group_code ? { ...one, group_code: '' } : one));
      const staff = [...others, person].sort((a, b) => a.name.localeCompare(b.name));
      const free = isOverseer && !before?.is_overseer ? { duty: withoutPerson(db.duty, person.id), absences: withoutPerson(db.absences, person.id) } : {};
      const next = { ...db, ...free, staff, users: db.users.map((user) => (user.staff_id === person.id ? { ...user, display_name: name } : user)) };
      save(next);
      return { staff: staffList(next) };
    },
    /** Makes the account of a pengurus, or gives a new password when there already is one. */
    staff_account(db, body, params, caller) {
      const person = db.staff.find((one) => one.id === body.id);
      need(person, 'request_failed');
      const account = db.users.find((user) => user.staff_id === person.id);
      needPassword(body.password);
      // Your own password asks for the old one: that is change_password.
      need(!account || account.id !== caller.id, 'own_account');
      const user = staffUser(db, person, body.password, account);
      const next = { ...db, users: [...db.users.filter((one) => one.id !== user.id), user] };
      save(next);
      return { username: user.username, staff: staffList(next) };
    },
    /**
     * Ready accounts for people who are on the list already, children and pengurus. Few at a time: a password is slow to store.
     * Whoever has an account keeps it with its password, so the same list can be sent twice. Only a first password that
     * was wrong, `was`, makes way, and only while that person still has it.
     */
    make_accounts(db, body) {
      let next = db;
      let made = 0;
      let fixed = 0;
      const unknown = [];
      for (const { name, password, was } of body.people) {
        needPassword(password);
        const isNamed = (one) => sameName(one) === sameName(name);
        const child = next.users.find((user) => user.role !== 'supervisor' && isNamed(user.display_name));
        const person = !child && next.staff.find((one) => isNamed(one.name));
        if (!child && !person) { unknown.push(name); continue; }
        const account = child ? child.username && child : next.users.find((user) => user.staff_id === person.id);
        if (account) {
          if (!was || !passwords.matches(account, was)) continue;
          const corrected = { ...account, password: passwords.hash(password) };
          next = { ...next, users: next.users.map((user) => (user.id === corrected.id ? corrected : user)) };
          fixed += 1;
          continue;
        }
        const user = child ? { ...child, username: freeUsername(next, child.display_name), password: passwords.hash(password) } : staffUser(next, person, password);
        next = { ...next, users: [...next.users.filter((one) => one.id !== user.id), user] };
        made += 1;
      }
      if (made || fixed) save(next);
      return { made, fixed, unknown };
    },
    remove_staff(db, body, params, caller) {
      need(caller.staff_id !== body.id, 'own_account');
      save({ ...db, users: db.users.filter((user) => user.staff_id !== body.id), staff: db.staff.filter((person) => person.id !== body.id), duty: withoutPerson(db.duty, body.id), absences: withoutPerson(db.absences, body.id) });
      return { ok: true };
    },
    set_families(db, body) {
      const known = new Set(db.users.filter((user) => user.role !== 'supervisor').map((user) => user.id));
      need(body.families.every((ids) => ids.length && ids.every((child) => known.has(child))), 'request_failed');
      const next = joinFamilies(db, body.families);
      save(next);
      return { families: next.users.filter((user) => user.family).map((user) => ({ participant_id: user.id, family: user.family })) };
    },
  };
}
