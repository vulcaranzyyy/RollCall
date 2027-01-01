import test from 'node:test';
import assert from 'node:assert/strict';
import { absentees, groupHistory, scanNow } from '../js/team.js';
import { useSpecials } from '../js/schedule.js';

const at = (text) => Date.parse(`${text}:00+07:00`);
const members = ['a', 'b', 'c'].map((id) => ({ id, group_code: 'H' })); // H serves on 3 Jan 2027 at 08.00
const row = (participant_id, day, mass_session, minutes = 60) => ({ participant_id, day, mass_session, punch_in: `${day}T01:00:00.000Z`, punch_out: new Date(Date.parse(`${day}T01:00:00.000Z`) + minutes * 60000).toISOString() });

test('a kelompok can be scanned only within two hours of its own Mass or practice', () => {
  assert.equal(scanNow(members, {}, at('2027-01-03T08:05')).session.id, 'sun_0800_yakobus');
  assert.equal(scanNow(members, {}, at('2027-01-03T06:00')).session.id, 'sun_0800_yakobus');
  assert.equal(scanNow(members, {}, at('2027-01-03T05:59')), null);
  assert.equal(scanNow(members, {}, at('2027-01-03T10:30')), null);
  assert.equal(scanNow(members, {}, at('2027-01-02T18:20')).session.id, 'sat_1830_latihan');
  assert.equal(scanNow(members, {}, at('2027-01-05T08:00')), null);
});

test('a changed rota moves the scan to the new kelompok', () => {
  assert.equal(scanNow(members, { '2027-01-03|sun_0800_yakobus': 'B' }, at('2027-01-03T08:05')), null);
});

test('a Misa besar can be scanned when a child of the kelompok is petugas', () => {
  useSpecials([{ id: 'big_1', name: 'Kamis Putih', day: '2027-03-25', time: '17:00', site: 'St Yakobus', participant_ids: ['b'] }]);
  assert.equal(scanNow(members, {}, at('2027-03-25T17:00')).session.id, 'big_1');
  assert.equal(scanNow([members[0]], {}, at('2027-03-25T17:00')), null);
  useSpecials([]);
});

test('history lists who was expected and who came, and leaves out what was never recorded', () => {
  const now = at('2027-01-20T10:00');
  const attendance = [row('a', '2027-01-03', 'sun_0800_yakobus'), row('b', '2027-01-03', 'sun_0800_yakobus', 0), row('x', '2027-01-02', 'sat_1830_latihan'), row('c', '2027-01-10', 'sun_0800_yakobus')];
  const history = groupHistory({ members, attendance, now });
  assert.deepEqual(history.map(({ day, name, here }) => [day, name, here]), [['2027-01-03', '', ['a']], ['2027-01-02', 'Latihan', []]]);
  assert.deepEqual(history[0].expected, ['a', 'b', 'c']);
  assert.equal(groupHistory({ members, attendance, now, since: '2027-01-04' }).length, 0);
});

test('who did not come: of those who said yes, else of the kelompok', () => {
  const session = { id: 'sun_0800_yakobus', time: '08:00', site: 'St Yakobus' };
  const away = (more) => absentees({ day: '2027-01-03', session, kids: members, present: new Set(['a']), ...more }).map((kid) => kid.id).join('');
  assert.equal(away({}), 'bc');
  assert.equal(away({ planned: ['a', 'b'] }), 'b');
  assert.equal(away({ present: new Set() }), '', 'nobody was marked, so nothing is known');
  assert.equal(away({ since: '2027-04-01' }), '', 'the kelompok of that time are not known any more');
  assert.equal(away({ since: '2027-04-01', planned: ['c'] }), 'c');
});
