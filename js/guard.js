// Jadwal, Jaga: two pengurus at every Mass, and who steps in when somebody is away.
import { api } from './api.js';
import { easyPassword, loginCard } from './logins.js';
import { GROUPS } from './schedule.js';
import { GUARDS, makeDuty, standIn, weekendOf } from './maker.js';
import { clock, errorText, esc, plainLogin, shortDate, weekdayName } from './text.js';
import { closeSheet, head, openSheet, toast } from './ui.js';
import { icon } from './art.js';
import { change, data, letterBadge, partChips, pickRow, plainSlots } from './book.js';

const WEEKENDS_SHOWN = 4;
const OVERSEER = 'pendamping';
const guarded = () => plainSlots().filter((slot) => slot.group);
/** Who can stand guard. An orang tua pendamping is in the list for the account only. */
const guardStaff = () => data().staff.filter((person) => !person.is_overseer);
const nameOf = (id) => data().staff.find((person) => person.id === id)?.name || '';
const isFull = (slot) => (data().duty[slot.key] || []).filter(nameOf).length === GUARDS;

export function guardPage() {
  const top = head('Siapa jaga?', '', `<button type="button" class="round add" data-do="staff" aria-label="Daftar pengurus">${icon('people')}</button>`, partChips());
  if (!guardStaff().length) return `${top}<div class="pad"><p class="hint">Belum ada pengurus</p><button type="button" class="big" data-do="edit-staff" data-id="">Tambah pengurus</button></div>`;
  const slots = guarded();
  const weekends = [...new Set(slots.map((slot) => weekendOf(slot.day)))];
  const shown = weekends.slice(0, data().weekendCount || WEEKENDS_SHOWN);
  const row = (slot) => {
    const guards = data().duty[slot.key];
    const names = (guards || []).map(nameOf).filter(Boolean).map(esc).join(', ');
    const note = standIn(slot, guards, data().staff, data().absences);
    return `<button type="button" class="slot" data-do="guard" data-id="${esc(slot.key)}" data-key="guard-${esc(slot.key)}"><b>${clock(slot.time)}</b>
      <span><strong>${names || 'Belum ada'}</strong>${esc(slot.site)}${note ? `<br>${esc(note)}` : ''}</span>${letterBadge(slot.group)}</button>`;
  };
  const block = (weekend) => {
    const own = slots.filter((slot) => weekendOf(slot.day) === weekend);
    const away = (data().absences[weekend] || []).map(nameOf).filter(Boolean);
    return `${[...new Set(own.map((slot) => slot.day))].map((day) => `<h2>${esc(weekdayName(day))}, ${esc(shortDate(day))}</h2><div class="slots">${own.filter((slot) => slot.day === day).map(row).join('')}</div>`).join('')}
      <button type="button" class="big quiet" data-do="away" data-id="${weekend}" data-key="away-${weekend}">${away.length ? `Berhalangan: ${esc(away.join(', '))}` : 'Ada yang berhalangan?'}</button>`;
  };
  return `${top}<div class="pad">${slots.every(isFull) ? '' : '<button type="button" class="big" data-do="make-duty" data-key="make-duty">Buat jadwal jaga</button>'}
    ${shown.map(block).join('') || '<p class="hint">Buat jadwal Misa dulu</p>'}
    ${weekends.length > shown.length ? '<button type="button" class="big quiet" data-do="more-weekends">Lagi</button>' : ''}</div>`;
}

/** Shows the change at once. If saving fails, the old one comes back. */
async function save(duty, absences = {}) {
  const before = { duty: data().duty, absences: data().absences };
  const changed = Object.fromEntries(Object.entries(duty).filter(([key, ids]) => ids.join() !== (before.duty[key] || []).join()));
  change({ duty: { ...before.duty, ...changed }, absences: { ...before.absences, ...absences } });
  try {
    await api('save_duty', { body: { duty: changed, absences } });
    return true;
  } catch (error) {
    change(before);
    toast(errorText(error), { error: true });
    return false;
  }
}
const calculate = (options) => makeDuty({ slots: guarded(), staff: guardStaff(), duty: data().duty, absences: data().absences, seed: Date.now(), ...options });

async function fillAll() {
  closeSheet();
  change({ part: 'guard' });
  window.scrollTo(0, 0);
  if (!guardStaff().length) { editStaff(''); return; }
  if (await save(calculate())) toast(guarded().every(isFull) ? 'Jadwal jaga jadi' : 'Pengurusnya kurang', { error: !guarded().every(isFull) });
}
/** Another kelompok at this Mass brings its own pengurus, but only where guards were set before. */
export async function dutyAfterGroupChange(key) {
  if (!data().duty[key]) return;
  const { [key]: old, ...duty } = data().duty;
  const weekend = weekendOf(key.split('|')[0]);
  await save(calculate({ duty, weekends: [weekend] }));
}

function guardSheet(key) {
  const slot = guarded().find((one) => one.key === key);
  const guards = data().duty[key] || [];
  const away = data().absences[weekendOf(slot.day)] || [];
  const busyAt = (id) => guarded().find((other) => other.key !== key && other.day === slot.day && (data().duty[other.key] || []).includes(id));
  const options = (place) => guardStaff().filter((person) => person.id !== guards[1 - place]).map((person) => {
    const note = away.includes(person.id) ? ' (berhalangan)' : busyAt(person.id) ? ` (jaga ${clock(busyAt(person.id).time)})` : '';
    return `<option value="${esc(person.id)}"${person.id === guards[place] ? ' selected' : ''}>${esc(person.name)}${note}</option>`;
  }).join('');
  openSheet('Siapa jaga', `<h2>Siapa jaga?</h2><p class="hint">${esc(weekdayName(slot.day))} ${esc(shortDate(slot.day))}, ${clock(slot.time)} ${esc(slot.site)}</p>
    ${Array.from({ length: GUARDS }, (_, place) => `<label class="wide-label">Pengurus ${place + 1}<select data-input="guard" data-id="${esc(key)}" data-place="${place}"><option value="">Belum ada</option>${options(place)}</select></label>`).join('')}
    <button type="button" class="big" data-do="close-sheet">Selesai</button>`);
}
async function setGuard({ value, dataset: { id, place } }) {
  const guards = data().duty[id] || ['', ''];
  await save({ [id]: guards.map((one, i) => (i === Number(place) ? value : one)) });
  guardSheet(id);
  document.querySelector(`#sheet [data-place="${place}"]`)?.focus();
}

// --- berhalangan ---

let away = { weekend: '', ids: [] };
function awaySheet() {
  openSheet('Berhalangan', `<h2>Siapa berhalangan?</h2><p class="hint">Sabtu ${esc(shortDate(away.weekend))} dan Minggu</p>
    <div class="slots times">${guardStaff().map((person) => pickRow(`data-do="toggle-away" data-id="${esc(person.id)}"`, person.name, person.group_code ? `Kelompok ${esc(person.group_code)}` : '', away.ids.includes(person.id))).join('')}</div>
    <button type="button" class="big" data-do="save-away">Simpan</button>`);
}
async function saveAway() {
  const { weekend, ids } = away;
  const back = (data().absences[weekend] || []).filter((id) => !ids.includes(id));
  const hasDuty = guarded().some((slot) => weekendOf(slot.day) === weekend && data().duty[slot.key]);
  closeSheet();
  const absences = { [weekend]: ids };
  const duty = hasDuty ? calculate({ absences: { ...data().absences, ...absences }, back, weekends: [weekend] }) : {};
  if (!(await save(duty, absences))) return;
  const isShort = hasDuty && guarded().some((slot) => weekendOf(slot.day) === weekend && !isFull(slot));
  toast(isShort ? 'Pengurusnya kurang' : hasDuty ? 'Sudah diganti' : 'Tersimpan', { error: isShort });
}

// --- daftar pengurus ---

const staffSheet = () => openSheet('Pengurus', `<h2>Pengurus</h2><div class="slots times">${data().staff.map((person) => `<button type="button" class="slot" data-do="edit-staff" data-id="${esc(person.id)}"><span><strong>${esc(person.name)}</strong>${person.is_overseer ? 'Pendamping' : ''}</span>${person.group_code ? letterBadge(person.group_code) : ''}</button>`).join('')}</div>
  <button type="button" class="big" data-do="edit-staff" data-id="">Tambah pengurus</button>`);
function editStaff(id) {
  const person = data().staff.find((one) => one.id === id);
  openSheet('Pengurus', `<h2>${person ? esc(person.name) : 'Pengurus baru'}</h2><form data-form="staff" data-id="${esc(id)}" novalidate>
    <label>Nama<input name="name" maxlength="64" autocomplete="off" value="${esc(person?.name || '')}"></label>
    <label>Jaga kelompok<select name="group"><option value="">Tidak ada</option>${GROUPS.map((g) => `<option${g === person?.group_code ? ' selected' : ''}>${g}</option>`).join('')}<option value="${OVERSEER}"${person?.is_overseer ? ' selected' : ''}>Tidak jaga (pendamping)</option></select></label>
    <button class="big">Simpan</button></form>${person ? `<button type="button" class="big quiet" data-do="staff-account" data-id="${esc(id)}">${person.username ? 'Sandi baru' : 'Buat akun'}</button>${person.username ? `<p class="hint">Nama masuk: ${esc(plainLogin(person.username))}</p>` : ''}<button type="button" class="plain red" data-do="remove-staff" data-id="${esc(id)}">Hapus pengurus</button>` : ''}`);
}
function placesWithout(id) {
  const without = (map) => Object.fromEntries(Object.entries(map).map(([key, ids]) => [key, ids.map((one) => (one === id ? '' : one))]));
  return { duty: without(data().duty), absences: without(data().absences) };
}
async function saveStaff(form) {
  const name = form.elements.name.value.trim();
  if (!name) { toast('Isi nama dulu.', { error: true }); return; }
  const { id } = form.dataset;
  const group = form.elements.group.value;
  const isOverseer = group === OVERSEER;
  const { staff } = await api('save_staff', { body: { id, name, group_code: isOverseer ? '' : group, is_overseer: isOverseer } });
  change({ staff, ...(isOverseer ? placesWithout(id) : {}) });
  staffSheet();
}
async function staffAccount(id) {
  const password = easyPassword(2);
  const { username, staff } = await api('staff_account', { body: { id, password } });
  change({ staff });
  loginCard(nameOf(id), username, password);
}
async function removeStaff(id) {
  await api('remove_staff', { body: { id } });
  change({ staff: data().staff.filter((person) => person.id !== id), ...placesWithout(id) });
  staffSheet();
}

export const guardActions = {
  'make-duty': fillAll,
  'more-weekends': () => change({ weekendCount: (data().weekendCount || WEEKENDS_SHOWN) + WEEKENDS_SHOWN }),
  guard: ({ id }) => guardSheet(id),
  away: ({ id }) => { away = { weekend: id, ids: (data().absences[id] || []).filter(nameOf) }; awaySheet(); },
  'toggle-away': ({ id }) => {
    away = { ...away, ids: away.ids.includes(id) ? away.ids.filter((one) => one !== id) : [...away.ids, id] };
    const top = document.querySelector('#sheet .times').scrollTop;
    awaySheet();
    document.querySelector('#sheet .times').scrollTop = top;
    document.querySelector(`#sheet [data-do=toggle-away][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  },
  'save-away': saveAway,
  staff: staffSheet,
  'edit-staff': ({ id }) => editStaff(id),
  'staff-account': ({ id }) => (data().staff.find((one) => one.id === id).username ? openSheet('Sandi baru', `<h2>Ganti sandi ${esc(nameOf(id))}?</h2><p class="hint">Sandi lama tidak bisa dipakai lagi</p>
    <button type="button" class="big" data-do="staff-account-yes" data-id="${esc(id)}">Ya, ganti</button>`) : staffAccount(id)),
  'staff-account-yes': ({ id }) => staffAccount(id),
  'remove-staff': ({ id }) => openSheet('Hapus pengurus', `<h2>Hapus ${esc(nameOf(id))}?</h2><p class="hint">Jadwal jaganya jadi kosong</p>
    <button type="button" class="big red" data-do="remove-staff-yes" data-id="${esc(id)}">Ya, hapus</button><button type="button" class="big quiet" data-do="staff">Tidak</button>`),
  'remove-staff-yes': ({ id }) => removeStaff(id),
};
export const guardForms = { staff: saveStaff };
export const guardInputs = { guard: setGuard };
