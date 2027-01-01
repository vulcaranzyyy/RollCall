// The coordinator's app: Absen (tap a face), Jadwal (which group), Aktif (who serves most), Anak (children).
import { api, apiAll, isNoAnswer } from './api.js';
import { demoEnabled } from './demo.js';
import { dayKey, expects, findSession, GROUPS, groupOn, isFarFrom, isPractice, nextDuty, practiceNow, sessionsFor, sessionStart, slotKey, upcomingRota, useSpecials } from './schedule.js';
import { bySlot } from './feasts.js';
import { isDone, isMistake, LIMITS, isOpen, isOverdue } from './attendance.js';
import { clock, clockOf, errorText, esc, firstName, shortDate, shortName as shortNameIn, weekdayName, plainLogin } from './text.js';
import { byLevel, feastOf, levelPage, officersPage, specialList } from './special.js';
import { comingMasses, massAt, myMass } from './mine.js';
import { helperSection, massLines, massList, signupPage } from './signup.js';
import { absentees } from './team.js';
import { connectPlan, editTimes, forgetPlan, planActions, planForms } from './plan.js';
import { LEVELS, listProblem, parseList, sameName, similarAccounts } from './people.js';
import { easyPassword, loginCard } from './logins.js';
import { connectBook, EMPTY_BOOK } from './book.js';
import { ROTA_STEP, rotaActions, rotaPage } from './rota.js';
import { guardActions, guardForms, guardInputs, guardPage } from './guard.js';
import { groupActions, groupInputs, groupsPage, siblingNames, siblingPage } from './groups.js';
import { icon } from './art.js';
import { openScanner } from './scan.js';
import { avatar, closeSheet, head, hideToast, openSheet, personRow, plainRow, showProblem, toast } from './ui.js';

export const COORDINATOR_TABS = [['roll', 'check', 'Absen'], ['rota', 'calendar', 'Jadwal'], ['stats', 'star', 'Aktif'], ['kids', 'people', 'Anak'], ['me', 'person', 'Saya']];
const STATS_STEP = 20;

const HOLD_MS = 2 * 60 * 60 * 1000;

const empty = {
  ...EMPTY_BOOK,
  kids: null, open: [], specials: [], officers: null, leveling: null, overrides: {}, sessionId: '', heldAt: 0, farOk: '', viewDay: '', dayRecords: null, dayPlans: null, plans: {}, signup: '',
  busy: new Set(), failed: false, query: '', group: '', rotaCount: ROTA_STEP, stats: null, period: 'month', statsCount: STATS_STEP,
};
let data = empty;
let redraw = () => {};
let signedIn = () => '';
export const resetCoordinator = () => { data = empty; forgetPlan(); };
/** username() is the login name of the pengurus on this phone: it finds them in the list of pengurus. */
export const connect = (render, username) => { redraw = render; signedIn = username; };
const update = (change) => { data = { ...data, ...change }; redraw(); };

connectBook({ data: () => data, update, reload: () => loadCoordinator() });

let saving = Promise.resolve();
const today = () => dayKey();
const nextSlot = () => upcomingRota(data.overrides)[0];
/** A day without Mass. In the sample the next Mass stands in, so people can try attendance on any day. */
const isTrial = () => !sessionsFor(today()).length && demoEnabled();
const attendDay = () => (isTrial() ? nextSlot().day : today());
const massesToday = () => (isTrial() ? [nextSlot().session] : sessionsFor(today())).map((mass) => ({ ...mass, day: attendDay() }));
const keyOf = (mass) => slotKey(mass.day, mass.id);
const isToday = (mass) => massesToday().some((one) => keyOf(one) === keyOf(mass));
const mine = () => myMass(data, signedIn());
const session = () => findSession(data.sessionId);

/** What attendance is taken for: a chosen Mass for two hours after the last tap, then practice while it is open, else only the pengurus's own Mass. Never a guess. */
function sessionIdFor(book) {
  const isHeld = Date.now() - book.heldAt < HOLD_MS && massesToday().some((mass) => mass.id === book.sessionId);
  if (isHeld) return book.sessionId;
  const own = myMass(book, signedIn());
  return practiceNow(today())?.id || (own && isToday(own) ? own.id : '');
}
function pickMass(key) {
  const mass = massAt(key);
  closeSheet();
  window.scrollTo(0, 0);
  if (!mass) return loadCoordinator(); // removed meanwhile
  if (!isToday(mass)) { update({ signup: key, query: '' }); return null; }
  update({ sessionId: mass.id, heldAt: Date.now(), signup: '', query: '' });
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

const byKey = (plans) => Object.fromEntries(plans.map(({ key, ids }) => [key, ids]));
let loadRun = 0;
// An answer that was on its way while something was being saved is old news: it would undo the tap on screen, so it is asked again.
let saves = 0;
let isSaving = 0;
let isMissed = false;
const saveStarts = () => { saves += 1; isSaving += 1; };
function saveEnds() {
  isSaving -= 1;
  if (isSaving || !isMissed) return;
  isMissed = false;
  loadCoordinator().catch(() => {});
}
export async function loadCoordinator() {
  loadRun += 1;
  const run = loadRun;
  const seen = saves;
  const isOld = () => isSaving > 0 || seen !== saves;
  try {
    // Asked first: which Mass is theirs follows from the Misa besar, the jaga schedule and the rota.
    const [{ items }, book, rota] = await Promise.all([
      api('special_masses').catch(() => ({ items: data.specials })), api('quarter_plan').catch(() => ({})), api('mass_group_assignments'),
    ]);
    if (run !== loadRun) return;
    if (!isOld()) useSpecials(items);
    // Kept aside until the page is drawn again: a tap meanwhile belongs to the Mass on screen.
    const fresh = { ...book, specials: [...items].sort(bySlot), overrides: Object.fromEntries((rota.assignments || []).map((a) => [slotKey(a.day, a.mass_session), a.group_code])) };
    const sessionId = sessionIdFor({ ...data, ...fresh });
    const issues = await api('anomalies');
    const open = await closeForgotten(issues.open_sessions || []).catch(() => issues.open_sessions || []);
    const [roster, stats, plans] = await Promise.all([
      api('participants', { params: { mass_session: sessionId } }), loadStats().catch(() => null), api('mass_plans').then(({ items: rows }) => ({ plans: byKey(rows) })).catch(() => ({})),
    ]);
    if (run !== loadRun) return;
    if (isOld()) {
      isMissed = true;
      if (!isSaving) { isMissed = false; await loadCoordinator(); }
      return;
    }
    update({ kids: roster.participants || [], requests: roster.requests || [], open, stats, ...plans, ...fresh, sessionId, failed: false });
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

const levelName = (kid) => (kid.level ? LEVELS.find(([key]) => key === kid.level)[1] : '');

/** Like a line in a log: who, and since when. A child outside today's group is in the page but hidden, so the search finds a substitute at once. */
function tile(kid, isOther = false, isHelper = false) {
  const { key, record } = statusOf(kid);
  return personRow(kid, `data-do="tile" data-key="tile-${esc(kid.id)}" aria-label="${esc(kid.display_name)}, ${STATUS_WORD[key]}"${isOther ? ' data-other hidden' : ''}${data.busy.has(kid.id) ? ' aria-busy="true"' : ''}`,
    { kind: key, note: { done: 'Pulang', 'late-out': STATUS_WORD[key] }[key] || (isHelper && kid.group_code ? `Kelompok ${esc(kid.group_code)}` : levelName(kid)), state: clockOf(key === 'done' ? record.punch_out : record?.punch_in), tick: key !== 'out' });
}

const grid = (kids) => `<div class="people">${kids.map((kid) => tile(kid)).join('')}</div>`;
const searchBox = () => `<label class="find">${icon('search')}<input class="search" type="search" data-input="search" data-key="search" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" placeholder="Cari nama" aria-label="Cari nama" value="${esc(data.query)}"></label>`;
const NOT_FOUND = '<p class="hint not-found" role="status" hidden>Tidak ketemu</p>';

const dayPicker = () => `<label class="round day-pick">${icon('calendar')}
  <input type="date" data-input="day" data-key="day" max="${today()}" value="${data.viewDay || today()}" aria-label="Lihat hari lain"></label>`;

function pastDay() {
  const top = head(esc(weekdayName(data.viewDay)), esc(shortDate(data.viewDay)), dayPicker());
  if (!data.dayRecords) return `${top}${loading()}`;
  const rows = data.dayRecords.filter((record) => !isMistake(record));
  const groups = sessionsFor(data.viewDay).map((mass) => {
    const first = new Map(rows.filter((record) => record.mass_session === mass.id).sort((a, b) => b.punch_in.localeCompare(a.punch_in)).map((record) => [record.participant_id, record]));
    const here = [...first.values()].sort((a, b) => a.punch_in.localeCompare(b.punch_in));
    const away = absentees({ day: data.viewDay, session: mass, kids: data.kids, present: new Set(first.keys()), planned: data.dayPlans.plans[slotKey(data.viewDay, mass.id)], overrides: data.overrides, terms: data.terms, since: data.dayPlans.since });
    return here.length ? `<h2>${massText(mass)}</h2><h3>Hadir, ${here.length}</h3><ul class="people">${here.map((record) => (
      plainRow(kidById(record.participant_id) || { id: record.participant_id, display_name: 'Misdinar' }, { state: clockOf(record.punch_in) }))).join('')}</ul>${away.length ? `<h3>Tidak hadir, ${away.length}</h3><ul class="people">${away.map((kid) => plainRow(kid, { note: levelName(kid) })).join('')}</ul>` : ''}` : '';
  }).join('');
  return `${top}<div class="pad">${groups || '<p class="hint">Tidak ada yang hadir</p>'}<button type="button" class="big" data-do="today">Kembali</button></div>`;
}

const massText = (mass) => [mass.name && `${esc(mass.name)},`, clock(mass.time), esc(mass.site)].filter(Boolean).join(' ');

// --- Siapa akan tugas ---

/** The Mass being planned: the chosen one, else their own on a day that is not its day. */
const signupMass = () => (data.signup && massAt(data.signup)) || (session() ? null : mine());
const plannedFor = (mass) => mass.participant_ids || data.plans[keyOf(mass)] || [];
const massTop = (title, mass, note = '') => head(title, `${note}${massLines(data, signedIn(), mass)}`, dayPicker());
const signup = (mass) => signupPage({ mass, ids: plannedFor(mass).filter(kidById), book: data, top: massTop('Siapa tugas?', mass), isToday: isToday(mass), searchBox: searchBox(), notFound: NOT_FOUND, more: OTHER_MASS });

const OTHER_MASS = '<button type="button" class="big quiet" data-do="other-mass" data-key="other-mass">Misa lain</button>';
/** Everything today, the coming week, and their own Mass if that is later. */
function choices() {
  const all = new Map([...massesToday(), ...comingMasses(), mine()].filter(Boolean).map((mass) => [keyOf(mass), mass]));
  return [...all.values()].sort(bySlot);
}
const pickPage = () => `${head('Pilih Misa', '', dayPicker())}<div class="pad">${massList(data, signedIn(), choices(), 'h2')}</div>`;
const otherMasses = () => openSheet('Misa lain', `<h2>Misa lain</h2>${massList(data, signedIn(), choices(), 'h3')}`);
function toggleSignup(id) {
  const mass = signupMass();
  const ids = plannedFor(mass);
  const change = ids.includes(id) ? { add: [], remove: [id] } : { add: [id], remove: [] };
  const next = [...ids.filter((one) => one !== id), ...change.add];
  if (mass.participant_ids) {
    const specials = data.specials.map((one) => (one.id === mass.id ? { ...one, participant_ids: next } : one));
    useSpecials(specials);
    update({ specials, query: '' });
    return saveNext('save_special_mass', { id: mass.id, ...change });
  }
  update({ plans: { ...data.plans, [keyOf(mass)]: next }, query: '' });
  return saveNext('save_plan', { day: mass.day, mass_session: mass.id, ...change });
}

/** An empty parish: the one thing to do first. */
const startHere = () => `${head('Belum ada anak', 'Mulai dari daftar anak')}<div class="pad"><button type="button" class="big" data-do="paste-kids">Tempel daftar</button><button type="button" class="big quiet" data-do="new-kid">Tambah satu anak</button></div>`;

/** The group on duty, then who helps from another group. The search finds everybody else. */
function roll() {
  if (data.viewDay && data.viewDay !== today()) return pastDay();
  if (!data.kids.length) return startHere();
  const planned = signupMass();
  if (planned) return signup(planned);
  if (!session()) return pickPage();
  const active = { ...session(), day: attendDay() };
  const isExpected = expects(active.day, active, data.overrides, data.terms);
  const isHere = (kid) => { const { key, record } = statusOf(kid); return key === 'late-out' || record?.mass_session === active.id; };
  // Whoever said yes stands on top. The rest of the kelompok stays in sight: some come without having said so.
  const ticked = new Set(plannedFor(active));
  const team = data.kids.filter(isExpected);
  const first = active.participant_ids ? [] : team.filter((kid) => ticked.has(kid.id));
  const main = first.length ? `<section class="level"><h2>Akan tugas</h2>${grid(first)}</section><section class="level"><h2>Lainnya</h2>${grid(team.filter((kid) => !ticked.has(kid.id)))}</section>` : grid(team);
  const helpers = data.kids.filter((kid) => !isExpected(kid));
  const list = team.length ? `${main}${helperSection(helpers.map((kid) => tile(kid, !ticked.has(kid.id) && !isHere(kid), true)))}` : grid(data.kids);
  const toPlan = isPractice(active.id) ? mine() : active;
  const isAnyoneHere = data.kids.some((kid) => isOpen(statusOf(kid).record));
  return `${massTop('Siapa hadir?', active, isTrial() ? 'Contoh: ' : '')}
    <div class="pad"><button type="button" class="big scan" data-do="scan" data-key="scan">${icon('qr')}Scan QR</button>${searchBox()}
    ${list}${NOT_FOUND}
    ${toPlan ? `<button type="button" class="big quiet" data-do="signup" data-id="${esc(keyOf(toPlan))}" data-key="signup">Siapa tugas?</button>` : ''}
    ${isAnyoneHere ? '<button type="button" class="big quiet" data-do="all-out" data-key="all-out">Semua pulang</button>' : ''}
    ${OTHER_MASS}</div>`;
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
  saveStarts();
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
    isMissed = true;
    return false;
  } finally {
    saveEnds();
  }
}

/** Marks the child in a scanned QR. It only ever marks as here, so scanning twice is harmless. */
async function markScanned(text) {
  let id = '';
  try { ({ participant_id: id } = await api('read_code', { body: { code: text } })); } catch (error) {
    return { ok: false, again: isNoAnswer(error), message: errorText(error) };
  }
  // Added on another phone a moment ago: look once more before giving up.
  if (!kidById(id)) await loadCoordinator().catch(() => {});
  const kid = kidById(id);
  if (!kid) return { ok: false, message: errorText({ code: 'qr_no_child' }) };
  // Tapped a moment ago and still being sent: not here until the server says so.
  if (data.busy.has(id)) return { ok: false, again: true, person: kid, message: 'Masih dikirim' };
  const { key, record } = statusOf(kid);
  if (key === 'in' && record.mass_session === session().id) return { ok: true, person: kid, message: 'Sudah hadir' };
  if (key === 'done') return { ok: true, person: kid, message: 'Sudah pulang' };
  let problem = null;
  const ok = await send(kid, 'in', (failure) => { problem = failure; });
  return { ok, person: kid, again: !ok, message: ok ? 'Hadir' : errorText(problem) };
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
  // The Mass may be gone meanwhile: its time was changed, or another pengurus removed it.
  if (data.officers && officersMass()) return officersPage(officersMass(), feastOf(officersMass(), data.specials), data.officers.order.map(kidById).filter(Boolean), searchBox(), NOT_FOUND);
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
function saveNext(action, body) {
  saveStarts();
  saving = saving.then(() => api(action, { body })).catch((error) => {
    toast(errorText(error), { error: true });
    isMissed = true;
  }).finally(saveEnds);
  return saving;
}
function saveOfficers({ add = [], remove = [] }) {
  const now = officersMass();
  const mass = { ...now, participant_ids: [...new Set([...now.participant_ids, ...add])].filter((id) => !remove.includes(id)) };
  update({ specials: data.specials.map((m) => (m.id === mass.id ? mass : m)), query: '' });
  return saveNext('save_special_mass', { id: mass.id, add, remove });
}
function toggleOfficer(id) {
  return saveOfficers(officersMass().participant_ids.includes(id) ? { remove: [id] } : { add: [id] });
}
export const addGroupOfficers = (group) => group && saveOfficers({ add: data.kids.filter((kid) => kid.group_code === group).map((kid) => kid.id) });
connectPlan({
  masses: () => data.specials,
  saved: (items) => { useSpecials(items); update({ specials: [...items].sort(bySlot) }); },
});
const askRemoveSpecial = (id) => openSheet('Hapus Misa', `<h2>Hapus Misa ini?</h2><p class="hint">${esc(officersMass().name)}, ${esc(weekdayName(officersMass().day))} ${esc(shortDate(officersMass().day))}, ${clock(officersMass().time)}. Daftar petugasnya ikut hilang</p>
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

export const requestCount = () => (data.requests || []).length;
const askedFor = (asked) => (asked.group_code ? `Kelompok ${esc(asked.group_code)}` : 'Romo, frater, pendamping');
const requestList = () => (requestCount() ? `<section class="level"><h2>Minta akun</h2><div class="people">${data.requests.map((asked) => personRow(asked, `data-do="request" data-key="request-${esc(asked.id)}"`, { note: askedFor(asked) })).join('')}</div></section>` : '');
function requestSheet(id) {
  const asked = data.requests.find((one) => one.id === id);
  const isAdult = !asked.group_code;
  const [same] = similarAccounts(isAdult ? data.staff.map((person) => ({ ...person, display_name: person.name })) : data.kids, asked.display_name);
  const isTaken = same && sameName(same.display_name) === sameName(asked.display_name);
  openSheet('Minta akun', `${avatar(asked, 'xl')}<h2>${esc(asked.display_name)}</h2><p class="hint">${askedFor(asked)}</p>${isAdult ? '<p class="hint">Bisa lihat dan ubah semua data. Pastikan orangnya benar.</p>' : ''}
    ${same ? `<p class="error">${esc(same.display_name)} sudah punya akun. Lupa sandi? Beri sandi baru.</p><button type="button" class="big" data-do="${isAdult ? 'edit-staff' : 'request-same'}" data-id="${esc(same.id)}">Buka ${esc(isAdult ? same.display_name : firstName(same.display_name))}</button>` : ''}
    ${isTaken ? '' : `<button type="button" class="big${same ? ' quiet' : ''}" data-do="request-yes" data-id="${esc(id)}">Terima</button>`}<button type="button" class="big quiet" data-do="request-no" data-id="${esc(id)}">Tolak</button>`);
}
async function answerRequest(id, accept) {
  const asked = data.requests.find((one) => one.id === id);
  try {
    await api('answer_request', { body: { id, accept, is_overseer: !asked.group_code } });
    toast(`${asked.group_code ? firstName(asked.display_name) : asked.display_name} ${accept ? 'diterima' : 'ditolak'}`);
  } finally {
    closeSheet();
    await loadCoordinator();
  }
}

function kids() {
  if (data.leveling) return levelPage(data.leveling.level, data.leveling.order.map(kidById).filter(Boolean), data.kids, searchBox(), NOT_FOUND);
  if (!data.kids.length) return startHere();
  // The others are in the page but hidden, so the search finds everybody.
  const isOther = (kid) => data.group && kid.group_code !== data.group;
  return `${head('Anak', '', `<button type="button" class="round add" data-do="new-kid" aria-label="Tambah anak">${icon('plus')}</button>`)}
    <div class="pad">${requestList()}${groupSelect('group', data.group, 'Semua')}${searchBox()}
    <button type="button" class="big quiet" data-do="levels" data-id="senior" data-key="levels">Atur senior dan PMB</button>
    ${byLevel(data.kids, (kid) => personRow(kid, `data-do="kid" data-key="kid-${esc(kid.id)}"${isOther(kid) ? ' data-other hidden' : ''}`, { note: [kid.group_code && `Kelompok ${kid.group_code}`, kid.role === 'pic' && 'PIC'].filter(Boolean).join(', ') }))}
    ${data.kids.every(isOther) ? '<p class="hint">Belum ada anak</p>' : ''}${NOT_FOUND}</div>`;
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
    <p class="hint">${kid.username ? `Nama masuk: ${esc(plainLogin(kid.username))}` : 'Belum buat akun'}${isPic ? '. PIC' : ''}</p>${nextText}${history}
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
  return saveNext('set_level', { participant_id: id, level });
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

const ACCOUNTS_AT_ONCE = 5;
const pasteSheet = () => openSheet('Tempel daftar', `<h2>Tempel daftar</h2><form data-form="paste-kids" novalidate>
  <label>Kelompok, lalu satu nama per baris<textarea name="list" rows="8" autocomplete="off" spellcheck="false" placeholder="Kelompok A&#10;Budi Santoso&#10;Siti Lestari"></textarea></label><button class="big">Tambah</button></form>`);
async function pasteKids(form) {
  const problem = listProblem(form.elements.list.value);
  if (problem) { showProblem(form, 'list', problem); return; }
  const list = parseList(form.elements.list.value);
  if (!Object.values(list).some((part) => part.length)) { showProblem(form, 'list', 'Tulis Kelompok A, lalu nama di bawahnya.'); return; }
  const { accounts, ...people } = list;
  const hasPeople = Object.values(people).some((part) => part.length);
  const { added, moved, families, unknown = [] } = hasPeople ? await api('import_participants', { body: people }) : {};
  const logins = await makeAccounts(accounts, form.querySelector('.big'));
  closeSheet();
  await loadCoordinator();
  toast([hasPeople && `${added} anak baru`, moved && `${moved} pindah kelompok`, families && `${families} kakak adik`, list.staff.length && `${list.staff.length} pengurus`, accounts.length && `${logins.made} akun baru`, logins.fixed && `${logins.fixed} sandi diperbaiki`].filter(Boolean).join(', '));
  if (logins.unknown.length) openSheet('Belum ada di daftar', `<h2>${logins.unknown.length} nama belum ada di daftar</h2><p class="hint">${logins.unknown.map(esc).join('<br>')}</p><button type="button" class="big" data-do="close-sheet">Oke</button>`);
  lost = unknown.map((name) => ({ name, family: list.families.find((names) => names.includes(name)) }));
  askLost();
}

/** Ready accounts, a few at a time. Stopped halfway? The same list again makes the rest. */
async function makeAccounts(accounts, button) {
  let done = { made: 0, fixed: 0, unknown: [] };
  button.disabled = accounts.length > 0;
  try {
    for (let i = 0; i < accounts.length; i += ACCOUNTS_AT_ONCE) {
      button.textContent = `${i} dari ${accounts.length} akun`;
      const { made, fixed, unknown } = await api('make_accounts', { body: { people: accounts.slice(i, i + ACCOUNTS_AT_ONCE) } });
      done = { made: done.made + made, fixed: done.fixed + fixed, unknown: [...done.unknown, ...unknown] };
    }
  } finally {
    button.disabled = false;
    button.textContent = 'Tambah';
  }
  return done;
}

/** Names under "Kakak adik" that are in no kelompok, one at a time. The kelompok of the brother or sister is one tap away. */
let lost = [];
function askLost() {
  if (!lost.length) return;
  const [{ name, family }] = lost;
  const sibling = data.kids.find((kid) => kid.group_code && family.some((other) => other !== name && sameName(other) === sameName(kid.display_name)));
  openSheet(`${name} belum punya kelompok`, `<h2>${esc(name)} belum punya kelompok</h2>${sibling ? `<p class="hint">Kakak adiknya, ${esc(firstName(sibling.display_name))}, di kelompok ${esc(sibling.group_code)}</p>
    <button type="button" class="big" data-do="add-lost" data-group="${esc(sibling.group_code)}">Masukkan ke ${esc(sibling.group_code)}</button>` : '<p class="hint">Tulis namanya di bawah satu kelompok, lalu tempel lagi</p>'}
    <button type="button" class="big quiet" data-do="skip-lost">Lewati</button>`);
}
const nextLost = () => { lost = lost.slice(1); if (lost.length) askLost(); else closeSheet(); };
async function addLost(group) {
  const [{ name, family }] = lost;
  await api('import_participants', { body: { participants: [{ display_name: name, group_code: group }], families: [family] } });
  await loadCoordinator();
  nextLost();
  toast(`${firstName(name)} ke kelompok ${group}`);
}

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
    const { user } = await api('register', { body: { display_name: name, group_code: group, password } });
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
  if (!body && !data.kids) body = data.failed ? '<div class="say loading"><h1>Tidak bisa dimuat</h1><button type="button" class="big" data-do="refresh">Coba lagi</button></div>' : loading();
  // Opened from a child's sheet, which is on more than one tab.
  if (!body && kidById(data.sibling)) body = siblingPage(searchBox(), NOT_FOUND);
  return `<main class="screen ${tab === 'me' ? 'me' : 'wide'}" data-screen="${tab}">${body || views[tab]()}</main>`;
}

export const coordinatorActions = {
  tile: ({ id }) => tapTile(id),
  scan: () => { hideToast(); unlessFar(() => openScanner(`${session().name ? `${session().name} ` : ''}${clock(session().time)} ${session().site}`, markScanned)); },
  signup: ({ id }) => { update({ signup: id, query: '' }); window.scrollTo(0, 0); },
  'other-mass': () => { hideToast(); otherMasses(); },
  'signup-kid': ({ id }) => toggleSignup(id),
  // The search box is on the page already: inside the tap, so that a phone opens its keyboard.
  helper: () => {
    window.scrollTo(0, 0);
    const box = document.querySelector('.search');
    box.placeholder = 'Nama yang bantu';
    box.focus();
  },
  'signup-done': () => { update({ signup: '', query: '' }); window.scrollTo(0, 0); toast('Tersimpan'); },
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
  'add-lost': ({ group }) => addLost(group),
  'skip-lost': nextLost,
  'new-kid': newKidSheet,
  request: ({ id }) => requestSheet(id),
  'request-same': ({ id }) => kidSheet(id),
  'request-yes': ({ id }) => answerRequest(id, true),
  'request-no': ({ id }) => answerRequest(id, false),
};

/** A search or a full list opened on one tab must not follow the coordinator to the next. */
export const resetFilters = () => { data = { ...data, query: '', officers: null, leveling: null, signup: '', sibling: '', letter: data.draft ? data.letter : '' }; };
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
  const [dayRecords, plans] = await Promise.all([apiAll('history', { day }), api('mass_plans', { params: { day } })]);
  if (data.viewDay === day) update({ dayRecords, dayPlans: { plans: byKey(plans.items), since: plans.groups_since } });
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
