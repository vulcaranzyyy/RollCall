import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDuty, makeGroups, makeRota, quarterOf, quartersFrom, standIn, weekendOf } from '../js/maker.js';
import { groupOn, GROUPS, upcomingRota, slotKey } from '../js/schedule.js';

const LEVELS = ['senior', '', 'pmb', 'pmb'];
const kids = Array.from({ length: 230 }, (_, i) => ({ id: `k${i}`, level: LEVELS[i % 4], joined: 2022 + (i % 4), role: i < 14 ? 'pic' : 'participant', group_code: '', family: i >= 40 && i < 120 ? `f${Math.floor(i / 2)}` : i >= 120 && i < 123 ? 'trio' : '' }));
const groupMap = (groups) => new Map(Object.entries(groups).flatMap(([letter, ids]) => ids.map((id) => [id, letter])));
const spread = (numbers) => Math.max(...numbers) - Math.min(...numbers);

test('kelompok: everybody once, kakak adik together, even in size and level, one PIC', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { groups, pics } = makeGroups({ kids, letters: GROUPS, seed });
    const where = groupMap(groups);
    assert.equal(Object.values(groups).flat().length, 230);
    assert.equal(where.size, 230);
    const families = Map.groupBy ? Map.groupBy(kids.filter((k) => k.family), (k) => k.family) : new Map();
    for (const family of families.values()) assert.equal(new Set(family.map((k) => where.get(k.id))).size, 1);
    assert.ok(spread(Object.values(groups).map((ids) => ids.length)) <= 2, `sizes ${Object.values(groups).map((ids) => ids.length)}`);
    for (const level of ['senior', 'pmb']) {
      assert.ok(spread(Object.values(groups).map((ids) => ids.filter((id) => kids.find((k) => k.id === id).level === level).length)) <= 3, level);
    }
    assert.equal(new Set(Object.values(pics)).size, 14);
    for (const id of Object.values(pics)) assert.ok(Number(id.slice(1)) < 14, 'a PIC stays PIC');
  }
});

test('kelompok: keeping them reunites kakak adik, and a child of a pengurus family goes along', () => {
  const some = [{ id: 'a', group_code: 'A', family: 'x' }, { id: 'b', group_code: 'B', family: 'x' }, { id: 'c', group_code: 'B', family: 'x' }, { id: 'd', group_code: '', family: 'y' }];
  const { groups } = makeGroups({ kids: some, letters: GROUPS, staff: [{ id: 's', group_code: 'K', family: 'y' }], keep: true });
  assert.deepEqual([...groups.B].sort(), ['a', 'b', 'c']);
  assert.deepEqual(groups.K, ['d']);
});

test('kelompok: keeping them only places new children, next to their kakak', () => {
  const settled = kids.map((kid, i) => ({ ...kid, family: '', group_code: GROUPS[i % 14] }));
  const more = [...settled, { id: 'new', level: 'pmb', group_code: '' }, { id: 'adik', level: 'pmb', group_code: '', family: 'x' }];
  const { groups } = makeGroups({ kids: more.map((k) => (k.id === 'k20' ? { ...k, family: 'x' } : k)), letters: GROUPS, keep: true });
  const where = groupMap(groups);
  for (const kid of settled) assert.equal(where.get(kid.id), kid.group_code);
  assert.equal(where.get('adik'), where.get('k20'));
  assert.ok(where.get('new'));
});

const spring = () => upcomingRota({}, new Date('2027-01-01T05:00:00Z')).map((slot) => ({ key: slotKey(slot.day, slot.session.id), day: slot.day, time: slot.session.time, site: slot.session.site, group: slot.group }));
const APRIL_TO_JUNE = ['2027-04', '2027-05', '2027-06'];

test('jadwal: full, never twice in a weekend, even over the quarter', () => {
  for (const seed of [1, 2, 3]) {
    const rota = makeRota({ slots: spring(), letters: GROUPS, months: APRIL_TO_JUNE, seed });
    assert.equal(rota.length, 78);
    assert.ok(rota.every((slot) => slot.group));
    const weekends = Object.values(Object.groupBy(rota, (slot) => weekendOf(slot.day)));
    for (const weekend of weekends) assert.equal(new Set(weekend.map((slot) => slot.group)).size, weekend.length);
    assert.ok(spread(GROUPS.map((letter) => rota.filter((slot) => slot.group === letter).length)) <= 2);
    const inRow = weekends.slice(1).flatMap((weekend, i) => weekend.filter((slot) => weekends[i].some((other) => other.group === slot.group)));
    assert.ok(inRow.length <= 4, `twice in a row: ${inRow.length}`);
  }
});

test('jadwal: what is filled in already stays', () => {
  const rota = makeRota({ slots: spring(), letters: GROUPS, months: ['2027-01'] });
  assert.deepEqual(rota, spring().filter((slot) => slot.day < '2027-02').sort((a, b) => `${a.day}${a.time}${a.site}`.localeCompare(`${b.day}${b.time}${b.site}`)));
});

const staff = Array.from({ length: 15 }, (_, i) => ({ id: `s${i}`, name: `P${i}`, group_code: GROUPS[i] || '' }));
test('jaga: own kelompok first, everybody once a weekend, absent people replaced', () => {
  const slots = spring().filter((slot) => slot.day < '2027-02');
  const absences = { '2027-01-09': ['s10', 's3'] };
  const duty = makeDuty({ slots, staff, absences });
  for (const slot of slots) {
    const [first, second] = duty[slot.key];
    assert.ok(first && second && first !== second);
    const own = staff.find((person) => person.group_code === slot.group);
    const away = absences[weekendOf(slot.day)] || [];
    if (!away.includes(own.id)) assert.equal(first, own.id);
    else assert.equal(standIn(slot, duty[slot.key], staff, absences), `${staff.find((p) => p.id === first).name} gantiin ${own.name}`);
    assert.ok(!away.includes(first) && !away.includes(second));
  }
  for (const weekend of Object.values(Object.groupBy(slots, (slot) => weekendOf(slot.day)))) {
    const all = weekend.flatMap((slot) => duty[slot.key]);
    assert.equal(new Set(all).size, 12);
  }
  assert.ok(spread(staff.map((person) => slots.filter((slot) => duty[slot.key].includes(person.id)).length)) <= 2);
});

test('jaga: with nine away nobody has to be in two churches at once, and a return is undone', () => {
  const slots = spring().filter((slot) => weekendOf(slot.day) === '2027-01-02');
  const absences = { '2027-01-02': staff.slice(0, 9).map((person) => person.id) };
  const duty = makeDuty({ slots, staff, absences });
  for (const person of staff) {
    const own = slots.filter((slot) => duty[slot.key].includes(person.id) && slot.day === '2027-01-03').map((slot) => Number(slot.time.slice(0, 2)) * 60 + Number(slot.time.slice(3))).sort((a, b) => a - b);
    own.slice(1).forEach((time, i) => assert.ok(time - own[i] >= 150));
  }
  const busy = (some) => staff.filter((person) => slots.some((a) => slots.some((b) => a !== b && a.day === b.day && Math.abs(Number(a.time.slice(0, 2)) - Number(b.time.slice(0, 2))) < 2 && some[a.key].includes(person.id) && some[b.key].includes(person.id))));
  const back = makeDuty({ slots, staff, duty, back: absences['2027-01-02'] });
  assert.deepEqual(busy(back), []);
  for (const slot of slots) assert.equal(back[slot.key][0], staff.find((person) => person.group_code === slot.group).id);
});

test('quarters and the kelompok of a later quarter', () => {
  assert.deepEqual(quarterOf('2026-12-31'), { from: '2026-10-01', to: '2026-12-31' });
  assert.deepEqual(quarterOf('2026-12-31', 1), { from: '2027-01-01', to: '2027-03-31' });
  const terms = [{ from: '2027-04-01', to: '2027-06-30', members: [{ participant_id: 'a', group_code: 'C' }] }];
  assert.equal(groupOn(terms, { id: 'a', group_code: 'B' })('2027-03-28'), 'B');
  assert.equal(groupOn(terms, { id: 'a', group_code: 'B' })('2027-04-04'), 'C');
  assert.equal(groupOn(terms, { id: 'a', group_code: 'B' })('2027-08-01'), 'C');
  assert.equal(groupOn(terms, { id: 'new', group_code: 'B' })('2027-04-04'), 'B');
  assert.deepEqual(quartersFrom('2026-12-31').map((one) => one.from), ['2027-01-01', '2027-04-01']);
  assert.deepEqual(quartersFrom('2027-02-01').map((one) => one.from), ['2027-01-01', '2027-04-01']);
  assert.equal(weekendOf('2027-01-03'), '2027-01-02');
  assert.equal(weekendOf('2027-03-26'), '2027-03-20');
});
