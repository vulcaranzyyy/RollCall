// What the three Jadwal pages (Misa, Jaga, Kelompok) share: the coordinator's data, the switch on top and the colours.
import { slotKey, upcomingRota } from './schedule.js';
import { esc } from './text.js';
import { icon } from './art.js';

let host = { data: () => ({}), update: () => {}, reload: () => {} };
export const connectBook = (hooks) => { host = hooks; };
export const data = () => host.data();
export const change = (next) => host.update(next);
export const reload = () => host.reload();

export const EMPTY_BOOK = { part: 'mass', terms: [], staff: [], duty: {}, absences: {}, draft: null, letter: '', term: '', sibling: '' };
const PARTS = [['mass', 'Misa'], ['guard', 'Jaga'], ['groups', 'Kelompok']];
export const partChips = () => `<div class="masses">${PARTS.map(([key, label]) => (
  `<button type="button" class="mass" data-do="part" data-id="${key}" data-key="part-${key}" aria-pressed="${key === data().part}">${label}</button>`)).join('')}</div>`;

/** The letter of a kelompok on its own colour, the same colours as in the pengurus' spreadsheet. */
export const letterBadge = (group) => `<i class="letter${group ? '' : ' unset'}"${group ? ` data-g="${esc(group)}"` : ''}>${group ? `<span class="sr">Kelompok </span>${esc(group)}` : '<span class="sr">Belum diisi</span>?'}</i>`;

/** The rota as the calculations want it. */
export const plainSlots = (overrides = data().overrides) => upcomingRota(overrides).map(({ day, session, group }) => ({
  key: slotKey(day, session.id), day, time: session.time, site: session.site, session: session.id, group,
}));
export const isBetween = ({ from, to }) => (slot) => slot.day >= from && slot.day <= to;

export const twoButtons = (first, second) => `<div class="bar two"><button type="button" class="big quiet" data-do="${first[0]}" data-key="bar-1">${first[1]}</button><button type="button" class="big" data-do="${second[0]}" data-key="bar-2">${second[1]}</button></div>`;
export const pickRow = (attrs, title, text, isOn) => `<button type="button" class="slot pick" ${attrs} aria-pressed="${isOn}"><span><strong>${esc(title)}</strong>${text}</span><i class="letter${isOn ? '' : ' unset'}">${isOn ? icon('check') : ''}</i></button>`;
