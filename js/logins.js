// Accounts: easy passwords, the card to copy them from and changing your own password.
import { api } from './api.js';
import { icon } from './art.js';
import { errorText, esc, firstName, plainLogin } from './text.js';
import { closeSheet, openSheet, showProblem, toast } from './ui.js';

const WORDS = ['kucing', 'kelinci', 'mangga', 'pisang', 'bintang', 'pelangi', 'gajah', 'jerapah', 'semangka', 'kereta', 'lumba', 'matahari',
  'payung', 'sepeda', 'kelapa', 'jeruk', 'melon', 'kura', 'panda', 'singa', 'zebra', 'awan', 'ombak', 'gunung'];

/** One word and four digits for a child, two words for a pengurus. */
export function easyPassword(words = 1) {
  const numbers = crypto.getRandomValues(new Uint32Array(words + 1));
  return `${[...numbers].slice(1).map((n) => WORDS[n % WORDS.length]).join('')}${1000 + (numbers[0] % 9000)}`;
}

export const loginCard = (name, username, password) => openSheet('Tulis ini', `<h2>Tulis untuk ${esc(firstName(name))}</h2>
  <dl class="login-card"><div><dt>Nama masuk</dt><dd>${esc(plainLogin(username))}</dd></div><div><dt>Sandi</dt><dd>${esc(password)}</dd></div></dl>
  <p class="hint">Sandi hanya muncul sekali</p><button type="button" class="big" data-do="close-sheet">Sudah ditulis</button>`);

// --- your own password ---

const field = (label, name, autocomplete) => `<label>${label}<span class="secret"><input name="${name}" type="password" autocomplete="${autocomplete}" autocapitalize="none" spellcheck="false"><button type="button" data-do="peek" aria-label="Lihat sandi">${icon('eye')}</button></span></label>`;
const passwordSheet = () => openSheet('Ganti sandi', `<h2>Ganti sandi</h2><form data-form="password" novalidate>
  ${field('Sandi lama', 'old', 'current-password')}${field(`Sandi baru, minimal 6 huruf atau angka`, 'password', 'new-password')}<button class="big">Simpan</button></form>`);
async function changePassword(form) {
  const button = form.querySelector('.big');
  button.disabled = true;
  try {
    await api('change_password', { body: { old_password: form.elements.old.value, password: form.elements.password.value } });
    closeSheet();
    toast('Sandi diganti');
  } catch (error) {
    button.disabled = false;
    const field = { incorrect_password: 'old', invalid_password: 'password' }[error.code];
    if (field) showProblem(form, field, errorText(error));
    else toast(errorText(error), { error: true });
  }
}

export const loginActions = {
  password: passwordSheet,
};
export const loginForms = { password: changePassword };
