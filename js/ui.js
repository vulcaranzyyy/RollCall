// Shared pieces: avatar, tab bar, bottom sheet, toast.
import { esc, initials } from './text.js';
import { icon } from './art.js';

export function avatar(person, extra = '') {
  const photo = person.profile_photo;
  if (/^(data:image\/(png|jpeg|webp);base64,|\/functions\/v1\/app\?action=photo&)/.test(photo || '')) return `<span class="avatar ${extra}"><img src="${esc(photo)}" alt="" loading="lazy"></span>`;
  return `<span class="avatar ${extra}" aria-hidden="true">${esc(initials(person.display_name))}</span>`;
}

const rowParts = (person, { note = '', state = '', tick } = {}) => `${avatar(person)}<span class="who"><b>${esc(person.display_name)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>${state ? `<small>${esc(state)}</small>` : ''}${tick === undefined ? '' : `<i class="tick">${tick ? icon('check') : ''}</i>`}`;
/** One person in a list: face, whole name, a note under it, and at the right what happened. tick: true, false (still empty) or none at all. */
export const personRow = (person, attrs, { kind = '', ...parts } = {}) => `<button type="button" class="tile ${kind}" data-id="${esc(person.id)}" data-name="${esc(person.display_name.toLowerCase())}" ${attrs}>${rowParts(person, parts)}</button>`;
export const plainRow = (person, parts) => `<li class="tile">${rowParts(person, parts)}</li>`;

/** Page top of coordinators and PICs. The photo is the church named in the text. */
export const head = (title, text, action = '', below = '') => `<header class="top deep"><img class="church" src="./img/${/Pegangsaan/.test(text) ? 'pegangsaan' : 'altar'}.webp" alt="">
  <div class="top-row"><div><h1>${title}</h1>${text ? `<p>${text}</p>` : ''}</div>${action}</div>${below}</header>`;

// --- bottom menu ---
// Hanz's sign-up tabs: the line slides to the tab under the pointer and takes the width of its
// label, and a ripple starts where you press. The bar is kept between renders so it can slide.
const nav = document.getElementById('tabs');

function moveLine(tab = nav.querySelector('[aria-current]')) {
  const label = tab?.querySelector('span');
  if (!label) return;
  const { left, width } = label.getBoundingClientRect();
  nav.style.setProperty('--line-x', `${left - nav.getBoundingClientRect().left + width / 2}px`);
  nav.style.setProperty('--line-w', width / 100);
}

/** Pass null to hide the menu. */
export function showTabs(tabs, current) {
  nav.hidden = !tabs;
  const names = tabs ? tabs.map(([key]) => key).join() : '';
  if (nav.dataset.names !== names) {
    nav.dataset.names = names;
    nav.innerHTML = (tabs || []).map(([key, name, label]) => (
      `<button type="button" data-do="tab" data-id="${key}" data-key="tab-${key}">${icon(name)}<span>${label}</span></button>`)).join('');
  }
  if (nav.querySelector('[aria-current]')?.dataset.id === current) return;
  for (const tab of nav.children) {
    if (tab.dataset.id === current) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  moveLine();
}
/** A number on a tab: something is waiting there. */
export function markTab(key, count) {
  const tab = nav.querySelector(`[data-id="${key}"]`);
  tab?.querySelector('.count')?.remove();
  if (count) tab?.insertAdjacentHTML('beforeend', `<b class="count">${count}<span class="sr"> menunggu</span></b>`);
}
const hasMouse = matchMedia('(hover: hover)');
nav.addEventListener('pointerover', (event) => { if (hasMouse.matches && event.pointerType === 'mouse') moveLine(event.target.closest('button') || undefined); });
nav.addEventListener('pointerleave', () => moveLine());
nav.addEventListener('pointerdown', (event) => {
  const tab = event.target.closest('button');
  if (!tab) return;
  const box = tab.getBoundingClientRect();
  tab.style.setProperty('--ripple-x', `${event.clientX - box.left}px`);
  tab.style.setProperty('--ripple-y', `${event.clientY - box.top}px`);
  tab.classList.remove('has-ripple');
  void tab.offsetWidth; // starts the ripple again on a second press
  tab.classList.add('has-ripple');
});
new ResizeObserver(() => moveLine()).observe(nav);
document.fonts?.ready.then(() => moveLine());

const sheetEl = document.getElementById('sheet');
const toastEl = document.getElementById('toast');
let toastTimer = 0;

export function openSheet(title, html) {
  const isNext = sheetEl.open && sheetEl.getAttribute('aria-label') !== title;
  sheetEl.setAttribute('aria-label', title);
  sheetEl.innerHTML = `<div class="sheet-body"><button type="button" class="round close" data-do="close-sheet" aria-label="Tutup">${icon('close')}</button>${html}</div>`;
  if (toastEl.classList.contains('show')) sheetEl.append(toastEl);
  if (!sheetEl.open) sheetEl.showModal();
  if (!isNext) return;
  // One sheet after another: start at its top, and tell a screen reader where it is.
  sheetEl.scrollTop = 0;
  if (!sheetEl.contains(document.activeElement)) sheetEl.querySelector('[autofocus], .close').focus({ preventScroll: true });
}
export const closeSheet = () => sheetEl.close();
sheetEl.addEventListener('click', (event) => { if (event.target === sheetEl) closeSheet(); });

export const hideToast = () => { toastEl.className = 'toast'; toastEl.innerHTML = ''; };

// An open sheet covers everything outside it, so the message moves into the sheet and back.
document.addEventListener('close', () => document.body.append(toastEl), true);

/** The message stands under the field that needs fixing, never on top of it. */
export function showProblem(form, field, message) {
  form.querySelector('.error')?.remove();
  form.elements[field].closest('label').insertAdjacentHTML('afterend', `<p class="error" role="alert">${esc(message)}</p>`);
  form.elements[field].focus();
}

/** A toast can carry one undo button. */
export function toast(message, { error = false, undo = null } = {}) {
  clearTimeout(toastTimer);
  const place = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (toastEl.parentNode !== place) place.append(toastEl);
  toastEl.className = `toast show${error ? ' error' : ''}`;
  toastEl.innerHTML = `<span>${esc(message)}</span>${undo ? '<button type="button">Batal</button>' : ''}`;
  if (undo) toastEl.querySelector('button').addEventListener('click', () => { hideToast(); undo(); });
  toastTimer = setTimeout(hideToast, undo ? 6000 : 3500);
}
