// Jadwal, Misa: which kelompok serves when. One tap fills a whole quarter; every Mass can still be changed.
import { api } from './api.js';
import { dayKey, GROUPS, PRACTICE_TIME, practiceGroups, slotKey, upcomingRota } from './schedule.js';
import { makeRota, quartersFrom } from './maker.js';
import { clock, errorText, esc, quarterName, shortDate, weekdayName } from './text.js';
import { closeSheet, head, openSheet, toast } from './ui.js';
import { icon } from './art.js';
import { change, data, isBetween, letterBadge, partChips, plainSlots, reload, twoButtons } from './book.js';
import { specialList } from './special.js';
import { dutyAfterGroupChange } from './guard.js';

export const ROTA_STEP = 12;
const draft = () => (data().draft?.kind === 'rota' ? data().draft : null);
const overridesNow = () => ({ ...data().overrides, ...draft()?.overrides });
const isOpenQuarter = (quarter) => plainSlots().filter(isBetween(quarter)).some((slot) => !slot.group);
export const openQuarter = () => quartersFrom(dayKey()).find(isOpenQuarter);

export const letters = (action, current, attrs = '') => `<div class="letters" role="group" aria-label="Kelompok">${GROUPS.map((g) => (
  `<button type="button" class="letter" data-do="${action}" data-group="${g}" data-g="${g}" ${attrs} aria-pressed="${g === current}" aria-label="Kelompok ${g}">${g}</button>`)).join('')}</div>`;

const practiceRow = (day, overrides) => {
  const groups = practiceGroups(day, overrides);
  return groups ? `<p class="slot practice"><b>${clock(PRACTICE_TIME)}</b><span>Latihan</span><strong>${[...groups].join(' ')}</strong></p>` : '';
};
function dayList(slots, overrides) {
  return [...new Set(slots.map((slot) => slot.day))].map((day) => `<h2>${esc(weekdayName(day))}, ${esc(shortDate(day))}</h2>
    <div class="slots">${slots.filter((slot) => slot.day === day).map((slot) => `<button type="button" class="slot" data-do="slot" data-day="${day}" data-id="${slot.session.id}" data-key="slot-${day}-${slot.session.id}">
      <b>${clock(slot.session.time)}</b><span>${esc(slot.session.site)}</span>${letterBadge(slot.group)}</button>`).join('')}${practiceRow(day, overrides)}</div>`).join('');
}

export function rotaPage() {
  const overrides = overridesNow();
  const slots = upcomingRota(overrides);
  if (draft()) {
    return `${head('Jadwal baru', quarterName(draft().quarter))}<div class="pad">${dayList(slots.filter(isBetween(draft().quarter)), overrides)}
      <button type="button" class="plain" data-do="drop-draft">Batal</button></div>${twoButtons(['shuffle-rota', 'Acak lagi'], ['save-rota', 'Simpan'])}`;
  }
  const open = openQuarter();
  const shown = slots.slice(0, data().rotaCount);
  return `${head('Siapa tugas?', '', '', partChips())}<div class="pad">${open ? `<button type="button" class="big" data-do="make-rota" data-key="make-rota">Buat jadwal ${quarterName(open)}</button>` : ''}
    ${specialList(data().specials)}${dayList(shown, overrides)}
    ${slots.length > shown.length ? '<button type="button" class="big quiet" data-do="more-rota">Lagi</button>' : ''}</div>`;
}

function makeDraft(quarter) {
  const months = [...new Set(plainSlots().filter(isBetween(quarter)).map((slot) => slot.day.slice(0, 7)))];
  const before = data().overrides;
  const rota = makeRota({ slots: plainSlots(before), letters: GROUPS, months, seed: Date.now() });
  const filled = new Set(plainSlots(before).filter((slot) => slot.group).map((slot) => slot.key));
  change({ draft: { kind: 'rota', quarter, before, overrides: Object.fromEntries(rota.filter((slot) => slot.group && !filled.has(slot.key)).map((slot) => [slot.key, slot.group])) } });
}
async function saveDraft(button) {
  button.disabled = true;
  const { overrides, quarter, before } = draft();
  const assignments = Object.entries(overrides).map(([key, group_code]) => { const [day, mass_session] = key.split('|'); return { day, mass_session, group_code, before: before[key] || '' }; });
  try {
    await api('save_mass_group_assignments', { body: { assignments } });
  } catch (error) {
    button.disabled = false;
    if (error.code === 'changed_elsewhere') { change({ draft: null }); await reload(); }
    throw error;
  }
  change({ overrides: { ...data().overrides, ...overrides }, draft: null });
  window.scrollTo(0, 0);
  openSheet('Tersimpan', `<span class="mark">${icon('check')}</span><h2>Jadwal ${quarterName(quarter)} jadi</h2>
    <button type="button" class="big" data-do="make-duty">Buat jadwal jaga</button><button type="button" class="big quiet" data-do="close-sheet">Nanti saja</button>`);
}

function slotSheet(day, id) {
  const slot = upcomingRota(overridesNow()).find((s) => s.day === day && s.session.id === id);
  openSheet('Pilih kelompok', `<h2>Kelompok mana?</h2><p class="hint">${esc(weekdayName(day))} ${clock(slot.session.time)}</p>${letters('set-slot', slot.group, `data-day="${day}" data-id="${id}"`)}`);
}
async function setSlot({ day, id, group }) {
  closeSheet();
  const key = slotKey(day, id);
  if (draft()) { change({ draft: { ...draft(), overrides: { ...draft().overrides, [key]: group } } }); return; }
  const before = data().overrides;
  change({ overrides: { ...before, [key]: group } });
  try {
    await api('save_mass_group_assignment', { body: { day, mass_session: id, group_code: group } });
    toast(`Kelompok ${group}`);
  } catch (error) {
    change({ overrides: before });
    toast(errorText(error), { error: true });
    return;
  }
  await dutyAfterGroupChange(key);
}

export const rotaActions = {
  slot: ({ day, id }) => slotSheet(day, id),
  'set-slot': setSlot,
  'more-rota': () => change({ rotaCount: data().rotaCount + ROTA_STEP }),
  'make-rota': () => { closeSheet(); makeDraft(openQuarter()); window.scrollTo(0, 0); },
  'shuffle-rota': () => { makeDraft(draft().quarter); toast('Diacak lagi'); },
  'save-rota': (_, button) => saveDraft(button),
  'drop-draft': () => { change({ draft: null, letter: '' }); window.scrollTo(0, 0); },
};
