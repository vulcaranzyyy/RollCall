import { api, hasToken, setToken } from './api.js';
import { demoEnabled } from './demo.js';
import { errorText, esc, toUsername } from './text.js';
import { icon } from './art.js';
import { avatar, closeSheet, hideToast, openSheet, showTabs, toast } from './ui.js';
import { childScreen, claimStars, drawQr, loadChild, myTitle, resetChild, tabsFor, thanksSeen } from './child.js';
import { picActions } from './pic.js';
import { createAccount } from './people.js';
import { GROUPS } from './schedule.js';
import { connect, COORDINATOR_TABS, coordinatorActions, coordinatorForms, coordinatorInputs, coordinatorScreen, filterNames, loadCoordinator, pickDay, pickGroup, resetCoordinator, resetFilters, saveGroup, saveLevel, addGroupOfficers } from './coordinator.js';
import { readPhoto } from './photo.js';

const REFRESH_MS = 60000;
const QR_REFRESH_MS = 15000;
const MIN_PASSWORD = 8;
const app = document.getElementById('app');
let state = { user: null, tab: 'home', name: '', error: '', sending: false, joining: false };

const isCoordinator = () => state.user?.role === 'supervisor';

// --- screens ---

function loginScreen() {
  const demo = demoEnabled() ? '<div class="demo"><button type="button" class="plain" data-do="demo" data-id="siti">Contoh Siti</button><button type="button" class="plain" data-do="demo" data-id="pic">Contoh PIC</button><button type="button" class="plain" data-do="demo" data-id="pengurus">Contoh Pengurus</button></div>' : '';
  return `<main class="screen login"><div class="gate"><img class="church" src="./img/altar.webp" alt="" fetchpriority="high"></div><img class="crest" src="./img/crest.png" width="360" height="366" alt="Misdinar Santo Rafael, Paroki Kelapa Gading">
    <div class="switch" role="group" aria-label="Masuk atau buat akun">${[['', 'Masuk'], ['join', 'Buat akun']].map(([key, label]) => (
    `<button type="button" data-do="gate" data-id="${key}" data-key="gate-${key}" aria-pressed="${state.joining === !!key}"><span>${label}</span></button>`)).join('')}</div>
    <div id="gate">${gateForm()}</div>${demo}</main>`;
}

const gateError = () => (state.error ? `<p class="error" role="alert">${esc(state.error)}</p>` : '');
const passwordField = (label, autocomplete) => `<label>${label}<span class="secret"><input name="password" type="password" autocomplete="${autocomplete}"><button type="button" data-do="peek" aria-label="Lihat sandi">${icon('eye')}</button></span></label>`;
const gateForm = () => (state.joining ? joinForm() : loginForm());
const joinForm = () => `<form data-form="join" novalidate>${gateError()}
    <label>Nama lengkap<input name="name" maxlength="64" autocomplete="name" autocapitalize="words" spellcheck="false" value="${esc(state.name)}"></label>
    <label>Kelompok<select name="group"><option value="">Pilih</option>${GROUPS.map((g) => `<option>${g}</option>`).join('')}</select></label>
    ${passwordField(`Buat sandi, minimal ${MIN_PASSWORD} huruf`, 'new-password')}
    <button class="big">Buat akun</button></form>`;
const loginForm = () => `<form data-form="login" novalidate>${gateError()}
    <label>Nama<input name="name" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(state.name)}"></label>
    ${passwordField('Sandi', 'current-password')}
    <button class="big"${state.sending ? ' disabled' : ''}>Masuk</button>
    <button type="button" class="plain" data-do="forgot">Lupa sandi?</button></form>`;

/** Only the form changes, so the line under the two words can slide. */
function showGate(joining) {
  state = { ...state, joining, name: '', error: '' };
  app.querySelectorAll('.switch button').forEach((button) => button.setAttribute('aria-pressed', String(!!button.dataset.id === joining)));
  document.getElementById('gate').innerHTML = gateForm();
}

const meText = (user) => [isCoordinator() ? '' : myTitle(), user.group_code && `${user.role === 'pic' ? 'PIC kelompok' : 'Kelompok'} <i class="letter" data-g="${esc(user.group_code)}">${esc(user.group_code)}</i>`].filter(Boolean).join('<br>');

function meScreen() {
  const { user } = state;
  return `<div class="deep banner"></div><label class="photo">${avatar(user, 'xxl')}<span class="round">${icon('camera')}</span><input type="file" accept="image/png,image/jpeg,image/webp" data-input="photo" aria-label="Ganti foto"></label>
    <div class="say"><h1>${esc(user.display_name)}</h1>${meText(user) ? `<p>${meText(user)}</p>` : ''}<button type="button" class="big quiet" data-do="logout">Keluar</button></div>
    <img class="parish" src="./img/logo-paroki.webp" width="466" height="406" alt="Paroki Kelapa Gading">`;
}

let shown = { html: '', page: '' };
/** Leaves an unchanged page alone, so the minute refresh never restarts a movement. Pages only move in when they are new. */
function draw(html) {
  if (state.user && html === shown.html) return;
  app.innerHTML = html;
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
  const search = app.querySelector('.search');
  if (search?.value) filterNames(search.value);
  if (!active) return;
  const again = app.querySelector(`[data-key="${CSS.escape(active)}"]`);
  again?.focus({ preventScroll: true });
  if (active === 'search' && again) again.setSelectionRange(caret, caret);
}
connect(render);

const load = () => (isCoordinator() ? loadCoordinator() : loadChild(state.user).finally(render));
const refresh = () => load().catch((error) => {
  if (error.code === 'login_required') signOut();
  toast(errorText(error), { error: true });
});

// --- session ---

function enter(user) {
  state = { ...state, user, tab: user.role === 'supervisor' ? 'roll' : 'home', name: '', error: '', sending: false };
  if (isCoordinator()) render();
  return refresh();
}

function signOut() {
  if (hasToken()) api('logout', { body: {} }).catch(() => { /* leaving this phone is enough */ });
  setToken(null);
  resetChild();
  resetCoordinator();
  closeSheet();
  state = { user: null, tab: 'home', name: '', error: '', sending: false, joining: false };
  render();
}

async function login(name, password) {
  if (state.sending) return;
  if (!name || !password) { state = { ...state, name, error: name ? 'Isi sandi dulu.' : 'Isi nama dulu.' }; render(); return; }
  state = { ...state, name, error: '', sending: true };
  app.querySelector('.login .big').disabled = true;
  try {
    const reply = await api('login', { body: { username: toUsername(name), password } });
    setToken(reply.token);
    const { user } = await api('me').catch(() => reply);
    await enter(user);
  } catch (error) {
    state = { ...state, sending: false, error: errorText(error) };
    render();
    app.querySelector('[name=password]').value = password;
    app.querySelector('[name=password]').focus();
  }
}

/** The message stands under the field that needs fixing, never on top of it. */
function showProblem(form, field, message) {
  form.querySelector('.error')?.remove();
  form.elements[field].closest('label').insertAdjacentHTML('afterend', `<p class="error" role="alert">${esc(message)}</p>`);
  form.elements[field].focus();
}

/** A child makes their own account. It is always a child's account: a coordinator makes somebody PIC. */
async function join(form) {
  const name = form.elements.name.value.trim().replace(/\s+/g, ' ');
  const group = form.elements.group.value;
  const password = form.elements.password.value;
  if (!toUsername(name)) { showProblem(form, 'name', 'Isi nama dulu.'); return; }
  if (!group) { showProblem(form, 'group', 'Pilih kelompok dulu.'); return; }
  if (password.length < MIN_PASSWORD) { showProblem(form, 'password', errorText({ code: 'invalid_password' })); return; }
  const button = form.querySelector('.big');
  button.disabled = true;
  try {
    const { token, user } = await createAccount({ name, group, password });
    setToken(token);
    await enter(user);
    openSheet('Akun jadi', `<h2>Akunmu jadi!</h2><dl class="login-card"><div><dt>Nama masuk</dt><dd>${esc(user.username)}</dd></div></dl>
      <p class="hint">Ingat nama ini dan sandimu</p><button type="button" class="big" data-do="close-sheet">Oke</button>`);
  } catch (error) {
    button.disabled = false;
    if (error.code === 'name_not_unique') showProblem(form, 'name', errorText(error));
    else toast(errorText(error), { error: true });
  }
}

async function savePhoto(file) {
  try {
    const { id, display_name, username } = state.user;
    const profile_photo = await readPhoto(file);
    const reply = await api('update_profile', { body: { display_name, username, profile_photo } });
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
  tab: ({ id }) => { hideToast(); resetFilters(); state = { ...state, tab: id }; render(); window.scrollTo(0, 0); return id === 'qr' ? drawQr(state.user) : null; },
  refresh,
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
  'logout-yes': signOut,
};
const run = (work) => Promise.resolve(work).catch((error) => toast(errorText(error), { error: true }));

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-do]');
  if (button && !button.disabled) run(actions[button.dataset.do]?.({ ...button.dataset }, button));
});
document.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.dataset.form === 'login') run(login(form.elements.name.value.trim(), form.elements.password.value));
  else if (form.dataset.form === 'join') run(join(form));
  else run(coordinatorForms[form.dataset.form]?.(form));
});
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
document.addEventListener('visibilitychange', () => { if (!idle()) return; refresh(); if (state.tab === 'qr') drawQr(state.user).catch(() => {}); });
setInterval(() => { if (idle()) refresh(); }, REFRESH_MS);

// While a child holds up the QR: a new code, and a check whether they were just marked.
setInterval(() => { if (idle() && state.tab === 'qr') { drawQr(state.user).catch(() => {}); loadChild(state.user).then(render).catch(() => { /* the slower refresh reports it */ }); } }, QR_REFRESH_MS);

(async function start() {
  if (!hasToken()) { render(); return; }
  try {
    const { user } = await api('me');
    await enter(user);
  } catch (error) {
    if (error.code !== 'network_error') setToken(null);
    state = { ...state, error: error.code === 'network_error' ? errorText(error) : '' };
    render();
  }
})();
