// Jadwal, Kelompok: makes the kelompok of a quarter. Asks who are kakak adik, keeps them together, and lets a pengurus move anybody.
import { api } from './api.js';
import { dayKey, GROUPS, groupOn } from './schedule.js';
import { makeGroups, quartersFrom } from './maker.js';
import { sameName } from './people.js';
import { errorText, esc, firstName, quarterName, shortName } from './text.js';
import { avatar, closeSheet, head, openSheet, personRow, toast } from './ui.js';
import { icon } from './art.js';
import { change, data, letterBadge, partChips, pickRow, reload, twoButtons } from './book.js';
import { bar, byLevel, pickTile } from './special.js';
import { letters, openQuarter } from './rota.js';

const kidById = (id) => data().kids.find((kid) => kid.id === id);
const draft = () => (data().draft?.kind === 'groups' ? data().draft : null);
const savedTerm = () => data().terms.find((term) => term.from === data().term);
const isEditable = () => !!(draft() || savedTerm());

/** Letter -> children, from the new draft, a saved later quarter or today. */
function shownGroups() {
  const term = savedTerm();
  const letterOf = draft() ? (kid) => draft().members[kid.id] || '' : term ? (kid) => groupOn([term], kid)(term.from) : (kid) => kid.group_code || '';
  const groups = Object.fromEntries(['', ...GROUPS].map((letter) => [letter, []]));
  for (const kid of data().kids) (groups[letterOf(kid)] || groups['']).push(kid);
  return groups;
}
const isPic = (kid) => (draft() || savedTerm() ? (draft() || savedTerm()).pics.includes(kid.id) : kid.role === 'pic');

export function groupsPage() {
  if (data().letter) return onePage(data().letter);
  const groups = shownGroups();
  const quarter = draft()?.quarter || savedTerm();
  const rows = ['', ...GROUPS].filter((letter) => letter || groups[''].length).map((letter) => {
    const pic = groups[letter].find(isPic);
    const text = letter ? (pic ? `PIC ${esc(shortName(pic, data().kids))}` : '') : 'Belum ada kelompok';
    return `<button type="button" class="slot" data-do="group" data-id="${letter || '-'}" data-key="group-${letter || '-'}">${letterBadge(letter)}<span><strong>${groups[letter].length} anak</strong>${text}</span></button>`;
  }).join('');
  const list = `<div class="slots led">${rows}</div>`;
  if (draft()) {
    return `${head('Kelompok baru', quarterName(quarter))}<div class="pad">${list}<button type="button" class="plain" data-do="drop-draft">Batal</button></div>
      ${twoButtons(['shuffle-groups', 'Acak lagi'], ['save-groups', 'Simpan'])}`;
  }
  const choice = data().terms.length ? `<select data-input="term" data-key="term" aria-label="Kapan"><option value="">Sekarang</option>${data().terms.map((term) => `<option value="${term.from}"${term.from === data().term ? ' selected' : ''}>${quarterName(term)}</option>`).join('')}</select>` : '';
  return `${head('Kelompok', '', '', partChips())}<div class="pad">${data().kids.length ? '<button type="button" class="big" data-do="make-groups" data-key="make-groups">Buat kelompok baru</button>' : ''}${choice}${list}</div>`;
}

const familyOf = (kid) => (kid.family ? data().kids.filter((other) => other.family === kid.family) : [kid]);
function onePage(letter) {
  const members = shownGroups()[letter === '-' ? '' : letter];
  const tile = (kid) => personRow(kid, `data-do="${isEditable() ? 'move' : 'kid'}" data-key="member-${esc(kid.id)}"`, { note: isPic(kid) ? 'PIC' : familyOf(kid).length > 1 ? 'Kakak adik' : '' });
  return `${head(letter === '-' ? 'Belum ada kelompok' : `Kelompok ${letter}`, 'Tekan namanya untuk pindah')}<div class="pad">${byLevel(members, tile)}</div>${bar(`${members.length} anak`, 'group', 'Kembali')}`;
}

/** Kakak adik always move together. */
function moveSheet(id) {
  const kid = kidById(id);
  const letter = Object.entries(shownGroups()).find(([, members]) => members.includes(kid))[0];
  const family = familyOf(kid);
  openSheet(kid.display_name, `${avatar(kid, 'xl')}<h2>${esc(kid.display_name)}</h2><p class="hint">${family.length > 1 ? `Pindah bersama ${esc(family.filter((one) => one !== kid).map((one) => firstName(one.display_name)).join(', '))}` : 'Pindah ke mana?'}</p>
    ${letters('move-to', letter, `data-id="${esc(id)}"`)}${letter && !isPic(kid) ? `<button type="button" class="big quiet" data-do="make-pic" data-id="${esc(id)}">Jadikan PIC</button>` : ''}`);
}
const membersNow = () => Object.fromEntries(Object.entries(shownGroups()).flatMap(([letter, kids]) => (letter ? kids.map((kid) => [kid.id, letter]) : [])));
/** Changes the draft, or saves a quarter that was already saved: then only the change goes out. */
async function apply(moves, pics, pic) {
  closeSheet();
  if (draft()) { change({ draft: { ...draft(), members: { ...membersNow(), ...moves }, pics } }); return; }
  const { terms } = await api('move_in_term', { body: { from: savedTerm().from, members: memberList(moves), ...(pic ? { pic } : {}) } });
  change({ terms });
}
const memberList = (members) => Object.entries(members).map(([participant_id, group_code]) => ({ participant_id, group_code }));
const body = ({ quarter, members, pics, isNew }) => ({ from: quarter.from, to: quarter.to, pics, members: memberList(members), is_new: isNew });
async function moveTo({ id, group }) {
  const family = familyOf(kidById(id)).map((kid) => kid.id);
  await apply(Object.fromEntries(family.map((one) => [one, group])), (draft() || savedTerm()).pics.filter((pic) => !family.includes(pic)));
  toast(`${family.map((one) => firstName(kidById(one).display_name)).join(', ')} ke kelompok ${group}`);
}
async function makePic(id) {
  if (!kidById(id).username) { toast(errorText({ code: 'no_account' }), { error: true }); return; }
  const members = membersNow();
  // With their letter: a child added after this quarter was saved is not in it yet.
  await apply({ [id]: members[id] }, [...(draft() || savedTerm()).pics.filter((pic) => members[pic] !== members[id]), id], id);
  toast(`${firstName(kidById(id).display_name)} PIC kelompok ${members[id]}`);
}

// --- making them, one question at a time ---

let making = { quarter: null, keep: false, chosen: [] };
/** Not the running quarter once everybody has a kelompok: "Acak semua" would change today's kelompok at once. */
const quarterChoices = () => quartersFrom(dayKey()).filter((quarter) => quarter.from > dayKey() || !data().kids.some((kid) => kid.group_code));
function askQuarter() {
  const quarters = quarterChoices();
  openSheet('Kelompok baru', `<h2>Untuk kapan?</h2><div class="slots">${quarters.map((quarter, i) => `<button type="button" class="slot choice" data-do="groups-when" data-id="${i}"><span><strong>${quarterName(quarter)}</strong>${quarter.to.slice(0, 4)}</span></button>`).join('')}</div>`);
}
const lastName = (kid) => sameName(kid.display_name).split(' ').slice(1).pop() || '';
/** Children with the same last name, while at least one of them was never asked about. */
function namesakes() {
  const byName = new Map();
  for (const kid of data().kids) if (lastName(kid)) byName.set(lastName(kid), [...(byName.get(lastName(kid)) || []), kid]);
  return [...byName.values()].filter((kids) => kids.length > 1 && kids.some((kid) => !kid.family));
}
function askFamily() {
  const [kids, ...later] = namesakes();
  if (!kids) { askKeep(); return; }
  const isAny = making.chosen.length > 1;
  openSheet('Kakak adik', `<h2>Siapa kakak adik?</h2><p class="hint">Nama belakangnya sama${later.length ? `. ${later.length} lagi` : ''}</p>
    <div class="slots times">${kids.map((kid) => pickRow(`data-do="toggle-family" data-id="${esc(kid.id)}"`, kid.display_name, kid.group_code ? `Kelompok ${esc(kid.group_code)}` : '', making.chosen.includes(kid.id))).join('')}</div>
    <button type="button" class="big" data-do="save-family"${making.chosen.length === 1 ? ' disabled' : ''}>${isAny ? 'Lanjut' : making.chosen.length ? 'Pilih satu lagi' : 'Bukan kakak adik'}</button>`);
}
async function saveFamilies(families) {
  const { families: saved } = await api('set_families', { body: { families } });
  const familyById = new Map(saved.map((one) => [one.participant_id, one.family]));
  change({ kids: data().kids.map((kid) => ({ ...kid, family: familyById.get(kid.id) || '' })) });
}
async function saveFamily(button) {
  button.disabled = true;
  const [asked] = namesakes();
  const isAny = making.chosen.length > 1;
  const rest = asked.filter((kid) => !kid.family && !(isAny && making.chosen.includes(kid.id))).map((kid) => kid.id);
  // After one pair the others are asked again: there may be a second family with this name.
  const families = [...(isAny ? [making.chosen] : []), ...(isAny && rest.length > 1 ? [] : rest.map((id) => [id]))];
  try {
    await saveFamilies(families);
  } catch (error) {
    button.disabled = false;
    throw error;
  }
  making = { ...making, chosen: [] };
  askFamily();
}
function askKeep() {
  if (!data().kids.some((kid) => kid.group_code)) { finish(false); return; }
  openSheet('Kelompok baru', `<h2>Acak semua?</h2><div class="slots"><button type="button" class="slot choice" data-do="groups-keep" data-id="keep"><span><strong>Kelompok tetap</strong>Hanya anak baru dibagi</span></button>
    <button type="button" class="slot choice" data-do="groups-keep" data-id=""><span><strong>Acak semua</strong>Kakak adik tetap bersama</span></button></div>`);
}
function finish(keep) {
  closeSheet();
  making = { ...making, keep };
  divide();
  window.scrollTo(0, 0);
}
function divide() {
  const { quarter, keep } = making;
  const kids = data().kids.map((kid) => ({ ...kid, group_code: groupOn(data().terms, kid)(quarter.from) }));
  const { groups, pics } = makeGroups({ kids, letters: GROUPS, staff: data().staff, keep, seed: Date.now() });
  const members = Object.fromEntries(Object.entries(groups).flatMap(([letter, ids]) => ids.map((id) => [id, letter])));
  change({ part: 'groups', letter: '', draft: { kind: 'groups', quarter, isNew: !data().terms.some((term) => term.from === quarter.from), members, pics: Object.values(pics).filter(Boolean) } });
}
async function saveDraft(button) {
  button.disabled = true;
  const { quarter } = draft();
  try {
    await api('save_groups', { body: body(draft()) });
  } catch (error) {
    button.disabled = false;
    if (error.code === 'changed_elsewhere') { change({ draft: null, letter: '', term: quarter.from }); await reload(); }
    throw error;
  }
  change({ draft: null, letter: '', term: quarter.from > dayKey() ? quarter.from : '' });
  await reload();
  window.scrollTo(0, 0);
  openSheet('Tersimpan', `<span class="mark">${icon('check')}</span><h2>Kelompok ${quarterName(quarter)} jadi</h2>
    ${openQuarter() ? '<button type="button" class="big" data-do="to-rota">Buat jadwal Misa</button>' : ''}<button type="button" class="big quiet" data-do="close-sheet">${openQuarter() ? 'Nanti saja' : 'Selesai'}</button>`);
}

// --- kakak adik of one child, also with another last name ---

export const siblingNames = (kid) => familyOf(kid).filter((other) => other !== kid).map((other) => other.display_name);
export function siblingPage(searchBox, notFound) {
  const kid = kidById(data().sibling);
  const picked = new Set(familyOf(kid).filter((other) => other !== kid).map((other) => other.id));
  const order = data().siblingOrder.map(kidById).filter(Boolean);
  return `${head(`Kakak adik ${esc(firstName(kid.display_name))}`, 'Tekan namanya')}<div class="pad">${searchBox}<div class="people">${order.map(pickTile('sibling', picked)).join('')}</div>${notFound}</div>${bar(`${picked.size} anak`, 'siblings-done', 'Selesai')}`;
}
function openSiblings(id) {
  const family = familyOf(kidById(id));
  const order = data().kids.filter((kid) => kid.id !== id).sort((a, b) => family.includes(b) - family.includes(a)).map((kid) => kid.id);
  closeSheet();
  change({ sibling: id, siblingOrder: order, query: '' });
  window.scrollTo(0, 0);
}
function toggleSibling(id) {
  const family = familyOf(kidById(data().sibling)).map((kid) => kid.id);
  change({ query: '' });
  return saveFamilies(family.includes(id) ? [family.filter((one) => one !== id), [id]] : [[...family, id]]);
}

export const groupActions = {
  group: ({ id }) => { change({ letter: id }); window.scrollTo(0, 0); },
  move: ({ id }) => moveSheet(id),
  'move-to': moveTo,
  'make-pic': ({ id }) => makePic(id),
  'make-groups': askQuarter,
  'groups-when': ({ id }) => { making = { quarter: quarterChoices()[id], keep: false, chosen: [] }; askFamily(); },
  'toggle-family': ({ id }) => {
    making = { ...making, chosen: making.chosen.includes(id) ? making.chosen.filter((one) => one !== id) : [...making.chosen, id] };
    askFamily();
    document.querySelector(`#sheet [data-do=toggle-family][data-id="${CSS.escape(id)}"]`)?.focus();
  },
  'save-family': (_, button) => saveFamily(button),
  'groups-keep': ({ id }) => finish(!!id),
  'shuffle-groups': () => { divide(); toast(making.keep ? 'Dibagi lagi' : 'Diacak lagi'); },
  'save-groups': (_, button) => saveDraft(button),
  'to-rota': () => { change({ part: 'mass' }); document.querySelector('[data-do=make-rota]')?.click(); },
  siblings: ({ id }) => openSiblings(id),
  sibling: ({ id }) => toggleSibling(id),
  'siblings-done': () => { change({ sibling: '', query: '' }); window.scrollTo(0, 0); },
};
export const groupInputs = { term: ({ value }) => change({ term: value }) };
