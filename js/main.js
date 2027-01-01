import { api, hasToken, setToken, TOKEN_KEY } from './api.js';
import { demoEnabled } from './demo.js';
import { errorText, esc, firstName, plainLogin, toUsername } from './text.js';
import { icon } from './art.js';
import { avatar, closeSheet, hideToast, markTab, openSheet, showProblem, showTabs, toast } from './ui.js';
import { childScreen, claimStars, drawQr, loadChild, myTitle, resetChild, tabsFor, thanksSeen } from './child.js';
import { picActions } from './pic.js';
import { loginActions, loginForms } from './logins.js';
import { isLive, listen, stopListening } from './live.js';
import { GROUPS } from './schedule.js';
import { connect, COORDINATOR_TABS, coordinatorActions, coordinatorForms, coordinatorInputs, coordinatorScreen, filterNames, loadCoordinator, pickDay, pickGroup, requestCount, resetCoordinator, resetFilters, saveGroup, saveLevel, addGroupOfficers } from './coordinator.js';
import { readPhoto } from './photo.js';

const REFRESH_MS = 60000;
const QR_REFRESH_MS = 15000;
const MIN_PASSWORD = 6;
const CHANGE_WAIT_MS = 1500;
const NO_GROUP = 'none'; // a romo, frater or orang tua pendamping
const app = document.getElementById('app');
// #daftar opens the form for a new child, #mulai=code makes the very first pengurus.
const invite = new URLSearchParams(location.hash.slice(1));
let state = { user: null, tab: 'home', name: '', error: '', sending: false, joining: invite.has('daftar') };

const isCoordinator = () => state.user?.role === 'supervisor';

// --- screens ---

const startScreen = () => `<main class="screen login"><div class="gate"><img class="church" src="./img/altar.webp" alt=""></div><img class="crest" src="./img/crest.png" width="360" height="366" alt="Misdinar Santo Rafael, Paroki Kelapa Gading">
    <div id="gate"><form data-form="start" novalidate><h1>Akun pengurus pertama</h1>
    <label>Nama masuk<input name="name" maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
    ${passwordField(`Buat sandi, minimal ${MIN_PASSWORD} huruf atau angka`, 'new-password')}<button class="big">Buat akun</button></form></div></main>`;

const offlineScreen = () => '<main class="screen one"><div class="picture"><img class="logo" src="./img/logo-misdinar.png" width="660" height="536" alt="Misdinar Santo Rafael"></div><div class="say"><h1>Tidak bisa dimuat</h1><p>Cek internetmu</p><button type="button" class="big" data-do="restart">Coba lagi</button></div></main>';

function loginScreen() {
  if (state.isOffline) return offlineScreen();
  if (invite.has('mulai')) return startScreen();
  const demo = demoEnabled() ? '<div class="demo"><button type="button" class="plain" data-do="demo" data-id="siti">Contoh Siti</button><button type="button" class="plain" data-do="demo" data-id="pic">Contoh PIC</button><button type="button" class="plain" data-do="demo" data-id="pengurus">Contoh Pengurus</button></div>' : '';
  return `<main class="screen login"><div class="gate"><img class="church" src="./img/altar.webp" alt="" fetchpriority="high"></div><img class="crest" src="./img/crest.png" width="360" height="366" alt="Misdinar Santo Rafael, Paroki Kelapa Gading">
    <div class="switch" role="group" aria-label="Masuk atau buat akun">${[['', 'Masuk'], ['join', 'Buat akun']].map(([key, label]) => (
    `<button type="button" data-do="gate" data-id="${key}" data-key="gate-${key}" aria-pressed="${state.joining === !!key}"><span>${label}</span></button>`)).join('')}</div>
    <div id="gate">${gateForm()}</div>${demo}</main>`;
}

const gateError = () => (state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : '');
const passwordField = (label, autocomplete) => `<label>${label}<span class="secret"><input name="password" type="password" autocomplete="${autocomplete}" autocapitalize="none" spellcheck="false"><button type="button" data-do="peek" aria-label="Lihat sandi">${icon('eye')}</button></span></label>`;
const gateForm = () => (state.joining ? joinForm() : loginForm());
const joinForm = () => `<form data-form="join" novalidate><p class="hint">Khusus yang belum punya akun</p>${gateError()}
    <label>Nama lengkap<input name="name" maxlength="64" autocomplete="name" autocapitalize="words" spellcheck="false" value="${esc(state.name)}"></label>
    <label>Kelompok<select name="group"><option value="">Pilih</option><option value="${NO_GROUP}">Romo, frater, pendamping</option>${GROUPS.map((g) => `<option>${g}</option>`).join('')}</select></label>
    ${passwordField(`Buat sandi, minimal ${MIN_PASSWORD} huruf atau angka`, 'new-password')}
    <button class="big">Minta akun</button></form>`;
const loginForm = () => `<form data-form="login" novalidate>
    <label>Nama lengkap<input name="name" maxlength="64" autocomplete="username" autocapitalize="words" spellcheck="false" value="${esc(state.name)}"></label>
    ${passwordField('Sandi', 'current-password')}${gateError()}
    <button class="big"${state.sending ? ' disabled' : ''}>Masuk</button>
    <button type="button" class="plain" data-do="forgot">Lupa sandi?</button></form>`;

/** Only the form changes, so the line under the two words can slide. */
function showGate(joining) {
  state = { ...state, joining, name: '', error: '' };
  app.querySelectorAll('.switch button').forEach((button) => button.setAttribute('aria-pressed', String(!!button.dataset.id === joining)));
  document.getElementById('gate').innerHTML = gateForm();
}

const meText = (user) => [`Nama masuk: ${esc(plainLogin(user.username))}`, isCoordinator() ? '' : myTitle(), user.group_code && `${user.role === 'pic' ? 'PIC kelompok' : 'Kelompok'} <i class="letter" data-g="${esc(user.group_code)}">${esc(user.group_code)}</i>`].filter(Boolean).join('<br>');

function meScreen() {
  const { user } = state;
  return `<div class="deep banner"></div><label class="photo">${avatar(user, 'xxl')}<span class="round">${icon('camera')}</span><input type="file" accept="image/png,image/jpeg,image/webp" data-input="photo" aria-label="Ganti foto"></label>
    <div class="say"><h1>${esc(user.display_name)}</h1>${meText(user) ? `<p>${meText(user)}</p>` : ''}<button type="button" class="big quiet" data-do="password">Ganti sandi</button><button type="button" class="big quiet" data-do="logout">Keluar</button></div>
    <img class="parish" src="./img/logo-paroki.webp" width="466" height="406" alt="Paroki Kelapa Gading">`;
}

/** Puts the new page around the search box somebody is typing in, so the keyboard stays open. */
function drawAround(search, html) {
  const next = document.createElement('div');
  next.innerHTML = html;
  const depth = (node, top) => { let count = 0; for (let one = node; one && one !== top; one = one.parentNode) count += 1; return count; };
  let fresh = next.querySelector('.search');
  if (!fresh || depth(fresh, next) !== depth(search, app)) return false;
  if (search.value !== fresh.value) search.value = fresh.value;
  for (let old = search; old !== app; old = old.parentNode, fresh = fresh.parentNode) {
    const around = [...fresh.parentNode.childNodes];
    const at = around.indexOf(fresh);
    [...old.parentNode.childNodes].forEach((node) => { if (node !== old) node.remove(); });
    old.before(...around.slice(0, at));
    old.after(...around.slice(at + 1));
    if (old !== search) old.className = fresh.className;
  }
  return true;
}

let shown = { html: '', page: '' };
/** Leaves an unchanged page alone, so the minute refresh never restarts a movement. Pages only move in when they are new. */
function draw(html) {
  if (state.user && html === shown.html) return;
  const typing = document.activeElement?.closest?.('#app .search');
  if (!typing || !drawAround(typing, html)) app.innerHTML = html;
  const page = [state.user?.id, state.tab, app.querySelector('h1')?.textContent, !!app.querySelector('.tile')].join();
  app.classList.toggle('enter', page !== shown.page);
  shown = { html, page };
}

function render() {
  const active = document.activeElement?.dataset?.key;
  const caret = document.activeElement?.selectionStart;
  const { user, tab } = state;
  if (!user) draw(loginScreen());
  else draw(isCoordinator() ? coordinatorScreen(tab, meScreen()) : childScreen(tab, meScreen(), user));
  showTabs(user && (isCoordinator() ? COORDINATOR_TABS : tabsFor(user)), tab);
  if (isCoordinator()) markTab('kids', requestCount());
  const search = app.querySelector('.search');
  if (search?.value) filterNames(search.value);
  if (!active) return;
  const again = app.querySelector(`[data-key="${CSS.escape(active)}"]`);
  if (again === document.activeElement) return;
  again?.focus({ preventScroll: true });
  if (active === 'search' && again) again.setSelectionRange(caret, caret);
}
connect(render, () => state.user?.username || '');

/** A child may have become PIC or changed kelompok meanwhile. */
async function loadOwn() {
  const { user } = await api('me');
  if (!state.user) return;
  // Another child signed in on this phone, in another tab: this page must not show one name and the QR of the other.
  if (state.user.id !== user.id) { location.reload(); return; }
  state = { ...state, user, tab: state.tab === 'team' && user.role !== 'pic' ? 'home' : state.tab };
  await loadChild(user).finally(render);
}
const load = () => (isCoordinator() ? loadCoordinator() : loadOwn().finally(render));
const refresh = () => load().catch((error) => {
  if (error.code === 'login_required') signOut();
  if (error.code === 'forbidden') { location.reload(); return; } // somebody else signed in, in another tab
  toast(errorText(error), { error: true });
});

// --- session ---

function enter(user) {
  state = { ...state, user, tab: user.role === 'supervisor' ? 'roll' : 'home', name: '', error: '', sending: false, isOffline: false };
  if (isCoordinator()) render();
  listen(onChange);
  return refresh();
}

/** Something changed on another phone. Many changes in a row become one refresh, and an open sheet or camera is left alone. */
let changeTimer = 0;
let isStale = false;
function onChange() {
  isStale = true;
  if (!changeTimer) changeTimer = setTimeout(catchUp, CHANGE_WAIT_MS * (0.5 + Math.random()));
}
function catchUp() {
  changeTimer = 0;
  if (!isStale || !idle()) return;
  isStale = false;
  refresh();
}
document.addEventListener('close', () => { if (isStale) onChange(); }, true);

/** The server ends the sign-in. Without internet it cannot, so the phone says so and stays signed in: nobody walks away from an open account. */
async function leave() {
  try {
    await api('logout', { body: {} });
  } catch (error) {
    if (error.code !== 'login_required') { toast(errorText(error), { error: true }); return; }
  }
  signOut();
}

function signOut() {
  setToken(null);
  stopListening();
  resetChild();
  resetCoordinator();
  closeSheet();
  state = { user: null, tab: 'home', name: '', error: '', sending: false, joining: invite.has('daftar') };
  render();
}

async function login(name, password) {
  if (state.sending) return;
  if (!name || !password) { state = { ...state, name, error: name ? 'Isi sandi dulu.' : 'Isi nama dulu.' }; render(); return; }
  state = { ...state, name, error: '', sending: true };
  app.querySelector('.login .big').disabled = true;
  try {
    const reply = await api('login', { body: { username: name, password } });
    setToken(reply.token);
    const { user } = await api('me').catch(() => reply);
    await enter(user);
    // The birthday of a ready account is easy to guess, and a pengurus sees every child.
    if (user.role === 'supervisor' && /^\d{6}$/.test(password)) loginActions.password();
  } catch (error) {
    state = { ...state, sending: false, error: errorText(error) };
    render();
    app.querySelector('[name=password]').value = password;
    app.querySelector('[name=password]').focus();
  }
}

function forgetInvite() {
  ['daftar', 'mulai'].forEach((key) => invite.delete(key));
  history.replaceState(null, '', location.pathname);
}
/** The person who put the server online makes the first pengurus. The link works once. */
async function startParish(form) {
  const username = toUsername(form.elements.name.value);
  const password = form.elements.password.value;
  if (username.length < 3) { showProblem(form, 'name', errorText({ code: 'invalid_username' })); return; }
  try {
    const { token, user } = await api('setup', { body: { code: invite.get('mulai'), username, password } });
    setToken(token);
    forgetInvite();
    await enter(user);
  } catch (error) {
    if (error.code === 'setup_done') { forgetInvite(); render(); }
    showProblem(app.querySelector('#gate form'), 'password', errorText(error));
  }
}

/** A new child, or a romo, frater or pendamping, asks for an account. It works once a pengurus has said yes. */
async function join(form) {
  const name = form.elements.name.value.trim().replace(/\s+/g, ' ');
  const group = form.elements.group.value;
  const password = form.elements.password.value;
  if (!toUsername(name)) { showProblem(form, 'name', 'Isi nama dulu.'); return; }
  if (name.includes('@')) { showProblem(form, 'name', 'Tulis nama, bukan email.'); return; }
  if (!group) { showProblem(form, 'group', 'Pilih kelompok dulu.'); return; }
  if (password.length < MIN_PASSWORD) { showProblem(form, 'password', errorText({ code: 'invalid_password' })); return; }
  const button = form.querySelector('.big');
  button.disabled = true;
  try {
    await api('ask_account', { body: { display_name: name, group_code: group === NO_GROUP ? '' : group, password } });
    forgetInvite();
    showGate(false);
    openSheet('Terkirim', `<h2>Terkirim!</h2><p class="hint">Tunggu diterima pengurus, lalu masuk pakai nama dan sandi tadi</p><button type="button" class="big" data-do="close-sheet">Oke</button>`);
  } catch (error) {
    button.disabled = false;
    toast(errorText(error), { error: true });
  }
}

async function savePhoto(file) {
  try {
    const { id } = state.user;
    const profile_photo = await readPhoto(file);
    const reply = await api('update_profile', { body: { profile_photo } });
    if (state.user?.id !== id) return;
    state = { ...state, user: { ...state.user, ...reply.user } };
    render();
  } catch (error) {
    toast(errorText(error), { error: true });
  }
}

// --- events ---

const actions = {
  ...coordinatorActions,
  ...loginActions,
  tab: ({ id }) => { hideToast(); resetFilters(); state = { ...state, tab: id }; render(); window.scrollTo(0, 0); if (id === 'qr') run(drawQr()); /* not returned: on slow internet the button must keep working */ },
  refresh,
  restart: () => start(),
  claim: () => claimStars(state.user, render),
  'thanks-seen': () => thanksSeen(render),
  ...picActions(render),
  gate: ({ id }) => showGate(!!id),
  'end-party': () => document.querySelector('#party dialog').close(),
  'close-sheet': closeSheet,
  forgot: () => openSheet('Lupa sandi', '<h2>Tanya pengurus, ya!</h2><button type="button" class="big" data-do="close-sheet">Oke</button>'),
  demo: ({ id }) => login(id, id === 'pic' ? '123456' : 'contoh123'),
  peek: (_, button) => {
    const input = button.previousElementSibling;
    const hidden = input.type === 'password';
    input.type = hidden ? 'text' : 'password';
    button.innerHTML = icon(hidden ? 'eyeOff' : 'eye');
    button.setAttribute('aria-label', hidden ? 'Tutup sandi' : 'Lihat sandi');
  },
  logout: () => openSheet('Keluar', '<h2>Mau keluar?</h2><button type="button" class="big red" data-do="logout-yes">Ya, keluar</button><button type="button" class="big quiet" data-do="close-sheet">Tidak</button>'),
  'logout-yes': leave,
  stay: () => { forgetInvite(); closeSheet(); },
};
const run = (work) => Promise.resolve(work).catch((error) => toast(errorText(error), { error: true }));


// A quick second tap on the same spot must not hit what appeared there after the first: a row under a closing sheet, or "Ya, hapus".
const SECOND_TAP_MS = 400;
const SAME_SPOT_PX = 40;
const openTitle = () => { const sheet = document.getElementById('sheet'); return sheet.open ? sheet.getAttribute('aria-label') : ''; };
let lastTap = { at: -Infinity, x: 0, y: 0, title: '' };
function isSecondTap({ detail, timeStamp: at, clientX: x, clientY: y }) {
  if (!detail) return false; // keyboard
  const isSame = at - lastTap.at < SECOND_TAP_MS && Math.abs(x - lastTap.x) < SAME_SPOT_PX && Math.abs(y - lastTap.y) < SAME_SPOT_PX;
  if (isSame && openTitle() !== lastTap.title) return true;
  lastTap = { at, x, y, title: openTitle() };
  return false;
}
document.addEventListener('click', (event) => { if (isSecondTap(event)) { event.preventDefault(); event.stopPropagation(); } }, true);

// What is still being sent is not sent twice.
const working = new WeakSet();
function once(element, work) {
  if (working.has(element)) return;
  working.add(element);
  run(work()).finally(() => working.delete(element));
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-do]');
  if (button && !button.disabled) once(button, async () => actions[button.dataset.do]?.({ ...button.dataset }, button));
});
document.addEventListener('submit', (event) => {
  event.preventDefault();
  once(event.target, async () => submit(event.target));
});
function submit(form) {
  if (form.dataset.form === 'login') return login(form.elements.name.value.trim(), form.elements.password.value);
  if (form.dataset.form === 'join') return join(form);
  if (form.dataset.form === 'start') return startParish(form);
  return (loginForms[form.dataset.form] || coordinatorForms[form.dataset.form])?.(form);
}
document.addEventListener('input', (event) => { if (event.target.dataset.input === 'search') filterNames(event.target.value); });
document.addEventListener('change', (event) => {
  const { input } = event.target.dataset;
  if (coordinatorInputs[input]) run(coordinatorInputs[input](event.target));
  if (input === 'group') pickGroup(event.target.value);
  if (input === 'add-group') run(addGroupOfficers(event.target.value));
  if (input === 'kid-group') run(saveGroup(event.target.dataset.id, event.target.value));
  if (input === 'kid-level') run(saveLevel(event.target.dataset.id, event.target.value)).then(closeSheet);
  if (input === 'day') run(pickDay(event.target.value));
  if (input === 'photo' && event.target.files[0]) run(savePhoto(event.target.files[0]));
});

// Fresh status when the phone is opened again, and once a minute while it is in use.
const idle = () => state.user && !document.hidden && !document.querySelector('dialog[open]');
document.addEventListener('visibilitychange', () => { if (state.user && !document.hidden) listen(onChange); if (!idle()) return; refresh(); if (state.tab === 'qr') drawQr().catch(() => {}); });
// A pengurus phone asks for a lot, so while the server can say "changed" by itself it only asks now and then.
const LIVE_STAFF_EVERY = 3;
let minutes = 0;
setInterval(() => {
  minutes += 1;
  if (idle() && (state.user.role !== 'supervisor' || !isLive() || minutes % LIVE_STAFF_EVERY === 0)) refresh();
}, REFRESH_MS);

window.addEventListener('online', () => { if (state.isOffline) start(); else if (state.user) { listen(onChange); if (idle()) refresh(); } });

// While a child holds up the QR: a new code and, when the server cannot say so by itself, a check whether they were just marked.
setInterval(() => { if (idle() && state.tab === 'qr') { drawQr().catch(() => {}); if (!isLive()) loadChild(state.user).then(render).catch(() => { /* the slower refresh reports it */ }); } }, QR_REFRESH_MS);

// A shared link opened while the app is already there.
window.addEventListener('storage', ({ key, newValue }) => { if (key === TOKEN_KEY && !!newValue !== !!state.user) location.reload(); });
window.addEventListener('hashchange', () => { if (/^#(daftar|mulai)=/.test(location.hash)) location.reload(); });

async function start() {
  // A phone forgets this mark sooner than the cookie, so the server is asked either way.
  const wasSignedIn = hasToken();
  if (!wasSignedIn) render();
  if (!wasSignedIn && demoEnabled()) return;
  try {
    const { user } = await api('me');
    if (!wasSignedIn) setToken();
    await enter(user);
    if (invite.has('daftar') && state.user) {
      openSheet('Sudah masuk', `<h2>Ini akun ${esc(firstName(user.display_name))}</h2><p class="hint">Keluar dulu untuk buat akun lain</p>
        <button type="button" class="big" data-do="logout-yes">Keluar</button><button type="button" class="big quiet" data-do="stay">Tetap di sini</button>`);
    }
  } catch (error) {
    // Only the server can say that the sign-in is over. No answer at all means: try again, the account is still there.
    if (!wasSignedIn) return; // nothing to forget, and another tab may have just signed in
    if (error.code === 'login_required') setToken(null);
    state = { ...state, isOffline: error.code !== 'login_required' };
    render();
  }
}
window.isAppRunning = true;
start();
