// The coordinator's app: Absen (tap a face), Jadwal (which group), Aktif (who serves most), Anak (children).
import { api, apiAll } from './api.js';
import { demoEnabled } from './demo.js';
import { currentSession, dayKey, expects, findSession, GROUPS, isFarFrom, isPractice, nextDuty, sessionsFor, sessionStart, slotKey, upcomingRota, useSpecials } from './schedule.js';
import { bySlot } from './feasts.js';
import { isDone, isMistake, LIMITS, isOpen, isOverdue } from './attendance.js';
import { clock, clockOf, errorText, esc, firstName, shortDate, shortName as shortNameIn, weekdayName } from './text.js';
import { byLevel, feastOf, levelPage, massChips, officersPage, specialList } from './special.js';
import { connectPlan, editTimes, forgetPlan, planActions, planForms } from './plan.js';
import { createAccount, LEVELS, parseList } from './people.js';
import { groupOn } from './maker.js';
import { connectBook, EMPTY_BOOK } from './book.js';
import { ROTA_STEP, rotaActions, rotaPage } from './rota.js';
import { guardActions, guardForms, guardInputs, guardPage } from './guard.js';
import { groupActions, groupInputs, groupsPage, siblingNames, siblingPage } from './groups.js';
import { icon } from './art.js';
import { readQr } from './qr.js';
import { openScanner } from './scan.js';
import { avatar, closeSheet, head, hideToast, openSheet, toast } from './ui.js';

export const COORDINATOR_TABS = [['roll', 'check', 'Absen'], ['rota', 'calendar', 'Jadwal'], ['stats', 'star', 'Aktif'], ['kids', 'people', 'Anak'], ['me', 'person', 'Saya']];
const STATS_STEP = 20;
const PASSWORD_WORDS = ['kucing', 'kelinci', 'mangga', 'pisang', 'bintang', 'pelangi', 'gajah', 'jerapah', 'semangka', 'kereta', 'lumba', 'matahari'];

const SITE_KEY = 'rollcall.site';
const HOLD_MS = 2 * 60 * 60 * 1000;

const empty = {
  ...EMPTY_BOOK,
  kids: null, open: [], specials: [], officers: null, leveling: null, overrides: {}, sessionId: '', heldAt: 0, farOk: '', viewDay: '', dayRecords: null,
  busy: new Set(), failed: false, query: '', showAll: false, group: '', rotaCount: ROTA_STEP, stats: null, period: 'month', statsCount: STATS_STEP,
};
let data = empty;
let redraw = () => {};
export const resetCoordinator = () => { data = empty; forgetPlan(); };
export const connect = (render) => { redraw = render; };
const update = (change) => { data = { ...data, ...change }; redraw(); };

connectBook({ data: () => data, update, reload: () => loadCoordinator() });

let saving = Promise.resolve();
const today = () => dayKey();
function mySite() {
  try { return localStorage.getItem(SITE_KEY) || ''; } catch { return ''; }
}
const nextSlot = () => upcomingRota(data.overrides)[0];
/** A day without Mass. In the sample the next Mass stands in, so people can try attendance on any day. */
const isTrial = () => !sessionsFor(today()).length && demoEnabled();
const massesToday = () => (isTrial() ? [nextSlot().session] : sessionsFor(today()));
const massNow = () => (isTrial() ? nextSlot().session : currentSession(today(), Date.now(), mySite()));
const session = () => findSession(data.sessionId) || massNow();

/** A chosen Mass stays chosen for two hours after the last tap; then the clock decides again. */
function keepSessionCurrent() {
  const isHeld = Date.now() - data.heldAt < HOLD_MS && massesToday().some((s) => s.id === data.sessionId);
  if (!isHeld) data = { ...data, sessionId: massNow()?.id || '' };
}
function pickMass(id) {
  try { if (!isPractice(id)) localStorage.setItem(SITE_KEY, findSession(id).site); } catch { /* asked again next time */ }
  update({ sessionId: id, heldAt: Date.now(), showAll: false, query: '' });
  return loadCoordinator();
}
const kidById = (id) => (data.kids || []).find((kid) => kid.id === id);

async function closeForgotten(open) {
  if (!open.some((record) => isOverdue(record))) return open;
  await api('cutoff', { body: {} });
  return (await api('anomalies')).open_sessions || [];
}

const PERIODS = [['month', 'Bulan ini', () => `${today().slice(0, 8)}01`], ['all', 'Semua', () => '']];
const loadStats = async () => (await api('service_stats', { params: { since: PERIODS.find(([key]) => key === data.period)[2]() } })).items;

let loadRun = 0;
export async function loadCoordinator() {
  loadRun += 1;
  const run = loadRun;
  try {
    // Asked first: a Misa besar today is one of the Masses to choose from.
    const { items } = await api('special_masses').catch(() => ({ items: data.specials }));
    useSpecials(items);
    data = { ...data, specials: [...items].sort(bySlot) };
    keepSessionCurrent();
    const issues = await api('anomalies');
    const open = await closeForgotten(issues.open_sessions || []).catch(() => issues.open_sessions || []);
    const [roster, rota, stats, book] = await Promise.all([
      api('participants', { params: { mass_session: data.sessionId } }), api('mass_group_assignments'), loadStats().catch(() => null), api('quarter_plan').catch(() => ({})),
    ]);
    if (run !== loadRun || data.busy.size) return;
    const overrides = Object.fromEntries((rota.assignments || []).map((a) => [slotKey(a.day, a.mass_session), a.group_code]));
    update({ kids: roster.participants || [], open, overrides, stats, ...book, failed: false });
  } catch (error) {
    if (run === loadRun) update({ failed: true });
    throw error;
  }
}

// --- Absen ---

function statusOf(kid) {
  const open = data.open.find((record) => record.participant_id === kid.id);
  if (open) return { key: isOverdue(open) ? 'late-out' : 'in', record: open };
  if (kid.today && isDone(kid.today)) return { key: 'done', record: kid.today };
  return { key: 'out', record: null };
}
const STATUS_WORD = { in: 'Hadir', done: 'Sudah pulang', out: 'Belum hadir', 'late-out': 'Lupa pulang' };

const shortName = (kid) => shortNameIn(kid, data.kids);

const face = (kid, attrs, badge = '', note = '') => `<button type="button" ${attrs} data-id="${esc(kid.id)}" data-name="${esc(kid.display_name.toLowerCase())}">
  <span class="face-wrap">${avatar(kid)}${badge}</span><b>${esc(shortName(kid))}</b>${note}</button>`;

const levelNote = (kid) => (kid.level ? `<small>${LEVELS.find(([key]) => key === kid.level)[1]}</small>` : '');

/** A child outside today's group is in the page but hidden, so the search finds a substitute at once. */
function tile(kid, isOther = false) {
  const { key } = statusOf(kid);
  const badge = key === 'out' ? '' : `<span class="badge">${key === 'late-out' ? '!' : icon('check')}</span>`;
  return face(kid, `class="tile ${key}" data-do="tile" data-key="tile-${esc(kid.id)}" aria-label="${esc(kid.display_name)}, ${STATUS_WORD[key]}"${isOther ? ' data-other hidden' : ''}${data.busy.has(kid.id) ? ' aria-busy="true"' : ''}`, badge, key === 'done' ? '<small>Pulang</small>' : levelNote(kid));
}

const grid = (kids, others = []) => `<div class="grid">${kids.map((kid) => tile(kid)).join('')}${others.map((kid) => tile(kid, true)).join('')}</div>`;
const searchBox = () => `<label class="find">${icon('search')}<input class="search" type="search" data-input="search" data-key="search" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="Cari nama" aria-label="Cari nama" value="${esc(data.query)}"></label>`;
const NOT_FOUND = '<p class="hint not-found" role="status" hidden>Tidak ketemu</p>';

const dayPicker = () => `<label class="round day-pick">${icon('calendar')}
  <input type="date" data-input="day" data-key="day" max="${today()}" value="${data.viewDay || today()}" aria-label="Lihat hari lain"></label>`;

function pastDay() {
  const top = head(esc(weekdayName(data.viewDay)), esc(shortDate(data.viewDay)), dayPicker());
  if (!data.dayRecords) return `${top}${loading()}`;
  const rows = data.dayRecords.filter((record) => !isMistake(record));
  const groups = sessionsFor(data.viewDay).map((mass) => {
    const ids = new Set(rows.filter((record) => record.mass_session === mass.id).map((record) => record.participant_id));
    return ids.size ? `<h2>${massText(mass)}</h2><ul class="grid">${[...ids].map((id) => {
      const kid = kidById(id) || { id, display_name: 'Misdinar' };
      return `<li class="tile plain-tile">${avatar(kid)}<b>${esc(shortName(kid))}</b></li>`;
    }).join('')}</ul>` : '';
  }).join('');
  return `${top}<div class="pad">${groups || '<p class="hint">Tidak ada yang hadir</p>'}<button type="button" class="big" data-do="today">Kembali</button></div>`;
}

const massText = (mass) => [mass.name && `${esc(mass.name)},`, clock(mass.time), esc(mass.site)].filter(Boolean).join(' ');

function noMass() {
  const next = nextSlot();
  const text = next ? `Berikutnya ${esc(weekdayName(next.day))} ${esc(shortDate(next.day))}, ${clock(next.session.time)}` : '';
  return `${head('Tidak ada Misa', text, dayPicker())}<div class="pad"><p class="hint">Hari ini tidak ada absen</p></div>`;
}

/** Only the group on duty, plus whoever is already here. Everybody else is one tap away. */
function roll() {
  if (data.viewDay && data.viewDay !== today()) return pastDay();
  const masses = massesToday();
  const active = session();
  if (!active) return noMass();
  const isExpected = expects(isTrial() ? nextSlot().day : today(), active, data.overrides);
  const isHere = (kid) => { const { key, record } = statusOf(kid); return key === 'late-out' || record?.mass_session === active.id; };
  const onDuty = data.kids.filter((kid) => isExpected(kid) || isHere(kid));
  const showAll = data.showAll || !data.kids.some(isExpected);
  const shown = showAll ? data.kids : onDuty;
  const others = data.kids.filter((kid) => !shown.includes(kid));
  const isAnyoneHere = data.kids.some((kid) => isOpen(statusOf(kid).record));
  return `${head('Siapa hadir?', `${isTrial() ? 'Contoh: ' : ''}${massText(active)}`, dayPicker(), massChips(masses, active, 'mass'))}
    <div class="pad">${data.kids.length ? `<button type="button" class="big scan" data-do="scan" data-key="scan">${icon('qr')}Scan QR</button>` : ''}${data.kids.length ? searchBox() : ''}
    ${data.kids.length ? `${grid(shown, others)}${NOT_FOUND}` : '<p class="hint">Belum ada anak</p><button type="button" class="big" data-do="new-kid">Tambah anak</button>'}
    ${showAll ? '' : '<button type="button" class="big quiet" data-do="show-all" data-key="show-all">Anak lain</button>'}
    ${isAnyoneHere ? '<button type="button" class="big quiet" data-do="all-out" data-key="all-out">Semua pulang</button>' : ''}</div>`;
}

const setBusy = (id, on) => {
  const busy = new Set(data.busy);
  on ? busy.add(id) : busy.delete(id);
  return busy;
};
const setToday = (id, record) => data.kids.map((kid) => (kid.id === id ? { ...kid, today: record } : kid));
const withoutOpen = (id) => data.open.filter((record) => record.participant_id !== id);

async function send(kid, type, onError = (error) => toast(errorText(error), { error: true })) {
  if (data.busy.has(kid.id)) return false;
  const before = data.open.filter((record) => record.participant_id === kid.id);
  const guess = { id: `wait-${kid.id}`, participant_id: kid.id, day: today(), mass_session: session().id, punch_in: new Date().toISOString(), punch_out: null };
  update({ heldAt: Date.now(), busy: setBusy(kid.id, true), open: type === 'in' ? [...withoutOpen(kid.id), guess] : data.open });
  try {
    const { record } = await api('punch', { body: { participant_id: kid.id, type, mass_session: guess.mass_session } });
    const saved = record || guess;
    update({
      busy: setBusy(kid.id, false),
      open: type === 'in' ? [...withoutOpen(kid.id), saved] : withoutOpen(kid.id),
      kids: saved.mass_session === session().id ? setToday(kid.id, saved) : data.kids,
    });
    return true;
  } catch (error) {
    update({ busy: setBusy(kid.id, false), open: [...withoutOpen(kid.id), ...before] });
    onError(error);
    loadCoordinator().catch(() => {});
    return false;
  }
}

/** Marks the child in a scanned QR. It only ever marks as here, so scanning twice is harmless. */
async function markScanned(text) {
  const { id, error } = readQr(text);
  if (error) return { ok: false, message: errorText({ code: error }) };
  // Added on another phone a moment ago: look once more before giving up.
  if (!kidById(id)) await loadCoordinator().catch(() => {});
  const kid = kidById(id);
  if (!kid) return { ok: false, message: errorText({ code: 'qr_no_child' }) };
  const { key, record } = statusOf(kid);
  if (key === 'in' && record.mass_session === session().id) return { ok: true, person: kid, message: 'Sudah hadir' };
  if (key === 'done') return { ok: true, person: kid, message: 'Sudah pulang' };
  let problem = null;
  const ok = await send(kid, 'in', (failure) => { problem = failure; });
  return { ok, person: kid, message: ok ? 'Hadir' : errorText(problem) };
}

/** Asks once before marking at an odd hour, then does what was tapped. */
let afterAsk = null;
function unlessFar(work) {
  const mass = session();
  const slot = slotKey(today(), mass.id);
  if (isTrial() || data.farOk === slot || !isFarFrom(today(), mass)) { work(); return; }
  afterAsk = () => { data = { ...data, farOk: slot }; closeSheet(); work(); };
  openSheet('Jam Misa', `<h2>Untuk Misa jam ${clock(mass.time)}?</h2><p class="hint">Sekarang jam ${clockOf(new Date().toISOString())}</p>
    <button type="button" class="big" data-do="far-yes">Ya, benar</button><button type="button" class="big quiet" data-do="close-sheet">Tidak</button>`);
}

const justCame = (kid) => Date.now() - Date.parse(statusOf(kid).record?.punch_in) < LIMITS.shortMinutes * 60000;
/** Leaving within a minute counts as a wrong tap and would erase the child, so it waits. */
async function goHome(id) {
  const kid = kidById(id);
  closeSheet();
  if (justCame(kid)) { toast('Baru saja hadir. Tunggu 1 menit.', { error: true }); return; }
  if (await send(kid, 'out')) toast(`${firstName(kid.display_name)} pulang`);
}

function tapTile(id) {
  const kid = kidById(id);
  const { key, record } = statusOf(kid);
  if (key === 'out') {
    unlessFar(() => {
      data = { ...data, query: '' };
      navigator.vibrate?.(20);
      send(kid, 'in').then((ok) => ok && toast(`${shortName(kid)} hadir`, { undo: () => send(kid, 'out') }));
    });
    return;
  }
  if (key === 'late-out') { fixSheet(kid, record); return; }
  const mass = findSession(record.mass_session);
  const isLate = mass && Date.parse(record.punch_in) > sessionStart(record.day, mass);
  openSheet(kid.display_name, `${avatar(kid, 'xl')}<h2>${esc(kid.display_name)}</h2>
    <p class="hint">Hadir ${clockOf(record.punch_in)}${isLate ? ', telat' : ''}${record.punch_out ? `. Pulang ${clockOf(record.punch_out)}` : ''}</p>
    ${key === 'in' ? `<button type="button" class="big" data-do="out" data-id="${esc(id)}">Pulang</button>` : ''}
    <button type="button" class="plain" data-do="erase" data-id="${esc(id)}">Salah, hapus</button>`);
}

/** A stay under a minute never counts, so closing the row at its start time removes a wrong tap. */
async function erase(id) {
  const { record } = statusOf(kidById(id));
  closeSheet();
  await api('resolve_punch', { body: { record_id: record.id, punch_out: record.punch_in, note: 'Salah tekan' } });
  await loadCoordinator();
  toast('Dihapus');
}

function fixSheet(kid, record) {
  const end = new Date(Date.parse(record.punch_in) + 3600000);
  openSheet(kid.display_name, `${avatar(kid, 'xl')}<h2>${esc(kid.display_name)}</h2><p class="hint">Hadir ${esc(shortDate(record.day))}, ${clockOf(record.punch_in)}</p>
    <form data-form="fix" data-id="${esc(record.id)}" data-day="${record.day}"><label>Jam pulang<input type="time" name="time" required value="${clockOf(end.toISOString()).replace('.', ':')}"></label>
    <button class="big">Simpan</button></form>`);
}

function askAllOut() {
  const count = data.kids.filter((kid) => isOpen(statusOf(kid).record)).length;
  openSheet('Semua pulang', `<h2>Semua pulang?</h2><p class="hint">${count} anak</p><button type="button" class="big" data-do="all-out-yes">Ya, pulang</button>`);
}
async function allOut() {
  closeSheet();
  const here = data.kids.filter((kid) => isOpen(statusOf(kid).record));
  const waiting = here.filter((kid) => !justCame(kid));
  let count = 0;
  for (const kid of waiting) if (await send(kid, 'out')) count += 1;
  const left = here.length - waiting.length;
  if (left) toast(`${left} anak baru saja hadir. Tunggu 1 menit.`, { error: true });
  else if (count) toast(`${count} anak pulang`);
}

// --- Jadwal ---

const rotaTab = () => {
  if (data.officers) return officersPage(officersMass(), feastOf(officersMass(), data.specials), data.officers.order.map(kidById).filter(Boolean), searchBox(), NOT_FOUND);
  return { mass: rotaPage, guard: guardPage, groups: groupsPage }[data.part]();
};

const officersMass = () => data.specials.find((mass) => mass.id === data.officers.id);
function openOfficers(id) {
  const { participant_ids: chosen } = data.specials.find((mass) => mass.id === id);
  // Chosen children first, but only when the page opens: tiles must not jump while tapping.
  const order = [...data.kids].sort((a, b) => chosen.includes(b.id) - chosen.includes(a.id)).map((kid) => kid.id);
  closeSheet();
  update({ officers: { id, order }, query: '' });
  window.scrollTo(0, 0);
}
/** Saves in the order of the taps; a failed save shows what the server really has. */
function saveOfficers(participantIds) {
  const mass = { ...officersMass(), participant_ids: participantIds };
  update({ specials: data.specials.map((m) => (m.id === mass.id ? mass : m)), query: '' });
  saving = saving.then(() => api('save_special_mass', { body: { id: mass.id, participant_ids: participantIds } })).catch((error) => {
    toast(errorText(error), { error: true });
    return loadCoordinator().catch(() => {});
  });
  return saving;
}
function toggleOfficer(id) {
  const { participant_ids: chosen } = officersMass();
  return saveOfficers(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);
}
export const addGroupOfficers = (group) => group && saveOfficers([
  ...new Set([...officersMass().participant_ids, ...data.kids.filter((kid) => kid.group_code === group).map((kid) => kid.id)]),
]);
connectPlan({
  masses: () => data.specials,
  saved: (items) => { useSpecials(items); update({ specials: [...items].sort(bySlot) }); },
});
const askRemoveSpecial = (id) => openSheet('Hapus Misa', `<h2>Hapus ${esc(officersMass().name)}?</h2><p class="hint">Daftar petugasnya ikut hilang</p>
  <button type="button" class="big red" data-do="remove-special-yes" data-id="${esc(id)}">Ya, hapus</button><button type="button" class="big quiet" data-do="close-sheet">Tidak</button>`);
async function removeSpecial(id) {
  closeSheet();
  await api('remove_special_mass', { body: { id } });
  data = { ...data, officers: null };
  await loadCoordinator();
  toast('Dihapus');
}

// --- Aktif ---

/** Only coordinators see this order. Children see their own stars and their group's, never a rank. */
function stats() {
  const picks = `<div class="masses">${PERIODS.map(([key, label]) => (
    `<button type="button" class="mass" data-do="period" data-id="${key}" data-key="period-${key}" aria-pressed="${key === data.period}">${label}</button>`)).join('')}</div>`;
  const items = (data.stats || []).filter((item) => kidById(item.participant_id));
  const rows = items.map((item, i) => {
    const kid = kidById(item.participant_id);
    const text = kid.group_code ? `Kelompok ${esc(kid.group_code)}` : '';
    return `<li data-name="${esc(kid.display_name.toLowerCase())}"${i < data.statsCount ? '' : ' data-other hidden'}><button type="button" class="slot person" data-do="duties" data-id="${esc(kid.id)}" data-key="stat-${esc(kid.id)}">${avatar(kid)}<span><b>${esc(kid.display_name)}</b>${text}</span><strong>${item.count}<span class="sr"> kali</span></strong></button></li>`;
  }).join('');
  return `${head('Paling aktif', '', '', picks)}<div class="pad">${rows ? `${searchBox()}<ol class="slots">${rows}</ol>${NOT_FOUND}` : `<p class="hint">${data.stats ? 'Belum ada tugas' : 'Tidak bisa dimuat'}</p>`}
    ${items.length > data.statsCount ? '<button type="button" class="big quiet" data-do="more-stats">Lagi</button>' : ''}</div>`;
}
async function pickPeriod(period) {
  data = { ...data, period, statsCount: STATS_STEP };
  update({ stats: await loadStats() });
}

// --- Anak ---

const groupSelect = (input, current, none, attrs = '') => `<select data-input="${input}" data-key="${input}" aria-label="Kelompok" ${attrs}><option value="">${none}</option>${GROUPS.map((g) => (
  `<option value="${g}"${g === current ? ' selected' : ''}>Kelompok ${g}</option>`)).join('')}</select>`;

function kids() {
  if (data.leveling) return levelPage(data.leveling.level, data.leveling.order.map(kidById).filter(Boolean), data.kids, searchBox(), NOT_FOUND);
  const shown = data.kids.filter((kid) => !data.group || kid.group_code === data.group);
  return `${head('Anak', '', `<button type="button" class="round add" data-do="new-kid" aria-label="Tambah anak">${icon('plus')}</button>`)}
    <div class="pad">${groupSelect('group', data.group, 'Semua')}${searchBox()}
    ${data.kids.length ? '<button type="button" class="big quiet" data-do="levels" data-id="senior" data-key="levels">Atur senior dan PMB</button>' : ''}
    ${byLevel(shown, (kid) => face(kid, `class="tile" data-do="kid" data-key="kid-${esc(kid.id)}" aria-label="${esc(kid.display_name)}${kid.role === 'pic' ? ', PIC' : ''}"`, '', kid.role === 'pic' ? '<small>PIC</small>' : ''))}
    ${shown.length ? NOT_FOUND : '<p class="hint">Belum ada anak</p>'}</div>`;
}

const dutyRow = (record) => {
  const mass = findSession(record.mass_session);
  return `<li><b>${esc(weekdayName(record.day))}, ${esc(shortDate(record.day))}</b><span>${mass ? massText(mass) : ''}</span></li>`;
};

/** One child: every duty served and, under Anak, what a coordinator can change. */
async function kidSheet(id, canEdit = true) {
  const kid = kidById(id);
  const isPic = kid.role === 'pic';
  const account = kid.username ? `<button type="button" class="big quiet" data-do="pic" data-id="${esc(id)}">${isPic ? 'Berhenti jadi PIC' : 'Jadikan PIC'}</button>
    <button type="button" class="big quiet" data-do="reset" data-id="${esc(id)}">Sandi baru</button>` : '';
  const next = nextDuty(groupOn(data.terms, kid), data.overrides, Date.now(), id);
  const nextText = next ? `<p>Tugas berikutnya ${next.session.name ? `${esc(next.session.name)}, ` : ''}${esc(weekdayName(next.day))} ${esc(shortDate(next.day))}, ${clock(next.session.time)}</p>` : '';
  const siblings = siblingNames(kid);
  const draw = (history) => openSheet(kid.display_name, !canEdit ? `${avatar(kid, 'xl')}<h2>${esc(kid.display_name)}</h2>${nextText}${history}` : `${avatar(kid, 'xl')}<h2>${esc(kid.display_name)}</h2>
    <p class="hint">${kid.username ? `Nama masuk: ${esc(kid.username)}` : 'Belum buat akun'}${isPic ? '. PIC' : ''}</p>${nextText}${history}
    ${groupSelect('kid-group', kid.group_code, 'Tanpa kelompok', `data-id="${esc(id)}"`)}
    <select data-input="kid-level" aria-label="Tingkat" data-id="${esc(id)}">${LEVELS.map(([key, label]) => `<option value="${key}"${key === (kid.level || '') ? ' selected' : ''}>${label}</option>`).join('')}</select>
    <button type="button" class="big quiet" data-do="siblings" data-id="${esc(id)}">Kakak adik${siblings.length ? `: ${esc(siblings.map(firstName).join(', '))}` : ''}</button>${account}
    <button type="button" class="plain red" data-do="remove" data-id="${esc(id)}">Hapus anak</button>`);
  draw('<p class="hint">Memuat</p>');
  const sheet = document.getElementById('sheet');
  try {
    const rows = (await apiAll('history', { participant_id: id })).filter((r) => !isMistake(r) && !isPractice(r.mass_session));
    if (!sheet.open || sheet.getAttribute('aria-label') !== kid.display_name) return;
    draw(rows.length ? `<h3>Tugas ${rows.length} kali</h3><ul class="duties" tabindex="0" aria-label="Semua tugas">${rows.map(dutyRow).join('')}</ul>` : '<h3>Belum pernah tugas</h3>');
  } catch (error) {
    toast(errorText(error), { error: true });
  }
}
export async function saveGroup(id, group) {
  const kid = kidById(id);
  await api('save_acolyte_group', { body: { participant_id: id, group_code: group } });
  update({ kids: data.kids.map((k) => (k.id === id ? { ...k, group_code: group, role: 'participant' } : k)) });
  closeSheet();
  toast(group ? `${firstName(kid.display_name)} di kelompok ${group}` : 'Kelompok dihapus');
}
/** Shown at once and saved behind it, one after the other. */
export function saveLevel(id, level) {
  update({ kids: data.kids.map((kid) => (kid.id === id ? { ...kid, level } : kid)), query: '' });
  saving = saving.then(() => api('set_level', { body: { participant_id: id, level } })).catch((error) => {
    toast(errorText(error), { error: true });
    return loadCoordinator().catch(() => {});
  });
  return saving;
}
function openLevels(level) {
  const order = [...data.kids].sort((a, b) => (b.level === level) - (a.level === level)).map((kid) => kid.id);
  update({ leveling: level ? { level, order } : null, query: '' });
  window.scrollTo(0, 0);
}
const tapLevel = (id) => saveLevel(id, kidById(id).level === data.leveling.level ? '' : data.leveling.level);
async function togglePic(id) {
  const kid = kidById(id);
  const isPic = kid.role !== 'pic';
  await api('set_pic', { body: { participant_id: id, is_pic: isPic } });
  closeSheet();
  await loadCoordinator();
  toast(isPic ? `${firstName(kid.display_name)} PIC kelompok ${kid.group_code}` : 'Bukan PIC lagi');
}
const askRemove = (id) => openSheet('Hapus anak', `<h2>Hapus ${esc(kidById(id).display_name)}?</h2><p class="hint">Semua tugas dan bintangnya ikut hilang</p>
  <button type="button" class="big red" data-do="remove-yes" data-id="${esc(id)}">Ya, hapus</button><button type="button" class="big quiet" data-do="close-sheet">Tidak</button>`);
async function removeKid(id) {
  await api('remove_participant', { body: { participant_id: id } });
  closeSheet();
  await loadCoordinator();
  toast('Dihapus');
}

const newKidSheet = () => openSheet('Anak baru', `<h2>Anak baru</h2><form data-form="new-kid" novalidate>
  <label>Nama<input name="name" maxlength="64" autocomplete="off" autofocus></label>
  <label>Kelompok<select name="group"><option value="">Pilih</option>${GROUPS.map((g) => `<option>${g}</option>`).join('')}</select></label><button class="big">Tambah</button></form>
  <button type="button" class="plain" data-do="paste-kids">Tempel daftar</button>`);

const pasteSheet = () => openSheet('Tempel daftar', `<h2>Tempel daftar</h2><form data-form="paste-kids" novalidate>
  <label>Kelompok, lalu satu nama per baris<textarea name="list" rows="8" autocomplete="off" spellcheck="false" placeholder="Kelompok A&#10;Budi Santoso&#10;Siti Lestari"></textarea></label><button class="big">Tambah</button></form>`);
async function pasteKids(form) {
  const list = parseList(form.elements.list.value);
  if (!Object.values(list).some((part) => part.length)) { toast('Tulis Kelompok A, lalu nama di bawahnya.', { error: true }); return; }
  const { added, moved, families, unknown = [] } = await api('import_participants', { body: list });
  closeSheet();
  await loadCoordinator();
  toast([`${added} anak baru`, moved && `${moved} pindah kelompok`, families && `${families} kakak adik`, list.staff.length && `${list.staff.length} pengurus`].filter(Boolean).join(', '));
  if (unknown.length) openSheet('Tidak ketemu', `<h2>Nama ini tidak ketemu</h2><ul class="duties">${unknown.map((name) => `<li><b>${esc(name)}</b></li>`).join('')}</ul><button type="button" class="big" data-do="close-sheet">Oke</button>`);
}

function easyPassword() {
  const [word, number] = crypto.getRandomValues(new Uint32Array(2));
  return `${PASSWORD_WORDS[word % PASSWORD_WORDS.length]}${1000 + (number % 9000)}`;
}

const loginCard = (name, username, password) => openSheet('Tulis ini', `<h2>Tulis untuk ${esc(firstName(name))}</h2>
  <dl class="login-card"><div><dt>Nama</dt><dd>${esc(username)}</dd></div><div><dt>Sandi</dt><dd>${esc(password)}</dd></div></dl>
  <p class="hint">Sandi hanya muncul sekali</p><button type="button" class="big" data-do="close-sheet">Sudah ditulis</button>`);

const askReset = (id) => openSheet('Sandi baru', `<h2>Ganti sandi ${esc(firstName(kidById(id).display_name))}?</h2>
  <p class="hint">Sandi lama tidak bisa dipakai lagi</p><button type="button" class="big" data-do="reset-yes" data-id="${esc(id)}">Ya, ganti</button>`);
async function resetPassword(id) {
  const kid = kidById(id);
  const password = easyPassword();
  await api('reset_password', { body: { participant_id: id, password } });
  loginCard(kid.display_name, kid.username, password);
}

async function createKid(form) {
  const name = form.elements.name.value.trim();
  const button = form.querySelector('button');
  const group = form.elements.group.value;
  if (!name || !group) { toast(name ? 'Pilih kelompok dulu.' : 'Isi nama dulu.', { error: true }); return; }
  button.disabled = true;
  try {
    const password = easyPassword();
    // The reply also signs in as the new child: that token is dropped on purpose.
    const { user } = await createAccount({ name, group, password });
    // The password is shown first: it must not be lost if saving the group fails.
    loginCard(name, user.username, password);
    await api('save_acolyte_group', { body: { participant_id: user.id, group_code: group } });
    await loadCoordinator();
  } catch (error) {
    button.disabled = false;
    toast(errorText(error), { error: true });
  }
}

// --- wiring ---

const loading = () => '<p class="hint loading" role="status">Memuat</p>';

export function coordinatorScreen(tab, meScreen) {
  const views = { roll, rota: rotaTab, stats, kids };
  let body = tab === 'me' ? meScreen : '';
  if (!body && !data.kids) body = data.failed ? '<div class="under"><h1>Tidak bisa dimuat</h1><button type="button" class="big" data-do="refresh">Coba lagi</button></div>' : loading();
  // Opened from a child's sheet, which is on more than one tab.
  if (!body && kidById(data.sibling)) body = siblingPage(searchBox(), NOT_FOUND);
  return `<main class="screen ${tab === 'me' ? 'me' : 'wide'}" data-screen="${tab}">${body || views[tab]()}</main>`;
}

export const coordinatorActions = {
  tile: ({ id }) => tapTile(id),
  scan: () => { hideToast(); unlessFar(() => openScanner(`${session().name ? `${session().name} ` : ''}${clock(session().time)} ${session().site}`, markScanned)); },
  'show-all': () => update({ showAll: true }),
  mass: ({ id }) => pickMass(id),
  'far-yes': () => afterAsk?.(),
  out: ({ id }) => goHome(id),
  erase: ({ id }) => erase(id),
  reset: ({ id }) => askReset(id),
  'reset-yes': ({ id }) => resetPassword(id),
  'all-out': () => { hideToast(); askAllOut(); },
  'all-out-yes': allOut,
  today: () => update({ viewDay: '', dayRecords: null }),
  ...rotaActions,
  ...guardActions,
  ...groupActions,
  part: ({ id }) => { update({ part: id, letter: '', draft: null }); },
  kid: ({ id }) => kidSheet(id),
  duties: ({ id }) => kidSheet(id, false),
  ...planActions,
  'edit-times': () => editTimes(officersMass()),
  levels: ({ id }) => openLevels(id),
  level: ({ id }) => tapLevel(id),
  officers: ({ id }) => openOfficers(id),
  officer: ({ id }) => toggleOfficer(id),
  'officers-done': () => { update({ officers: null, query: '' }); window.scrollTo(0, 0); },
  'remove-special': ({ id }) => askRemoveSpecial(id),
  'remove-special-yes': ({ id }) => removeSpecial(id),
  period: ({ id }) => pickPeriod(id),
  'more-stats': () => update({ statsCount: data.statsCount + STATS_STEP }),
  pic: ({ id }) => togglePic(id),
  remove: ({ id }) => askRemove(id),
  'remove-yes': ({ id }) => removeKid(id),
  'paste-kids': pasteSheet,
  'new-kid': newKidSheet,
};

/** A search or a full list opened on one tab must not follow the coordinator to the next. */
export const resetFilters = () => { data = { ...data, query: '', showAll: false, officers: null, leveling: null, sibling: '', letter: '', draft: null }; };
export const coordinatorInputs = { ...guardInputs, ...groupInputs };
export const pickGroup = (group) => update({ group });

export function filterNames(query) {
  data = { ...data, query };
  const wanted = query.trim().toLowerCase();
  if (wanted) document.querySelector('.enter')?.classList.remove('enter'); // found names appear at once
  const rows = [...document.querySelectorAll('[data-name]')];
  for (const row of rows) row.hidden = wanted ? !row.dataset.name.includes(wanted) : 'other' in row.dataset;
  const nothing = document.querySelector('.not-found');
  if (nothing) nothing.hidden = !wanted || rows.some((row) => !row.hidden);
}

export async function pickDay(day) {
  if (!day || day > today()) return;
  if (day === today()) { update({ viewDay: '', dayRecords: null }); return; }
  update({ viewDay: day, dayRecords: null });
  const dayRecords = await apiAll('history', { day });
  if (data.viewDay === day) update({ dayRecords });
}

export const coordinatorForms = {
  'new-kid': createKid,
  'paste-kids': pasteKids,
  ...planForms,
  ...guardForms,
  async fix(form) {
    try {
      const punchOut = new Date(`${form.dataset.day}T${form.elements.time.value}:00+07:00`);
      await api('resolve_punch', { body: { record_id: form.dataset.id, punch_out: punchOut.toISOString(), note: 'Lupa dicatat pulang' } });
      closeSheet();
      toast('Tersimpan');
      await loadCoordinator();
    } catch (error) {
      toast(errorText(error), { error: true });
    }
  },
};
