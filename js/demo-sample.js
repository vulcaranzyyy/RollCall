// The sample parish: every name here is made up. No real child or pengurus belongs in this file.
import { GROUPS } from './schedule.js';

// Login name, name, group, how many past duties, own password.
export const SAMPLE_KIDS = [
  ['budi', 'Budi Santoso', 'G', 4], ['siti', 'Siti Lestari', 'H', 5], ['adi', 'Adi Pratama', 'H', 2],
  ['maria', 'Maria Clara', 'H', 1], ['yosef', 'Yosef Nugraha', 'G', 3], ['agnes', 'Agnes Putri', 'G', 0], ['lukas', 'Lukas Wijaya', 'B', 2],
  ['misdi', 'Misdi', 'H', 0, '123456'], ['pic', 'Rina Putri', 'H', 3, '123456'],
];
export const SAMPLE_LEVELS = { budi: 'senior', yosef: 'senior', adi: 'pmb', misdi: 'pmb' };

const FIRST = ['Bagas', 'Citra', 'Dimas', 'Eka', 'Fajar', 'Gita', 'Hendra', 'Indah', 'Joko', 'Kirana', 'Laras', 'Mega', 'Nanda', 'Oki', 'Putra', 'Ratna', 'Satria', 'Tari', 'Umar', 'Vina', 'Wahyu', 'Yuni', 'Zaki', 'Bayu'];
const LAST = ['Contoh', 'Melati', 'Mawar', 'Kenanga', 'Cempaka', 'Anggrek', 'Dahlia', 'Seruni', 'Teratai', 'Kamboja', 'Flamboyan', 'Bugenvil', 'Soka', 'Alamanda', 'Lavender', 'Tulip', 'Asoka', 'Sakura'];
const EXTRA = 70;
const NEW_KIDS = 6;
/** Children without an account, as after pasting a list. Some share a last name; the last few have no kelompok yet. */
export const sampleCrowd = () => Array.from({ length: EXTRA }, (_, i) => ({
  id: `demo-extra-${i}`, username: '', display_name: `${FIRST[i % FIRST.length]} ${i % 5 ? `${LAST[(i * 7) % LAST.length]} ${FIRST[(i * 5 + 3) % FIRST.length]}${['wan', 'wati', 'nto'][Math.floor(i / FIRST.length)]}` : LAST[Math.floor(i / 20)]}`,
  role: 'participant', group_code: i < EXTRA - NEW_KIDS ? GROUPS[i % GROUPS.length] : '', level: ['senior', '', 'pmb'][i % 3], family: '',
}));

const STAFF = ['Ayu', 'Bram', 'Cahya', 'Dewi', 'Edo', 'Fitri', 'Galih', 'Hesti', 'Iwan', 'Juwita', 'Kevin', 'Lina', 'Mira', 'Niko', 'Okta'];
export const sampleStaff = () => STAFF.map((name, i) => ({ id: `demo-staff-${i}`, name, group_code: GROUPS[i] || '', family: '' }));
