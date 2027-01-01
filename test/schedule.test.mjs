// Run: node --test test/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { easterDay, isSameFeast, nextSeasons } from '../js/feasts.js';
import { dayKey, expects, findSession, isFarFrom, isPractice, nextDuty, nextPractice, practiceGroups, sessionsFor, upcomingRota, slotKey, useSpecials, GROUPS } from '../js/schedule.js';
import { isDone, isMistake, isOpen, nextGoal, titleOf } from '../js/attendance.js';
import { shortName, toUsername } from '../js/text.js';

const at = (value) => new Date(value);

const january = () => upcomingRota({}, at('2027-01-01T05:00:00Z')).filter((s) => s.day < '2027-02');

test('January follows the printed list', () => {
  const groupAt = (day, time) => january().find((s) => s.day === day && s.session.time === time).group;
  assert.equal(january().length, 30);
  assert.equal(groupAt('2027-01-02', '17:00'), 'G');
  assert.equal(groupAt('2027-01-03', '07:30'), 'N');
  assert.equal(groupAt('2027-01-10', '10:30'), 'F');
  assert.equal(groupAt('2027-01-17', '11:00'), 'L');
  assert.equal(groupAt('2027-01-24', '08:00'), 'I');
  assert.equal(groupAt('2027-01-31', '17:00'), 'F');
});

// The printed list lets the groups of Sunday practise the evening before, plus the group of the next Saturday.
test('practice fits the duties', () => {
  for (const day of ['02', '09', '16', '23', '30'].map((d) => `2027-01-${d}`)) {
    const sunday = `2027-01-${String(Number(day.slice(8)) + 1).padStart(2, '0')}`;
    const nextSaturday = `2027-01-${String(Number(day.slice(8)) + 7).padStart(2, '0')}`;
    const due = january().filter((s) => [sunday, nextSaturday].includes(s.day)).map((s) => s.group);
    for (const group of due) assert.ok(practiceGroups(day).includes(group), `${group} on ${day}`);
  }
  assert.equal(nextPractice('G', Date.parse('2027-01-01T05:00:00Z')), '2027-01-16');
  assert.equal(nextPractice('', 0), '');
});

test('a month without a list is empty, never guessed', () => {
  const april = upcomingRota({}, at('2027-04-01T05:00:00Z')).filter((s) => s.day < '2027-05');
  assert.ok(april.length && april.every((s) => s.group === ''));
  assert.equal(nextDuty('A', {}, Date.parse('2027-04-01T05:00:00Z')), null);
});

test('rota crosses the year end and stays sorted', () => {
  const rota = upcomingRota({}, at('2026-12-31T05:00:00Z'));
  assert.equal(rota[0].day, '2027-01-02');
  assert.deepEqual(rota.map((s) => s.day), rota.map((s) => s.day).sort());
});

test('every group has a duty in a month', () => {
  const groups = new Set(january().map((s) => s.group));
  assert.deepEqual([...groups].sort(), GROUPS);
});

test('coordinator edits win', () => {
  const now = at('2026-12-31T05:00:00Z');
  const first = upcomingRota({}, now)[0];
  const other = first.group === 'A' ? 'B' : 'A';
  const edited = { [slotKey(first.day, first.session.id)]: other };
  assert.equal(nextDuty(other, edited, now.getTime()).day, first.day);
});

test('day rolls over at midnight in Jakarta', () => {
  assert.equal(dayKey(at('2026-12-31T16:59:00Z')), '2026-12-31');
  assert.equal(dayKey(at('2026-12-31T17:00:00Z')), '2027-01-01');
});

test('a sign-in closed within a minute never counts', () => {
  const start = '2026-12-27T01:00:00.000Z';
  assert.ok(isMistake({ punch_in: start, punch_out: '2026-12-27T01:00:30.000Z' }));
  assert.ok(isDone({ punch_in: start, punch_out: '2026-12-27T02:00:00.000Z' }));
  assert.ok(isOpen({ punch_in: start, punch_out: null }));
});

test('names become usernames', () => {
  assert.equal(toUsername(' Kevin A '), 'kevin_a');
  assert.equal(toUsername('José'), 'jose');
});

test('an odd hour is noticed', () => {
  const [mass] = sessionsFor('2027-01-02');
  assert.ok(isFarFrom('2027-01-02', mass, Date.parse('2027-01-02T09:00:00+07:00')));
  assert.ok(!isFarFrom('2027-01-02', mass, Date.parse('2027-01-02T16:30:00+07:00')));
});

test('Saturday 18.30 is practice, weekdays have nothing', () => {
  assert.deepEqual(sessionsFor('2027-01-02').map((s) => s.time), ['17:00', '18:30']);
  const practice = sessionsFor('2027-01-02')[1];
  assert.ok(isPractice(practice.id));
  assert.ok(!january().some((s) => isPractice(s.session.id)));
  assert.ok(expects('2027-01-02', practice)({ group_code: 'H' }));
  assert.ok(!expects('2027-01-02', practice)({ group_code: 'G' }));
  assert.ok(!expects('2027-01-02', practice)({ group_code: '' }));
  assert.deepEqual(sessionsFor('2027-01-05'), []);
  assert.ok(findSession('weekday_1830_yakobus'));
});

test('a feast replaces the usual Masses of that day and has its own petugas', () => {
  const easter = { id: 'big_1', name: 'Minggu Paskah', day: '2027-03-28', time: '08:00', site: 'St Yakobus', participant_ids: ['ani'] };
  useSpecials([easter]);
  assert.deepEqual(sessionsFor('2027-03-28'), [easter]);
  assert.ok(expects('2027-03-28', easter)({ id: 'ani', group_code: 'B' }));
  assert.ok(!expects('2027-03-28', easter)({ id: 'budi', group_code: 'B' }));
  const now = Date.parse('2027-03-10T10:00:00+07:00'); // B only has 28 March left, and Easter takes that Mass
  assert.equal(nextDuty('B', {}, now, 'ani').session.name, 'Minggu Paskah');
  assert.equal(nextDuty('B', {}, now, 'budi'), null);
  assert.equal(nextDuty('G', {}, Date.parse('2027-01-01T10:00:00+07:00'), 'ani').day, '2027-01-02');
  assert.ok(!upcomingRota({}, new Date(now)).some((s) => s.day === '2027-03-28'));
  useSpecials([]);
});

test('another Misa besar only replaces the Mass at its own time and church', () => {
  const jubilee = { id: 'big_2', name: 'HUT Paroki', day: '2027-07-25', time: '08:00', site: 'St Yakobus', participant_ids: [] };
  useSpecials([jubilee]);
  const sunday = sessionsFor('2027-07-25');
  assert.equal(sunday.length, 5);
  assert.ok(sunday.includes(jubilee));
  useSpecials([]);
});

test('Easter falls on the right day', () => {
  const known = { 2024: '2024-03-31', 2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28', 2028: '2028-04-16', 2029: '2029-04-01', 2038: '2038-04-25' };
  for (const [year, day] of Object.entries(known)) assert.equal(easterDay(Number(year)), day);
});

test('the next feasts come with dates and times', () => {
  const [easter, christmas] = nextSeasons('2026-12-31');
  assert.deepEqual(easter.steps.map((step) => step.name), ['Minggu Palma', 'Kamis Putih', 'Jumat Agung', 'Sabtu Suci', 'Minggu Paskah']);
  assert.deepEqual([easter.from, easter.to], ['2027-03-20', '2027-03-28']);
  assert.deepEqual(easter.steps[2].slots.map((slot) => slot.day), Array(5).fill('2027-03-26'));
  assert.deepEqual([christmas.from, christmas.to], ['2027-12-24', '2027-12-25']);
  assert.equal(nextSeasons('2027-03-29')[0].id, 'natal');
  assert.equal(nextSeasons('2027-03-28')[0].id, 'pekan-suci');
});

test('goals come closer and never go back', () => {
  assert.deepEqual([0, 3, 7].map((n) => nextGoal(n)[0]), [3, 6, 12]);
  assert.equal(nextGoal(48), null);
  assert.deepEqual([2, 3, 23, 400].map(titleOf), ['', 'Misdinar Semangat', 'Misdinar Setia', 'Misdinar Andalan']);
});

test('children with the same first name can be told apart', () => {
  const all = ['Ani Budiarti', 'Ani Candra', 'Ani Bintang', 'Edo'].map((display_name, id) => ({ id, display_name }));
  assert.deepEqual(all.map((kid) => shortName(kid, all)), ['Ani Budiarti', 'Ani C', 'Ani Bintang', 'Edo']);
});

test('an extra Mass on a Saturday leaves practice and the usual Mass alone, a feast does not', () => {
  const on = (name, day) => [{ id: 'big_1', name, day, time: '10:00', site: 'St Yakobus', participant_ids: [] }];
  const ids = (day) => sessionsFor(day).map((one) => one.id);
  const practice = nextPractice('G', Date.parse('2027-01-10T05:00:00Z'));
  try {
    useSpecials(on('Perkawinan', practice));
    assert.deepEqual(ids(practice), ['big_1', 'sat_1700_yakobus', 'sat_1830_latihan']);
    assert.equal(nextPractice('G', Date.parse('2027-01-10T05:00:00Z')), practice);
    useSpecials(on('Sabtu Suci', '2027-03-27'));
    assert.deepEqual(ids('2027-03-27'), ['big_1']);
    assert.equal(practiceGroups('2027-03-27'), '');
  } finally { useSpecials([]); }
});

test('a Mass that comes back is one row per date, a feast is one row', () => {
  const mass = (name, day) => ({ name, day });
  assert.ok(!isSameFeast(mass('Jumat Pertama', '2027-02-05'), mass('Jumat Pertama', '2027-03-05')));
  assert.ok(isSameFeast(mass('Jumat Pertama', '2027-02-05'), mass('Jumat Pertama', '2027-02-05')));
  assert.ok(isSameFeast(mass('Natal', '2027-12-24'), mass('Natal', '2027-12-25')));
  assert.ok(!isSameFeast(mass('Natal', '2027-12-25'), mass('Natal', '2028-12-25')));
});
