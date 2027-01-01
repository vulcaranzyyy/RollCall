// Adding Misa besar: one question on the screen at a time. Every step is saved, and a half-finished plan waits on the phone.
import { api } from './api.js';
import { dayKey, SITES } from './schedule.js';
import { bySlot, isSameFeast, nextSeasons } from './feasts.js';
import { clock, errorText, esc, shortDate, weekdayName } from './text.js';
import { icon } from './art.js';
import { closeSheet, hideToast, openSheet, toast } from './ui.js';

const KEY = 'rollcall.plan';
let host = { masses: () => [], saved: () => {}, choose: () => {} };
export const connectPlan = (hooks) => { host = hooks; };

// { at, steps: [{ name, slots: [{ day, time, site, on }] }], ask: '' | 'name' | 'day' | 'time' | 'site', draft: {} }
let plan = null;
function keep(next) {
  plan = next;
  try { next ? localStorage.setItem(KEY, JSON.stringify(next)) : localStorage.removeItem(KEY); } catch { /* kept until the page closes */ }
}
function unfinished() {
  try { plan = plan || JSON.parse(localStorage.getItem(KEY)); } catch { plan = null; }
  const days = plan?.steps?.flatMap((step) => step.slots.map((slot) => slot.day)) || [];
  if (days.length && days.every((day) => day < dayKey())) keep(null);
  return plan;
}
export const forgetPlan = () => keep(null);

const dayText = (day) => `${weekdayName(day)} ${shortDate(day)}`;
const isSame = (a, b) => a.day === b.day && a.time === b.time && a.site === b.site;
const step = () => plan.steps[plan.at];
const stepDays = () => [...new Set(step().slots.map((slot) => slot.day))];
const savedMass = (slot) => host.masses().find((mass) => mass.name === step().name && isSame(mass, slot));

/** What was saved before wins over the suggestion. */
function withSaved({ name, slots }) {
  const saved = host.masses().filter((mass) => isSameFeast(mass, { name, day: slots[0]?.day || '' }));
  const suggested = slots.map((slot) => ({ ...slot, on: !saved.length || saved.some((mass) => isSame(mass, slot)) }));
  const extra = saved.filter((mass) => !slots.some((slot) => isSame(mass, slot))).map(({ day, time, site }) => ({ day, time, site, on: true }));
  return { name, slots: [...suggested, ...extra].sort(bySlot) };
}

function show(html) {
  openSheet('Tambah Misa', html);
  document.querySelector('#sheet :is(input, h2)')?.focus();
}
const question = (text, hint = '') => `<h2 tabindex="-1">${text}</h2>${hint ? `<p class="hint">${hint}</p>` : ''}`;
const BACK = '<button type="button" class="plain" data-do="plan-back">Kembali</button>';

function chooseSeason() {
  show(`${question('Misa apa?')}<div class="slots">${nextSeasons(dayKey()).map((season) => `<button type="button" class="slot choice" data-do="plan-season" data-id="${season.id}">
    <span><strong>${season.name}</strong>${esc(shortDate(season.from))} sampai ${esc(shortDate(season.to))} ${season.to.slice(0, 4)}</span></button>`).join('')}
    <button type="button" class="slot choice" data-do="plan-season" data-id=""><span><strong>Lainnya</strong>Tulis namanya</span></button></div>`);
}

const field = (attrs, value = '') => `<form data-form="plan-answer" novalidate><input name="value" ${attrs} value="${esc(value)}"><button class="big">Lanjut</button></form>${BACK}`;
const choices = (items) => `<div class="slots">${items.map(([value, text]) => `<button type="button" class="slot choice" data-do="plan-answer" data-id="${esc(value)}"><span><strong>${esc(text)}</strong></span></button>`).join('')}</div>${BACK}`;
const ASK = {
  name: () => `${question('Nama Misanya?')}${field('aria-label="Nama Misa" maxlength="40" autocomplete="off"', plan.draft.name)}`,
  day: () => (step().slots.length
    ? `${question('Hari apa?')}${choices(stepDays().map((day) => [day, dayText(day)]))}`
    : `${question('Tanggal berapa?')}${field(`type="date" aria-label="Tanggal" min="${dayKey()}"`, plan.draft.day)}`),
  time: () => `${question('Jam berapa?')}${field('type="time" aria-label="Jam"', plan.draft.time)}`,
  site: () => `${question('Di gereja mana?')}${choices(SITES.map((site) => [site, site]))}`,
};

function timesPage() {
  const { name, slots } = step();
  const days = stepDays();
  const count = plan.steps.length > 1 ? `${plan.at + 1} dari ${plan.steps.length}. ` : '';
  const rows = slots.map((slot, i) => `<button type="button" class="slot pick" data-do="plan-toggle" data-id="${i}" aria-pressed="${slot.on}">
    <b>${clock(slot.time)}</b><span>${days.length > 1 ? `<strong>${esc(weekdayName(slot.day).slice(0, 3))} ${esc(shortDate(slot.day))}</strong>` : ''}${esc(slot.site)}</span><i class="letter${slot.on ? '' : ' unset'}">${slot.on ? icon('check') : ''}</i></button>`).join('');
  return `${question(`${esc(name)} jam berapa?`, `${count}${days.length === 1 ? `${esc(dayText(days[0]))}. ` : ''}Cek dulu jamnya`)}
    <div class="slots times">${rows}</div>
    <button type="button" class="big" data-do="plan-save">${slots.some((slot) => slot.on) ? 'Simpan' : 'Lewati'}</button>
    <button type="button" class="big quiet" data-do="plan-add">Tambah jam</button>${BACK}`;
}
function draw() {
  if (plan) show(plan.ask ? ASK[plan.ask]() : timesPage());
  else chooseSeason();
}

function pickSeason(id) {
  const season = nextSeasons(dayKey()).find((one) => one.id === id);
  if (!season) keep({ at: 0, steps: [{ name: '', slots: [] }], ask: 'name', draft: {} });
  else {
    const steps = season.steps.map(withSaved);
    // Goes on where the saving stopped last time.
    const at = steps.findIndex(({ name }) => !host.masses().some((mass) => mass.name === name && mass.day >= dayKey()));
    keep({ at: Math.max(at, 0), steps, ask: '', draft: {} });
  }
  draw();
}

/** Opens the times of one feast that was saved before. */
export function editTimes(mass) {
  const known = nextSeasons(dayKey()).flatMap((season) => season.steps).find((one) => one.name === mass.name);
  keep({ at: 0, steps: [withSaved(known || { name: mass.name, slots: [{ day: mass.day, time: mass.time, site: mass.site }] })], ask: '', draft: {} });
  draw();
}

const askAfter = { name: 'day', day: 'time', time: 'site' };
function answer(value) {
  const text = String(value || '').trim();
  if (!text) { toast('Isi dulu.', { error: true }); return; }
  if (plan.ask === 'day' && text < dayKey()) { toast(errorText({ code: 'mass_past' }), { error: true }); return; }
  hideToast();
  const draft = { ...plan.draft, [plan.ask]: text };
  if (plan.ask !== 'site') {
    const steps = plan.ask === 'name' ? [{ ...step(), name: text }] : plan.steps;
    keep({ ...plan, steps, draft, ask: askAfter[plan.ask] });
  } else {
    const slot = { day: draft.day, time: draft.time, site: draft.site, on: true };
    const slots = [...step().slots.filter((other) => !isSame(other, slot)), slot].sort(bySlot);
    keep({ ...plan, steps: plan.steps.map((one, i) => (i === plan.at ? { ...one, slots } : one)), ask: '', draft: {} });
  }
  draw();
}

function toggle(index) {
  const slot = step().slots[index];
  if (slot.on && savedMass(slot)?.participant_ids.length) { toast('Sudah ada petugasnya.', { error: true }); return; }
  const slots = step().slots.map((one, i) => (i === index ? { ...one, on: !one.on } : one));
  keep({ ...plan, steps: plan.steps.map((one, i) => (i === plan.at ? { ...one, slots } : one)) });
  draw();
  document.querySelector(`#sheet [data-do=plan-toggle][data-id="${index}"]`)?.focus();
}

function back() {
  hideToast();
  const before = Object.keys(askAfter).find((key) => askAfter[key] === plan.ask);
  const isNew = !step().slots.length;
  if (plan.ask && before && (isNew || before in plan.draft)) keep({ ...plan, ask: before });
  else if (plan.ask && !isNew) keep({ ...plan, ask: '', draft: {} });
  else if (!plan.ask && plan.at > 0) keep({ ...plan, at: plan.at - 1 });
  else keep(null);
  draw();
}

async function saveStep(button) {
  const { name, slots } = step();
  const masses = slots.filter((slot) => slot.on).map(({ day, time, site }) => ({ day, time, site }));
  const off = slots.filter((slot) => !slot.on).map(({ day, time, site }) => ({ day, time, site }));
  button.disabled = true;
  try {
    const { items } = await api('save_special_masses', { body: { name, days: stepDays(), masses, off } });
    host.saved(items);
  } catch (error) {
    button.disabled = false;
    throw error;
  }
  hideToast();
  if (plan.at < plan.steps.length - 1) { keep({ ...plan, at: plan.at + 1 }); draw(); return; }
  finish();
}
function finish() {
  const isPlanned = (mass) => plan.steps.some((one) => one.name === mass.name && one.slots.some((slot) => isSame(slot, mass)));
  const done = host.masses().filter((mass) => isPlanned(mass) && mass.day >= dayKey());
  keep(null);
  if (!done.length) { closeSheet(); return; }
  const next = done.find((mass) => !mass.participant_ids.length);
  show(`<span class="mark">${icon('check')}</span>${question('Tersimpan', `${done.length} Misa`)}
    ${next ? `<button type="button" class="big" data-do="officers" data-id="${esc(next.id)}">Pilih petugas</button>` : ''}
    <button type="button" class="big quiet" data-do="close-sheet">${next ? 'Nanti saja' : 'Selesai'}</button>`);
}

export const planActions = {
  'new-special': () => { unfinished(); draw(); },
  'plan-season': ({ id }) => pickSeason(id),
  'plan-answer': ({ id }) => answer(id),
  'plan-toggle': ({ id }) => toggle(Number(id)),
  'plan-add': () => { keep({ ...plan, ask: stepDays().length > 1 ? 'day' : 'time', draft: stepDays().length === 1 ? { day: stepDays()[0] } : {} }); draw(); },
  'plan-back': back,
  'plan-save': (data, button) => saveStep(button),
};
export const planForms = { 'plan-answer': (form) => answer(form.elements.value.value) };
