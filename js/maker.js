// Makes the kelompok of a quarter, the Mass schedule and the pengurus on guard. Pure calculation: no page, no server.
// The rules come from the lists the pengurus made by hand from September 2026 to March 2027.
import { bySlot } from './feasts.js';

/** Small seeded random generator, so that "Acak lagi" differs and a test can repeat a result. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffled = (list, next) => list.map((item) => [next(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
const addDays = (day, count) => new Date(Date.parse(`${day}T12:00:00Z`) + count * 86400000).toISOString().slice(0, 10);

/** The Saturday that a day belongs to: Saturday and Sunday are one weekend, weekdays go with the weekend before. */
export const weekendOf = (day) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 1) % 7));

/** The quarter a day is in, or a later one: { from, to }. */
export function quarterOf(day, ahead = 0) {
  const [year, month] = day.split('-').map(Number);
  const start = (Math.ceil(month / 3) - 1) * 3 + ahead * 3;
  const iso = (m, d) => new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
  return { from: iso(start, 1), to: iso(start + 3, 0) };
}

/** The quarters worth preparing now: the one that is running, unless it is nearly over, and the next. */
export const quartersFrom = (day) => [0, 1, 2].map((ahead) => quarterOf(day, ahead)).filter((one) => one.to >= addDays(day, 14)).slice(0, 2);

/** A child's kelompok by day: a quarter that is saved but has not started yet already counts for its own days. */
export const groupOn = (terms, kid) => (day) => {
  const begun = (terms || []).filter((term) => term.from <= day).sort((a, b) => b.from.localeCompare(a.from));
  const member = begun.flatMap((term) => term.members).find((one) => one.participant_id === kid.id);
  return member ? member.group_code : kid.group_code || '';
};

// --- kelompok ---

const SIZE_WEIGHT = 3;
const LEVEL_WEIGHT = 2;
const PIC_WEIGHT = 1000;

/**
 * Kakak adik stay together, every kelompok gets about as many children, seniors and PMB as the others, and one PIC.
 * With `keep` everybody who has a kelompok stays there, except a child who moves to where most of the family is.
 */
export function makeGroups({ kids, letters, staff = [], keep = false, seed = 1 }) {
  const next = random(seed);
  const groups = Object.fromEntries(letters.map((letter) => [letter, []]));
  const families = new Map();
  for (const kid of kids) {
    const key = kid.family || `one-${kid.id}`;
    families.set(key, [...(families.get(key) || []), kid]);
  }
  const place = (letter, members) => { groups[letter] = [...groups[letter], ...members]; };
  let units = [...families.values()];
  if (keep) {
    units = units.flatMap((family) => {
      const homes = family.map((kid) => kid.group_code).filter((letter) => groups[letter]);
      const count = (letter) => homes.filter((other) => other === letter).length;
      if (!homes.length) return [family];
      place([...homes].sort((a, b) => count(b) - count(a))[0], family);
      return [];
    });
  }
  // A child of a pengurus' family joins the kelompok that this pengurus guards.
  units = units.filter((family) => {
    const guide = staff.find((person) => person.family && person.family === family[0].family && groups[person.group_code]);
    if (guide) place(guide.group_code, family);
    return !guide;
  });
  const order = { senior: 0, '': 1, pmb: 2 };
  const rank = (family) => [family.some((kid) => kid.role === 'pic') ? 0 : 1, -family.length, order[family[0].level || '']];
  const count = (letter, test) => groups[letter].filter(test).length;
  const cost = (letter, family) => {
    const perLevel = family.reduce((sum, kid) => sum + count(letter, (other) => (other.level || '') === (kid.level || '')), 0);
    const secondPic = family.some((kid) => kid.role === 'pic') && count(letter, (other) => other.role === 'pic') ? PIC_WEIGHT : 0;
    return groups[letter].length * SIZE_WEIGHT + perLevel * LEVEL_WEIGHT + secondPic + next();
  };
  const sorted = shuffled(units, next).map((family) => [rank(family), family]).sort(([a], [b]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  for (const [, family] of sorted) {
    const best = letters.map((letter) => [cost(letter, family), letter]).sort((a, b) => a[0] - b[0])[0][1];
    place(best, family);
  }
  const pics = Object.fromEntries(letters.map((letter) => [letter, pickPic(groups[letter])]));
  return { groups: Object.fromEntries(letters.map((letter) => [letter, groups[letter].map((kid) => kid.id)])), pics };
}
/** The PIC stays PIC. A kelompok without one gets a senior, or else another child with an account, never a PMB. */
function pickPic(members) {
  const able = members.filter((kid) => kid.username && kid.level !== 'pmb');
  return (members.find((kid) => kid.role === 'pic') || able.find((kid) => kid.level === 'senior') || able[0])?.id || '';
}

// --- jadwal kelompok ---

const slotName = (slot) => `${slot.time} ${slot.site}`;
function permutations(list) {
  if (list.length < 2) return [list];
  return list.flatMap((item, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest]));
}

/**
 * Fills the empty Masses. `slots` are { key, day, time, site, group }, also the filled ones around them, because they count too.
 * No kelompok serves twice in a weekend; two weekends in a row only when there is no other way; everybody serves about as often.
 */
export function makeRota({ slots, letters, months, seed = 1 }) {
  const next = random(seed);
  const filled = slots.map((slot) => ({ ...slot })).sort(bySlot);
  const inMonths = (slot) => months.includes(slot.day.slice(0, 7));
  const weekends = [...new Set(filled.filter((slot) => inMonths(slot) && !slot.group).map((slot) => weekendOf(slot.day)))].sort();
  for (const weekend of weekends) {
    const of = (sat) => filled.filter((slot) => weekendOf(slot.day) === sat && slot.group).map((slot) => slot.group);
    const open = filled.filter((slot) => weekendOf(slot.day) === weekend && !slot.group && inMonths(slot));
    const taken = of(weekend);
    const near = [...of(addDays(weekend, -7)), ...of(addDays(weekend, 7))];
    const times = (letter) => filled.filter((slot) => slot.group === letter).length;
    const chosen = letters.filter((letter) => !taken.includes(letter))
      .map((letter) => [times(letter) + (near.includes(letter) ? 1.5 : 0) + next() / 2, letter])
      .sort((a, b) => a[0] - b[0]).slice(0, open.length).map(([, letter]) => letter);
    while (chosen.length < open.length) chosen.push('');
    // The same kelompok should not always get the same Mass.
    const before = (letter, slot) => filled.filter((other) => other.group === letter && slotName(other) === slotName(slot)).length;
    const best = shuffled(permutations(chosen), next).map((order) => [order.reduce((sum, letter, i) => sum + before(letter, open[i]) ** 2, 0), order])
      .sort((a, b) => a[0] - b[0])[0][1];
    open.forEach((slot, i) => { slot.group = best[i]; });
  }
  return filled.filter(inMonths);
}

// --- jadwal jaga pengurus ---

export const GUARDS = 2;
const GAP_MINUTES = 150;
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clashes = (a, b) => a.day === b.day && Math.abs(minutes(a.time) - minutes(b.time)) < GAP_MINUTES;

/**
 * Two pengurus per Mass. The first guards their own kelompok; the second is whoever guarded least.
 * Who is away (`absences`: Saturday -> ids) is replaced. `duty` (key -> ids) keeps what is already set and only fills holes;
 * who is `back` gets their own kelompok again. `weekends` limits the work to these Saturdays.
 */
export function makeDuty({ slots, staff, absences = {}, duty = {}, back = [], weekends = null, seed = 1 }) {
  const next = random(seed);
  const people = new Set(staff.map((person) => person.id));
  const result = { ...duty };
  const sorted = [...slots].sort(bySlot);
  for (const weekend of weekends || [...new Set(sorted.map((slot) => weekendOf(slot.day)))]) {
    const away = new Set(absences[weekend] || []);
    const here = sorted.filter((slot) => weekendOf(slot.day) === weekend);
    const guards = (slot) => result[slot.key] || [];
    for (const slot of here) {
      const kept = guards(slot).map((id) => (people.has(id) && !away.has(id) ? id : ''));
      const own = staff.find((person) => slot.group && person.group_code === slot.group && !away.has(person.id))?.id;
      if (own && (!kept[0] || back.includes(own))) kept[0] = own;
      result[slot.key] = [kept[0] || '', kept[1] === kept[0] ? '' : kept[1] || ''];
    }
    for (const slot of here) {
      const isBusy = here.some((other) => other !== slot && guards(other)[0] === guards(slot)[1] && clashes(other, slot));
      if (isBusy) result[slot.key] = [guards(slot)[0], ''];
    }
    const isFree = (id, slot) => !guards(slot).includes(id) && !here.some((other) => guards(other).includes(id) && clashes(other, slot));
    const inWeekend = (id) => here.filter((slot) => guards(slot).includes(id)).length;
    const inAll = (id) => sorted.filter((slot) => guards(slot).includes(id)).length;
    const together = (a, b) => (a && b ? sorted.filter((slot) => guards(slot).includes(a) && guards(slot).includes(b)).length : 0);
    for (let place = 0; place < GUARDS; place += 1) {
      for (const slot of here) {
        if (guards(slot)[place]) continue;
        const partner = guards(slot)[1 - place];
        const best = staff.filter((person) => !away.has(person.id) && isFree(person.id, slot))
          .map((person) => [inWeekend(person.id) * 100 + inAll(person.id) * 4 + together(person.id, partner) * 2 + next(), person.id])
          .sort((a, b) => a[0] - b[0])[0];
        result[slot.key] = guards(slot).map((id, i) => (i === place ? best?.[1] || '' : id));
      }
    }
  }
  return result;
}
/** "Lina gantiin Galih", or an empty string when the pengurus of the kelompok is there. */
export function standIn(slot, guards, staff, absences) {
  const own = staff.find((person) => slot.group && person.group_code === slot.group);
  const first = staff.find((person) => person.id === guards?.[0]);
  const isAway = own && (absences[weekendOf(slot.day)] || []).includes(own.id);
  return isAway && first && first.id !== own.id ? `${first.name} gantiin ${own.name}` : '';
}
