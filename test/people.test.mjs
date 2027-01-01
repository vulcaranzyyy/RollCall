import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { similarAccounts, listProblem, matchRoster, parseList, whoLogsIn } = await import('../js/people.js');

test('reads a pasted list', () => {
  const { participants: list } = parseList('# note\nlost line\nKELOMPOK A\n1. Ana  Putri\n2 Budi\n\nKelompok N\nCici\nKelompok Z\nNobody');
  assert.deepEqual(list, [
    { display_name: 'Ana Putri', group_code: 'A' }, { display_name: 'Budi', group_code: 'A' }, { display_name: 'Cici', group_code: 'N' },
  ]);
  assert.deepEqual(parseList(''), { participants: [], families: [], staff: [], accounts: [] });
  assert.deepEqual(parseList('Kelompok B\n1. Ana Putri (PMB)\nBudi (senior)\nKakak adik\nAna Putri + Budi\nAna\nPengurus\nAyu (b)\nBram'), {
    participants: [{ display_name: 'Ana Putri', group_code: 'B', level: 'pmb' }, { display_name: 'Budi', group_code: 'B', level: 'senior' }],
    families: [['Ana Putri', 'Budi']],
    staff: [{ name: 'Ayu', group_code: 'B' }, { name: 'Bram', group_code: '' }],
    accounts: [],
  });
});

test('reads a list copied from WhatsApp, and says so when a line would put children in the wrong kelompok', () => {
  for (const title of ['*Kelompok B*', '- Kelompok B', 'Kel. B', 'Kelompok: B', 'kelompok B:', 'KLP B', 'B', '\u200eKelompok B (2)', '*B*']) {
    const text = `Kelompok A\n• Ana Putri\n${title}\n- 1. Budi Jaya\n* Kelvin Tan*`;
    assert.deepEqual(parseList(text).participants.map((kid) => `${kid.group_code} ${kid.display_name}`), ['A Ana Putri', 'B Budi Jaya', 'B Kelvin Tan'], title);
    assert.equal(listProblem(text), '', title);
  }
  const rest = parseList('Kelompok A\nAna Putri\n*Kakak adik:*\nAna Putri + Budi Jaya\nPengurus:\n- Ayu (A)');
  assert.deepEqual([rest.participants.length, rest.families.length, rest.staff], [1, 1, [{ name: 'Ayu', group_code: 'A' }]]);
  assert.match(listProblem('Kelompok P\nAna'), /P tidak ada/);
  assert.match(listProblem('Kelompok A\nAna\nKelompok baru\nBudi'), /tidak jelas: Kelompok baru/);
  assert.match(listProblem('Kelompok A\nAna Putri\nKelompok C\nana  putri (PMB)'), /A dan C/);
  assert.equal(listProblem('Kelompok A\nAna Putri\nAna Putri\nKakak adik\nAna Putri + Budi'), '');
});

test('finds a child on the list by part of the name', () => {
  const users = [
    { display_name: 'Contoh Intan Sari', group_code: 'L' }, { display_name: 'Contoh Intania Dewi', group_code: 'L' },
    { display_name: 'Contoh', group_code: 'A' }, { display_name: 'Contoh Punya', group_code: 'A', username: 'contoh' },
  ];
  assert.equal(matchRoster(users, 'contoh intan', 'L').length, 1);
  assert.equal(matchRoster(users, 'Contoh', 'L').length, 2);
  assert.equal(matchRoster(users, 'Contoh', 'A').length, 1);
  assert.equal(matchRoster(users, 'Budi', 'L').length, 0);
  const listed = [{ id: '1', display_name: 'Siti Contoh', group_code: 'B' }, { id: '2', display_name: 'Tono Contoh Jaya', group_code: 'B', username: 'tono' }, { id: '3', display_name: 'Rudi', group_code: 'B', username: 'rudi' }];
  assert.equal(matchRoster(listed, 'siti contoh', 'C')[0].id, '1', 'wrong kelompok, whole name');
  assert.equal(matchRoster(listed, 'Siti', 'C').length, 0, 'wrong kelompok, one word');
  assert.equal(matchRoster([{ id: 'm', display_name: 'Maria', group_code: 'A' }], 'Maria Angela Putri', 'A').length, 0, 'an entry of one word is not given to a longer name');
  assert.equal(matchRoster(listed, 'Siti Contoh Lestari', 'B')[0].id, '1', 'longer than on the list');
  const similar = (name) => similarAccounts(listed, name).map((kid) => kid.id).join();
  assert.deepEqual(['Tono Contoh', 'contoh tono jaya baru', 'Tono', 'Rudi', 'Rudi Baru', 'Siti Contoh', 'Tono Lain'].map(similar), ['2', '2', '', '3', '', '', '']);
  assert.equal(matchRoster(users, '  ', 'L').length, 0);
});

test('a typed name finds one account or nobody', () => {
  const users = [['tia', 'Tia', 'supervisor'], ['bagas_contoh_satu', 'Bagas Contoh Satu'], ['bagas_contoh_dua', 'Bagas Contoh Dua'], ['citra', 'Citra Mawar'], ['', 'Dimas Contoh'], ['eka_tia_soka', 'Eka Tia Soka']]
    .map(([username, display_name, role = 'participant']) => ({ username, display_name, role }));
  const who = (typed) => whoLogsIn(users, typed)?.username;
  assert.equal(who('Bagas Contoh Dua'), 'bagas_contoh_dua');
  assert.equal(who('bagas dua'), 'bagas_contoh_dua');
  assert.equal(who('Bagas'), undefined, 'two children can be meant');
  assert.equal(who('citra'), 'citra');
  assert.equal(who('Citra Mawar Putih'), 'citra');
  assert.equal(who('Tia'), 'tia');
  assert.equal(who('Eka Tia Soka'), 'eka_tia_soka');
  assert.equal(who('Anna Tia Contoh'), 'tia', 'a pengurus may type the whole name');
  for (const nobody of ['Dimas Contoh', '', '   ', '123456', '__']) assert.equal(who(nobody), undefined, nobody);
});

test('the list of ready accounts', () => {
  const text = 'Akun\n1. Budi Contoh 010215\nSiti Contoh, 020316\n# catatan\n\nKelompok J\nEka Contoh';
  const list = parseList(text);
  assert.deepEqual(list.accounts, [{ name: 'Budi Contoh', password: '010215' }, { name: 'Siti Contoh', password: '020316' }]);
  assert.deepEqual(list.participants, [{ display_name: 'Eka Contoh', group_code: 'J' }]);
  assert.equal(listProblem(text), '');
  assert.match(listProblem('Akun\nBudi Contoh 1 2 2015'), /6 angka/);
});

test('a line can correct a first password', () => {
  const text = 'Akun\nBudi Contoh 110810 ganti 081110\nSiti Contoh 020316';
  assert.equal(listProblem(text), '');
  assert.deepEqual(parseList(text).accounts, [{ name: 'Budi Contoh', password: '110810', was: '081110' }, { name: 'Siti Contoh', password: '020316' }]);
});
