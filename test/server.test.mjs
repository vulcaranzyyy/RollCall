// The real server's rules against a real SQLite database, with a clock that can be moved. Every name is made up.
import test, { beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createParish } from '../server/parish.js';
import { READS } from '../js/actions.js';
import { placeOf } from '../server/safety.js';
import { BODIES } from '../js/shapes.js';

const SETUP = 'a-long-setup-code-for-tests-only';
const STAFF_PASSWORD = 'kucingmangga4821';
const SUNDAY = '2027-01-03'; // N H A B C, so kelompok H serves at 08.00
const at = (day, time) => mock.timers.setTime(Date.parse(`${day}T${time}:00+07:00`));
mock.timers.enable({ apis: ['Date'], now: Date.parse(`${SUNDAY}T07:50:00+07:00`) });

function open(file = new DatabaseSync(':memory:')) {
  const heard = [];
  const sql = (query, ...values) => file.prepare(query).all(...values);
  let depth = 0;
  const atomic = (work) => {
    if (depth) return work();
    depth += 1;
    file.exec('BEGIN');
    try { const result = work(); file.exec('COMMIT'); return result; } catch (error) { file.exec('ROLLBACK'); throw error; } finally { depth -= 1; }
  };
  let gone = [];
  const parish = createParish({ sql, atomic, setupCode: SETUP, notify: (isListener, except) => heard.push({ isListener, except }), disconnect: (isGone) => { gone.push(isGone); } });
  const ask = (action, { token = '', body, params, address = '1.1.1.1', method = body || !READS.has(action) ? 'POST' : 'GET' } = {}) => parish.handle({ method, action, params, body, token, address });
  const ok = (...args) => { const got = ask(...args); assert.equal(got.status, 200, `${args[0]}: ${JSON.stringify(got.reply)}`); return got.reply; };
  const code = (...args) => ask(...args).reply.error;
  return { file, sql, parish, ask, ok, code, heard, gone };
}

/** One pengurus, kelompok H with three children and a PIC, kelompok G with one. */
function parishWithPeople() {
  const p = open();
  const boss = p.ask('setup', { body: { code: SETUP, username: 'kepala', password: STAFF_PASSWORD } }).cookie.token;
  p.ok('import_participants', { token: boss, body: {
    participants: [['Adi Contoh', 'H', 'pmb'], ['Siti Contoh', 'H', 'senior'], ['Rina Contoh', 'H'], ['Budi Contoh', 'G'], ['Tanpa Akun', 'H']].map(([display_name, group_code, level]) => ({ display_name, group_code, level })),
    families: [['Adi Contoh', 'Budi Contoh']], staff: [{ name: 'Ayu', group_code: 'H' }, { name: 'Bram', group_code: 'G' }],
  } });
  const join = (display_name, group_code) => {
    const { user } = p.ok('register', { token: boss, body: { password: 'pisang1234', display_name, group_code } });
    const got = p.ask('login', { body: { username: user.username, password: 'pisang1234' } });
    assert.equal(got.status, 200, JSON.stringify(got.reply));
    return { token: got.cookie.token, id: got.reply.user.id, user: got.reply.user };
  };
  const [adi, siti, rina, budi] = [join('Adi Contoh', 'H'), join('Siti Contoh', 'H'), join('Rina Contoh', 'H'), join('Budi Contoh', 'G')];
  p.ok('set_pic', { token: boss, body: { participant_id: rina.id, is_pic: true } });
  const qr = (kid) => p.ok('my_code', { token: kid.token }).code;
  return { ...p, boss, adi, siti, rina, budi, qr };
}
beforeEach(() => at(SUNDAY, '07:50'));

test('the first pengurus: only with the code, only once, never with a weak password', () => {
  const p = open();
  assert.equal(p.code('setup', { body: { code: 'wrong', username: 'kepala', password: STAFF_PASSWORD } }), 'setup_code_wrong');
  assert.equal(p.code('setup', { body: { code: SETUP, username: 'kepala', password: '12345' } }), 'invalid_password');
  const { reply, cookie } = p.ask('setup', { body: { code: SETUP, username: 'kepala', password: STAFF_PASSWORD } });
  assert.equal(reply.user.role, 'supervisor');
  assert.equal(p.ok('me', { token: cookie.token }).user.username, 'kepala');
  assert.equal(p.code('setup', { body: { code: SETUP, username: 'orang2', password: STAFF_PASSWORD } }), 'setup_done');
  const closed = createParish({ sql: open().sql, atomic: (work) => work(), setupCode: undefined });
  assert.equal(closed.handle({ method: 'POST', action: 'setup', body: { code: 'x', username: 'kepala', password: STAFF_PASSWORD } }).reply.error, 'setup_code_wrong');
});

test('a new child asks, and has an account only after a pengurus says yes', () => {
  const p = parishWithPeople();
  const child = { password: '010215', display_name: 'Tanpa Akun', group_code: 'H' };
  const enter = (password = '010215') => p.code('login', { body: { username: 'tanpa akun', password } });
  const requests = () => p.ok('participants', { token: p.boss }).requests;
  assert.equal(p.code('ask_account', { body: { ...child, password: '12345' } }), 'invalid_password');
  assert.equal(p.code('ask_account', { body: { ...child, group_code: 'Z' } }), 'request_failed');
  const before = p.ok('participants', { token: p.boss }).participants;
  const asked = p.ask('ask_account', { body: { ...child, role: 'supervisor', id: 'mine', level: 'senior' } });
  assert.deepEqual([asked.reply, asked.cookie], [{ ok: true }, null]);
  assert.equal(enter(), 'not_accepted');
  assert.equal(enter('salah1'), 'invalid_credentials', 'only who knows the password hears that it is waiting');
  const [request] = requests();
  assert.deepEqual(Object.keys(request).sort(), ['day', 'display_name', 'group_code', 'id']);
  assert.equal(p.code('answer_request', { token: p.adi.token, body: { id: request.id, accept: true } }), 'forbidden');
  const { user } = p.ok('answer_request', { token: p.boss, body: { id: request.id, accept: true } });
  assert.deepEqual([user.role, user.id], ['participant', before.find((kid) => kid.display_name === 'Tanpa Akun').id]);
  assert.equal(p.ok('participants', { token: p.boss }).participants.length, before.length, 'the entry on the list is used');
  assert.equal(enter(), undefined);
  assert.equal(p.code('answer_request', { token: p.boss, body: { id: request.id, accept: true } }), 'changed_elsewhere');
});

test('a request that is refused or belongs to somebody with an account makes nothing', () => {
  const p = parishWithPeople();
  const ask = (display_name) => p.ask('ask_account', { body: { display_name, group_code: 'G', password: '010215' } }).reply;
  assert.deepEqual(ask('Adi Contoh'), ask('Orang Baru'), 'the answer does not say who has an account');
  const [adi, baru] = p.ok('participants', { token: p.boss }).requests;
  assert.equal(p.code('answer_request', { token: p.boss, body: { id: adi.id, accept: true } }), 'has_account');
  p.ok('answer_request', { token: p.boss, body: { id: adi.id, accept: false } });
  p.ok('answer_request', { token: p.boss, body: { id: baru.id, accept: false } });
  assert.equal(p.code('login', { body: { username: 'Orang Baru', password: '010215' } }), 'invalid_credentials');
  const { username } = p.ok('me', { token: p.boss }).user;
  p.ok('ask_account', { body: { display_name: username, group_code: 'G', password: '010215' } });
  const [boss] = p.ok('participants', { token: p.boss }).requests;
  assert.equal(p.code('answer_request', { token: p.boss, body: { id: boss.id, accept: true } }), 'has_account', 'nobody gets the name of a pengurus');
  assert.equal(p.code('login', { body: { username: 'Adi Contoh', password: 'pisang1234' } }), undefined);
  p.sql("UPDATE tries SET count = 30 WHERE key LIKE 'ask %'");
  assert.equal(ask('Satu Lagi').error, 'too_many_tries');
});

test('a pengurus adds a child without losing their own sign-in', () => {
  const p = parishWithPeople();
  const got = p.ask('register', { token: p.boss, body: { password: 'pisang1234', display_name: 'Baru Contoh', group_code: 'G' } });
  assert.equal(got.status, 200);
  assert.equal(got.cookie, null);
  assert.equal(p.ok('me', { token: p.boss }).user.username, 'kepala');
});

test('passwords, tokens and hidden fields never leave the server', () => {
  const p = parishWithPeople();
  const stored = JSON.stringify(p.sql('SELECT * FROM parts')) + JSON.stringify(p.sql('SELECT * FROM sessions'));
  for (const secret of ['pisang1234', STAFF_PASSWORD, p.adi.token, p.boss]) assert.ok(!stored.includes(secret));
  assert.ok(stored.includes('scrypt$16384$8$5$'));
  assert.notEqual(JSON.parse(p.sql("SELECT data FROM parts WHERE kind='users' AND key=?", p.adi.id)[0].data)[0].password, JSON.parse(p.sql("SELECT data FROM parts WHERE kind='users' AND key=?", p.siti.id)[0].data)[0].password);
  at(SUNDAY, '08:05');
  p.ok('scan_member', { token: p.rina.token, body: { code: p.qr(p.adi) } });
  for (const kid of [p.adi, p.rina]) {
    const seen = ['me', 'my_attendance', 'my_next_duty', 'my_service_rewards', ...(kid === p.rina ? ['my_group'] : [])].map((action) => JSON.stringify(p.ok(action, { token: kid.token }))).join();
    assert.doesNotMatch(seen, /password|scrypt|"level"|"family"|staff_id|marked_by|audit_note|senior|pmb/);
  }
  assert.doesNotMatch(JSON.stringify(p.ok('participants', { token: p.boss })), /password|scrypt/);
});

test('every action is closed to everybody it is not for', () => {
  const p = parishWithPeople();
  const all = ['me', 'update_profile', 'change_password'];
  const kid = ['my_attendance', 'my_code', 'my_next_duty', 'my_service_rewards', 'see_thanks', 'claim_service_point'];
  const pic = ['my_group', 'scan_member', 'thank'];
  const staff = ['participants', 'anomalies', 'history', 'punch', 'resolve_punch', 'read_code', 'answer_request', 'mass_group_assignments', 'save_mass_group_assignment', 'save_mass_group_assignments',
    'reset_password', 'register', 'save_acolyte_group', 'set_pic', 'import_participants', 'remove_participant', 'special_masses', 'save_special_masses', 'save_special_mass', 'set_level', 'remove_special_mass', 'mass_plans', 'save_plan', 'service_stats',
    'cutoff', 'quarter_plan', 'save_groups', 'move_in_term', 'save_duty', 'save_staff', 'remove_staff', 'staff_account', 'make_accounts', 'set_families'];
  const known = new Set([...all, ...kid, ...pic, ...staff, 'login', 'ask_account', 'setup', 'logout']);
  assert.deepEqual([...Object.keys(BODIES), ...READS].filter((action) => !known.has(action)), [], 'an action is missing from this test');
  const before = JSON.stringify(p.sql('SELECT * FROM parts'));
  for (const action of [...all, ...kid, ...pic, ...staff]) assert.equal(p.code(action, { body: {} }), 'login_required', action);
  for (const action of [...pic, ...staff]) assert.equal(p.code(action, { token: p.adi.token, body: {} }), 'forbidden', `child ${action}`);
  for (const action of staff) assert.equal(p.code(action, { token: p.rina.token, body: {} }), 'forbidden', `pic ${action}`);
  for (const action of [...kid, ...pic]) assert.equal(p.code(action, { token: p.boss, body: {} }), 'forbidden', `pengurus ${action}`);
  assert.equal(JSON.stringify(p.sql('SELECT * FROM parts')), before);
  for (const action of ['toString', '__proto__', 'constructor', 'hasOwnProperty', '', 'nothing']) assert.equal(p.code(action, { token: p.boss, body: {} }), 'request_failed', action);
  for (const action of staff.filter((one) => !READS.has(one))) assert.equal(p.code(action, { token: p.boss, method: 'GET' }), 'request_failed', `GET ${action}`);
});

test('wrong input is refused, whatever its shape, and changes nothing', () => {
  const p = parishWithPeople();
  const before = JSON.stringify(p.sql('SELECT * FROM parts'));
  const junk = [null, [], 'x', 5, { participant_id: { $ne: 1 } }, { participant_id: ['a'] }, { participant_id: '<b>' }, { id: 7 }];
  for (const action of Object.keys(BODIES).filter((one) => !['login', 'ask_account', 'setup'].includes(one))) {
    for (const body of junk) {
      for (const token of [p.adi.token, p.rina.token, p.boss]) {
        const { status } = p.parish.handle({ method: 'POST', action, body, params: {}, token, address: 'x' });
        assert.ok([400, 403, 429].includes(status), `${action} ${JSON.stringify(body)} ${status}`);
      }
    }
  }
  assert.equal(JSON.stringify(p.sql('SELECT * FROM parts')), before);
  assert.equal(p.code('history', { token: p.boss, params: { offset: '-1' } }), 'request_failed');
  assert.equal(p.code('save_groups', { token: p.boss, body: { from: '2027-04-01', to: '2027-06-30', members: [{ participant_id: p.adi.id, group_code: 'Z' }], pics: [] } }), 'request_failed');
});

test('guessing a password is slowed down per phone and per account', () => {
  const p = parishWithPeople();
  const guess = (address, password = 'salah', username = 'adi') => p.code('login', { address, body: { username, password } });
  for (let i = 0; i < 10; i += 1) assert.equal(guess('9.9.9.9'), 'invalid_credentials');
  assert.equal(guess('9.9.9.9', 'pisang1234'), 'too_many_tries');
  assert.equal(p.ask('login', { address: '2.2.2.2', body: { username: 'adi', password: 'pisang1234' } }).status, 200);
  assert.equal(guess('9.9.9.9', 'salah', 'tidakada'), 'invalid_credentials');
  assert.equal(guess('9.9.9.9', 'salah', 'siti'), 'invalid_credentials');
  at(SUNDAY, '08:10');
  assert.equal(p.ask('login', { address: '9.9.9.9', body: { username: 'adi', password: 'pisang1234' } }).status, 200);
  for (let i = 0; i < 90; i += 1) p.sql("UPDATE tries SET count = count + 1 WHERE key = 'login adi_contoh'");
  // Strangers guessed a hundred times: a new address may try three more, and the child's own phone still gets in.
  for (let i = 0; i < 3; i += 1) assert.equal(guess('3.3.3.3'), 'invalid_credentials');
  assert.equal(guess('3.3.3.3', 'pisang1234'), 'too_many_tries');
  assert.equal(p.ask('login', { address: '4.4.4.4', body: { username: 'adi', password: 'pisang1234' } }).status, 200);
  assert.doesNotMatch(JSON.stringify(p.sql('SELECT * FROM tries')), /9\.9\.9\.9|2\.2\.2\.2/);
  for (let i = 0; i < 10; i += 1) assert.equal(p.code('change_password', { token: p.siti.token, body: { old_password: 'salah', password: 'mangga5678' } }), 'incorrect_password');
  assert.equal(p.code('change_password', { token: p.siti.token, body: { old_password: 'pisang1234', password: 'mangga5678' } }), 'too_many_tries');
});

test('sign-ins end: logout, new password, removed child, and after a long time', () => {
  const p = parishWithPeople();
  const second = p.ask('login', { body: { username: 'adi', password: 'pisang1234' } }).cookie.token;
  p.ok('change_password', { token: second, body: { old_password: 'pisang1234', password: 'mangga5678' } });
  assert.equal(p.code('me', { token: p.adi.token }), 'login_required');
  assert.equal(p.ok('me', { token: second }).user.id, p.adi.id);
  p.ok('reset_password', { token: p.boss, body: { participant_id: p.adi.id, password: 'gajah12345' } });
  assert.equal(p.code('me', { token: second }), 'login_required');
  const third = p.ask('login', { body: { username: 'adi', password: 'gajah12345' } }).cookie.token;
  p.ok('logout', { token: third, body: {} });
  assert.equal(p.code('me', { token: third }), 'login_required');
  p.ok('remove_participant', { token: p.boss, body: { participant_id: p.siti.id } });
  assert.equal(p.code('me', { token: p.siti.token }), 'login_required');
  at('2027-02-20', '10:00');
  assert.equal(p.ask('me', { token: p.boss }).cookie.seconds, 60 * 86400);
  at('2027-03-25', '10:00');
  assert.equal(p.ok('me', { token: p.boss }).user.role, 'supervisor');
  at('2027-05-30', '10:00');
  assert.equal(p.code('me', { token: p.boss }), 'login_required');
  assert.equal(p.code('reset_password', { token: p.rina.token, body: { participant_id: p.budi.id, password: 'gajah12345' } }), 'forbidden');
});

test('the QR is signed: no homemade, changed, old or borrowed code gets through', () => {
  const p = parishWithPeople();
  at(SUNDAY, '08:05');
  const code = p.qr(p.adi);
  const scan = (text, who = p.rina) => p.code('scan_member', { token: who.token, body: { code: text } });
  const stamp = Math.floor(Date.now() / 1000).toString(36);
  for (const fake of ['', 'halo', `MISDINAR1|${p.adi.id}|${stamp}`, `MISDINAR2|${p.adi.id}|${stamp}`, `MISDINAR2|${p.adi.id}|${stamp}|`, code.replace(p.adi.id, p.siti.id), `${code}|x`, code.slice(0, -1), code.replace('MISDINAR2', 'MISDINAR1')]) assert.equal(scan(fake), 'qr_unknown', fake);
  assert.equal(scan(p.qr(p.rina)), 'scan_self');
  assert.equal(scan(p.qr(p.budi)), 'scan_other_group');
  at(SUNDAY, '08:08');
  assert.equal(scan(code), 'qr_old');
  const now = p.qr(p.adi);
  assert.equal(p.ok('read_code', { token: p.boss, body: { code: now } }).participant_id, p.adi.id);
  assert.equal(p.ok('scan_member', { token: p.rina.token, body: { code: now } }).is_new, true);
  assert.equal(p.ok('scan_member', { token: p.rina.token, body: { code: now } }).is_new, false);
  at(SUNDAY, '14:00');
  assert.equal(scan(p.qr(p.siti)), 'scan_closed');
});

test('one child, one Mass, one record and one star, however many phones', () => {
  const p = parishWithPeople();
  at(SUNDAY, '08:05');
  const mass_session = 'sun_0800_yakobus';
  const punch = (type, session = mass_session) => p.ask('punch', { token: p.boss, body: { participant_id: p.adi.id, type, mass_session: session } });
  assert.equal(punch('in', 'sat_1700_yakobus').reply.error, 'wrong_mass');
  const { record } = punch('in').reply;
  assert.equal(punch('in').reply.record.id, record.id, 'a second phone gets the same record');
  assert.equal(p.ok('my_next_duty', { token: p.adi.token }).duty.day, SUNDAY);
  assert.equal(p.ok('scan_member', { token: p.rina.token, body: { code: p.qr(p.adi) } }).is_new, false);
  assert.equal(p.code('claim_service_point', { token: p.adi.token, body: { attendance_id: record.id } }), 'activity_not_eligible');
  at(SUNDAY, '09:10');
  assert.equal(punch('out').status, 200);
  assert.notEqual(p.ok('my_next_duty', { token: p.adi.token }).duty?.day, SUNDAY, 'done and gone home');
  assert.equal(punch('out').reply.error, 'no_open_punch');
  assert.equal(punch('in').reply.error, 'already_done');
  const claim = (kid = p.adi) => p.ask('claim_service_point', { token: kid.token, body: { attendance_id: record.id } }).reply;
  assert.equal(claim(p.siti).error, 'activity_not_eligible');
  assert.equal(claim().claimed, true);
  assert.deepEqual([claim().claimed, claim().points], [false, 1]);
  p.ok('thank', { token: p.rina.token, body: { participant_id: p.adi.id } });
  assert.deepEqual(p.ok('my_service_rewards', { token: p.adi.token }).thanks_from, ['Rina Contoh']);
  assert.equal(p.code('resolve_punch', { token: p.boss, body: { record_id: record.id, punch_out: '2027-01-03T20:00:00.000Z' } }), 'invalid_punch_out');
  assert.equal(p.code('resolve_punch', { token: p.boss, body: { record_id: record.id, punch_out: 'kemarin' } }), 'invalid_punch_out');
  p.ok('resolve_punch', { token: p.boss, body: { record_id: record.id, punch_out: record.punch_in, note: 'Salah tekan' } });
  const rewards = p.ok('my_service_rewards', { token: p.adi.token });
  assert.deepEqual([rewards.points, rewards.group_points, rewards.thanks_from], [0, 0, []]);
  assert.equal(punch('in').status, 200);
  assert.equal(p.code('resolve_punch', { token: p.boss, body: { record_id: record.id, punch_out: new Date(Date.now()).toISOString() } }), 'already_done', 'an erased row stays erased');
});

test('after two hours the server signs a child out by itself', () => {
  const p = parishWithPeople();
  at(SUNDAY, '08:05');
  p.ok('punch', { token: p.boss, body: { participant_id: p.adi.id, type: 'in', mass_session: 'sun_0800_yakobus' } });
  at(SUNDAY, '10:05');
  assert.equal(p.ok('my_attendance', { token: p.adi.token }).items[0].punch_out, '2027-01-03T03:05:00.000Z');
  assert.deepEqual(p.ok('anomalies', { token: p.boss }).open_sessions, []);
});

test('pengurus get their own accounts, and lose them with their name', () => {
  const p = parishWithPeople();
  const [ayu, bram] = p.ok('quarter_plan', { token: p.boss }).staff;
  assert.equal(ayu.username, '');
  assert.equal(p.code('staff_account', { token: p.boss, body: { id: ayu.id, password: '12345' } }), 'invalid_password');
  const made = p.ok('staff_account', { token: p.boss, body: { id: ayu.id, password: 'gajahkelapa1234' } });
  assert.equal(made.username, 'ayu');
  const token = p.ask('login', { body: { username: 'ayu', password: 'gajahkelapa1234' } }).cookie.token;
  assert.equal(p.ok('me', { token }).user.role, 'supervisor');
  assert.equal(p.code('staff_account', { token, body: { id: ayu.id, password: 'gajahkelapa1235' } }), 'own_account');
  assert.equal(p.code('remove_staff', { token, body: { id: ayu.id } }), 'own_account');
  p.ok('staff_account', { token, body: { id: bram.id, password: 'gajahkelapa9999' } });
  p.ok('staff_account', { token: p.boss, body: { id: ayu.id, password: 'gajahkelapa5678' } });
  assert.equal(p.code('me', { token }), 'login_required');
  p.ok('remove_staff', { token: p.boss, body: { id: ayu.id } });
  assert.equal(p.code('login', { body: { username: 'ayu', password: 'gajahkelapa5678' } }), 'invalid_credentials');
  assert.equal(p.code('remove_participant', { token: p.boss, body: { participant_id: p.ok('me', { token: p.boss }).user.id } }), 'request_failed');
});

test('photos: only a real JPEG, and only for the child, their PIC and pengurus', () => {
  const p = parishWithPeople();
  const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
  for (const bad of ['data:text/html;base64,PGI+', `data:image/jpeg;base64,${Buffer.from('<svg>').toString('base64')}`, 'https://example.com/a.jpg', 'javascript:1']) assert.equal(p.code('update_profile', { token: p.adi.token, body: { profile_photo: bad } }), 'photo_invalid', bad);
  const { user } = p.ok('update_profile', { token: p.adi.token, body: { profile_photo: jpeg, display_name: 'Lain', username: 'kepala', role: 'supervisor' } });
  assert.deepEqual([user.display_name, user.username, user.role], ['Adi Contoh', 'adi_contoh', 'participant']);
  const params = Object.fromEntries(new URL(user.profile_photo, 'http://x').searchParams);
  const see = (token) => p.ask('photo', { params, token, method: 'GET' });
  for (const token of [p.adi.token, p.rina.token, p.boss]) assert.equal(see(token).file[0], 0xff);
  assert.deepEqual([see(p.siti.token).status, see(p.budi.token).status, see('').status], [403, 403, 401]);
  p.ok('remove_participant', { token: p.boss, body: { participant_id: p.adi.id } });
  assert.equal(p.sql('SELECT * FROM photos').length, 0);
});

test('a restart loses nothing, and a failed request leaves nothing half done', () => {
  const p = parishWithPeople();
  at(SUNDAY, '08:05');
  p.ok('scan_member', { token: p.rina.token, body: { code: p.qr(p.adi) } });
  p.ok('save_mass_group_assignment', { token: p.boss, body: { day: '2027-04-04', mass_session: 'sun_0800_yakobus', group_code: 'H' } });
  const [ayu] = p.ok('quarter_plan', { token: p.boss }).staff;
  p.ok('save_duty', { token: p.boss, body: { duty: { '2027-01-10|sun_0800_yakobus': [ayu.id, ''] }, absences: { '2027-01-09': [ayu.id] } } });
  const asked = (one) => ['participants', 'history', 'quarter_plan', 'mass_group_assignments', 'service_stats', 'anomalies'].map((action) => JSON.stringify(one.ok(action, { token: p.boss })));
  const again = open(p.file);
  assert.deepEqual(asked(again), asked(p));
  assert.equal(again.ok('scan_member', { token: p.rina.token, body: { code: p.qr(p.adi) } }).is_new, false);
  // The disk refuses one of the writes: the answer is an error and memory still equals the database.
  const broken = open();
  const boss = broken.ask('setup', { body: { code: SETUP, username: 'kepala', password: STAFF_PASSWORD } }).cookie.token;
  broken.file.exec("CREATE TRIGGER full BEFORE INSERT ON parts WHEN NEW.kind = 'staff' BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  const hush = mock.method(console, 'error', () => {});
  assert.equal(broken.ask('import_participants', { token: boss, body: { participants: [{ display_name: 'Satu Dua', group_code: 'A' }], families: [], staff: [{ name: 'Ayu', group_code: '' }] } }).status, 500);
  hush.mock.restore();
  assert.equal(broken.ok('participants', { token: boss }).participants.length, 0);
  assert.equal(open(broken.file).ok('participants', { token: boss }).participants.length, 0);
});

test('a new quarter starts by itself on its first day', () => {
  const p = parishWithPeople();
  const members = [[p.adi, 'G'], [p.siti, 'H'], [p.rina, 'G'], [p.budi, 'H']].map(([kid, group_code]) => ({ participant_id: kid.id, group_code }));
  p.ok('save_groups', { token: p.boss, body: { from: '2027-04-01', to: '2027-06-30', members, pics: [p.budi.id] } });
  at('2027-03-31', '23:00');
  assert.equal(p.ok('me', { token: p.adi.token }).user.group_code, 'H');
  at('2027-04-01', '00:01');
  assert.equal(p.ok('me', { token: p.adi.token }).user.group_code, 'G');
  assert.equal(p.ok('me', { token: p.budi.token }).user.role, 'pic');
  assert.equal(p.code('my_group', { token: p.rina.token }), 'forbidden');
  const other = parishWithPeople();
  assert.deepEqual(other.ok('quarter_plan', { token: other.boss }).terms, []);
});

test('only the phones that need to know hear about a change', () => {
  const p = parishWithPeople();
  const users = () => ['adi', 'siti', 'rina', 'budi', 'kepala'].filter((name) => {
    const { reply } = p.ask('me', { token: { adi: p.adi.token, siti: p.siti.token, rina: p.rina.token, budi: p.budi.token, kepala: p.boss }[name] });
    return p.heard.at(-1).isListener(reply.user);
  });
  at(SUNDAY, '08:05');
  p.ok('scan_member', { token: p.rina.token, body: { code: p.qr(p.adi) } });
  assert.deepEqual(users(), ['adi', 'rina', 'kepala']);
  assert.equal(p.heard.at(-1).except, createHash('sha256').update(p.rina.token).digest('base64url'));
  p.ok('save_mass_group_assignment', { token: p.boss, body: { day: '2027-04-04', mass_session: 'sun_0800_yakobus', group_code: 'H' } });
  assert.deepEqual(users(), ['adi', 'siti', 'rina', 'budi', 'kepala']);
  p.ok('save_staff', { token: p.boss, body: { id: '', name: 'Cahya', group_code: '' } });
  assert.deepEqual(users(), ['kepala']);
  p.ok('reset_password', { token: p.boss, body: { participant_id: p.budi.id, password: 'gajah12345' } });
  assert.deepEqual(p.gone.at(-1)(createHash('sha256').update(p.budi.token).digest('base64url')), true);
});

test('nobody can fill the database: sign-ins, password changes, wrong guesses and new accounts all have an end', () => {
  const p = parishWithPeople();
  const rows = () => p.sql('SELECT count(*) AS n FROM sessions WHERE user_id = ?', p.adi.id)[0].n;
  const answers = Array.from({ length: 41 }, () => p.code('login', { address: '5.5.5.5', body: { username: 'adi', password: 'pisang1234' } }));
  assert.equal(answers.filter((one) => !one).length, 39, 'forty a day, one was used above');
  assert.equal(answers[40], 'too_many_tries');
  assert.equal(rows(), 10);
  p.sql("UPDATE tries SET count = 30 WHERE key = 'in siti_contoh'");
  for (let i = 0; i < 30; i += 1) p.ok('change_password', { token: p.siti.token, body: { old_password: i % 2 ? 'mangga5678' : 'pisang1234', password: i % 2 ? 'pisang1234' : 'mangga5678' } });
  assert.equal(p.code('change_password', { token: p.siti.token, body: { old_password: 'pisang1234', password: 'mangga5678' } }), 'too_many_tries');
  p.code('login', { address: '6.6.6.6', body: { username: 'budi', password: 'salah' } });
  p.sql("UPDATE tries SET count = 1000 WHERE key LIKE 'day %'");
  assert.equal(p.code('login', { address: '6.6.6.6', body: { username: 'budi', password: 'pisang1234' } }), 'too_many_tries');
  const kid = { password: 'pisang1234', display_name: 'Baru Contoh', group_code: 'H' };
  p.ok('ask_account', { address: '7.7.7.7', body: kid });
  p.sql("UPDATE tries SET count = 200 WHERE key = 'asks'");
  assert.equal(p.code('ask_account', { address: '7.7.7.8', body: kid }), 'too_many_tries');
  assert.equal(p.code('register', { token: p.boss, body: kid }), undefined);
});

test('a new setup code replaces a lost first account, an old one never works again', () => {
  const file = new DatabaseSync(':memory:');
  const first = open(file);
  const body = { code: SETUP, username: 'kepala', password: STAFF_PASSWORD };
  const old = first.ask('setup', { body }).cookie.token;
  const later = createParish({ sql: first.sql, atomic: (work) => work(), setupCode: 'another-long-setup-code-for-tests' });
  const setup = (code, username = 'kepala') => later.handle({ method: 'POST', action: 'setup', body: { ...body, code, username, password: 'gunungombak7731' } });
  assert.equal(setup(SETUP).reply.error, 'setup_code_wrong');
  const { status, cookie } = setup('another-long-setup-code-for-tests', 'kepala2');
  assert.equal(status, 200);
  assert.equal(setup('another-long-setup-code-for-tests').reply.error, 'setup_done');
  const me = (token) => later.handle({ method: 'GET', action: 'me', token });
  assert.equal(me(old).status, 401);
  assert.equal(me(cookie.token).reply.user.username, 'kepala2');
  assert.equal(later.handle({ method: 'POST', action: 'login', body: { username: 'kepala', password: STAFF_PASSWORD } }).reply.error, 'invalid_credentials');
});

test('everybody picks any 6 characters', () => {
  const p = parishWithPeople();
  const join = (display_name, password) => p.code('register', { token: p.boss, body: { password, display_name, group_code: 'H' } });
  assert.equal(join('Tanpa Akun', '01021'), 'invalid_password');
  assert.equal(join('Tanpa Akun', '010215'), undefined);
  assert.equal(p.code('login', { body: { username: 'Tanpa Akun', password: '010215' } }), undefined);
  let old_password = 'pisang1234';
  for (const password of ['111111', 'qwerty', 'adi123', '!!!!!!']) {
    assert.equal(p.code('change_password', { token: p.adi.token, body: { old_password, password } }), undefined, password);
    old_password = password;
  }
  const pengurus = (password) => p.code('change_password', { token: p.boss, body: { old_password: STAFF_PASSWORD, password } });
  assert.equal(pengurus('01021'), 'invalid_password');
  assert.equal(pengurus('010215'), undefined);
});

test('ready accounts: the whole list at once, in the kelompok of the list, and nobody loses an account', () => {
  const p = parishWithPeople();
  const people = [['Tanpa Akun', '010215'], ['Ayu', '020210'], ['Adi Contoh', '030312'], ['Tidak Dikenal', '040412']].map(([name, password]) => ({ name, password }));
  assert.deepEqual(p.ok('make_accounts', { token: p.boss, body: { people } }), { made: 2, fixed: 0, unknown: ['Tidak Dikenal'] });
  assert.deepEqual(p.ok('make_accounts', { token: p.boss, body: { people } }), { made: 0, fixed: 0, unknown: ['Tidak Dikenal'] });
  const enter = (username, password) => p.ask('login', { body: { username, password } }).reply;
  const child = enter('tanpa  AKUN', '010215').user;
  assert.deepEqual([child.role, child.group_code, child.username], ['participant', 'H', 'tanpa_akun']);
  assert.equal(enter('Ayu', '020210').user.role, 'supervisor');
  assert.equal(enter('Adi Contoh', '030312').error, 'invalid_credentials', 'the first password stays');
  assert.equal(enter('Adi Contoh', 'pisang1234').user.username, 'adi_contoh');
  assert.equal(p.code('make_accounts', { token: p.boss, body: { people: [{ name: 'Tanpa Akun', password: '123' }] } }), 'invalid_password');
});

test('every spelling of a name counts as the same account for wrong passwords', () => {
  const p = parishWithPeople();
  const wrong = (username) => p.code('login', { body: { username, password: 'salah1' } });
  for (const name of ['adi', 'Adi', 'Adi Contoh', 'adi  contoh', 'ADI CONTOH', 'Adi contoh', 'Contoh Adi', 'adi', 'Adi Contoh Baru', 'adi_contoh']) assert.equal(wrong(name), 'invalid_credentials', name);
  assert.equal(wrong('Adi Contoh'), 'too_many_tries');
  assert.equal(wrong('Siti Contoh'), 'invalid_credentials');
});

test('a PIC who scans does not learn who marked or corrected a row', () => {
  const p = parishWithPeople();
  at(SUNDAY, '07:55');
  for (const is_new of [true, false]) {
    const reply = p.ok('scan_member', { token: p.rina.token, body: { code: p.qr(p.adi) } });
    assert.equal(reply.is_new, is_new);
    assert.deepEqual(Object.keys(reply.record).sort(), ['id', 'participant_id']);
  }
});

test('one IPv6 phone cannot pose as many', () => {
  const same = ['2001:db8:0:1::1', '2001:db8:0:1:ffff::2', '2001:DB8::1:0:0:0:3', '2001:0db8:0000:00ff::9'].map(placeOf);
  assert.deepEqual([...new Set(same)], ['20010db8000000']);
  assert.notEqual(placeOf('2001:db8:0:100::1'), same[0]);
  assert.equal(placeOf('2001:db8::1'), placeOf('2001:db8::2'));
  assert.equal(placeOf('36.68.1.2'), '36.68.1.2');
});

test('the last doors: no accounts before the first pengurus, no free password checks, an end to guessing from everywhere', () => {
  const empty = open();
  assert.equal(empty.code('register', { body: { password: 'pisang1234', display_name: 'Adi Contoh', group_code: 'H' } }), 'login_required');
  const p = parishWithPeople();
  assert.equal(p.code('change_password', { token: p.adi.token, body: { old_password: 'salah', password: 'x' } }), 'invalid_password');
  p.code('login', { address: '8.8.8.8', body: { username: 'adi', password: 'salah' } });
  p.sql("UPDATE tries SET count = 2500 WHERE key = 'all adi_contoh'");
  assert.equal(p.code('login', { address: '8.8.4.4', body: { username: 'adi', password: 'pisang1234' } }), 'too_many_tries');
  p.code('login', { address: '8.8.8.8', body: { username: 'kepala', password: 'salah' } });
  assert.equal(p.sql("SELECT count(*) AS n FROM tries WHERE key = 'all kepala'")[0].n, 0);
});

test('two pengurus choose petugas at the same time and nobody is lost', () => {
  const p = parishWithPeople();
  at(SUNDAY, '08:05');
  const { items } = p.ok('save_special_masses', { token: p.boss, body: { name: 'Natal', days: ['2027-12-24'], masses: [{ day: '2027-12-24', time: '17:00', site: 'St Yakobus' }] } });
  const change = (add, remove = []) => p.ok('save_special_mass', { token: p.boss, body: { id: items[0].id, add, remove } }).mass.participant_ids;
  change([p.adi.id]);
  assert.deepEqual(change([p.siti.id, 'nobody']), [p.adi.id, p.siti.id]);
  assert.deepEqual(change([], [p.adi.id]), [p.siti.id]);
});

test('a new password from the pengurus also ends the wait after wrong ones, for that child only', () => {
  const p = parishWithPeople();
  const login = (username, password) => p.code('login', { address: '9.9.9.9', body: { username, password } });
  for (let i = 0; i < 11; i += 1) { login('adi', 'salah'); login('siti', 'salah'); }
  assert.equal(login('adi', 'pisang1234'), 'too_many_tries');
  p.ok('reset_password', { token: p.boss, body: { participant_id: p.adi.id, password: 'gajah12345' } });
  assert.notEqual(login('adi', 'gajah12345'), 'too_many_tries');
  assert.equal(login('siti', 'pisang1234'), 'too_many_tries');
});

test('naming petugas tells only the children named, a new Misa besar tells everybody', () => {
  const p = parishWithPeople();
  at(SUNDAY, '08:05');
  const wakes = (work) => { const from = p.heard.length; const reply = work(); return [reply, p.heard.slice(from).map(({ isListener }) => [p.adi, p.siti].map((kid) => isListener(p.parish.userById(kid.id)))).flat()]; };
  const [{ items }, all] = wakes(() => p.ok('save_special_masses', { token: p.boss, body: { name: 'Natal', days: ['2027-12-24'], masses: [{ day: '2027-12-24', time: '17:00', site: 'St Yakobus' }] } }));
  assert.deepEqual(all, [true, true]);
  assert.deepEqual(wakes(() => p.ok('save_special_mass', { token: p.boss, body: { id: items[0].id, add: [p.adi.id], remove: [] } }))[1], [true, false]);
});

const SPRING = { from: '2027-04-01', to: '2027-06-30' };
const termOf = (p) => p.ok('quarter_plan', { token: p.boss }).terms[0];
const letters = (term) => Object.fromEntries(term.members.map((one) => [one.participant_id, one.group_code]));

test('two pengurus change the same saved quarter and both changes stay', () => {
  const p = parishWithPeople();
  const members = [[p.adi, 'G'], [p.siti, 'H'], [p.rina, 'G'], [p.budi, 'H']].map(([kid, group_code]) => ({ participant_id: kid.id, group_code }));
  p.ok('save_groups', { token: p.boss, body: { ...SPRING, members, pics: [p.budi.id], is_new: true } });
  assert.equal(p.code('save_groups', { token: p.boss, body: { ...SPRING, members: [], pics: [], is_new: true } }), 'changed_elsewhere');
  const move = (body) => p.ok('move_in_term', { token: p.boss, body: { from: SPRING.from, ...body } });
  move({ members: [{ participant_id: p.adi.id, group_code: 'B' }] });
  move({ members: [{ participant_id: p.siti.id, group_code: 'C' }] });
  assert.equal(p.code('move_in_term', { token: p.boss, body: { from: SPRING.from, members: [], pic: 'nobody' } }), 'request_failed');
  move({ members: [], pic: p.rina.id });
  assert.deepEqual(letters(termOf(p)), { [p.adi.id]: 'B', [p.siti.id]: 'C', [p.rina.id]: 'G', [p.budi.id]: 'H' });
  assert.deepEqual(termOf(p).pics.sort(), [p.budi.id, p.rina.id].sort());
  move({ members: [{ participant_id: p.budi.id, group_code: 'A' }] });
  assert.deepEqual(termOf(p).pics, [p.rina.id], 'a PIC who moves is no longer PIC');
  assert.equal(p.code('move_in_term', { token: p.boss, body: { from: '2027-07-01', members: [] } }), 'changed_elsewhere');
});

test('a new Mass schedule does not replace what another pengurus filled in meanwhile', () => {
  const p = parishWithPeople();
  const slot = { day: '2027-04-03', mass_session: 'sat_1700_yakobus' };
  const save = (one) => p.code('save_mass_group_assignments', { token: p.boss, body: { assignments: [{ ...slot, ...one }] } });
  p.ok('save_mass_group_assignment', { token: p.boss, body: { ...slot, group_code: 'B' } });
  assert.equal(save({ group_code: 'A', before: '' }), 'changed_elsewhere');
  p.ok('save_mass_group_assignments', { token: p.boss, body: { assignments: [{ ...slot, group_code: 'A', before: 'B' }] } });
});

test('feast times: only what was switched off goes, a Mass from another pengurus stays, today keeps its attendance', () => {
  const p = parishWithPeople();
  const day = '2027-12-24';
  const mass = (time, on = day) => ({ day: on, time, site: 'St Yakobus' });
  const save = (body) => p.ok('save_special_masses', { token: p.boss, body: { name: 'Malam Natal', days: [day], ...body } }).items.map((one) => one.time).sort();
  save({ masses: [mass('17:00'), mass('20:30')], off: [] });
  assert.deepEqual(save({ masses: [mass('17:00'), mass('23:00')], off: [mass('20:30')] }), ['17:00', '23:00']);
  assert.deepEqual(save({ masses: [mass('17:00')], off: [mass('20:30')] }), ['17:00', '23:00']);
  at(SUNDAY, '08:05');
  p.ok('punch', { token: p.boss, body: { participant_id: p.adi.id, type: 'in', mass_session: 'sun_0800_yakobus' } });
  assert.equal(p.code('save_special_masses', { token: p.boss, body: { name: 'Pelindung', days: [SUNDAY], masses: [mass('08:00', SUNDAY)], off: [] } }), 'mass_replaced');
  p.ok('save_special_masses', { token: p.boss, body: { name: 'Pelindung', days: [SUNDAY], masses: [mass('19:00', SUNDAY)], off: [] } });
});

test('the last practice of a quarter is for the new kelompok, on the phone, for the PIC and for the pengurus', () => {
  at('2027-03-20', '10:00');
  const p = parishWithPeople();
  // Saturday 3 April: kelompok M serves, and only Adi is in it, from 1 April.
  p.ok('save_mass_group_assignment', { token: p.boss, body: { day: '2027-04-03', mass_session: 'sat_1700_yakobus', group_code: 'M' } });
  p.ok('save_groups', { token: p.boss, body: { ...SPRING, members: [{ participant_id: p.adi.id, group_code: 'M' }, { participant_id: p.siti.id, group_code: 'J' }], pics: [] } });
  at('2027-03-27', '18:25');
  assert.equal(p.ok('my_next_duty', { token: p.adi.token }).practice, '2027-03-27');
  assert.notEqual(p.ok('my_next_duty', { token: p.siti.token }).practice, '2027-03-27');
  const { scan } = p.ok('my_group', { token: p.rina.token });
  assert.deepEqual([scan?.mass_session, scan?.expected], ['sat_1830_latihan', [p.adi.id]]);
  assert.ok(p.ok('scan_member', { token: p.rina.token, body: { code: p.qr(p.adi) } }).is_new);
});

test('between two feast Masses a PIC can scan the petugas of both', () => {
  at('2027-03-20', '10:00');
  const p = parishWithPeople();
  const day = '2027-03-25';
  const { items } = p.ok('save_special_masses', { token: p.boss, body: { name: 'Kamis Putih', days: [day], off: [], masses: [{ day, time: '17:00', site: 'St Yakobus' }, { day, time: '17:30', site: 'Pegangsaan Dua' }] } });
  p.ok('save_special_mass', { token: p.boss, body: { id: items[0].id, add: [p.siti.id], remove: [] } });
  p.ok('save_special_mass', { token: p.boss, body: { id: items[1].id, add: [p.adi.id], remove: [] } });
  at(day, '16:55');
  const scan = (kid) => p.ok('scan_member', { token: p.rina.token, body: { code: p.qr(kid) } });
  scan(p.siti); scan(p.adi);
  const rows = p.ok('history', { token: p.boss, params: { day } }).items || p.ok('history', { token: p.boss, params: { day } }).records;
  assert.deepEqual(Object.fromEntries(rows.map((row) => [row.participant_id, row.mass_session])), { [p.siti.id]: items[0].id, [p.adi.id]: items[1].id });
});

test('an orang tua pendamping has full access but never a place in the jaga schedule', () => {
  const p = parishWithPeople();
  const plan = () => p.ok('quarter_plan', { token: p.boss });
  const [ayu, bram] = plan().staff;
  const key = '2027-01-10|st-yakobus-0800';
  p.ok('save_duty', { token: p.boss, body: { duty: { [key]: [ayu.id, bram.id] }, absences: {} } });
  p.ok('save_staff', { token: p.boss, body: { id: ayu.id, name: 'Ayu', group_code: 'H', is_overseer: true } });
  const { staff, duty } = plan();
  const saved = staff.find((one) => one.id === ayu.id);
  assert.deepEqual([saved.is_overseer, saved.group_code, duty[key]], [true, '', ['', bram.id]]);
  assert.equal(p.code('save_duty', { token: p.boss, body: { duty: { [key]: [ayu.id, ''] }, absences: {} } }), 'request_failed');
  const { username } = p.ok('staff_account', { token: p.boss, body: { id: ayu.id, password: 'pisang1234' } });
  const token = p.ask('login', { body: { username, password: 'pisang1234' } }).cookie.token;
  assert.equal(p.ok('participants', { token }).participants.length, 5);
});

test('who will serve is ticked before the Mass and is not attendance', () => {
  const p = parishWithPeople();
  const slot = { day: SUNDAY, mass_session: 'sun_0800_yakobus' };
  const save = (change, token = p.boss) => p.ask('save_plan', { token, body: { ...slot, add: [], remove: [], ...change } }).reply;
  save({ add: [p.adi.id, p.siti.id, 'nobody'] });
  save({ add: [p.budi.id], remove: [p.siti.id] });
  const plans = () => p.ok('mass_plans', { token: p.boss }).items;
  assert.deepEqual(plans(), [{ key: `${SUNDAY}|sun_0800_yakobus`, ids: [p.adi.id, p.budi.id] }]);
  assert.equal(p.ok('history', { token: p.boss }).items.length, 0, 'a yes is no attendance');
  assert.equal(p.ok('me', { token: p.adi.token }).user.username, 'adi_contoh');
  assert.equal(p.code('mass_plans', { token: p.rina.token }), 'forbidden');
  for (const wrong of [{ day: '2026-12-27' }, { day: '2027-01-05' }, { day: '2027-01-02', mass_session: 'sat_1830_latihan' }]) assert.equal(save(wrong).error, 'wrong_mass');
  p.ok('remove_participant', { token: p.boss, body: { participant_id: p.budi.id } });
  assert.deepEqual(plans()[0].ids, [p.adi.id]);
  at('2027-01-10', '07:00');
  assert.equal(plans().length, 0);
  assert.equal(p.ok('mass_plans', { token: p.boss, params: { day: SUNDAY } }).items.length, 1);
});

test('a romo, frater or pendamping asks, and gets full access only when a pengurus says so', () => {
  const p = parishWithPeople();
  const ask = (display_name) => p.ok('ask_account', { body: { display_name, group_code: '', password: 'rahasia', is_overseer: true, role: 'supervisor' } });
  const enter = () => p.ask('login', { body: { username: 'Frater Contoh', password: 'rahasia' } });
  ask('Frater Contoh');
  assert.equal(enter().reply.error, 'not_accepted');
  const [asked] = p.ok('participants', { token: p.boss }).requests;
  const answer = (body, token = p.boss) => p.code('answer_request', { token, body: { id: asked.id, accept: true, ...body } });
  assert.equal(answer({ is_overseer: true }, p.adi.token), 'forbidden');
  assert.equal(answer({ is_overseer: true }, p.rina.token), 'forbidden');
  assert.equal(answer({}), 'request_failed', 'an older page cannot give full access unknowingly');
  assert.equal(answer({ is_overseer: true }), undefined);
  const { reply, cookie } = enter();
  assert.equal(reply.user.role, 'supervisor');
  assert.ok(p.ok('participants', { token: cookie.token }).participants.length, 'sees the children');
  const { staff } = p.ok('quarter_plan', { token: p.boss });
  const frater = staff.find((person) => person.name === 'Frater Contoh');
  assert.deepEqual([frater.is_overseer, frater.group_code, frater.username], [true, '', 'frater_contoh']);
  assert.ok(!p.ok('participants', { token: p.boss }).participants.some((kid) => kid.display_name === 'Frater Contoh'), 'no child');
  ask('frater  contoh');
  const [again] = p.ok('participants', { token: p.boss }).requests;
  assert.equal(p.code('answer_request', { token: p.boss, body: { id: again.id, accept: true, is_overseer: true } }), 'has_account');
  p.ok('answer_request', { token: p.boss, body: { id: again.id, accept: false } });
  p.ok('save_staff', { token: p.boss, body: { name: 'Jaga Contoh', group_code: 'B' } });
  ask('Jaga Contoh');
  const [guard] = p.ok('participants', { token: p.boss }).requests;
  assert.equal(p.code('answer_request', { token: p.boss, body: { id: guard.id, accept: true, is_overseer: true } }), 'staff_exists');
});

test('a wrong first password is corrected, but never one that somebody chose', () => {
  const p = parishWithPeople();
  const send = (people) => p.ok('make_accounts', { token: p.boss, body: { people } });
  const enter = (username, password) => p.code('login', { body: { username, password } });
  send([{ name: 'Tanpa Akun', password: '081110' }, { name: 'Ayu', password: '050309' }]);
  const people = [{ name: 'Tanpa Akun', password: '110810', was: '081110' }, { name: 'Ayu', password: '090305', was: '050309' }, { name: 'Adi Contoh', password: '010203', was: '020103' }];
  assert.deepEqual(send(people), { made: 0, fixed: 2, unknown: [] });
  assert.deepEqual(send(people), { made: 0, fixed: 0, unknown: [] }, 'twice does no harm');
  assert.deepEqual([enter('Tanpa Akun', '110810'), enter('Tanpa Akun', '081110'), enter('Ayu', '090305'), enter('Adi Contoh', 'pisang1234')], [undefined, 'invalid_credentials', undefined, undefined]);
  assert.equal(p.code('make_accounts', { token: p.adi.token, body: { people } }), 'forbidden');
});
