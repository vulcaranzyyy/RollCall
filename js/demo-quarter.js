// Sample server, part two: kelompok per quarter, Mass schedule, pengurus on guard and kakak adik.
import { dayKey, findSession, GROUPS, slotKey } from './schedule.js';
import { GUARDS } from './maker.js';
import { sameName } from './people.js';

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

export function quarterActions({ save, need }) {
  return {
    quarter_plan: (db) => ({ terms: db.terms, staff: db.staff, duty: db.duty, absences: db.absences }),
    save_groups(db, body) {
      const known = new Set(db.users.filter((user) => user.role !== 'supervisor').map((user) => user.id));
      const { from, to, members, pics } = body;
      need(DAY.test(from) && DAY.test(to) && from < to && members.every((one) => isGroup(one.group_code)), 'request_failed');
      const term = { from, to, members: members.filter((one) => known.has(one.participant_id)), pics: pics.filter((pic) => known.has(pic)) };
      const next = startTerms({ ...db, terms: [...db.terms.filter((one) => one.from !== from), term] });
      save(next);
      return { terms: next.terms };
    },
    save_mass_group_assignments(db, body) {
      need(body.assignments.every((one) => DAY.test(one.day) && findSession(one.mass_session) && isGroup(one.group_code)), 'request_failed');
      const fresh = Object.fromEntries(body.assignments.map((one) => [slotKey(one.day, one.mass_session), one.group_code]));
      save({ ...db, overrides: { ...db.overrides, ...fresh } });
      return { ok: true };
    },
    save_duty(db, body) {
      const staff = new Set(db.staff.map((person) => person.id));
      const isValid = (ids) => ids.length <= GUARDS && ids.every((person) => !person || staff.has(person));
      need(Object.values(body.duty).every(isValid) && Object.keys(body.absences || {}).every((day) => DAY.test(day)), 'request_failed');
      save({ ...db, duty: { ...db.duty, ...body.duty }, absences: { ...db.absences, ...body.absences } });
      return { ok: true };
    },
    save_staff(db, body) {
      const name = String(body.name || '').trim();
      need(name && name.length <= 64 && (!body.group_code || isGroup(body.group_code)), 'request_failed');
      need(!db.staff.some((person) => person.id !== body.id && sameName(person.name) === sameName(name)), 'staff_exists');
      const before = db.staff.find((person) => person.id === body.id);
      const person = { family: '', ...before, id: before?.id || newId('staff'), name, group_code: body.group_code || '' };
      // One pengurus per kelompok: the new one takes over.
      const others = db.staff.filter((one) => one.id !== person.id).map((one) => (person.group_code && one.group_code === person.group_code ? { ...one, group_code: '' } : one));
      const staff = [...others, person].sort((a, b) => a.name.localeCompare(b.name));
      save({ ...db, staff });
      return { staff };
    },
    remove_staff(db, body) {
      const without = (map) => Object.fromEntries(Object.entries(map).map(([key, ids]) => [key, ids.map((one) => (one === body.id ? '' : one))]));
      save({ ...db, staff: db.staff.filter((person) => person.id !== body.id), duty: without(db.duty), absences: without(db.absences) });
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
