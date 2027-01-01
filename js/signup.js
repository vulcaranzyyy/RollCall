// The Mass of a pengurus on the Absen page: whose it is, the other Masses, and who said yes in the WhatsApp poll.
import { groupOn, isPractice, lettersAt, SITES, slotKey } from './schedule.js';
import { findMe, guardsAt } from './mine.js';
import { clock, esc, shortDate, weekdayName } from './text.js';
import { bar, pickTile } from './special.js';
import { letterBadge } from './book.js';
import { icon } from './art.js';

/** Words that stay on one line together. */
const whole = (text) => text.replaceAll(' ', '\u00a0');
const dayText = (mass) => whole(`${esc(weekdayName(mass.day))} ${esc(shortDate(mass.day))}`);
const groupAt = (book, mass) => (mass.participant_ids || isPractice(mass.id) ? '' : lettersAt(mass.day, mass, book.overrides));

/** Who stands guard there, seen by the signed-in pengurus. */
function guardsOf(book, username, mass) {
  const me = findMe(book.staff, username);
  const guards = guardsAt(book, slotKey(mass.day, mass.id));
  const group = groupAt(book, mass);
  return { group, isGuard: guards.includes(me), isOwnGroup: !guards.length && !!group && me?.group_code === group, others: guards.filter((one) => one !== me).map((one) => esc(one.name)).join(' dan ') };
}

/** Under the page title: which Mass, and whose. */
export function massLines(book, username, mass) {
  const { group, isGuard, isOwnGroup, others } = guardsOf(book, username, mass);
  const team = group && `kelompok ${esc(group)}`;
  const whose = isGuard ? ['Kamu jaga', team, others && `bersama ${others}`].filter(Boolean).join(' ')
    : isOwnGroup ? `Misa kelompokmu, ${esc(group)}`
      : [team && `Kelompok ${esc(group)}`, others && `yang jaga ${others}`].filter(Boolean).join(', ');
  return `${[mass.name && esc(mass.name), dayText(mass), `${clock(mass.time)} ${whole(esc(mass.site))}`].filter(Boolean).join(', ')}${whose ? `<br><b>${whose}</b>` : ''}`;
}

/** Masses to choose from, by church. Practice has no church and comes last. `tag` is the heading that fits the place. */
export function massList(book, username, masses, tag) {
  const row = (mass) => {
    const { group, isGuard, isOwnGroup, others } = guardsOf(book, username, mass);
    const key = esc(slotKey(mass.day, mass.id));
    return `<button type="button" class="slot" data-do="mass" data-id="${key}" data-key="mass-${key}"><b>${clock(mass.time)}</b>
      <span><strong>${mass.name ? `${esc(mass.name)}, ` : ''}${dayText(mass)}</strong>${isGuard ? 'Kamu jaga' : isOwnGroup ? 'Kelompokmu' : others}</span>${group ? letterBadge(group) : ''}</button>`;
  };
  return [...new Set([...SITES, ...masses.map((mass) => mass.site)])].map((site) => [site, masses.filter((mass) => mass.site === site)]).filter(([, own]) => own.length)
    .map(([site, own]) => `<section class="by-church"><${tag}>${esc(site)}</${tag}><div class="slots">${own.map(row).join('')}</div></section>`).join('');
}

/** Children of another kelompok who help out. Rows that are not chosen are hidden, and then the search finds them. */
export const helperSection = (rows) => `<section class="level"><h2>Yang bantu</h2><div class="people">${rows.join('')}</div></section>
    <button type="button" class="big quiet" data-do="helper" data-key="helper">Tambah yang bantu</button>`;

/** The kelompok of this Mass is listed, then who helps; the search finds everybody else. Every tap is saved at once. */
export function signupPage({ mass, ids, book, top, isToday, searchBox, notFound, more }) {
  const picked = new Set(ids);
  const letters = groupAt(book, mass);
  const isTeam = (kid) => !letters || letters === groupOn(book.terms, kid)(mass.day);
  const tile = pickTile('signup-kid', picked, (kid) => (isTeam(kid) || picked.has(kid.id) ? '' : ' data-other hidden'));
  return `${top}
    <div class="pad">${isToday ? '' : `<p class="hint scan">${icon('qr')}<span>Scan QR muncul di sini ${dayText(mass)}</span></p>`}
    ${searchBox}<section class="level"><h2>${letters ? `Kelompok ${esc(letters)}` : 'Semua anak'}</h2><div class="people">${book.kids.filter(isTeam).map(tile).join('')}</div></section>${letters ? helperSection(book.kids.filter((kid) => !isTeam(kid)).map(tile)) : ''}${notFound}${more}</div>
    ${bar(`${picked.size} tugas`, 'signup-done', 'Selesai')}`;
}
