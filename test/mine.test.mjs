import test from 'node:test';
import assert from 'node:assert/strict';
import { comingMasses, guardsAt, massAt, myMass } from '../js/mine.js';
import { practiceNow, slotKey, useSpecials } from '../js/schedule.js';

const at = (text) => Date.parse(`${text}:00+07:00`);
// January 2027: G serves on Saturday 2, N H A B C on Sunday 3, D on Saturday 9.
const staff = [
  { id: 's1', name: 'Siti Contoh', username: 'siti', group_code: 'H' },
  { id: 's2', name: 'Budi Contoh', username: 'budi', group_code: 'G' },
  { id: 's3', name: 'Rina Contoh', username: 'rina', group_code: '' },
  { id: 's4', name: 'Romo Contoh', username: 'romo', group_code: '', is_overseer: true },
  { id: 's5', name: 'Tanpa Akun', username: '', group_code: 'N' },
];
const SATURDAY = '2027-01-02|sat_1700_yakobus';
const SUNDAY_EARLY = '2027-01-03|sun_0730_p2';
const SUNDAY_LATE = '2027-01-03|sun_1100_yakobus';
const keyOf = (username, now, duty = {}, overrides = {}) => {
  const mass = myMass({ staff, duty, overrides }, username, at(now));
  return mass && slotKey(mass.day, mass.id);
};

test('the Mass a pengurus stands guard at is theirs, whatever their own kelompok', () => {
  const duty = { [SATURDAY]: ['s1', 's3'], [SUNDAY_EARLY]: ['s2', ''] };
  assert.equal(keyOf('siti', '2027-01-01T10:00', duty), SATURDAY);
  assert.equal(keyOf('rina', '2027-01-01T10:00', duty), SATURDAY);
  assert.equal(keyOf('budi', '2027-01-01T10:00', duty), SUNDAY_EARLY);
  assert.deepEqual(guardsAt({ staff, duty }, SUNDAY_EARLY).map((one) => one.name), ['Budi Contoh']);
});

test('with two duties in one weekend the second one comes when the first is over', () => {
  const duty = { [SATURDAY]: ['s3', 's2'], [SUNDAY_EARLY]: ['s3', 's1'], [SUNDAY_LATE]: ['s3', 's1'] };
  assert.equal(keyOf('rina', '2027-01-02T18:59', duty), SATURDAY);
  assert.equal(keyOf('rina', '2027-01-02T19:00', duty), SUNDAY_EARLY);
  assert.equal(keyOf('rina', '2027-01-03T09:29', duty), SUNDAY_EARLY);
  assert.equal(keyOf('rina', '2027-01-03T09:30', duty), SUNDAY_LATE);
});

test('a duty weeks away is still theirs', () => {
  assert.equal(keyOf('rina', '2027-01-01T10:00', { '2027-01-23|sat_1700_yakobus': ['s3', ''] }), '2027-01-23|sat_1700_yakobus');
});

test('without a jaga schedule it is the next Mass of their kelompok', () => {
  assert.equal(keyOf('budi', '2027-01-01T10:00'), SATURDAY);
  assert.equal(keyOf('siti', '2027-01-01T10:00'), '2027-01-03|sun_0800_yakobus');
  assert.equal(keyOf('siti', '2027-01-01T10:00', {}, { [SATURDAY]: 'H' }), SATURDAY, 'a changed rota counts');
  assert.equal(keyOf('budi', '2027-01-01T10:00', { [SATURDAY]: ['s1', 's3'] }), SATURDAY, 'no coming duty of their own');
});

test('a duty wins from an earlier Mass of their own kelompok', () => {
  assert.equal(keyOf('budi', '2027-01-01T10:00', { [SATURDAY]: ['s1', 's3'], [SUNDAY_LATE]: ['s2', ''] }), SUNDAY_LATE);
});

test('nothing is guessed for a pendamping, without a kelompok, or without an entry in the list', () => {
  for (const username of ['romo', 'rina', 'kepala', '', undefined]) assert.equal(keyOf(username, '2027-01-01T10:00'), null, String(username));
  assert.equal(keyOf('budi', '2027-04-01T10:00'), null, 'a month without a list');
});

test('the coming Masses are of seven days, without practice and without what is over', () => {
  const days = (now) => comingMasses(at(now)).map((mass) => slotKey(mass.day, mass.id));
  assert.equal(days('2027-01-01T10:00').length, 6);
  assert.equal(days('2027-01-01T10:00')[0], SATURDAY);
  assert.equal(days('2027-01-02T19:00')[0], SUNDAY_EARLY);
});

test('practice opens by itself from 18.00 to 20.30 on Saturday only', () => {
  const open = (now) => practiceNow(now.slice(0, 10), at(now))?.id || '';
  assert.deepEqual(['2027-01-02T17:59', '2027-01-02T18:00', '2027-01-02T20:29', '2027-01-02T20:30', '2027-01-03T18:30'].map(open), ['', 'sat_1830_latihan', 'sat_1830_latihan', '', '']);
});

test('a chosen Mass is found again by its key, a removed Misa besar is not', () => {
  useSpecials([{ id: 'big_1', name: 'Kamis Putih', day: '2027-03-25', time: '17:00', site: 'St Yakobus', participant_ids: [] }]);
  assert.equal(massAt('2027-03-25|big_1').name, 'Kamis Putih');
  useSpecials([]);
  assert.equal(massAt('2027-03-25|big_1'), null);
  assert.equal(massAt(''), null);
  assert.equal(massAt(SATURDAY).day, '2027-01-02');
});
