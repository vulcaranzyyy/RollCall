// Misa besar on the Jadwal page, and the pages where a pengurus taps names: petugas, senior and PMB.
import { dayKey, GROUPS } from './schedule.js';
import { LEVELS } from './people.js';
import { clock, esc, shortDate, shortName, weekdayName } from './text.js';
import { icon } from './art.js';
import { avatar, head } from './ui.js';

const whenText = (mass) => `${esc(weekdayName(mass.day))} ${esc(shortDate(mass.day))}`;
/** All Masses of the same feast, such as the four of Minggu Palma. */
export const feastOf = (mass, masses) => masses.filter((other) => other.name === mass.name && other.day.slice(0, 4) === mass.day.slice(0, 4));

/** Mass times to choose from. When two churches have a Mass at the same time, each church gets its own row. */
export function massChips(masses, active, action) {
  if (masses.length < 2) return '';
  const manyDays = new Set(masses.map((mass) => mass.day)).size > 1;
  const label = (mass) => `${manyDays ? `${esc(weekdayName(mass.day).slice(0, 3))} ` : ''}${clock(mass.time)}`;
  const chips = (list) => `<div class="masses${manyDays ? ' wrap' : ''}">${list.map((mass) => `<button type="button" class="mass" data-do="${action}" data-id="${esc(mass.id)}" data-key="mass-${esc(mass.id)}" aria-label="${label(mass)} ${esc(mass.site)}" aria-pressed="${mass.id === active.id}">${label(mass)}</button>`).join('')}</div>`;
  if (new Set(masses.map(label)).size === masses.length) return chips(masses);
  return [...new Set(masses.map((mass) => mass.site))].map((site) => `<div class="by-church"><span>${esc(site)}</span>${chips(masses.filter((mass) => mass.site === site))}</div>`).join('');
}

/** One row per feast. A question mark means that a Mass still has no petugas. */
export function specialList(masses) {
  const coming = masses.filter((mass) => mass.day >= dayKey());
  const feasts = coming.filter((mass) => feastOf(mass, coming)[0] === mass).map((mass) => feastOf(mass, coming));
  const rows = feasts.map((feast) => {
    const empty = feast.find((mass) => !mass.participant_ids.length);
    return `<button type="button" class="slot" data-do="officers" data-id="${esc((empty || feast[0]).id)}" data-key="big-${esc(feast[0].id)}">
      <b>${esc(shortDate(feast[feast.length - 1].day))}</b><span><strong>${esc(feast[0].name)}</strong>${feast.length} Misa</span>
      <i class="letter${empty ? ' unset' : ''}">${empty ? '<span class="sr">Belum ada petugas</span>?' : `<span class="sr">Petugas lengkap</span>${icon('check')}`}</i></button>`;
  }).join('');
  return `${rows ? `<h2>Misa besar</h2><div class="slots">${rows}</div>` : ''}<button type="button" class="big quiet" data-do="new-special" data-key="new-special">Tambah Misa besar</button>`;
}

/** Senior first, PMB last. Without any senior or PMB there is one list and no headings. */
export function byLevel(kids, render) {
  const parts = LEVELS.map(([key, label]) => [label, kids.filter((kid) => (kid.level || '') === key)]).filter(([, list]) => list.length);
  return parts.map(([label, list]) => `<section class="level">${parts.length > 1 ? `<h2>${label}</h2>` : ''}<div class="grid">${list.map(render).join('')}</div></section>`).join('');
}

export const pickTile = (action, everybody, picked) => (kid) => {
  const isOn = picked.has(kid.id);
  return `<button type="button" class="tile${isOn ? ' in' : ''}" data-do="${action}" data-id="${esc(kid.id)}" data-key="${action}-${esc(kid.id)}" data-name="${esc(kid.display_name.toLowerCase())}" aria-label="${esc(kid.display_name)}" aria-pressed="${isOn}">
    <span class="face-wrap">${avatar(kid)}${isOn ? `<span class="badge">${icon('check')}</span>` : ''}</span><b>${esc(shortName(kid, everybody))}</b>${kid.group_code ? `<small>${esc(kid.group_code)}</small>` : ''}</button>`;
};
export const bar = (text, action, label, id = '') => `<div class="bar"><strong aria-live="polite">${text}</strong><button type="button" class="big" data-do="${action}" data-id="${esc(id)}" data-key="bar">${label}</button></div>`;

/** Every tap is saved at once, so there is no save button to forget. */
export function officersPage(mass, feast, order, searchBox, notFound) {
  const picked = new Set(mass.participant_ids);
  const next = feast[feast.indexOf(mass) + 1];
  return `${head(esc(mass.name), `${whenText(mass)}, ${clock(mass.time)} ${esc(mass.site)}`, '', massChips(feast, mass, 'officers'))}
    <div class="pad">${searchBox}
    <select data-input="add-group" data-key="add-group" aria-label="Tambah satu kelompok"><option value="">Tambah satu kelompok</option>${GROUPS.map((g) => `<option value="${g}">Kelompok ${g}</option>`).join('')}</select>
    ${byLevel(order, pickTile('officer', order, picked))}${notFound}
    <button type="button" class="big quiet" data-do="edit-times" data-id="${esc(mass.id)}">Ubah jam</button><button type="button" class="plain red" data-do="remove-special" data-id="${esc(mass.id)}">Hapus Misa ini</button></div>
    ${next ? bar(`${picked.size} petugas`, 'officers', `Lanjut ${clock(next.time)}`, next.id) : bar(`${picked.size} petugas`, 'officers-done', 'Selesai')}`;
}

/** Two questions sort everybody: who is senior, who is PMB. The rest are misdinar. */
export function levelPage(level, order, everybody, searchBox, notFound) {
  const picked = new Set(everybody.filter((kid) => kid.level === level).map((kid) => kid.id));
  const isSenior = level === 'senior';
  return `${head(isSenior ? 'Siapa senior?' : 'Siapa PMB?', 'Tekan namanya')}
    <div class="pad">${searchBox}<div class="grid">${order.filter((kid) => isSenior || kid.level !== 'senior').map(pickTile('level', everybody, picked)).join('')}</div>${notFound}</div>
    ${isSenior ? bar(`${picked.size} senior`, 'levels', 'Lanjut', 'pmb') : bar(`${picked.size} PMB`, 'levels', 'Selesai')}`;
}
